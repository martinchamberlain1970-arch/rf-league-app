const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");

function load(path, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: (name) => dependencies[name] });
  return exports;
}

const knockout = load("src/lib/knockout-draw.ts");
const practice = load("src/lib/lee-ford-practice.ts");
const { reelCenter, paintPracticeStage, practiceReelOffset, practiceReelLanding, practiceReelBrakingOffset, practiceReelTipReturn, reelTipsForward, stagePairings, drawRevealCaption } = load(
  "src/lib/lee-ford-stage.ts", { "./lee-ford-practice": practice, "./knockout-draw": knockout },
);

test("the reel brakes forward from its current speed and holds the same final frame", () => {
  const currentSpeed = practiceReelOffset(1);
  const epsilon = 0.001;
  for (const elapsed of [6_250, 10_750, 15_250]) {
    const offset = practiceReelOffset(elapsed);
    for (let drawn = 0; drawn < practice.practicePlayers.length; drawn++) {
      const previous = practice.practicePlayers.slice(0, drawn);
      for (const winner of practice.practicePlayers.slice(drawn)) {
        const { target, duration } = practiceReelLanding(previous, offset, winner);
        const at = (milliseconds) => practiceReelBrakingOffset(offset, target, milliseconds / duration);
        assert.equal(at(0), offset);
        assert.equal(at(duration), target);
        assert.ok(Math.abs((at(epsilon) - offset) / epsilon - currentSpeed) < 0.00001);
        assert.ok((target - at(duration - epsilon)) / epsilon < 0.00001);
        const offsets = [0, 0.25, 0.5, 0.75, 1].map((fraction) => at(duration * fraction));
        assert.ok(offsets.every((position, index) => index === 0 || position > offsets[index - 1]));

        const names = [];
        const canvas = new Proxy({
          createRadialGradient() { return { addColorStop() {} }; },
          createLinearGradient() { return { addColorStop() {} }; },
          fillText(name, x, y) { if (practice.practicePlayers.includes(name) && y >= 154 && y <= 434) names.push({ name, y }); },
        }, { get: (object, key) => object[key] ?? (() => {}) });
        paintPracticeStage(canvas, previous, target, false);
        const finalRollingFrame = names.splice(0);
        paintPracticeStage(canvas, [...previous, winner], target, false, previous, practice.practicePlayers, undefined, true);
        assert.deepEqual(names, finalRollingFrame);
        assert.equal(names.find(({ y }) => y === reelCenter)?.name, winner);
      }
    }
  }
});

test("the forward feint returns once without crossing back past the winner", () => {
  const target = 35;
  assert.equal(practiceReelTipReturn(target, 0), target + 0.46);
  assert.equal(practiceReelTipReturn(target, 1), target);
  const samples = Array.from({ length: 101 }, (_, index) => practiceReelTipReturn(target, index / 100));
  assert.ok(samples.every((offset, index) => offset >= target && offset < target + 0.5 && (!index || offset < samples[index - 1])));
  const pool = practice.practicePlayers;
  assert.ok(reelTipsForward(pool, pool[0], 0));
  assert.ok(!reelTipsForward(pool, pool[1], 0));
  assert.ok(!reelTipsForward(pool, pool.at(-1), pool.length - 1));
});

test("the public snapshot withholds the pending name and shows the last entry immediately", () => {
  const pool = ["A", "B", "C"];
  const reveals = [
    { seat: 2, startedAt: new Date(0).toISOString(), revealAt: new Date(6000).toISOString() },
    { seat: 1, startedAt: new Date(7500).toISOString(), revealAt: new Date(12500).toISOString() },
    { seat: 0, startedAt: new Date(15000).toISOString(), revealAt: new Date(15000).toISOString() },
  ];
  const inProgress = practice.drawSnapshot({ id: "example", reveals: reveals.slice(0, 2) }, 10000, null, pool);
  assert.deepEqual(Array.from(inProgress.players), ["C"]);
  assert.equal(inProgress.revealAt, 12500);
  const completed = practice.drawSnapshot({ id: "example", reveals }, 15000, null, pool);
  assert.deepEqual(Array.from(completed.players), ["C", "B", "A"]);
  assert.equal(completed.revealAt, null);
});

test("the live stage mirrors the knockout slot order and marks byes as soon as revealed", () => {
  const ordered = ["A", "B", "C", "D", "E", "F"];
  assert.deepEqual(
    JSON.parse(JSON.stringify(stagePairings(ordered, ordered.length).map(({ home, away }) => ({ home, away })))),
    JSON.parse(JSON.stringify(knockout.knockoutOpeningRound(ordered))),
  );
  const partial = stagePairings(ordered.slice(0, 1), ordered.length);
  assert.equal(partial[0].home, "A");
  assert.equal(partial[0].away, null);
  assert.equal(partial[1].home, undefined);
});

test("the ladder follows the published match numbering and advances opening byes", () => {
  const ladder = knockout.knockoutLadder(["A", "B", "C", "D", "E", "F"]);
  const actual = JSON.parse(JSON.stringify(ladder));
  assert.deepEqual(actual, [
    [
      { number: 1, home: "A", away: null },
      { number: 2, home: "C", away: "D" },
      { number: 3, home: "B", away: null },
      { number: 4, home: "E", away: "F" },
    ],
    [
      { number: 5, home: "A", away: "Winner of match 2" },
      { number: 6, home: "B", away: "Winner of match 4" },
    ],
    [{ number: 7, home: "Winner of match 5", away: "Winner of match 6" }],
  ]);
});

test("large and archived practice draws keep separate entrant pools and byes", () => {
  const old = practice.practiceSnapshot({ id: "old", reveals: [], replay_path: null }, 0, null);
  assert.equal(old.pool.length, 8);
  const reveals = practice.largePracticePlayers.map((_, seat) => ({ seat, revealAt: new Date(0).toISOString() }));
  const large = practice.practiceSnapshot({ id: "large", reveals, replay_path: null, entrant_count: 23 }, 0, null);
  assert.equal(large.pool.length, 23);
  assert.equal(large.players.at(-1), practice.largePracticePlayers.at(-1));
  assert.equal(knockout.knockoutSize(large.pool.length).byes, 9);
  assert.equal(knockout.knockoutOpeningRound(large.players).length, 16);
});

test("the draw calls out all byes, then the true bracket match number and side of each reveal", () => {
  const players = practice.largePracticePlayers;
  const pairs = stagePairings(players, players.length);
  const labels = players.map((_, index) => drawRevealCaption(pairs, index + 1));
  assert.equal(labels[0].phase, "Bye 1 of 9");
  assert.equal(labels[8].phase, "Bye 9 of 9");
  assert.equal(labels[8].slot, null);
  const played = pairs.map((pair, index) => ({ ...pair, number: index + 1 })).filter(({ away }) => away !== null);
  played.forEach(({ number }, index) => {
    const home = labels[9 + 2 * index];
    const away = labels[10 + 2 * index];
    assert.equal(home.phase, `Opening matches · ${index + 1} of 7`);
    assert.equal(away.phase, home.phase);
    assert.equal(home.slot, `Match ${number} · Home`);
    assert.equal(away.slot, `Match ${number} · Away`);
  });
  const noByes = stagePairings(practice.practicePlayers, 8);
  assert.equal(drawRevealCaption(noByes, 1).slot, "Match 1 · Home");
});

test("a first reveal takes precedence over a later-timestamped poll of the waiting draw", () => {
  const waiting = { id: "practice", players: [], revealAt: null, serverNow: 12 };
  const rolling = { ...waiting, revealAt: 5000, serverNow: 10 };
  const revealed = { ...waiting, players: ["A"], serverNow: 15 };
  assert.equal(practice.shouldAcceptDrawSnapshot(waiting, rolling), true);
  assert.equal(practice.shouldAcceptDrawSnapshot(rolling, { ...waiting, serverNow: 14 }), false);
  assert.equal(practice.shouldAcceptDrawSnapshot(rolling, revealed), true);
  assert.equal(practice.shouldAcceptDrawSnapshot(revealed, { ...rolling, serverNow: 16 }), false);
});

test("the completed reel replaces the last entrant with the end card after the reveal hold", () => {
  const labels = [];
  const canvas = new Proxy({
    createRadialGradient() { return { addColorStop() {} }; },
    createLinearGradient() { return { addColorStop() {} }; },
    fillText(label, x, y) { if (x === 480 && y === reelCenter) labels.push(label); },
  }, { get: (object, key) => object[key] ?? (() => {}) });
  const entrants = practice.largePracticePlayers;
  paintPracticeStage(canvas, entrants, null, false, undefined, entrants, undefined, true);
  paintPracticeStage(canvas, entrants, null, false, undefined, entrants);
  assert.deepEqual(labels, [entrants.at(-1), "DRAW COMPLETE"]);
});

test("official and rehearsal stages paint the same reveal labels", () => {
  for (const [count, expected] of [
    [8, ["BYE 8 OF 9", "THROUGH TO THE NEXT ROUND"]],
    [10, ["OPENING MATCHES · 1 OF 7", "MATCH 3 · HOME"]],
    [11, ["OPENING MATCHES · 1 OF 7", "MATCH 3 · AWAY"]],
  ]) {
    for (const title of [undefined, "Fictional official cup"]) {
      const labels = [];
      const canvas = new Proxy({
        createRadialGradient() { return { addColorStop() {} }; },
        createLinearGradient() { return { addColorStop() {} }; },
        fillText(label) { labels.push(label); },
      }, { get: (object, key) => object[key] ?? (() => {}) });
      const pool = practice.largePracticePlayers;
      paintPracticeStage(canvas, pool.slice(0, count), null, false, undefined, pool, title);
      assert.ok(expected.every(label => labels.includes(label)));
    }
  }
});

test("doubles and triples fill the reel as separate name lines during and after a reveal", () => {
  for (const members of [["Alex Mercer", "Jamie Vale"], ["Alex Mercer", "Jamie Vale", "Morgan Ellis"]]) {
    const label = members.join(" / ");
    const pool = [label, "Other side"];
    const lines = [];
    const canvas = new Proxy({
      createRadialGradient() { return { addColorStop() {} }; },
      createLinearGradient() { return { addColorStop() {} }; },
      fillText(name, x, y) { if (x === 480 && y > 202 && y < 324 && members.includes(name)) lines.push([name, y]); },
    }, { get: (object, key) => object[key] ?? (() => {}) });
    paintPracticeStage(canvas, [], 0, false, undefined, pool, "Fictional cup");
    const rolling = lines.splice(0);
    paintPracticeStage(canvas, [label], 0, false, [], pool, "Fictional cup");
    assert.deepEqual(lines, rolling);
    assert.deepEqual(lines.map(([name]) => name), members);
    assert.equal(new Set(lines.map(([, y]) => y)).size, members.length);
  }
});

test("the next official draw skips published and blocked cups and wraps to the start", () => {
  const { nextOfficialDraw } = load("src/lib/official-draw-queue.ts");
  const ready = { id: "first", state: "ready" };
  const blocked = { id: "second", state: "blocked" };
  const published = { id: "third", state: "published" };
  const resume = { id: "last", state: "in_progress" };
  assert.equal(nextOfficialDraw([ready, blocked, published, resume], published.id), resume);
  assert.equal(nextOfficialDraw([ready, blocked, published, resume], resume.id), ready);
  assert.equal(nextOfficialDraw([ready, blocked, published], ready.id), undefined);
  assert.equal(nextOfficialDraw([ready, blocked, published], "unknown"), ready);
});
