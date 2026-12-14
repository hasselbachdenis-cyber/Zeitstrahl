import test from 'node:test';
import assert from 'node:assert/strict';
import { reduce } from '../js/rules.js';
import { viewFor, playerAction, newCode, cleanCode } from '../js/room.js';

const songs = Array.from({ length: 8 }, (_, i) => ({ id: 's' + i, title: 'GeheimTitel' + i, artist: 'GeheimBand' + i, year: 1960 + i * 7, uri: 'spotify:track:s' + i }));
const start = () => reduce(null, { type: 'START', songs, teamNames: ['A', 'B'], rands: [0, 0, 0] });

test('Spieleransicht vor dem Aufdecken: kein laufender Song, keine anderen Songs, keine URIs', () => {
  const s = start();
  const cur = s.songs[s.current];
  const json = JSON.stringify(viewFor(s));
  assert.ok(!json.includes(cur.title), 'Titel des laufenden Songs');
  assert.ok(!json.includes(cur.artist), 'Interpret des laufenden Songs');
  assert.ok(!json.includes('spotify:track'), 'keine URIs');
  for (const id of Object.keys(s.songs)) {
    if (!s.teams.some((t) => t.timeline.includes(id))) assert.ok(!json.includes('GeheimTitel' + id.slice(1)), 'fremder Song ' + id);
  }
  assert.equal(viewFor(s).played.length, 0);
  assert.notEqual(viewFor(s).current, s.current);
});

test('Spieleransicht nach Platzieren (Phase challenge) bleibt verdeckt, nach dem Aufdecken sichtbar', () => {
  let s = reduce(reduce(start(), { type: 'PLACE', slot: 0 }), { type: 'LOCK', now: 1000 });
  const cur = s.songs[s.current];
  assert.ok(!JSON.stringify(viewFor(s)).includes(cur.title));
  s = reduce(s, { type: 'REVEAL', now: 1000 + 5000 });
  const v = viewFor(s);
  assert.equal(v.songs[s.current].title, cur.title);
  assert.ok(!JSON.stringify(v).includes('spotify:track'));
});

test('Berechtigungen: nur der aktive Spieler platziert/überspringt, Einspruch nur für sich selbst', () => {
  const s = start();
  assert.deepEqual(playerAction(s, 0, { type: 'PLACE', slot: 1 }), { type: 'PLACE', slot: 1 });
  assert.equal(playerAction(s, 1, { type: 'PLACE', slot: 1 }), null);
  assert.equal(playerAction(s, 1, { type: 'SKIP' }), null);
  assert.deepEqual(playerAction(s, 1, { type: 'CHALLENGE', team: 0, slot: 0 }), { type: 'CHALLENGE', team: 1, slot: 0 });
  assert.equal(playerAction(s, 1, { type: 'REVEAL' }), null);
  assert.deepEqual(playerAction(s, 1, { type: 'NEXT' }), { type: 'NEXT' }, 'Spieler 1 ist als Nächster dran');
  assert.equal(playerAction(s, 0, { type: 'NEXT' }), null, 'der aktive Spieler startet nicht den nächsten Song');
  assert.deepEqual(playerAction(s, 1, { type: 'CONFIRM_NAMING' }), { type: 'CONFIRM_NAMING' });
  assert.equal(playerAction(s, 0, { type: 'CONFIRM_NAMING' }), null, 'der aktive Spieler bestätigt sich nicht selbst');
  assert.equal(playerAction(s, -1, { type: 'PLACE', slot: 0 }), null);
});

test('Raumcode: vier Buchstaben, Eingabe wird bereinigt', () => {
  assert.match(newCode(), /^[A-Z]{4}$/);
  assert.equal(cleanCode(' kx-qm9z '), 'KXQM');
});

test('Spieleransicht: übersprungener Song bleibt verdeckt, bis der Versuch entschieden ist', () => {
  let s = reduce(start(), { type: 'SKIP', r: 0 });
  const skippedSong = s.songs[s.skipped.id];
  assert.ok(!JSON.stringify(viewFor(s, Date.now(), 1)).includes(skippedSong.title), 'vor dem Versuch');
  s = reduce(s, { type: 'CLAIM', team: 1 });
  assert.ok(!JSON.stringify(viewFor(s, Date.now(), 1)).includes(skippedSong.title), 'Ergatterer sieht den Song nicht');
  assert.equal(viewFor(s, Date.now(), 0).songs[s.skipped.id].title, skippedSong.title, 'andere sehen ihn zum Entscheiden');
  assert.deepEqual(playerAction(s, 0, { type: 'RESOLVE_CLAIM', ok: true }), { type: 'RESOLVE_CLAIM', ok: true });
  s = reduce(s, { type: 'RESOLVE_CLAIM', ok: false });
  assert.equal(viewFor(s).songs[s.skipped.id].title, skippedSong.title);
  assert.deepEqual(playerAction(s, 1, { type: 'CLAIM' }), { type: 'CLAIM', team: 1 });
  assert.equal(playerAction(s, 1, { type: 'RESOLVE_CLAIM', ok: true }), null);
});

test('Vorläufige Wahl sieht nur der aktive Spieler; Bedenkzeit wird als Restzeit gesendet', () => {
  let s = reduce(start(), { type: 'PLACE', slot: 1 });
  assert.equal(viewFor(s, 0, 0).placement, 1);
  assert.equal(viewFor(s, 0, 1).placement, null);
  s = reduce(s, { type: 'LOCK', now: 10_000 });
  const v = viewFor(s, 12_000, 1);
  assert.equal(v.placement, 1);
  assert.equal(v.wait, 3000);
  assert.equal(viewFor(s, 99_000, 1).wait, 0);
  assert.equal('lockedAt' in v, false);
  assert.deepEqual(playerAction(s, 0, { type: 'REVEAL' }), { type: 'REVEAL' });
  assert.equal(playerAction(s, 1, { type: 'REVEAL' }), null);
  assert.equal(playerAction(s, 1, { type: 'LOCK' }), null);
});
