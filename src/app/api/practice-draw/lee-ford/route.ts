import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { largePracticePlayers, practiceReplayBucket, practiceSnapshot } from "@/lib/lee-ford-practice";
import { requireSuperUser } from "@/lib/server-role";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
const failure = (error: string, status = 400) => reply({ error }, status);
const service = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
};
const selection = "id,reveals,replay_path,entrant_count";
type Service = NonNullable<ReturnType<typeof service>>;

function snapshot(client: Service, row: Parameters<typeof practiceSnapshot>[0]) {
  const videoUrl = row.replay_path
    ? client.storage.from(practiceReplayBucket).getPublicUrl(row.replay_path).data.publicUrl
    : null;
  return practiceSnapshot(row, Date.now(), videoUrl);
}

export async function GET(request: NextRequest) {
  const client = service();
  if (!client) return failure("The practice broadcast is unavailable.", 503);
  const id = request.nextUrl.searchParams.get("session");
  if (id !== null && !uuid.test(id)) return failure("This practice broadcast could not be found.", 404);
  const query = client.from("lee_ford_practice_draws").select(selection);
  const { data, error } = id
    ? await query.eq("id", id).maybeSingle()
    : await query.order("created_at", { ascending: false }).order("id").limit(1).maybeSingle();
  if (error) return failure("The practice broadcast could not be loaded.", 503);
  if (!data) return failure("This practice broadcast could not be found.", 404);
  return reply(snapshot(client, data));
}

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return failure("Sign in to host the draw.", 401);
  const client = service();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!client || !url || !anon) return failure("The practice broadcast is unavailable.", 503);
  const { data: { user } } = await createClient(url, anon).auth.getUser(token);
  if (!user) return failure("Sign in to host the draw.", 401);
  try { await requireSuperUser(client, user); }
  catch { return failure("System owner access is required to host the draw.", 403); }

  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (typeof id !== "string" || !uuid.test(id)) return failure("Select a practice broadcast.");
  if (body.action === "draw") {
    if (!Number.isInteger(body.expectedCount) || body.expectedCount < 0 || body.expectedCount >= largePracticePlayers.length) return failure("Refresh the draw before continuing.");
    const { error } = await client.rpc("reveal_lee_ford_practice_player", { p_session_id: id, p_expected_count: body.expectedCount });
    if (error) return failure("The player could not be drawn. Try again.", 409);
    const result = await client.from("lee_ford_practice_draws").select(selection).eq("id", id).single();
    if (result.error) return failure("Refresh the draw to check the last reveal.", 503);
    return reply(snapshot(client, result.data));
  }

  const { data, error } = await client.from("lee_ford_practice_draws").select(selection).eq("id", id).maybeSingle();
  if (error || !data) return failure("This practice broadcast could not be found.", 404);
  if (body.action === "new") {
    if (!data.reveals.length && data.entrant_count === largePracticePlayers.length) return reply(snapshot(client, data));
    const next = await client.from("lee_ford_practice_draws")
      .upsert({ previous_id: id, entrant_count: largePracticePlayers.length }, { onConflict: "previous_id", ignoreDuplicates: true }).select(selection).maybeSingle();
    if (!next.error && !next.data) {
      const existing = await client.from("lee_ford_practice_draws").select(selection).eq("previous_id", id).maybeSingle();
      return existing.data ? reply(snapshot(client, existing.data)) : failure("The new rehearsal could not be opened.", 503);
    }
    if (next.error || !next.data) return failure("The new rehearsal could not be opened.", 503);
    return reply(snapshot(client, next.data));
  }

  if (snapshot(client, data).players.length !== data.entrant_count) return failure("Finish the draw before saving the replay.", 409);

  if (data.replay_path) return failure("This replay has already been published.", 409);
  const storage = client.storage.from(practiceReplayBucket);

  if (body.action === "upload") {
    if (body.extension !== "mp4" && body.extension !== "webm") return failure("Choose a supported replay video format.");
    const path = `${id}/${randomUUID()}.${body.extension}`;
    const signed = await storage.createSignedUploadUrl(path);
    if (signed.error) return failure("The video upload could not be started.", 503);
    return reply({ path, token: signed.data.token });
  }

  if (body.action === "publish") {
    const path = body.path;
    if (typeof path !== "string" || !path.startsWith(id + "/")) return failure("Invalid replay path.");
    const file = path.slice(id.length + 1);
    const extension = file.split(".").at(-1);
    if (!uuid.test(file.slice(0, file.lastIndexOf("."))) || (extension !== "mp4" && extension !== "webm")) return failure("Invalid replay path.");
    const uploaded = await storage.info(path);
    if (uploaded.error || !uploaded.data || uploaded.data.contentType !== `video/${extension}` || !uploaded.data.size) {
      return failure("The video upload is incomplete. Try saving the replay again.", 409);
    }
    const saved = await client.from("lee_ford_practice_draws").update({ replay_path: path }).eq("id", id).is("replay_path", null).select(selection).maybeSingle();
    if (saved.error || !saved.data) return failure("The replay could not be published.", 409);
    return reply(snapshot(client, saved.data));
  }

  return failure("Choose a practice broadcast action.");
}
