import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function loadModule(path, dependencies = {}) {
  const loaded = { exports: {} };
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  new Function("require", "module", "exports", outputText)((name) => dependencies[name], loaded, loaded.exports);
  return loaded.exports;
}

const knockout = loadModule("src/lib/knockout-draw.ts");
const {
  practiceReelBrakingOffset, practiceReelLanding, practiceReelOffset, practiceReelTipReturn, rehearsalPauseAfterReveal,
} = loadModule("src/lib/lee-ford-stage.ts", { "./knockout-draw": knockout });

const speed = practiceReelOffset(1);
for (const count of [2, 8, 23, 29, 32]) {
  const pool = Array.from({ length: count }, (_, index) => `Entrant ${index + 1}`);
  for (const drawn of [0, Math.floor(count / 2), count - 2]) {
    const players = pool.slice(0, drawn);
    const remaining = pool.slice(drawn);
    for (const [index, winner] of remaining.entries()) {
      for (const from of [23.01, 28.47, 39.999]) {
        const landing = practiceReelLanding(players, from, winner, pool);
        const offset = (progress) => practiceReelBrakingOffset(from, landing, progress);
        assert.equal(landing.target % remaining.length, index);
        assert.ok(Math.abs(offset(0) - from) < 1e-9);
        assert.equal(offset(1), landing.brakingTarget);
        const initialSpeed = (offset(0.00001) - offset(0)) / (landing.duration * 0.00001);
        assert.ok(Math.abs(initialSpeed - speed) < 1e-7, "braking must begin at the rolling speed");
        let previousStep = speed * landing.duration / 100;
        for (let step = 1; step <= 100; step++) {
          const movement = offset(step / 100) - offset((step - 1) / 100);
          assert.ok(movement >= 0 && movement <= previousStep + 1e-9, "the reel must keep slowing down");
          previousStep = movement;
        }
        if (landing.brakingTarget > landing.target) {
          assert.equal(practiceReelTipReturn(landing.target, 0), landing.brakingTarget);
          assert.equal(practiceReelTipReturn(landing.target, 1), landing.target);
        }
      }
    }
  }
}

console.log("PASS: the reel starts braking at rolling speed and decelerates to each selected entrant.");

// On a 29-entry draw, the three byes are followed by thirteen Home/Away pairs.
assert.deepEqual(
  Array.from({ length: 29 }, (_, index) => rehearsalPauseAfterReveal(29, index + 1)),
  [2_000, 2_000, 2_000, ...Array.from({ length: 13 }, () => [2_000, 4_000]).flat()],
);
assert.deepEqual([1, 2, 3, 4].map((count) => rehearsalPauseAfterReveal(4, count)), [2_000, 4_000, 2_000, 4_000]);
console.log("PASS: rehearsal holds for two seconds after byes and Home reveals and four after completed matches.");
