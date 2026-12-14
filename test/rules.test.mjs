import test from 'node:test';
import assert from 'node:assert/strict';
import { reduce, isCorrectSlot, poolOf, WIN_CARDS, START_TOKENS } from '../js/rules.js';

const mk = (id, year) => ({ id, title: 'T' + id, artist: 'A' + id, year });
const songs = (years) => years.map((y, i) => mk('s' + i, y));

/** Zustand mit festgelegtem Start: Team 0 hat Karte s0, Team 1 hat Karte s1, aktueller Song s2. rands=0 -> der Reihe nach. */
function game(years, names = ['A', 'B']) {
  return reduce(null, { type: 'START', songs: songs(years), teamNames: names, rands: [0, 0, 0] });
}

test('Start: je Team 1 offene Karte und 2 Token, erster Song läuft', () => {
  const s = game([1970, 1980, 1990, 2000]);
  assert.equal(s.teams.length, 2);
  for (const t of s.teams) {
    assert.equal(t.tokens, START_TOKENS);
    assert.equal(t.timeline.length, 1);
  }
  assert.equal(s.phase, 'listen');
  assert.ok(s.current);
  assert.deepEqual(s.played, ['s0', 's1', 's2']);
  assert.doesNotThrow(() => JSON.stringify(s));
});

test('isCorrectSlot: offene Ränder und Gleichstand zählen in beide Richtungen', () => {
  const y = [1980, 1990];
  assert.equal(isCorrectSlot(y, 0, 1970), true);
  assert.equal(isCorrectSlot(y, 0, 1985), false);
  assert.equal(isCorrectSlot(y, 1, 1985), true);
  assert.equal(isCorrectSlot(y, 2, 2000), true);
  assert.equal(isCorrectSlot(y, 2, 1985), false);
  // gleiches Jahr: davor und danach
  assert.equal(isCorrectSlot([1980], 0, 1980), true);
  assert.equal(isCorrectSlot([1980], 1, 1980), true);
  assert.equal(isCorrectSlot([], 0, 1980), true);
});

test('Platzieren, richtig aufdecken: Karte landet an der Stelle', () => {
  // Team 0 hat 1980 (s0). Aktueller Song s2 = 1990 -> hinter die Karte (Slot 1) ist richtig.
  let s = game([1980, 1960, 1990, 2000]);
  s = reduce(s, { type: 'PLACE', slot: 1 });
  s = reduce(s, { type: 'REVEAL' });
  assert.equal(s.result.activeCorrect, true);
  assert.deepEqual(s.teams[0].timeline, ['s0', 's2']);
  assert.equal(s.phase, 'revealed');
});

test('Gleiches Jahr: davor und danach sind beide richtig', () => {
  for (const slot of [0, 1]) {
    let s = game([1980, 1960, 1980, 2000]);
    s = reduce(s, { type: 'PLACE', slot });
    s = reduce(s, { type: 'REVEAL' });
    assert.equal(s.result.activeCorrect, true, 'slot ' + slot);
    assert.equal(s.teams[0].timeline.length, 2);
  }
});

// Vier Kombinationen: aktiv richtig/falsch x Gegner richtig/falsch. Team 0: Karte 1980. Song 1990 (richtig = Slot 1).
const combo = (activeSlot, challengerSlot) => {
  let s = game([1980, 1960, 1990, 2000]);
  s = reduce(s, { type: 'PLACE', slot: activeSlot });
  s = reduce(s, { type: 'CHALLENGE', team: 1, slot: challengerSlot });
  return reduce(s, { type: 'REVEAL' });
};

test('Einspruch: aktiv richtig, Gegner falsch -> aktives Team bekommt Karte, Token weg', () => {
  const s = combo(1, 0);
  assert.equal(s.result.awardedTo, 0);
  assert.equal(s.teams[0].timeline.length, 2);
  assert.equal(s.teams[1].timeline.length, 1);
  assert.equal(s.teams[1].tokens, START_TOKENS - 1);
});

test('Einspruch: aktiv falsch, Gegner richtig -> Gegner bekommt Karte, sortiert in eigenen Zeitstrahl', () => {
  const s = combo(0, 1);
  assert.equal(s.result.awardedTo, 1);
  assert.deepEqual(s.teams[1].timeline, ['s1', 's2']); // 1960, 1990
  assert.equal(s.teams[0].timeline.length, 1);
  assert.equal(s.teams[1].tokens, START_TOKENS - 1);
});

test('Einspruch: beide richtig (Gleichstand) -> aktives Team behält die Karte', () => {
  let s = game([1980, 1960, 1980, 2000]);
  s = reduce(s, { type: 'PLACE', slot: 0 });
  s = reduce(s, { type: 'CHALLENGE', team: 1, slot: 1 });
  s = reduce(s, { type: 'REVEAL' });
  assert.equal(s.result.awardedTo, 0);
  assert.equal(s.teams[1].timeline.length, 1);
  assert.equal(s.teams[1].tokens, START_TOKENS - 1);
});

test('Einspruch: beide falsch -> Karte verfällt, Token trotzdem verbraucht', () => {
  // Team 0 hat 1980; Song 2000 -> richtig ist nur Slot 1. Beide setzen Slot 0 bzw. ... brauchen zwei falsche Slots: nur 0 ist falsch.
  // Daher Zeitstrahl mit 2 Karten: Team 0 hat 1960 und 1980.
  let s = game([1960, 1970, 2000, 1990]);
  s.teams[0].timeline = ['s0', 's1']; // Test-Setup: 1960, 1970
  s = reduce(s, { type: 'PLACE', slot: 0 }); // falsch
  s = reduce(s, { type: 'CHALLENGE', team: 1, slot: 1 }); // falsch (2000 gehört auf Slot 2)
  s = reduce(s, { type: 'REVEAL' });
  assert.equal(s.result.awardedTo, null);
  assert.equal(s.teams[0].timeline.length, 2);
  assert.equal(s.teams[1].timeline.length, 1);
  assert.equal(s.teams[1].tokens, START_TOKENS - 1);
});

test('Einspruch ungültig: gleiche Position, kein Token, eigenes Team, falsche Phase', () => {
  let s = game([1980, 1960, 1990, 2000]);
  assert.equal(reduce(s, { type: 'CHALLENGE', team: 1, slot: 0 }), s); // Phase listen
  s = reduce(s, { type: 'PLACE', slot: 1 });
  assert.equal(reduce(s, { type: 'CHALLENGE', team: 1, slot: 1 }), s); // gleiche Position
  assert.equal(reduce(s, { type: 'CHALLENGE', team: 0, slot: 0 }), s); // eigenes Team
  const broke = JSON.parse(JSON.stringify(s));
  broke.teams[1].tokens = 0;
  assert.equal(reduce(broke, { type: 'CHALLENGE', team: 1, slot: 0 }), broke); // kein Token
  const ok = reduce(s, { type: 'CHALLENGE', team: 1, slot: 0 });
  assert.equal(reduce(ok, { type: 'CHALLENGE', team: 1, slot: 0 }), ok); // nur ein Einspruch
});

test('Überspringen: kostet 1 Token, neuer Song, selbes Team; ohne Token nicht möglich', () => {
  let s = game([1980, 1960, 1990, 2000, 2010]);
  const before = s.current;
  s = reduce(s, { type: 'SKIP', r: 0 });
  assert.notEqual(s.current, before);
  assert.equal(s.teams[0].tokens, START_TOKENS - 1);
  assert.equal(s.active, 0);
  assert.equal(s.phase, 'listen');
  s = reduce(s, { type: 'SKIP', r: 0 });
  assert.equal(s.teams[0].tokens, 0);
  assert.equal(reduce(s, { type: 'SKIP', r: 0 }), s);
});

test('Titel und Interpret: +1 Token nur einmal, nur nach dem Aufdecken', () => {
  let s = game([1980, 1960, 1990, 2000]);
  assert.equal(reduce(s, { type: 'CONFIRM_NAMING' }), s);
  s = reduce(reduce(s, { type: 'PLACE', slot: 1 }), { type: 'REVEAL' });
  s = reduce(s, { type: 'CONFIRM_NAMING' });
  assert.equal(s.teams[0].tokens, START_TOKENS + 1);
  assert.equal(reduce(s, { type: 'CONFIRM_NAMING' }), s);
});

test('Sieg bei 10 Karten, danach kein NEXT mehr', () => {
  let s = game([1980, 1960, 1990, 2000]);
  s.teams[0].timeline = Array.from({ length: WIN_CARDS - 1 }, (_, i) => 'x' + i);
  for (const id of s.teams[0].timeline) s.songs[id] = mk(id, 1900 + Number(id.slice(1)));
  s = reduce(s, { type: 'PLACE', slot: WIN_CARDS - 1 });
  s = reduce(s, { type: 'REVEAL' });
  assert.equal(s.teams[0].timeline.length, WIN_CARDS);
  assert.equal(s.winner, 0);
  assert.equal(reduce(s, { type: 'NEXT', r: 0 }), s);
});

test('Sieg auch für den Gegner, der per Einspruch die 10. Karte bekommt', () => {
  let s = game([1980, 1960, 1990, 2000]);
  s.teams[1].timeline = Array.from({ length: WIN_CARDS - 1 }, (_, i) => 'y' + i);
  for (const id of s.teams[1].timeline) s.songs[id] = mk(id, 1900 + Number(id.slice(1)));
  s = reduce(s, { type: 'PLACE', slot: 0 }); // falsch
  s = reduce(s, { type: 'CHALLENGE', team: 1, slot: 1 }); // richtig
  s = reduce(s, { type: 'REVEAL' });
  assert.equal(s.winner, 1);
});

test('Zufall ohne Wiederholung; Pool leer -> Spielende', () => {
  const years = [1960, 1970, 1980, 1990, 2000];
  let s = game(years);
  const seen = new Set(s.played);
  assert.equal(seen.size, s.played.length);
  // alle restlichen Songs durchspielen (immer falsch platzieren ist egal)
  let guard = 0;
  while (s.phase !== 'ended' && guard++ < 20) {
    s = reduce(s, { type: 'PLACE', slot: 0 });
    s = reduce(s, { type: 'REVEAL' });
    s = reduce(s, { type: 'NEXT', r: 0.99 });
    assert.equal(new Set(s.played).size, s.played.length, 'keine Wiederholung');
  }
  assert.equal(s.phase, 'ended');
  assert.equal(s.current, null);
  assert.equal(poolOf(s).length, 0);
});

test('Ungültige Aktionen verändern den Zustand nicht', () => {
  const s = game([1980, 1960, 1990, 2000]);
  assert.equal(reduce(s, { type: 'REVEAL' }), s);
  assert.equal(reduce(s, { type: 'NEXT', r: 0 }), s);
  assert.equal(reduce(s, { type: 'PLACE', slot: 5 }), s);
  assert.equal(reduce(s, { type: 'PLACE', slot: -1 }), s);
  assert.equal(reduce(s, { type: 'GIBTS_NICHT' }), s);
  assert.equal(reduce(null, { type: 'PLACE', slot: 0 }), null);
});

test('Zustand übersteht JSON (Neuladen)', () => {
  let s = game([1980, 1960, 1990, 2000]);
  s = reduce(s, { type: 'PLACE', slot: 1 });
  const again = JSON.parse(JSON.stringify(s));
  assert.deepEqual(reduce(again, { type: 'REVEAL' }), reduce(s, { type: 'REVEAL' }));
});
