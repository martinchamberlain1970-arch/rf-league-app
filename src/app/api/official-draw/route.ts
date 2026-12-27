import { randomInt, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { entryRoster, knockoutBestOf, knockoutMatchFields, knockoutOpeningRound, knockoutSize } from "@/lib/knockout-draw";
import { competitionDeadlineLabel, usesFixedCompetitionHandicaps } from "@/lib/fixed-competition-handicaps";
import { playerWithHandicap } from "@/lib/knockout-fixtures";
import { officialDrawRoundSchedule } from "@/lib/official-draw-schedule";
import { drawSnapshot, officialReplayBucket, privatePracticeMediaBucket } from "@/lib/lee-ford-practice";
import { entrantsRequired, isMickWhiteCompetitionName, usesHamiltonEloTargets } from "@/lib/public-competition-entry";
import { requireLeagueManager } from "@/lib/server-role";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
const failure = (error: string, status = 400) => reply({ error }, status);
const service = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
};

type Service = NonNullable<ReturnType<typeof service>>;
type Entrant = { id: string; ids: string[]; label: string; recordOnly?: true };
type Broadcast = {
  roster: Entrant[];
  reveals: { seat: number; revealAt: string; startedAt: string }[];
  replay_path: string | null;
  published_at: string | null;
};

async function loadDraw(client: Service, id: string) {
  const [competition, broadcast] = await Promise.all([
    client.from("competitions").select("id,name,match_mode,sport_type,competition_format,is_archived,is_completed,signup_open,signup_deadline,best_of,knockout_round_best_of,app_assign_opening_break")
      .eq("id", id).eq("competition_format", "knockout").maybeSingle(),
    client.from("official_draw_broadcasts").select("roster,reveals,replay_path,published_at").eq("competition_id", id).maybeSingle<Broadcast>(),
  ]);
  if (competition.error || broadcast.error) throw new Error("Draw unavailable");
  const cup = competition.data;
  const draw = broadcast.data;
  if (!cup) return null;
  if (!draw) {
    if (cup.is_archived || cup.is_completed || (!cup.signup_open && !cup.signup_deadline)) return null;
    const year = cup.name.match(/\s-\s(\d{4}\/\d{4})$/)?.[1];
    if (!year) return null;
    const seasons = await client.from("league_seasons").select("name").eq("is_active", true).eq("is_published", true);
    if (seasons.error) throw new Error("Season unavailable");
    if (!seasons.data.some(({ name }) => name.endsWith(year))) return null;
  }
  return { cup, draw };
}

const isRecordOnly = (draw: Broadcast | null) => draw?.roster[0]?.recordOnly === true;

async function snapshot(client: Service, id: string, name: string, draw: Broadcast | null) {
  const recordOnly = isRecordOnly(draw);
  let videoUrl: string | null = null;
  if (draw?.replay_path) {
    if (recordOnly) {
      const signed = await client.storage.from(privatePracticeMediaBucket).createSignedUrl(draw.replay_path, 3_600);
      videoUrl = signed.data?.signedUrl ?? null;
    } else {
      videoUrl = client.storage.from(officialReplayBucket).getPublicUrl(draw.replay_path).data.publicUrl;
    }
  }
  const pool = draw?.roster.map(({ label }) => label) ?? [];
  const result = drawSnapshot({ id, reveals: draw?.reveals ?? [] }, Date.now(), videoUrl, pool);
  const roundSchedule = officialDrawRoundSchedule(name, draw ? knockoutSize(draw.roster.length).rounds : undefined);
  if (draw?.published_at && roundSchedule?.length) {
    const saved = await client.from("competition_round_deadlines").select("round_no,deadline_at").eq("competition_id", id);
    if (saved.error) throw saved.error;
    for (const { round_no, deadline_at } of saved.data) {
      const round = roundSchedule[round_no - 1];
      if (!round) continue;
      round.dateTime = deadline_at;
      round.label = `Play and submit by ${competitionDeadlineLabel(deadline_at)}`;
    }
  }
  let fixedLabels: { fixedHandicaps: Record<string, number>; ladderEntrants: string[]; hamiltonHandicaps?: Record<string, number> } | undefined;
  const hamilton = usesHamiltonEloTargets(name);
  if (draw?.published_at && (usesFixedCompetitionHandicaps(name) || hamilton)) {
    const ids = [...new Set(draw.roster.flatMap((entrant) => entrant.ids))];
    const { data, error } = await client.from("competition_fixed_handicaps")
      .select("player_id,handicap").eq("competition_id", id).in("player_id", ids);
    if (!error) {
      const handicaps = new Map<string, number>(data.map(({ player_id, handicap }) => [player_id, handicap]));
      fixedLabels = {
        fixedHandicaps: Object.fromEntries(handicaps),
        hamiltonHandicaps: hamilton ? Object.fromEntries(draw.roster.flatMap(({ label, ids }) => {
          const points = handicaps.get(ids[0]);
          return points === undefined ? [] : [[label, points] as const];
        })) : undefined,
        ladderEntrants: draw.reveals.slice(0, result.players.length).map(({ seat }) => {
          const entrant = draw.roster[seat];
          const names = entrant.label.split(" / ");
          return names.length === entrant.ids.length
            ? names.map((player, index) => playerWithHandicap(player, handicaps.get(entrant.ids[index]))).join(" / ")
            : entrant.label;
        }),
      };
    }
  }
  return { ...result, ...fixedLabels, pool, title: name.replace(/\s-\s\d{4}\/\d{4}$/, ""), published: Boolean(draw?.published_at), started: Boolean(draw), recordOnly, roundSchedule };
}

async function canHost(request: NextRequest, client: Service) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !anon) return false;
  const { data: { user } } = await createClient(url, anon).auth.getUser(token);
  if (!user) return false;
  try {
    await requireLeagueManager(client, user);
    return true;
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("competition");
  if (!id || !uuid.test(id)) return failure("This draw could not be found.", 404);
  const client = service();
  if (!client) return failure("Draw broadcasts are temporarily unavailable.", 503);
  try {
    const state = await loadDraw(client, id);
    if (!state) return failure("This draw could not be found.", 404);
    const host = request.nextUrl.searchParams.get("host") === "1";
    if (host && !await canHost(request, client)) return failure("Sign in as a league officer to host the draw.", 403);
    const draw = !host && isRecordOnly(state.draw) && !state.draw?.published_at ? null : state.draw;
    return reply(await snapshot(client, id, state.cup.name, draw));
  } catch {
    return failure("This draw could not be loaded. Retrying shortly.", 503);
  }
}

async function loadRoster(client: Service, id: string, required: number, teamCup: boolean, fullNames = false): Promise<Entrant[]> {
  const { data, error } = await client.from("competition_entries")
    .select("id,player_id,note,league_team_id,status").eq("competition_id", id).in("status", ["approved", "pending"]).order("id");
  if (error) throw new Error("The entries could not be loaded.");
  if (data.some(({ status }) => status === "pending")) throw new Error("Review all pending entries before starting the draw.");
  const entrants = data.map((entry) => ({ id: entry.id, ids: teamCup ? [entry.league_team_id] : entryRoster(entry) }));
  const ids = entrants.flatMap((entry) => entry.ids);
  if (entrants.some((entry) => entry.ids.length !== required) || ids.some((id) => typeof id !== "string" || !uuid.test(id)) || new Set(ids).size !== ids.length) {
    throw new Error("Resolve incomplete or duplicate entries before starting the draw.");
  }
  if (!entrants.length) throw new Error("There are no approved entries for this draw.");
  const labels = new Map<string, string>();
  if (teamCup) {
    const teams = await client.from("league_teams").select("id,name").in("id", ids);
    if (teams.error) throw new Error("The teams could not be loaded.");
    teams.data.forEach(({ id, name }) => labels.set(id, name));
  } else {
    const players = await client.from("players").select("id,display_name,full_name").in("id", ids);
    if (players.error) throw new Error("The players could not be loaded.");
    players.data.forEach(({ id, display_name, full_name }) => labels.set(id, fullNames ? full_name?.trim() || display_name?.trim() : display_name?.trim() || full_name?.trim()));
  }
  if (ids.some((id) => !labels.get(id))) throw new Error("Resolve unnamed entrants before starting the draw.");
  const baseLabels = entrants.map((entry) => entry.ids.map((id) => labels.get(id)).join(" / "));
  return entrants.map((entry, index) => {
    const label = baseLabels[index];
    const matches = baseLabels.filter((name) => name === label);
    const occurrence = baseLabels.slice(0, index + 1).filter((name) => name === label).length;
    return { ...entry, label: matches.length > 1 ? `${label} (${occurrence})` : label };
  });
}

export async function POST(request: NextRequest) {
  const client = service();
  if (!client) return failure("Draw broadcasts are temporarily unavailable.", 503);
  if (!await canHost(request, client)) return failure("Sign in as a league officer to host the draw.", 403);

  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (typeof id !== "string" || !uuid.test(id)) return failure("Select a competition.");
  const state = await loadDraw(client, id).catch(() => undefined);
  if (state === undefined) return failure("This draw could not be loaded.", 503);
  if (!state) return failure("This draw could not be found.", 404);
  const { cup, draw } = state;
  const teamCup = isMickWhiteCompetitionName(cup.name);
  const required = teamCup ? 1 : entrantsRequired(cup);

  if (body.action === "audio") {
    const roster = draw?.roster ?? await loadRoster(client, id, required, teamCup, true).catch((cause: Error) => cause);
    if (roster instanceof Error) return failure(roster.message, 409);
    if (roster.length < 2) return failure("At least two approved entries are needed.", 409);
    const pack = await client.storage.from(privatePracticeMediaBucket).download("voice/official-2026-27.json");
    if (pack.error || !pack.data) return failure("The official draw announcements could not be loaded.", 503);
    try {
      const bank = JSON.parse(await pack.data.text()) as Record<string, string>;
      const clips = roster.map(({ label }) => ({
        name: label,
        audio: label.replace(/ \(\d+\)$/, "").split(" / ").map((name) => Object.hasOwn(bank, name) ? bank[name] : ""),
      }));
      const missing = clips.filter(({ audio }) => audio.some((part) => typeof part !== "string" || !part));
      if (missing.length) return failure(`Announcements are missing for ${missing.map(({ name }) => name).join(", ")}.`, 409);
      return reply({ clips });
    } catch {
      return failure("The official draw announcements could not be read.", 503);
    }
  }

  if (body.action === "start" || body.action === "draw" || body.action === "finish") {
    if (body.action === "start" && draw) {
      if (body.recordOnly === true && (!isRecordOnly(draw) || draw.reveals.length)) return failure("This competition already has a draw in progress.", 409);
      return reply(await snapshot(client, id, cup.name, draw));
    }
    let saved;
    if (body.action === "start") {
      const roster = await loadRoster(client, id, required, teamCup, body.recordOnly === true).catch((cause: Error) => cause);
      if (roster instanceof Error) return failure(roster.message, 409);
      if (body.recordOnly === true) {
        if (JSON.stringify(body.voiceRoster) !== JSON.stringify(roster.map(({ label }) => label))) {
          return failure("The entrant list changed while preparing the recording. Try again.", 409);
        }
        // The existing draw RPC saves the roster atomically and ignores extra entrant metadata.
        roster[0].recordOnly = true;
      }
      saved = await client.rpc("start_official_draw", { p_competition_id: id, p_roster: roster });
    } else if (body.action === "draw") {
      if (!Number.isSafeInteger(body.expectedCount) || body.expectedCount < 0) return failure("Refresh the draw before continuing.");
      saved = await client.rpc("reveal_official_draw_entry", { p_competition_id: id, p_expected_count: body.expectedCount });
    } else {
      if (draw?.published_at) return reply(await snapshot(client, id, cup.name, draw));
      if ((isRecordOnly(draw) || body.requireReplay === true) && !draw?.replay_path) {
        return failure("Save the recording before publishing the fixtures.", 409);
      }
      if (!draw || draw.reveals.length !== draw.roster.length || draw.reveals.some(({ revealAt }) => Date.parse(revealAt) > Date.now())) {
        return failure("Draw all entrants before publishing the fixtures.", 409);
      }
      const ordered = draw.reveals.map(({ seat }) => draw.roster[seat].ids);
      const matches = teamCup
        ? knockoutOpeningRound(ordered.map(([team]) => team))
        : knockoutOpeningRound(ordered).map(({ home, away }, index) => {
          const players = [...home, ...(away ?? [])];
          return {
            ...knockoutMatchFields(home, away ?? [], required > 1), match_no: index + 1,
            best_of: knockoutBestOf(cup.knockout_round_best_of, cup.best_of, 1, knockoutSize(ordered.length).rounds),
            status: away ? "pending" : "bye", winner_player_id: away ? null : home[0],
            opening_break_player_id: away && cup.app_assign_opening_break ? players[randomInt(players.length)] : null,
          };
        });
      saved = await client.rpc("finish_official_draw", { p_competition_id: id, p_matches: matches });
    }
    if (saved.error) return failure(saved.error.code === "P0001" ? saved.error.message : "The draw could not be updated. Refresh to check its status.", 409);
    const updated = await client.from("official_draw_broadcasts").select("roster,reveals,replay_path,published_at")
      .eq("competition_id", id).single<Broadcast>();
    if (updated.error) return failure("Refresh to check the updated draw state.", 503);
    if (body.action === "start" && body.recordOnly === true && (!isRecordOnly(updated.data) || updated.data.reveals.length)) {
      return failure("This competition already has a draw in progress.", 409);
    }
    return reply(await snapshot(client, id, cup.name, updated.data));
  }

  if (!draw || drawSnapshot({ id, reveals: draw.reveals }, Date.now(), null, draw.roster.map(({ label }) => label)).players.length !== draw.roster.length) {
    return failure("Finish revealing the draw before saving the video.", 409);
  }
  if (draw.replay_path) return failure("This draw already has a replay.", 409);
  const recordOnly = isRecordOnly(draw);
  const storage = client.storage.from(recordOnly ? privatePracticeMediaBucket : officialReplayBucket);
  const folder = `${recordOnly ? "official-replays/" : ""}${id}/`;

  if (body.action === "upload") {
    if (body.extension !== "mp4" && body.extension !== "webm") return failure("Choose a supported replay video format.");
    const path = `${folder}${randomUUID()}.${body.extension}`;
    const signed = await storage.createSignedUploadUrl(path);
    return signed.error ? failure("The video upload could not be started.", 503) : reply({ path, token: signed.data.token });
  }

  if (body.action === "publish") {
    const path = body.path;
    if (typeof path !== "string" || !path.startsWith(folder)) return failure("Invalid replay path.");
    const [file, extension, extra] = path.slice(folder.length).split(".");
    if (!uuid.test(file) || extra !== undefined || (extension !== "mp4" && extension !== "webm")) return failure("Invalid replay path.");
    const uploaded = await storage.info(path);
    if (uploaded.error || uploaded.data?.contentType !== `video/${extension}` || !uploaded.data?.size) {
      return failure("The video upload is incomplete. Try saving it again.", 409);
    }
    const saved = await client.from("official_draw_broadcasts").update({ replay_path: path }).eq("competition_id", id).is("replay_path", null)
      .select("roster,reveals,replay_path,published_at").maybeSingle<Broadcast>();
    if (saved.error || !saved.data) return failure("The replay could not be published.", 409);
    return reply(await snapshot(client, id, cup.name, saved.data));
  }
  return failure("Choose a draw action.");
}
