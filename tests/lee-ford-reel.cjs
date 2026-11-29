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
const { paintPracticeStage, practiceReelOffset, practiceReelLanding, practiceReelBrakingOffset, practiceReelRockOffset } = load(
  "src/lib/lee-ford-stage.ts", { "./lee-ford-practice": practice },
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
          fillText(name, x, y) { if (y >= 154 && y <= 434) names.push({ name, y }); },
        }, { get: (object, key) => object[key] ?? (() => {}) });
        paintPracticeStage(canvas, previous, target, false);
        const finalRollingFrame = names.splice(0);
        paintPracticeStage(canvas, [...previous, winner], target, false, previous);
        assert.deepEqual(names, finalRollingFrame);
        assert.equal(names.find(({ y }) => y === 294)?.name, winner);
      }
    }
  }
});

test("the brief rocking motion settles on the same name without reaching a neighbouring name", () => {
  const target = 35;
  assert.equal(practiceReelRockOffset(target, 0), target);
  assert.equal(practiceReelRockOffset(target, 1), target);
  const samples = Array.from({ length: 99 }, (_, index) => practiceReelRockOffset(target, (index + 1) / 100));
  assert.ok(Math.max(...samples) > target + 0.12);
  assert.ok(Math.min(...samples) < target - 0.12);
  assert.ok(samples.every((offset) => Math.abs(offset - target) < 0.5));
});
