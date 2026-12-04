import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { drawSnapshot, privatePracticeMediaBucket } from "@/lib/lee-ford-practice";
import { requireSuperUser } from "@/lib/server-role";

const reply = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
});
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const selection = "id,pool,pending,reveals,replay_path,expires_at";
const voicePack = "voice/2026-27.json";

async function authorize(request: NextRequest) {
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

  return { db, ownerId: user.id };
}

type Authorized = Exclude<Awaited<ReturnType<typeof authorize>>, NextResponse>;

function rehearsalQuery({ db, ownerId }: Authorized, id: string) {
  return db.from("lee_ford_private_rehearsals")
    .select(selection).eq("id", id).eq("owner_user_id", ownerId)
    .gt("expires_at", new Date().toISOString()).maybeSingle();
}

async function readRehearsal(auth: Authorized, id: string, audio = false) {
  const { data, error } = await rehearsalQuery(auth, id);
  if (error) return reply({ error: "The rehearsal could not be loaded." }, 503);
  if (!data) return reply({ error: "This rehearsal has expired or belongs to another account." }, 404);
  const storage = auth.db.storage.from(privatePracticeMediaBucket);
  if (audio) {
    const pack = await storage.download(voicePack);
    if (pack.error || !pack.data) return reply({ error: "The rehearsal voice clips are unavailable." }, 503);
    const bank = JSON.parse(await pack.data.text()) as Record<string, string>;
    const pool = data.pool as string[];
    const clips = pool.map((name) => ({ name, audio: bank[name.replace(/ \(\d+\)$/, "")] }));
    const missing = clips.filter((clip) => !clip.audio).map(({ name }) => name);
    if (missing.length) return reply({ error: `No voice clip is available for ${missing.join(", ")}.` }, 409);
    return reply({ clips });
  }
  let videoUrl: string | null = null;
  if (data.replay_path) {
    const expiresIn = Math.max(1, Math.floor((Date.parse(data.expires_at) - Date.now()) / 1000));
    const signed = await storage.createSignedUrl(data.replay_path, expiresIn);
    videoUrl = signed.data?.signedUrl ?? null;
  }
  return reply({ ...drawSnapshot(data, Date.now(), videoUrl, data.pool), pool: data.pool, pending: data.pending });
}

export async function GET(request: NextRequest) {
  const auth = await authorize(request);
  if (auth instanceof NextResponse) return auth;
  const id = request.nextUrl.searchParams.get("session");
  if (!id || !uuid.test(id)) return reply({ error: "Choose a private rehearsal." }, 400);
  return readRehearsal(auth, id, request.nextUrl.searchParams.get("audio") === "1");
}

export async function POST(request: NextRequest) {
  const auth = await authorize(request);
  if (auth instanceof NextResponse) return auth;
  const { db, ownerId } = auth;
  const body = await request.json().catch(() => null);
  if (body?.action === "draw") {
    const { id, expectedCount } = body;
    if (typeof id !== "string" || !uuid.test(id) || !Number.isInteger(expectedCount) || expectedCount < 0) {
      return reply({ error: "Refresh the rehearsal before drawing again." }, 400);
    }
    const { error } = await db.rpc("reveal_lee_ford_private_entrant", {
      p_session_id: id, p_owner_id: ownerId, p_expected_count: expectedCount,
    });
    if (error) return reply({ error: "The entrant could not be revealed. Check the rehearsal is still open." }, 409);
    return readRehearsal(auth, id);
  }
  if (body?.action === "upload" || body?.action === "publish") {
    const { id } = body;
    if (typeof id !== "string" || !uuid.test(id)) return reply({ error: "Choose a private rehearsal." }, 400);
    const { data, error } = await rehearsalQuery(auth, id);
    if (error) return reply({ error: "The rehearsal could not be loaded." }, 503);
    if (!data) return reply({ error: "This rehearsal has expired or belongs to another account." }, 404);
    if (drawSnapshot(data, Date.now(), null, data.pool).players.length !== data.pool.length) {
      return reply({ error: "Finish the rehearsal before saving the replay." }, 409);
    }
    if (data.replay_path) return readRehearsal(auth, id);

    const storage = db.storage.from(privatePracticeMediaBucket);
    const folder = `replays/${id}/`;
    if (body.action === "upload") {
      if (body.extension !== "mp4" && body.extension !== "webm") return reply({ error: "Choose a supported video format." }, 400);
      const path = `${folder}${randomUUID()}.${body.extension}`;
      const signed = await storage.createSignedUploadUrl(path);
      if (signed.error) return reply({ error: "The private replay upload could not be started." }, 503);
      return reply({ path, token: signed.data.token });
    }

    const path = body.path;
    if (typeof path !== "string" || !path.startsWith(folder)) return reply({ error: "Invalid private replay path." }, 400);
    const [file, extension, extra] = path.slice(folder.length).split(".");
    if (!uuid.test(file) || (extension !== "mp4" && extension !== "webm") || extra !== undefined) {
      return reply({ error: "Invalid private replay path." }, 400);
    }
    const uploaded = await storage.info(path);
    if (uploaded.error || !uploaded.data?.size || uploaded.data.contentType !== `video/${extension}`) {
      return reply({ error: "The private video upload is incomplete." }, 409);
    }
    const saved = await db.from("lee_ford_private_rehearsals").update({ replay_path: path })
      .eq("id", id).eq("owner_user_id", ownerId).gt("expires_at", new Date().toISOString()).is("replay_path", null);
    if (saved.error) return reply({ error: "The private replay could not be saved." }, 503);
    return readRehearsal(auth, id);
  }
  if (body?.action !== "new") return reply({ error: "Choose a rehearsal action." }, 400);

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
  const { data, error } = await db.from("lee_ford_private_rehearsals").insert({ owner_user_id: ownerId, pool, pending })
    .select(selection).single();
  if (error || !data) return reply({ error: "The private rehearsal could not be created." }, 503);
  return reply({ ...drawSnapshot(data, Date.now(), null, pool), pool, pending });
}
