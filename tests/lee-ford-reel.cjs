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

const practice = load("src/lib/lee-ford-practice.ts");
const { paintPracticeStage, practiceReelOffset, practiceReelLanding } = load(
  "src/lib/lee-ford-stage.ts", { "./lee-ford-practice": practice },
);

test("the reel keeps moving until it can land on the drawn name", () => {
  for (const duration of [6_000, 10_500, 15_000]) {
    const offset = practiceReelOffset(duration + 250, duration);
    assert.ok(offset > practiceReelOffset(duration, duration));
    for (let drawn = 0; drawn < practice.practicePlayers.length; drawn++) {
      const previous = practice.practicePlayers.slice(0, drawn);
      for (const winner of practice.practicePlayers.slice(drawn)) {
        const namesAtCentre = [];
        const canvas = new Proxy({
          createRadialGradient() { return { addColorStop() {} }; },
          fillText(name, x, y) { if (y === 294) namesAtCentre.push(name); },
        }, { get: (target, key) => target[key] ?? (() => {}) });
        const landing = practiceReelLanding(previous, offset, winner);
        assert.ok(landing >= offset);
        paintPracticeStage(canvas, previous, landing, false);
        paintPracticeStage(canvas, [...previous, winner], null, false);
        assert.deepEqual(namesAtCentre, [winner, winner]);
      }
    }
  }
});
