import { usesHamiltonEloTargets } from "@/lib/hamilton-handicap";
import { randomInt, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { entryRoster, knockoutBestOf, knockoutMatchFields, knockoutOpeningRound, knockoutSize } from "@/lib/knockout-draw";
import { officialDrawRoundSchedule } from "@/lib/official-draw-schedule";
import { drawSnapshot, officialReplayBucket } from "@/lib/lee-ford-practice";
import { entrantsRequired, isMickWhiteCompetitionName } from "@/lib/public-competition-entry";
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
type Entrant = { id: string; ids: string[]; label: string };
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

function snapshot(client: Service, id: string, name: string, draw: Broadcast | null) {
  const videoUrl = draw?.replay_path
    ? client.storage.from(officialReplayBucket).getPublicUrl(draw.replay_path).data.publicUrl
    : null;
  const pool = draw?.roster.map(({ label }) => label) ?? [];
  const result = drawSnapshot({ id, reveals: draw?.reveals ?? [] }, Date.now(), videoUrl, pool);
  const roundSchedule = officialDrawRoundSchedule(name, draw ? knockoutSize(draw.roster.length).rounds : undefined);
  return { ...result, pool, title: name.replace(/\s-\s\d{4}\/\d{4}$/, ""), published: Boolean(draw?.published_at), started: Boolean(draw), roundSchedule };
}

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("competition");
  if (!id || !uuid.test(id)) return failure("This draw could not be found.", 404);
  const client = service();
  if (!client) return failure("Draw broadcasts are temporarily unavailable.", 503);
  try {
    const state = await loadDraw(client, id);
    if (!state) return failure("This draw could not be found.", 404);
    return reply(snapshot(client, id, state.cup.name, state.draw));
  } catch {
    return failure("This draw could not be loaded. Retrying shortly.", 503);
  }
}

async function loadRoster(client: Service, id: string, required: number, teamCup: boolean) {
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
    players.data.forEach(({ id, display_name, full_name }) => labels.set(id, display_name?.trim() || full_name?.trim()));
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
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return failure("Sign in to host the draw.", 401);
  const client = service();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!client || !url || !anon) return failure("Draw broadcasts are temporarily unavailable.", 503);
  const { data: { user } } = await createClient(url, anon).auth.getUser(token);
  if (!user) return failure("Sign in to host the draw.", 401);
  try { await requireLeagueManager(client, user); }
  catch { return failure("League officer access is required to host the draw.", 403); }

  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (typeof id !== "string" || !uuid.test(id)) return failure("Select a competition.");
  const state = await loadDraw(client, id).catch(() => undefined);
  if (state === undefined) return failure("This draw could not be loaded.", 503);
  if (!state) return failure("This draw could not be found.", 404);
  const { cup, draw } = state;
  const teamCup = isMickWhiteCompetitionName(cup.name);
  const required = teamCup ? 1 : entrantsRequired(cup);

  if (body.action === "start" || body.action === "draw" || body.action === "finish") {
    if (body.action === "start" && draw) return reply(snapshot(client, id, cup.name, draw));
    let saved;
    if (body.action === "start") {
      const roster = await loadRoster(client, id, required, teamCup).catch((cause: Error) => cause);
      if (roster instanceof Error) return failure(roster.message, 409);
      const start = usesHamiltonEloTargets(cup.name) ? "start_2026_hamilton_draw" : "start_official_draw";
      saved = await client.rpc(start, { p_competition_id: id, p_roster: roster });
    } else if (body.action === "draw") {
      if (!Number.isSafeInteger(body.expectedCount) || body.expectedCount < 0) return failure("Refresh the draw before continuing.");
      saved = await client.rpc("reveal_official_draw_entry", { p_competition_id: id, p_expected_count: body.expectedCount });
    } else {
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
    return reply(snapshot(client, id, cup.name, updated.data));
  }

  if (!draw || snapshot(client, id, cup.name, draw).players.length !== draw.roster.length) {
    return failure("Finish revealing the draw before saving the video.", 409);
  }
  if (draw.replay_path) return failure("This draw already has a replay.", 409);
  const storage = client.storage.from(officialReplayBucket);

  if (body.action === "upload") {
    if (body.extension !== "mp4" && body.extension !== "webm") return failure("Choose a supported replay video format.");
    const path = `${id}/${randomUUID()}.${body.extension}`;
    const signed = await storage.createSignedUploadUrl(path);
    return signed.error ? failure("The video upload could not be started.", 503) : reply({ path, token: signed.data.token });
  }

  if (body.action === "publish") {
    const path = body.path;
    if (typeof path !== "string" || !path.startsWith(id + "/")) return failure("Invalid replay path.");
    const [file, extension, extra] = path.slice(id.length + 1).split(".");
    if (!uuid.test(file) || extra !== undefined || (extension !== "mp4" && extension !== "webm")) return failure("Invalid replay path.");
    const uploaded = await storage.info(path);
    if (uploaded.error || uploaded.data?.contentType !== `video/${extension}` || !uploaded.data?.size) {
      return failure("The video upload is incomplete. Try saving it again.", 409);
    }
    const saved = await client.from("official_draw_broadcasts").update({ replay_path: path }).eq("competition_id", id).is("replay_path", null)
      .select("roster,reveals,replay_path,published_at").maybeSingle<Broadcast>();
    if (saved.error || !saved.data) return failure("The replay could not be published.", 409);
    return reply(snapshot(client, id, cup.name, saved.data));
  }
  return failure("Choose a draw action.");
}
