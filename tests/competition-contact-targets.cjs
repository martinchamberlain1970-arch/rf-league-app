const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const ts = require('typescript');
const vm = require('node:vm');

function load(path, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: (name) => dependencies[name] ?? require(name) });
  return exports;
}
const scorecard = load('src/lib/competition-scorecard-links.ts');
const contacts = load('src/lib/competition-contact-targets.ts', {
  '@/lib/competition-scorecard-links': scorecard,
});

const match = {
  player1_id: 'home', player2_id: 'away',
  team1_player1_id: null, team1_player2_id: null,
  team2_player1_id: null, team2_player2_id: null,
};

test('only drawn opponents, or an officer, receive player contact targets', () => {
  assert.deepEqual(Array.from(contacts.opponentPlayerIds(match, 'home', false)), ['away']);
  assert.deepEqual(Array.from(contacts.opponentPlayerIds(match, 'away', false)), ['home']);
  assert.equal(contacts.opponentPlayerIds(match, 'stranger', false), null);
  assert.deepEqual(Array.from(contacts.opponentPlayerIds(match, null, true)), ['home', 'away']);
});

test('doubles partners receive the opposing pair, not their own side', () => {
  const doubles = {
    ...match, player1_id: null, player2_id: null,
    team1_player1_id: 'home1', team1_player2_id: 'home2',
    team2_player1_id: 'away1', team2_player2_id: 'away2',
  };
  assert.deepEqual(Array.from(contacts.opponentPlayerIds(doubles, 'home2', false)), ['away1', 'away2']);
  assert.equal(contacts.opponentPlayerIds({ ...match, player2_id: null }, 'home', false), null);
  assert.deepEqual(Array.from(contacts.opponentPlayerIdsBySide(
    ['home1', 'home2', 'home3'], ['away1', 'away2', 'away3'], 'home3', false,
  )), ['away1', 'away2', 'away3']);
});

test('only the drawn team captain side, or an officer, receives team targets', () => {
  assert.deepEqual(Array.from(contacts.opponentTeamIds('home', 'away', ['home'], false)), ['away']);
  assert.deepEqual(Array.from(contacts.opponentTeamIds('home', 'away', ['away'], false)), ['home']);
  assert.equal(contacts.opponentTeamIds('home', 'away', [], false), null);
  assert.deepEqual(Array.from(contacts.opponentTeamIds('home', 'away', [], true)), ['home', 'away']);
  assert.equal(contacts.opponentTeamIds('home', null, ['home'], false), null);
});
