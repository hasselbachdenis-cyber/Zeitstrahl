// Spotify als Songquelle: Login per PKCE (ohne Server), Playlist laden, Wiedergabe per Spotify Connect.
// Die App spielt selbst keinen Ton ab, sie schickt nur Befehle an ein Spotify-Gerät.
// Nichts von hier landet je in der Oberfläche außer Anzahl und Gerätenamen.

const AUTH = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'user-modify-playback-state user-read-playback-state playlist-read-private playlist-read-collaborative';
const CREATE_SCOPES = ' playlist-modify-private playlist-modify-public'; // nur wenn der Host Playlists anlegen will
const K = { cid: 'zs-spotify-cid', tok: 'zs-spotify-token', ver: 'zs-spotify-verifier', songs: 'zs-spotify-songs', dev: 'zs-spotify-device' };

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };

export const redirectUri = () => location.origin + location.pathname;
export const getClientId = () => get(K.cid) || '';
export const setClientId = (v) => put(K.cid, v.trim());
export const canCreate = () => { try { return (JSON.parse(get(K.tok)).scope || '').includes('playlist-modify-private'); } catch { return false; } };
export const isConnected = () => !!get(K.tok);
export const getDevice = () => get(K.dev) || '';
export const setDevice = (id) => put(K.dev, id || null);
export const disconnect = () => { put(K.tok, null); put(K.ver, null); };
export const saveSongs = (songs) => put(K.songs, JSON.stringify(songs));
export const loadSongs = () => { try { return JSON.parse(get(K.songs)) || []; } catch { return []; } };

/* ---------- reine Hilfsfunktionen (getestet) ---------- */

export function parsePlaylistId(input) {
  const s = String(input || '').trim();
  const m = s.match(/playlist[/:]([A-Za-z0-9]{10,})/) || s.match(/^([A-Za-z0-9]{22})$/);
  return m ? m[1] : null;
}

/** Spotify-Track -> Song oder null (lokale Dateien, fehlendes Jahr, nicht abspielbar). */
export function mapTrack(t) {
  if (!t || t.is_local || !t.uri || !t.id) return null;
  const year = parseInt(String(t.album?.release_date || '').slice(0, 4), 10);
  if (!Number.isFinite(year)) return null;
  return {
    id: t.id,
    uri: t.uri,
    title: t.name,
    artist: (t.artists || []).map((a) => a.name).join(', '),
    year,
    suspect: t.album?.album_type === 'compilation', // Sampler: Jahr oft verfälscht
  };
}

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* ---------- Login (PKCE) ---------- */

export async function login({ create = false } = {}) {
  const clientId = getClientId();
  if (!clientId) throw new Error('Client-ID fehlt');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  put(K.ver, verifier);
  location.href = `${AUTH}/authorize?` + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri(),
    scope: SCOPES + (create ? CREATE_SCOPES : ''), code_challenge_method: 'S256', code_challenge: challenge,
  });
}

async function tokenRequest(params) {
  const r = await fetch(`${AUTH}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: getClientId(), ...params }),
  });
  if (!r.ok) throw new Error('Anmeldung fehlgeschlagen (' + r.status + ')');
  const j = await r.json();
  const old = (() => { try { return JSON.parse(get(K.tok)) || {}; } catch { return {}; } })();
  put(K.tok, JSON.stringify({ access: j.access_token, refresh: j.refresh_token || old.refresh, exp: Date.now() + j.expires_in * 1000, scope: j.scope || old.scope || '' }));
}

/** Beim Seitenstart aufrufen: schließt den Login ab, wenn Spotify zurückleitet. */
export async function handleRedirect() {
  const p = new URLSearchParams(location.search);
  if (!p.has('code') && !p.has('error')) return null;
  history.replaceState(null, '', location.pathname);
  if (p.has('error')) return 'Anmeldung abgebrochen';
  await tokenRequest({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirectUri(), code_verifier: get(K.ver) || '' });
  put(K.ver, null);
  return 'Verbunden';
}

async function accessToken() {
  const t = JSON.parse(get(K.tok) || 'null');
  if (!t) throw new Error('Nicht verbunden');
  if (t.exp - 60000 < Date.now()) {
    await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh });
    return JSON.parse(get(K.tok)).access;
  }
  return t.access;
}

async function api(path, opts = {}) {
  const r = await fetch(API + path, { ...opts, headers: { Authorization: 'Bearer ' + (await accessToken()), 'Content-Type': 'application/json' } });
  if (r.status === 204) return null;
  if (!r.ok) {
    let why = '';
    try { const j = await r.clone().json(); why = j?.error?.reason || j?.error?.message || ''; } catch {}
    const e = new Error('Spotify-Fehler ' + r.status + (why ? ' (' + why + ')' : ''));
    e.status = r.status;
    throw e;
  }
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

/* ---------- Playlist, Geräte, Wiedergabe ---------- */

export async function importPlaylist(input) {
  const id = parsePlaylistId(input);
  if (!id) throw new Error('Das ist kein Playlist-Link');
  const songs = [];
  let skipped = 0;
  for (const kind of ['items', 'tracks']) { // Endpunkt-Name wurde bei Spotify umbenannt: beide versuchen
    try {
      let path = `/playlists/${id}/${kind}?limit=100`;
      while (path) {
        const page = await api(path);
        for (const it of page.items || []) {
          const s = mapTrack(it.item ?? it.track);
          s ? songs.push(s) : skipped++;
        }
        path = page.next ? page.next.replace(API, '') : null;
      }
      break;
    } catch (e) {
      if (kind === 'tracks' || ![403, 404].includes(e.status)) throw e;
    }
  }
  const seen = new Set();
  const unique = songs.filter((s) => !seen.has(s.id) && seen.add(s.id));
  put(K.songs, JSON.stringify(unique));
  return { songs: unique, skipped, suspect: unique.filter((s) => s.suspect).length };
}

export async function devices() {
  const r = await api('/me/player/devices');
  return (r?.devices || []).map((d) => ({ id: d.id, name: d.name, type: d.type }));
}

let current = null; // zuletzt gestartete URI (nur im Speicher)

export async function play(uri) {
  const dev = getDevice();
  if (!dev) throw new Error('Kein Gerät gewählt');
  const q = '?device_id=' + encodeURIComponent(dev);
  if (current === uri) await api('/me/player/play' + q, { method: 'PUT' }); // fortsetzen
  else await api('/me/player/play' + q, { method: 'PUT', body: JSON.stringify({ uris: [uri] }) });
  current = uri;
}
export async function pause() {
  await api('/me/player/pause', { method: 'PUT' });
}
export const forget = () => { current = null; };

/* ---------- Playlist anlegen (aus Titel/Interpret-Listen) ---------- */

const nrm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s-\s.*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const BADV = /\b(live|karaoke|tribute|cover|instrumental|remix|demo)\b/i;

/** Bester Treffer der Spotify-Suche für (Titel, Interpret) oder null. Bevorzugt Studio-Alben und Singles, früheres Datum. */
export function pickTrack(items, title, artist) {
  const t = nrm(title);
  const a = nrm(artist);
  const ok = (items || []).filter((x) => x && x.id && x.uri && !x.is_local
    && nrm(x.name) === t
    && (x.artists || []).some((ar) => { const n = nrm(ar.name); return n === a || n.includes(a) || a.includes(n); })
    && !BADV.test(x.name) && !BADV.test(x.album?.name || ''));
  if (!ok.length) return null;
  const rank = (x) => (x.album?.album_type === 'compilation' ? 1 : 0);
  ok.sort((p, q) => rank(p) - rank(q) || String(p.album?.release_date || '9').localeCompare(String(q.album?.release_date || '9')));
  return ok[0];
}

async function findTrack(title, artist) {
  const clean = String(title).replace(/"/g, ' ');
  for (const q of [`track:"${clean}" artist:"${String(artist).replace(/"/g, ' ')}"`, `${clean} ${artist}`]) {
    const r = await api('/search?type=track&limit=10&q=' + encodeURIComponent(q));
    const hit = pickTrack(r?.tracks?.items, title, artist);
    if (hit) return hit;
  }
  return null;
}

/** Sucht alle Songs, legt eine private Playlist im Konto an und füllt sie. Gibt Playlist-Link, Songs und Fehlliste zurück. */
export async function createPlaylist(name, entries, onProgress) {
  const found = [];
  const missing = [];
  let i = 0;
  for (const [title, artist] of entries) {
    let hit = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try { hit = await findTrack(title, artist); break; }
      catch (e) { if (e.status !== 429 || attempt) throw e; await new Promise((r) => setTimeout(r, 3000)); } // zu viele Anfragen: kurz warten
    }
    hit ? found.push(hit) : missing.push(`${title} – ${artist}`);
    onProgress?.(++i, entries.length);
  }
  const seen = new Set();
  const uniq = found.filter((t) => !seen.has(t.id) && seen.add(t.id));
  if (!uniq.length) throw new Error('Keine Songs bei Spotify gefunden.');
  const body = JSON.stringify({ name, public: false, description: 'Von Zeitstrahl angelegt' });
  let pl;
  try { pl = await api('/me/playlists', { method: 'POST', body }); }
  catch (e) {
    if (![404, 405].includes(e.status)) throw e;
    const me = await api('/me');
    pl = await api(`/users/${encodeURIComponent(me.id)}/playlists`, { method: 'POST', body });
  }
  for (let k = 0; k < uniq.length; k += 100) {
    const add = JSON.stringify({ uris: uniq.slice(k, k + 100).map((t) => t.uri) });
    try { await api(`/playlists/${pl.id}/items`, { method: 'POST', body: add }); }
    catch (e) { if (![404, 405].includes(e.status)) throw e; await api(`/playlists/${pl.id}/tracks`, { method: 'POST', body: add }); }
  }
  return { url: pl.external_urls?.spotify || `https://open.spotify.com/playlist/${pl.id}`, id: pl.id, songs: uniq.map(mapTrack).filter(Boolean), missing };
}
