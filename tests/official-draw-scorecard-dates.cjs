const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: (name) => dependencies[name] });
  return exports;
}

const draw = load("src/lib/knockout-draw.ts");
const schedule = load("src/lib/official-draw-schedule.ts", { "./knockout-draw": draw });
const server = load("src/lib/official-draw-schedule-server.ts", {
  "@/lib/knockout-draw": draw,
  "@/lib/official-draw-schedule": schedule,
});

function clientWithPublishedRoster(count) {
  const query = {
    select: () => query,
    eq: () => query,
    not: () => query,
    maybeSingle: async () => ({ data: { roster: Array.from({ length: count }, () => ({ ids: [] })) }, error: null }),
  };
  return { from: (table) => {
    assert.equal(table, "official_draw_broadcasts");
    return query;
  } };
}

test("scorecard dates match the published draw for every 2026/27 competition", async () => {
  const cups = [
    ["Albery Cup (Billiards 3-Man Team)", 2, "April–May 2027"],
    ["Cross Cup (Doubles Scratch)", 10, "Sunday, 7 February 2027"],
    ["Fred Osbourne (Over 60s)", 8, "Sunday, 7 March 2027"],
    ["Gary Webb (Singles Scratch)", 27, "Sunday, 10 January 2027"],
    ["Hamilton Cup (Singles Billiards)", 8, "Sunday, 7 March 2027"],
    ["Handicap Doubles", 10, "Sunday, 7 February 2027"],
    ["Henry Fidge (Under 25s Scratch Singles)", 3, "Sunday, 4 April 2027"],
    ["Hodge Cup (Triples)", 8, "Thursday 4 February 2027"],
    ["Jack Harvey (Over 50s)", 18, "Sunday, 10 January 2027"],
    ["Lee Ford (Singles Handicap)", 29, "Sunday, 10 January 2027"],
    ["Mick White Memorial Cup", 3, "Sunday, 4 April 2027"],
  ];
  for (const [cup, entries, firstRoundDate] of cups) {
    const actual = await server.publishedCompetitionRoundSchedule(
      clientWithPublishedRoster(entries), "competition-id", `${cup} - 2026/2027`,
    );
    assert.equal(actual.length, draw.knockoutSize(entries).rounds, cup);
    assert.ok(actual[0].label.includes(firstRoundDate), `${cup}: ${actual[0].label}`);
    if (draw.knockoutSize(entries).rounds === 5) {
      assert.ok(actual[1].label.includes("Sunday, 7 February 2027"), cup);
      assert.ok(actual[2].label.includes("Sunday, 7 March 2027"), cup);
      assert.ok(actual[3].label.includes("Sunday, 4 April 2027"), cup);
    }
    assert.ok(actual.at(-1).label.includes("Date and venue to be announced"), cup);
  }
});

test("a saved round deadline remains authoritative in both scorecard routes", () => {
  for (const path of [
    "src/app/api/public/competition-scorecard-options/route.ts",
    "src/app/api/public/competition-scorecard/route.ts",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /publishedCompetitionRoundSchedule/);
    assert.match(source, /deadline\.data\?\.deadline_at|deadlineByRound\.has/);
    assert.doesNotMatch(source, /lastRound/);
  }
});
