import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { requireSuperUser } from "@/lib/server-role";

export async function GET(request: NextRequest) {
  const reply = (body: unknown, status = 200) => NextResponse.json(body, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return reply({ error: "Sign in to load the Lee Ford entries." }, 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !serviceKey) return reply({ error: "The entrant list is unavailable." }, 503);
  const { data: { user } } = await createClient(url, anon).auth.getUser(token);
  if (!user) return reply({ error: "Sign in again to load the Lee Ford entries." }, 401);
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  try { await requireSuperUser(db, user); }
  catch { return reply({ error: "System Owner access is required to view this rehearsal." }, 403); }

  const [seasons, competitions] = await Promise.all([
    db.from("league_seasons").select("name").eq("is_active", true).eq("is_published", true),
    db.from("competitions").select("id,name").ilike("name", "Lee Ford%").eq("match_mode", "singles")
      .eq("competition_format", "knockout").eq("is_archived", false).eq("is_completed", false)
      .order("created_at", { ascending: false }),
  ]);
  if (seasons.error || competitions.error) return reply({ error: "The Lee Ford competition could not be loaded." }, 503);
  const years = new Set(seasons.data.flatMap(({ name }) => name.match(/\b\d{4}\/\d{4}$/)?.[0] ?? []));
  const competition = competitions.data.find(({ name }) => years.has(name.match(/\s-\s(\d{4}\/\d{4})$/)?.[1] ?? ""));
  if (!competition) return reply({ error: "No active Lee Ford singles competition was found." }, 404);
  const { data: entries, error: entriesError } = await db.from("competition_entries")
    .select("player_id,status").eq("competition_id", competition.id).in("status", ["approved", "pending"]);
  if (entriesError) return reply({ error: "The Lee Ford entries could not be loaded." }, 503);
  const entrants = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.player_id) return reply({ error: "A Lee Ford entry is missing its player record. Check the entries list." }, 409);
    if (entrants.get(entry.player_id) !== "approved") entrants.set(entry.player_id, entry.status);
  }
  if (entrants.size < 2) return reply({ error: "The rehearsal needs at least two entrants." }, 409);

  const { data: players, error: playersError } = await db.from("players")
    .select("id,full_name,display_name").in("id", [...entrants.keys()]);
  if (playersError) return reply({ error: "The entrant names could not be loaded." }, 503);
  const names = new Map(players.map(({ id, full_name, display_name }) => [id, full_name?.trim() || display_name?.trim()]));
  const labels = [...entrants.keys()].map((id) => names.get(id));
  if (labels.some((name) => !name)) return reply({ error: "A Lee Ford entrant is missing a name. Check the entries list." }, 409);

  const used = new Set<string>();
  const pool = labels.map((label) => {
    const name = label!;
    let unique = name;
    for (let suffix = 2; used.has(unique); suffix++) unique = `${name} (${suffix})`;
    used.add(unique);
    return unique;
  });
  const pending = [...entrants.values()].filter((status) => status === "pending").length;
  return reply({ pool, pending });
}
