import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { competitionEntriesOpen } from "@/lib/fixed-competition-handicaps";
import { entryRoster } from "@/lib/knockout-draw";
import type { OfficialDrawQueueItem } from "@/lib/official-draw-queue";
import { entrantsRequired, isMickWhiteCompetitionName } from "@/lib/public-competition-entry";
import { requireLeagueManager } from "@/lib/server-role";
import { fetchAllSupabasePages } from "@/lib/supabase-pagination";

const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const seasonOf = (name: string) => name.match(/\b\d{4}\/\d{4}$/)?.[0];
type Entry = { competition_id: string; id: string; player_id: string; note: string | null; league_team_id: string | null; status: string };

export async function GET(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return reply({ error: "Sign in to see the draw queue." }, 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !key) return reply({ error: "The draw queue is unavailable." }, 503);
  const client = createClient(url, key, { auth: { persistSession: false } });
  const { data: { user } } = await createClient(url, anon).auth.getUser(token);
  if (!user) return reply({ error: "Sign in to see the draw queue." }, 401);
  try {
    await requireLeagueManager(client, user);
  } catch {
    return reply({ error: "League officer access is required." }, 403);
  }

  try {
    const [seasons, competitions] = await Promise.all([
      client.from("league_seasons").select("name").eq("is_active", true).eq("is_published", true),
      client.from("competitions").select("id,name,match_mode,signup_open,signup_deadline")
        .eq("competition_format", "knockout").eq("is_completed", false).eq("is_archived", false)
        .not("is_practice", "is", true)
        .or("signup_open.eq.true,signup_deadline.not.is.null").order("name").order("id"),
    ]);
    if (seasons.error || competitions.error) throw new Error("Competition details unavailable");
    const years = new Set(seasons.data.flatMap(({ name }) => seasonOf(name) ?? []));
    const cups = competitions.data.filter(({ name }) => years.has(seasonOf(name) ?? ""));
    if (!cups.length) return reply({ draws: [] });

    const ids = cups.map(({ id }) => id);
    const [broadcasts, entries, matches, cupTies, cupFixtures] = await Promise.all([
      client.from("official_draw_broadcasts").select("competition_id,published_at,replay_path").in("competition_id", ids),
      fetchAllSupabasePages<Entry>((from, to) => client.from("competition_entries")
        .select("competition_id,id,player_id,note,league_team_id,status").in("competition_id", ids)
        .in("status", ["approved", "pending"]).order("id").range(from, to)),
      client.from("matches").select("competition_id").in("competition_id", ids).eq("is_archived", false),
      client.from("mick_white_draw_ties").select("competition_id").in("competition_id", ids),
      client.from("league_fixtures").select("cup_competition_id").in("cup_competition_id", ids),
    ]);
    if (broadcasts.error || entries.error || matches.error || cupTies.error || cupFixtures.error) {
      throw new Error("Draw status unavailable");
    }
    const broadcastById = new Map(broadcasts.data.map((draw) => [draw.competition_id, draw]));
    const existing = new Set([
      ...matches.data.map(({ competition_id }) => competition_id),
      ...cupTies.data.map(({ competition_id }) => competition_id),
      ...cupFixtures.data.map(({ cup_competition_id }) => cup_competition_id),
    ]);
    const now = new Date();
    const draws: OfficialDrawQueueItem[] = cups.map((cup) => {
      const all = (entries.data ?? []).filter(({ competition_id }) => competition_id === cup.id);
      const approved = all.filter(({ status }) => status === "approved");
      const item = { id: cup.id, name: cup.name.replace(/\s-\s\d{4}\/\d{4}$/, ""), approved: approved.length };
      const broadcast = broadcastById.get(cup.id);
      if (broadcast?.published_at || existing.has(cup.id)) return { ...item, state: "published" };
      if (broadcast?.replay_path) return { ...item, state: "recorded" };
      if (broadcast) return { ...item, state: "in_progress" };
      if (cup.signup_open && competitionEntriesOpen(cup.signup_deadline, now)) return { ...item, state: "blocked", reason: "Entries are still open." };
      if (all.length !== approved.length) return { ...item, state: "blocked", reason: "Entries are awaiting approval." };
      if (approved.length < 2) return { ...item, state: "blocked", reason: "At least two approved entries are needed." };
      const teamCup = isMickWhiteCompetitionName(cup.name);
      const size = teamCup ? 1 : entrantsRequired(cup);
      const rosters = approved.map((entry) => teamCup ? [entry.league_team_id] : entryRoster(entry));
      const members = rosters.flat();
      if (rosters.some((roster) => roster.length !== size) || members.some((id) => !id) || new Set(members).size !== members.length) {
        return { ...item, state: "blocked", reason: "Check for incomplete or duplicate entries." };
      }
      return { ...item, state: "ready" };
    });
    return reply({ draws });
  } catch {
    return reply({ error: "The draw queue could not be loaded. Try again." }, 503);
  }
}
