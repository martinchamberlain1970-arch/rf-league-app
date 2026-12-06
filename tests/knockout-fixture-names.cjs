const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const moduleExports = {};
vm.runInNewContext(ts.transpileModule(readFileSync('src/lib/knockout-fixtures.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: moduleExports });

test('published competition fixtures use the full recorded player name', () => {
  assert.equal(moduleExports.competitionPlayerName({ full_name: 'Matt Herbert', display_name: 'Matt' }), 'Matt Herbert');
  assert.equal(moduleExports.competitionPlayerName({ full_name: ' Raj Puri ', display_name: 'Raj' }), 'Raj Puri');
});

test('a display name is used only when a full name is unavailable', () => {
  assert.equal(moduleExports.competitionPlayerName({ full_name: '', display_name: 'Known Player' }), 'Known Player');
  assert.equal(moduleExports.competitionPlayerName({ full_name: null, display_name: null }), undefined);
});
