// Jahresprüfung über MusicBrainz (offene Musikdatenbank, ohne Anmeldung).
// Spotify nennt bei Samplern und Neuauflagen oft das Jahr der Wiederveröffentlichung.
// MusicBrainz kennt zu jeder Aufnahme das früheste Erscheinungsdatum.

const MB = 'https://musicbrainz.org/ws/2/recording';

export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ') // (Remastered), [Live] usw.
    .replace(/\s-\s.*$/, '') // " - Remastered 2011"
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const BAD = /\b(live|demo|karaoke|cover|tribute|instrumental|dj.?mix|part of)\b/i;

/** Frühestes Jahr unter den passenden MusicBrainz-Aufnahmen, sonst null. */
export function pickYear(recordings, song) {
  const title = norm(song.title);
  const artist = norm(String(song.artist || '').split(',')[0]);
  if (!title || !artist) return null;
  let best = null;
  for (const r of recordings || []) {
    if (norm(r.title) !== title) continue;
    if (BAD.test(r.disambiguation || '')) continue;
    const names = (r['artist-credit'] || []).map((c) => norm(c.name || c.artist?.name));
    if (!names.some((n) => n === artist || n.includes(artist) || artist.includes(n))) continue;
    const y = parseInt(String(r['first-release-date'] || '').slice(0, 4), 10);
    if (!Number.isFinite(y) || y < 1900 || y > 2100) continue;
    if (best === null || y < best) best = y;
  }
  return best;
}

export const cleanTitle = (s) => String(s || '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s-\s.*$/, '').replace(/\s+/g, ' ').trim() || String(s || '');
const lucene = (s) => String(s).replace(/["\\]/g, ' ').trim();

export async function lookupYear(song, fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), delayMs = 1100) {
  const q = `recording:"${lucene(cleanTitle(song.title))}" AND artist:"${lucene(String(song.artist).split(',')[0])}"`;
  const page = async (offset) => {
    const url = `${MB}?query=${encodeURIComponent(q)}&limit=100&offset=${offset}&fmt=json`;
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await fetchFn(url, { headers: { Accept: 'application/json' } });
      if (r.status === 503 || r.status === 429) { await sleep(3000); continue; } // zu schnell angefragt oder überlastet
      if (!r.ok) throw new Error('MusicBrainz-Fehler ' + r.status);
      return r.json();
    }
    throw new Error('MusicBrainz ist gerade überlastet. Später nochmal versuchen.');
  };
  // Bei bekannten Titeln gibt es oft über 100 Aufnahmen, das Original steht nicht zwingend vorn: bis zu 2 Seiten lesen.
  const first = await page(0);
  let recs = first.recordings || [];
  if ((first.count || 0) > 100) {
    await sleep(delayMs);
    recs = recs.concat((await page(100)).recordings || []);
  }
  return pickYear(recs, song);
}

/** Prüft alle noch ungeprüften Songs nacheinander (MusicBrainz erlaubt ca. 1 Anfrage pro Sekunde). */
export async function checkAll(songs, { onProgress, signal, delayMs = 1100, fetchFn = fetch, sleep } = {}) {
  const out = songs.map((s) => ({ ...s }));
  const todo = out.filter((s) => !s.checked);
  let done = 0;
  for (const s of todo) {
    if (signal?.aborted) break;
    s.mb = await lookupYear(s, fetchFn, sleep, delayMs);
    s.checked = true;
    onProgress?.(++done, todo.length, out);
    if (done < todo.length) await (sleep || ((ms) => new Promise((r) => setTimeout(r, ms))))(delayMs);
  }
  return out;
}

/** open | ok | earlier | later | none */
export function classify(s) {
  if (!s.checked) return 'open';
  if (s.mb == null) return 'none';
  return s.mb === s.year ? 'ok' : s.mb < s.year ? 'earlier' : 'later';
}

export function summary(songs) {
  const c = { open: 0, ok: 0, earlier: 0, later: 0, none: 0 };
  for (const s of songs) c[classify(s)]++;
  return c;
}

/** Übernimmt MusicBrainz-Jahr, wenn es früher ist (typisch bei Samplern). */
export function applyEarlier(songs) {
  return songs.map((s) => (classify(s) === 'earlier' ? { ...s, yearSpotify: s.yearSpotify ?? s.year, year: s.mb } : s));
}

export function setYear(songs, id, year) {
  const y = parseInt(year, 10);
  if (!Number.isFinite(y) || y < 1900 || y > 2100) return songs;
  return songs.map((s) => (s.id === id ? { ...s, yearSpotify: s.yearSpotify ?? s.year, year: y, edited: true } : s));
}

export const removeSong = (songs, id) => songs.filter((s) => s.id !== id);

/** Songs, die man sich ansehen sollte. */
export const needsLook = (s) => ['earlier', 'later', 'none'].includes(classify(s)) || (s.suspect && classify(s) !== 'ok');
