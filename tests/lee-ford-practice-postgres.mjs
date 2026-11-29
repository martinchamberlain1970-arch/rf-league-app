import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`);
  await db.exec(readFileSync("supabase/migrations/20261205_lee_ford_practice_broadcast.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20261206_lee_ford_eight_second_roll.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20261207_lee_ford_variable_roll.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20261208_lee_ford_shorter_roll.sql", "utf8"));
  const row = async () => (await db.query("select id,reveals from lee_ford_practice_draws")).rows[0];
  const { id } = await row();
  const draw = (expected) => db.query("select reveal_lee_ford_practice_player($1,$2)", [id, expected]);
  assert.deepEqual((await row()).reveals, []);
  await db.exec("set role authenticated");
  await assert.rejects(draw(0), /permission denied/);
  await assert.rejects(row(), /permission denied/);
  await db.exec("reset role");
  await draw(0);
  await draw(0);
  await draw(1);
  const firstRoll = (await row()).reveals;
  assert.equal(firstRoll.length, 1);
  const initialDuration = Date.parse(firstRoll[0].revealAt) - Date.parse(firstRoll[0].startedAt);
  assert.ok(initialDuration >= 4_000 && initialDuration <= 6_500);
  for (let i = 1; i < 8; i++) {
    await db.query("update lee_ford_practice_draws set reveals=jsonb_set(reveals,array[$2::text,'revealAt'],to_jsonb(clock_timestamp()-interval '1 second')) where id=$1", [id, i - 1]);
    await draw(i);
    const { revealAt, startedAt } = (await row()).reveals.at(-1);
    const duration = Date.parse(revealAt) - Date.parse(startedAt);
    if (i === 7) assert.equal(duration, 0, "The remaining name is revealed immediately");
    else assert.ok(duration >= 4_000 && duration <= 6_500);
  }
  await draw(8);
  const final = (await row()).reveals;
  assert.equal(final.length, 8);
  assert.equal(new Set(final.map(({ seat }) => seat)).size, 8);
  console.log("Passed: untouched rehearsal, private draw data, stale-click and animation protection, all eight unique reveals.");
} finally {
  await db.close();
}
