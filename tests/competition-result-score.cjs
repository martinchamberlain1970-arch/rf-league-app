const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function load(path) {
  const exports = {};
  const source = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { exports });
  return exports;
}

const { confirmedFrameScore } = load("src/lib/competition-result-score.ts");
const { scoreHodgeCup } = load("src/lib/hodge-score.ts");

test("approved Lewis Ferrari vs Raj Puri frames display the home-away 2–1 result", () => {
  const frames = ["lewis", "raj", "lewis"].map((winner_player_id) => ({ winner_player_id, is_walkover_award: false }));
  assert.equal(confirmedFrameScore(frames, ["lewis"], ["raj"]), "2–1");
});

test("byes, walkovers and results without recorded frames do not invent a score", () => {
  assert.equal(confirmedFrameScore([], ["home"], ["away"]), null);
  assert.equal(confirmedFrameScore([{ winner_player_id: "home", is_walkover_award: true }], ["home"], ["away"]), null);
});

test("Hodge stops once a team reaches five points", () => {
  const clinch = Array.from({ length: 4 }, () => ({ home: 70, away: 30 }));
  assert.equal(scoreHodgeCup(clinch).winnerSide, "home");
  assert.match(scoreHodgeCup([...clinch, { home: 30, away: 70 }]).error, /after a team reached five points/);
});
