import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTitle, norm, pickYear, lookupYear, checkAll, classify, summary, applyEarlier, setYear, removeSong } from '../js/years.js';

const rec = (title, artist, date, extra = {}) => ({ title, 'artist-credit': [{ name: artist }], 'first-release-date': date, ...extra });
const song = { id: 's1', title: 'Take On Me - Remastered 2015', artist: 'a-ha', year: 2015 };

test('norm entfernt Zusätze, Akzente und Satzzeichen', () => {
  assert.equal(norm('Take On Me - Remastered 2015'), 'take on me');
  assert.equal(norm('Déjà Vu (Live)'), 'deja vu');
  assert.equal(norm('Rock & Roll'), 'rock and roll');
});

test('cleanTitle für die Suchanfrage', () => {
  assert.equal(cleanTitle('Take On Me - Remastered 2015'), 'Take On Me');
  assert.equal(cleanTitle('Song (Live) [Mono]'), 'Song');
});

test('pickYear nimmt das früheste Jahr der passenden Aufnahme', () => {
  const rs = [rec('Take On Me', 'a-ha', '1985-06-19'), rec('Take On Me', 'a-ha', '1984-10-01'), rec('Take On Me', 'a-ha', '2015'), rec('Take On Me', 'Weird Al', '1990')];
  assert.equal(pickYear(rs, song), 1984);
});

test('pickYear ignoriert Live, falsche Titel und unplausible Jahre', () => {
  const rs = [rec('Take On Me', 'a-ha', '1970', { disambiguation: 'live' }), rec('Take Me On', 'a-ha', '1980'), rec('Take On Me', 'a-ha', '')];
  assert.equal(pickYear(rs, song), null);
  assert.equal(pickYear([], song), null);
});

test('lookupYear fragt MusicBrainz und wiederholt bei 503', async () => {
  let n = 0;
  const f = async (url) => {
    n++;
    assert.match(url, /musicbrainz\.org\/ws\/2\/recording\?query=/);
    assert.ok(!decodeURIComponent(url).includes('Remastered'));
    if (n === 1) return { ok: false, status: 503 };
    return { ok: true, status: 200, json: async () => ({ recordings: [rec('Take On Me', 'a-ha', '1985')] }) };
  };
  assert.equal(await lookupYear(song, f, async () => {}), 1985);
  assert.equal(n, 2);
  await assert.rejects(() => lookupYear(song, async () => ({ ok: false, status: 500 }), async () => {}));
});

test('lookupYear liest bei über 100 Treffern eine zweite Seite', async () => {
  const urls = [];
  const f = async (url) => {
    urls.push(url);
    const second = url.includes('offset=100');
    return { ok: true, status: 200, json: async () => ({ count: 150, recordings: second ? [rec('Take On Me', 'a-ha', '1984')] : [rec('Take On Me', 'a-ha', '1999')] }) };
  };
  assert.equal(await lookupYear(song, f, async () => {}), 1984);
  assert.equal(urls.length, 2);
});

test('checkAll, classify, summary, Übernehmen und Bearbeiten', async () => {
  const songs = [
    { id: 'a', title: 'Alpha', artist: 'X', year: 2010 },
    { id: 'b', title: 'Beta', artist: 'Y', year: 1999 },
    { id: 'c', title: 'Gamma', artist: 'Z', year: 2001 },
  ];
  const db = { Alpha: '1980', Beta: '1999' };
  const f = async (url) => {
    const t = decodeURIComponent(url).match(/recording:"(.+?)"/)[1];
    return { ok: true, status: 200, json: async () => ({ recordings: db[t] ? [rec(t, t === 'Alpha' ? 'X' : 'Y', db[t])] : [] }) };
  };
  const seen = [];
  const out = await checkAll(songs, { fetchFn: f, sleep: async () => {}, onProgress: (d, t) => seen.push([d, t]) });
  assert.deepEqual(seen, [[1, 3], [2, 3], [3, 3]]);
  assert.deepEqual(out.map(classify), ['earlier', 'ok', 'none']);
  assert.deepEqual(summary(out), { open: 0, ok: 1, earlier: 1, later: 0, none: 1 });
  const fixed = applyEarlier(out);
  assert.equal(fixed[0].year, 1980);
  assert.equal(fixed[0].yearSpotify, 2010);
  assert.equal(fixed[1].year, 1999);
  assert.equal(setYear(fixed, 'c', '1975')[2].year, 1975);
  assert.equal(setYear(fixed, 'c', 'abc')[2].year, 2001);
  assert.equal(removeSong(fixed, 'b').length, 2);
  // schon geprüfte Songs werden nicht nochmal abgefragt
  let calls = 0;
  await checkAll(out, { fetchFn: async () => { calls++; }, sleep: async () => {} });
  assert.equal(calls, 0);
});
