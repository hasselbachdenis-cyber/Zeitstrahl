import { reduce, WIN_CARDS } from './rules.js';
import { SAMPLE_SONGS } from './sample.js';
import { toneUrl, silentUrl } from './tones.js';
import * as sp from './spotify.js';
import * as yr from './years.js';
import { PRESETS } from './presets.js';
import * as net from './net.js';
import { viewFor, playerAction, newCode, cleanCode, nowPlayingOf } from './room.js';

const KEY = 'zeitstrahl-v1';
const $ = (s) => document.querySelector(s);
const esc = (t) =>
  String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s && s.version === 1 ? s : null;
  } catch {
    return null;
  }
}
function save() {
  try {
    if (ui.role === 'player') return;
    state ? localStorage.setItem(KEY, JSON.stringify(state)) : localStorage.removeItem(KEY);
  } catch {}
}

let state = load();
const ui = {
  view: 'field', challengeTeam: null, names: ['Spieler 1', 'Spieler 2'],
  source: (() => { try { return localStorage.getItem('zs-source') || 'tones'; } catch { return 'tones'; } })(),
  sp: { songs: sp.loadSongs(), devices: [], msg: '', plUrl: '' },
  mk: { running: false, done: 0, total: 0, msg: '', url: '' },
  yr: { running: false, done: 0, total: 0, ctrl: null, msg: '' },
  playing: false, err: '',
  role: 'local', mode: 'net', me: null, revealAt: 0, hostName: 'Spieler 1', nowPlaying: null,
  room: { code: '', players: [], status: '' },
  join: { code: '', name: '', msg: '', active: false, connected: false, lobby: [], source: 'tones' },
};
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
let room = null; // Host: Raum-Verbindung
let conn = null; // Spieler: Verbindung zum Host
window.__zs = { get state() { return state; }, ui };
const audio = new Audio();

let unlocked = false;
/** Beim ersten Tippen kurz Stille abspielen, damit spätere Songs ohne weiteres Tippen starten dürfen. */
function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  try {
    audio.src = silentUrl();
    audio.play().then(() => audio.pause()).catch(() => {});
  } catch {}
}

const meIdx = () => (ui.role === 'host' ? 0 : ui.role === 'player' ? ui.me : -1);
const isNet = () => ui.role !== 'local';
const usesSpotify = () => (ui.role === 'player' ? ui.join.source === 'spotify' : ui.source === 'spotify');

/** Neuer Song: alte Wiedergabe stoppen, neuen merken und (bei Bedarf) sofort starten. */
function setNowPlaying(np, autoplay) {
  const prev = ui.nowPlaying;
  if ((np && np.id) === (prev && prev.id)) return;
  audio.pause();
  if (prev && prev.uri) sp.pause().catch(() => {});
  sp.forget();
  ui.playing = false;
  ui.err = '';
  ui.nowPlaying = np;
  if (np && autoplay) playCurrent();
}

async function playCurrent() {
  const np = ui.nowPlaying;
  if (!np) return;
  ui.err = '';
  try {
    if (np.uri) await sp.play(np.uri);
    else {
      const url = toneUrl(np.id);
      if (audio.getAttribute('src') !== url) audio.src = url;
      await audio.play();
    }
    ui.playing = true;
  } catch (e) {
    ui.err = np.uri
      ? 'Wiedergabe nicht möglich: ' + (e && e.message ? e.message : 'unbekannter Fehler') + '. Spotify verbinden und ein Gerät wählen (Premium nötig, Spotify auf dem Gerät geöffnet).'
      : 'Zum Abspielen auf Play tippen.';
  }
  render();
}

async function pauseCurrent() {
  try {
    if (ui.nowPlaying && ui.nowPlaying.uri) await sp.pause();
    else audio.pause();
  } catch {}
  ui.playing = false;
  render();
}

// Neutrale Mediensteuerung: nie Titel, Interpret, Cover oder Dateiname.
function setMediaSession() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Zeitstrahl', artist: 'Song läuft', album: '' });
    navigator.mediaSession.setActionHandler('play', () => playCurrent());
    navigator.mediaSession.setActionHandler('pause', () => pauseCurrent());
    navigator.mediaSession.setActionHandler('nexttrack', () => nextSong());
  } catch {}
}

function dispatch(action) {
  if (action.type === 'LOCK' || action.type === 'REVEAL') action = { ...action, now: Date.now() };
  const next = reduce(state, action);
  if (next === state) return false;
  state = next;
  ui.challengeTeam = null;
  save();
  setNowPlaying(nowPlayingOf(state), true);
  if (ui.role === 'host') pushAll();
  render();
  return true;
}

function nextSong() {
  if (state && state.phase === 'revealed' && state.winner === null && (!isNet() || meIdx() === (state.active + 1) % state.teams.length)) perform({ type: 'NEXT' });
}

/* ---------- Ansichten ---------- */

const PCOL = ['#ff6b57', '#ffc233', '#3ddc97', '#4cc3ff', '#ff7ab8', '#b69cff'];
const pc = (i) => PCOL[i % PCOL.length];
const decadeVar = (y) => (y < 1960 ? '--d50' : y < 1970 ? '--d60' : y < 1980 ? '--d70' : y < 1990 ? '--d80' : y < 2000 ? '--d90' : y < 2010 ? '--d00' : '--d10');

const I = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 5v14l10-7zM17 5h2.5v14H17z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  dj: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/></svg>',
  board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="8" width="18" height="8" rx="2"/><path d="M8 8v3M12 8v3M16 8v3"/></svg>',
  trophy: '<svg viewBox="0 0 48 48"><path d="M14 6h20v12a10 10 0 0 1-20 0z" fill="#ffc233"/><path d="M14 10H7c0 8 3 12 8 13M34 10h7c0 8-3 12-8 13" fill="none" stroke="#ffc233" stroke-width="3"/><rect x="21" y="27" width="6" height="8" fill="#e0a300"/><rect x="14" y="35" width="20" height="6" rx="2" fill="#ffc233"/></svg>',
  ok: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="#43d39a"/><path d="M14 25l7 7 14-15" fill="none" stroke="#0d1220" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bad: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="#ff6b6b"/><path d="M16 16l16 16M32 16L16 32" stroke="#0d1220" stroke-width="5" stroke-linecap="round"/></svg>',
};

function vinyl(cls = '', label = '#ffc233', q = false) {
  return `<svg class="vinyl ${cls}" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="#080b13" stroke="#2e3858"/>${[41, 35, 29, 23]
    .map((r) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width=".8"/>`)
    .join('')}<path d="M50 6a44 44 0 0 1 38 22" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="2" stroke-linecap="round"/><circle cx="50" cy="50" r="16" fill="${label}"/>${
    q ? '<text x="50" y="56.5" text-anchor="middle" font-size="19" font-weight="800" font-family="Arial Black,sans-serif" fill="#10131c">?</text>' : '<circle cx="50" cy="50" r="2.6" fill="#080b13"/>'
  }</svg>`;
}

const avatar = (i, name) => `<span class="av" style="--pc:${pc(i)}">${esc((name || '?').trim().charAt(0).toUpperCase() || '?')}</span>`;
const coins = (n, total = Math.max(n, 5)) =>
  Array.from({ length: total }, (_, k) => `<span class="coin ${k < n ? '' : 'off'}"></span>`).join('');

function renderBar() {
  const logo = `<span class="brand">${vinyl('', '#ff6b57')}<span class="name">ZEITSTRAHL</span></span>`;
  if (ui.role === 'player') {
    $('#bar').innerHTML = `${logo}${ui.join.active ? '<button data-act="leave">Verlassen</button>' : ''}`;
    return;
  }
  $('#bar').innerHTML = state
    ? `${logo}<button data-act="reset">Neu</button>`
    : logo;
}

const playerCount = () => (ui.role === 'host' ? ui.room.players.length : ui.names.length);
const minSongs = () => Math.max(3, playerCount() + 1);
const sourceReady = () => ui.source === 'tones' || (ui.sp.songs.length >= 3 && !!sp.getDevice());
const canStart = () => ui.source === 'tones' || (ui.sp.songs.length >= minSongs() && !!sp.getDevice());
const songsForGame = () => (ui.source === 'spotify' ? ui.sp.songs : SAMPLE_SONGS);
const joinLink = () => `${location.origin}${location.pathname}?raum=${ui.room.code}`;

function presetsHTML() {
  const m = ui.mk;
  let h = `<div class="yearbox"><b>Fertige Playlist anlegen</b>
    <p class="hint">Die App sucht die Songs bei Spotify und legt eine private Playlist in deinem Konto an. Danach werden die Jahre geprüft.</p>`;
  if (!sp.canCreate()) {
    h += `<div class="row"><button data-act="mkreconnect">Mit Playlist-Rechten neu verbinden</button></div>
      <p class="hint">Einmalig nötig, damit die App Playlists anlegen darf.</p>`;
  } else if (m.running) {
    h += `<p class="hint">Suche Songs: ${m.done} von ${m.total} …</p>`;
  } else {
    h += `<div class="row">${PRESETS.map((p) => `<button data-act="mkpreset" data-id="${esc(p.id)}">${esc(p.name.replace('Zeitstrahl: ', ''))} (${p.songs.length})</button>`).join('')}</div>`;
  }
  if (m.msg) h += `<p class="hint">${esc(m.msg)}</p>`;
  if (m.url) h += `<p class="hint"><a href="${esc(m.url)}" target="_blank" rel="noopener">Playlist in Spotify öffnen</a></p>`;
  return h + '</div>';
}

function yearsHTML() {
  const songs = ui.sp.songs;
  if (!songs.length) return '';
  const y = ui.yr;
  const c = yr.summary(songs);
  const look = songs.filter(yr.needsLook);
  let h = `<div class="yearbox"><b>Jahre prüfen</b>
    <p class="hint">Vergleicht das Jahr aus Spotify mit MusicBrainz (frühestes Erscheinen). Dauert etwa eine Sekunde pro Song. Dabei wird nur Titel und Interpret an MusicBrainz geschickt.</p>`;
  if (y.running) {
    h += `<p class="hint">Prüfe ${y.done} von ${y.total} …</p><div class="row"><button data-act="yrstop">Abbrechen</button></div>`;
  } else {
    h += `<div class="row"><button data-act="yrcheck">${c.open === songs.length ? 'Jahre prüfen' : c.open ? 'Rest prüfen' : 'Erneut prüfen'}</button>`;
    if (c.earlier) h += `<button data-act="yrapply">${c.earlier} früheres Jahr übernehmen</button>`;
    h += `</div>`;
  }
  if (c.open < songs.length) {
    h += `<p class="hint">${c.ok} bestätigt · ${c.earlier} früher bei MusicBrainz · ${c.later} später · ${c.none} nicht gefunden${c.open ? ` · ${c.open} offen` : ''}</p>`;
  }
  if (look.length) {
    h += `<details class="yearlist"${ui.yrOpen ? ' open' : ''}><summary>${look.length} Songs ansehen und korrigieren (verrät die Songs!)</summary>
      ${look.map((s) => {
        const k = yr.classify(s);
        const note = k === 'earlier' ? `MusicBrainz: ${s.mb}` : k === 'later' ? `MusicBrainz: ${s.mb} (später)` : k === 'none' ? 'nicht gefunden' : s.suspect ? 'Sampler' : '';
        return `<div class="yrow"><span><b>${esc(s.title)}</b><br><small>${esc(s.artist)} · ${esc(note)}${s.yearSpotify ? ` · Spotify: ${s.yearSpotify}` : ''}</small></span>
          <input type="number" min="1900" max="2100" value="${s.year}" data-yr="${esc(s.id)}" aria-label="Jahr">
          <button data-act="yrdel" data-id="${esc(s.id)}" aria-label="Song entfernen">✕</button></div>`;
      }).join('')}</details>`;
  }
  return h + (y.msg ? `<p class="hint">${esc(y.msg)}</p>` : '') + '</div>';
}

function spotifySetupHTML() {
  const x = ui.sp;
  let h = `<p class="hint">Die App schickt nur Befehle an ein Spotify-Gerät (Premium nötig). Titel und Interpret werden nie angezeigt.
    Spiele auf einem anderen Gerät als diesem (z. B. Lautsprecher oder zweites Handy), sonst zeigt die Spotify-App den Song.</p>
    <div><label for="cid">Client-ID aus dem Spotify-Developer-Dashboard</label>
    <input id="cid" type="text" data-cid value="${esc(sp.getClientId())}" autocomplete="off"></div>
    <p class="hint">Dort als Redirect-URI eintragen:<br><code>${esc(sp.redirectUri())}</code></p>`;
  if (!sp.isConnected()) {
    h += `<div class="row"><button class="primary" data-act="spconnect">Mit Spotify verbinden</button></div>`;
  } else {
    h += `<div><label for="pl">Playlist-Link</label><input id="pl" type="text" data-pl value="${esc(x.plUrl)}" autocomplete="off"></div>
      <div class="row"><button data-act="sploadpl">Playlist laden</button>
      <button data-act="spdevs">Geräte suchen</button>
      <button data-act="spdisconnect">Trennen</button></div>
      <p class="hint">${x.songs.length} Songs geladen (mindestens ${minSongs()} nötig).</p>
      ${presetsHTML()}
      ${yearsHTML()}
      <div><label for="dev">Wiedergabegerät</label>
      <select id="dev" data-dev>${'<option value="">– wählen –</option>' + x.devices.map((d) => `<option value="${esc(d.id)}" ${d.id === sp.getDevice() ? 'selected' : ''}>${esc(d.name)} (${esc(d.type)})</option>`).join('')}</select></div>`;
  }
  if (x.msg) h += `<div class="msg">${esc(x.msg)}</div>`;
  return h;
}

function joinFormHTML() {
  const j = ui.join;
  return `<div><label for="jcode">Raumcode</label>
      <input id="jcode" type="text" data-jcode value="${esc(j.code)}" maxlength="4" autocapitalize="characters" autocomplete="off" style="text-transform:uppercase;letter-spacing:.3em;font-weight:700"></div>
    <div><label for="jname">Dein Name</label>
      <input id="jname" type="text" data-jname value="${esc(j.name)}" maxlength="20" autocomplete="off"></div>
    <div class="row"><button class="primary" data-act="join-go" style="flex:1">Beitreten</button></div>
    ${j.msg ? `<div class="msg bad">${esc(j.msg)}</div>` : ''}`;
}

function setupHTML() {
  const online = ui.mode === 'net';
  return `<div class="hero">${vinyl('spin', '#ff6b57')}
      <div><h1>Zeitstrahl</h1><p>Eine Platte läuft verdeckt. Leg sie an die richtige Stelle deiner Zeitleiste.</p></div></div>
    <section class="panel"><h2>Songquelle</h2>
      <div class="seg">
        <button class="tab ${ui.source === 'tones' ? 'on' : ''}" data-act="source" data-v="tones">Testtöne</button>
        <button class="tab ${ui.source === 'spotify' ? 'on' : ''}" data-act="source" data-v="spotify">Spotify</button>
      </div>
      ${ui.source === 'spotify' ? spotifySetupHTML() : `<p class="hint">Erfundene Beispiel-Songs mit Testtönen (${SAMPLE_SONGS.length} Songs).</p>`}
    </section>
    <section class="panel"><h2>Spielweise</h2>
      <div class="seg">
        <button class="tab ${online ? 'on' : ''}" data-act="mode" data-v="net">Jeder mit eigenem Gerät</button>
        <button class="tab ${online ? '' : 'on'}" data-act="mode" data-v="local">Alle an einem Gerät</button>
      </div>
      ${online
        ? `<p class="hint">Du spielst selbst mit. Die anderen melden sich mit einem Code auf ihrem eigenen Gerät an. Der Song startet bei allen gleichzeitig.</p>
           <div class="player-in">${avatar(0, ui.hostName)}<input type="text" aria-label="Dein Name" data-hostname value="${esc(ui.hostName)}" maxlength="20"></div>
           <div class="row"><button class="primary" data-act="host-open" ${sourceReady() ? '' : 'disabled'} style="flex:1;min-height:60px;font-size:1.2rem">Raum öffnen</button></div>`
        : `${ui.names.map((n, i) => `<div class="player-in">${avatar(i, n)}<input type="text" aria-label="Spieler ${i + 1}" data-name="${i}" value="${esc(n)}"></div>`).join('')}
           <div class="row">
             <button data-act="addp" ${ui.names.length >= 6 ? 'disabled' : ''}>+ Spieler</button>
             <button data-act="delp" ${ui.names.length <= 2 ? 'disabled' : ''}>− Spieler</button>
           </div>
           <div class="row"><button class="primary" data-act="start" ${canStart() ? '' : 'disabled'} style="flex:1;min-height:60px;font-size:1.2rem">Spiel starten</button></div>`}
    </section>
    <section class="panel"><h2>Als Spieler beitreten</h2>${joinFormHTML()}</section>`;
}

function lobbyHTML() {
  const r = ui.room;
  const n = r.players.length;
  const ready = n >= 2 && songsForGame().length >= n + 1 && (ui.source === 'tones' || !!sp.getDevice());
  return `<div class="panel"><h2>Raum geöffnet</h2>
      <p class="hint">Mitspieler öffnen <code>${esc(location.origin + location.pathname)}</code> und tippen diesen Code, oder nutzen diesen Link:</p>
      <div class="code" aria-label="Raumcode">${esc(r.code)}</div>
      <p class="hint" style="text-align:center"><code>${esc(joinLink())}</code></p>
      ${r.status ? `<div class="msg">${esc(r.status)}</div>` : ''}</div>
    <section class="panel"><h2>Spieler (${n}/6)</h2>
      <div class="plist">${r.players.map((p, i) => `<div class="pl">${avatar(i, p.name)}<b style="flex:1">${esc(p.name)}</b>
        <span class="dot ${p.pid === 'host' || (room && room.online(p.pid)) ? '' : 'off'}"></span>
        ${p.pid === 'host' ? '<span class="meta">du</span>' : `<button data-act="kick" data-pid="${esc(p.pid)}" aria-label="Entfernen" style="min-height:36px;padding:4px 10px">✕</button>`}</div>`).join('') || '<p class="hint">Noch niemand da. Warte auf die Mitspieler …</p>'}</div>
    </section>
    <div class="row"><button class="primary" data-act="start" ${ready ? '' : 'disabled'} style="flex:1;min-height:60px;font-size:1.2rem">Spiel starten</button>
      <button data-act="closeroom">Raum schließen</button></div>
    ${ready ? '' : `<p class="hint">Zum Start braucht es mindestens 2 Spieler${ui.source === 'spotify' && !sp.getDevice() ? ' und dein gewähltes Spotify-Gerät' : ''}.</p>`}`;
}

function playerHTML() {
  const j = ui.join;
  if (!j.active) return `<section class="panel"><h2>Als Spieler beitreten</h2>${joinFormHTML()}</section>`;
  if (state) return fieldHTML();
  return `<div class="hero">${vinyl('spin', '#ffc233')}<div><h1>${j.connected ? 'Du bist drin' : 'Verbinde …'}</h1>
      <p>${j.connected ? 'Warte, bis das Spiel startet.' : esc(j.msg || 'Einen Moment …')}</p></div></div>
    ${j.source === 'spotify' ? `<section class="panel"><h2>Dein Spotify</h2><p class="hint">Der Song läuft auf deinem Spotify (Premium nötig). Die Client-ID kommt automatisch vom Host. Verbinde dich und wähle dein Gerät. Titel und Interpret bleiben verdeckt.</p>${deviceSetupHTML()}</section>` : ''}
    ${j.lobby.length ? `<section class="panel"><h2>Im Raum</h2><div class="plist">${j.lobby.map((n, i) => `<div class="pl">${avatar(i, n)}<b>${esc(n)}</b></div>`).join('')}</div></section>` : ''}
    ${j.msg && j.connected ? `<div class="msg bad">${esc(j.msg)}</div>` : ''}`;
}

function deviceSetupHTML() {
  const x = ui.sp;
  let h = `<div><label for="cid2">Client-ID der Spotify-Entwickler-App</label>
    <input id="cid2" type="text" data-cid value="${esc(sp.getClientId())}" autocomplete="off"></div>`;
  if (!sp.isConnected()) {
    h += `<div class="row"><button class="primary" data-act="spconnect">Mit Spotify verbinden</button></div>`;
  } else {
    h += `<div><label for="dev2">Wiedergabegerät</label>
      <select id="dev2" data-dev>${'<option value="">– wählen –</option>' + x.devices.map((d) => `<option value="${esc(d.id)}" ${d.id === sp.getDevice() ? 'selected' : ''}>${esc(d.name)} (${esc(d.type)})</option>`).join('')}</select></div>
      <div class="row"><button data-act="spdevs">Geräte suchen</button><button data-act="spdisconnect">Trennen</button></div>`;
  }
  if (x.msg) h += `<div class="msg">${esc(x.msg)}</div>`;
  return h;
}

function djBlockHTML() {
  const s = state;
  const playing = ui.playing;
  const nextIdx = (s.active + 1) % s.teams.length;
  const mayNext = !isNet() || meIdx() === nextIdx; // nur wer als Nächster dran ist, startet den nächsten Song
  const canNext = s.phase === 'revealed' && s.winner === null && mayNext;
  const waitNext = s.phase === 'revealed' && s.winner === null && !mayNext;
  const status = playing ? 'Song läuft' : 'Pausiert';
  const np = !!ui.nowPlaying;
  return `<section class="djbar ${playing ? 'playing' : ''}">
    <div class="status"><span class="eq"><i></i><i></i><i></i><i></i></span>${status}</div>
    <div class="ctrl">
      <button class="${playing ? '' : 'primary'}" data-act="play" ${np ? '' : 'disabled'}>${I.play}Play</button>
      <button data-act="pause" ${np ? '' : 'disabled'}>${I.pause}Pause</button>
      <button class="wide ${canNext ? 'primary' : ''}" data-act="next" ${canNext ? '' : 'disabled'}>${I.next}Nächster Song</button>
    </div>
    ${waitNext ? `<p class="hint">${esc(s.teams[nextIdx].name)} startet den nächsten Song.</p>` : ''}
    ${ui.err ? `<div class="msg bad">${esc(ui.err)}</div>` : ''}
    ${usesSpotify() ? `<details class="dev" ${sp.getDevice() ? '' : 'open'}><summary>Dein Spotify-Gerät${sp.getDevice() ? '' : ' (bitte wählen)'}</summary>${deviceSetupHTML()}</details>` : ''}
  </section>`;
}

function card(song) {
  return `<div class="card" style="--c:var(${decadeVar(song.year)})"><div class="y">${song.year}</div><div><div class="t">${esc(song.title)}</div><div class="a">${esc(song.artist)}</div></div></div>`;
}

function slotHTML(i, mode, s) {
  const marks = [];
  const showTentative = s.phase === 'listen' && (!isNet() || meIdx() === s.active);
  if (s.phase === 'challenge' || showTentative) {
    if (s.placement === i) marks.push(avatar(s.active, s.teams[s.active].name));
    if (s.challenge && s.challenge.slot === i) marks.push(avatar(s.challenge.team, s.teams[s.challenge.team].name));
  }
  const can = mode && !(mode === 'challenge' && i === s.placement);
  return `<div class="slot-wrap"><button class="slot ${marks.length ? 'has' : ''}" aria-label="Position ${i + 1}" ${can ? `data-act="${mode}" data-i="${i}"` : 'disabled'}>${marks.join('') || (can ? I.plus : '')}</button><i class="tick"></i></div>`;
}

function boardHTML(s) {
  const t = s.teams[s.active];
  const tl = t.timeline;
  const interactive = s.phase === 'listen' || s.phase === 'challenge';
  const mine = !isNet() || meIdx() === s.active;
  const canChallenge = !isNet() || ui.challengeTeam === meIdx();
  const mode =
    s.phase === 'listen' ? (mine ? 'place' : null) : s.phase === 'challenge' && !s.challenge && ui.challengeTeam !== null && canChallenge ? 'challenge' : null;
  let track = '';
  for (let i = 0; i <= tl.length; i++) {
    track += interactive ? slotHTML(i, mode, s) : '<span class="gap"><i class="tick"></i></span>';
    if (i < tl.length) track += card(s.songs[tl[i]]);
  }
  return `<section class="board">
    <div class="board-head"><h3>${avatar(s.active, t.name)}Zeitleiste von ${esc(t.name)}</h3>
      <div class="tray" title="${t.tokens} Token">${coins(t.tokens)}</div></div>
    <div class="rail">
      <button class="edge" data-act="scroll" data-d="-1" aria-label="Nach links">‹‹‹</button>
      <div class="track" id="track">${track}</div>
      <button class="edge" data-act="scroll" data-d="1" aria-label="Nach rechts">›››</button>
    </div>
    <div class="swipe"><span>‹‹‹</span>SWIPE<span>›››</span></div>
  </section>`;
}

function scoreHTML(s) {
  return `<div class="score">${s.teams
    .map(
      (t, i) =>
        `<div class="chip ${i === s.active ? 'act' : ''}" style="--pc:${pc(i)}">${avatar(i, t.name)}
          <div class="who"><b>${esc(t.name)}</b><div class="bar"><i style="width:${Math.min(100, (t.timeline.length / WIN_CARDS) * 100)}%"></i></div>
          <span class="meta">${t.timeline.length}/${WIN_CARDS} Karten</span></div>
          <div class="coins" title="${t.tokens} Token">${coins(t.tokens, Math.min(t.tokens, 6))}</div></div>`
    )
    .join('')}</div>`;
}

function resultHTML(s) {
  const r = s.result;
  const a = esc(s.teams[s.active].name);
  const c = s.challenge ? esc(s.teams[s.challenge.team].name) : '';
  let h = '';
  if (r.activeCorrect) h += `<div class="msg ok">${I.ok}<span>Richtig! ${a} bekommt die Karte.</span></div>`;
  else if (r.awardedTo !== null) h += `<div class="msg bad">${I.bad}<span>${a} lag falsch, ${c} lag richtig und bekommt die Karte.</span></div>`;
  else h += `<div class="msg bad">${I.bad}<span>${a} lag falsch${s.challenge ? `, ${c} ebenfalls` : ''}. Die Karte verfällt.</span></div>`;
  if (s.winner !== null) h += `<div class="msg win">${I.trophy}<span>${esc(s.teams[s.winner].name)} gewinnt mit ${WIN_CARDS} Karten!</span></div>`;
  return h;
}

const delayMs = () => (state && state.revealDelay) ?? 5000;
const waitLeft = () => {
  if (!state || state.phase !== 'challenge') return 0;
  const at = ui.role === 'player' ? ui.revealAt : (state.lockedAt ?? 0) + delayMs();
  return Math.max(0, at - Date.now());
};
function countdownHTML() {
  const left = waitLeft();
  const pct = delayMs() > 0 ? Math.min(100, (1 - left / delayMs()) * 100) : 100;
  return `<div class="cd" id="cd"><i style="width:${pct}%"></i><span>${left > 0 ? `Bedenkzeit: ${Math.ceil(left / 1000)} s` : 'Bedenkzeit vorbei'}</span></div>`;
}

function claimHTML(s) {
  const sk = s.skipped;
  if (!sk || s.phase === 'ended') return '';
  const net_ = isNet();
  const me = meIdx();
  const by = esc(s.teams[sk.by].name);
  const disc = `<span style="width:34px;flex:none">${vinyl('', '#ff7ab8', true)}</span>`;
  if (!sk.claim) {
    const cands = !net_
      ? s.teams.filter((x) => x.id !== sk.by && x.tokens >= 1)
      : s.teams.filter((x) => x.id === me && x.id !== sk.by && x.tokens >= 1);
    return `<div class="msg claim">${disc}<span>${by} hat einen Song übersprungen. Wer Titel und Interpret kennt, kann ihn für 1 Token ergattern.</span></div>
      ${cands.length ? `<div class="row">${cands.map((x) => `<button data-act="claim" data-t="${x.id}">${avatar(x.id, x.name)}Song ergattern${net_ ? '' : `: ${esc(x.name)}`} (1 Token)</button>`).join('')}</div>` : ''}`;
  }
  const who = esc(s.teams[sk.claim.team].name);
  const song = s.songs[sk.id];
  if (sk.claim.ok === null) {
    const judge = !net_ || me !== sk.claim.team;
    return `<div class="msg claim">${disc}<span>${who} versucht, den übersprungenen Song zu nennen (Titel und Interpret).</span></div>
      ${judge && song ? `<div class="panel"><p class="hint">Hat ${who} es richtig genannt?</p>
        <div><b>${esc(song.title)}</b> · ${esc(song.artist)} · ${song.year}</div>
        <div class="row"><button class="primary" data-act="claimok">Richtig</button><button data-act="claimno">Falsch</button></div></div>` : ''}`;
  }
  const info = song ? ` Der Song war „${esc(song.title)}“ von ${esc(song.artist)} (${song.year}).` : '';
  return sk.claim.ok
    ? `<div class="msg ok">${I.ok}<span>${who} hat den übersprungenen Song erraten und bekommt die Karte.${info}</span></div>`
    : `<div class="msg bad">${I.bad}<span>${who} lag falsch. Der übersprungene Song verfällt.${info}</span></div>`;
}

function fieldHTML() {
  const s = state;
  const t = s.teams[s.active];
  const net_ = isNet();
  const me = meIdx();
  const iAmActive = !net_ || me === s.active;
  const owner = ui.role !== 'player'; // dieses Gerät darf die Partie neu starten
  const name = esc(t.name);
  let h = scoreHTML(s);

  if (s.phase === 'ended') {
    const won = s.winner !== null && s.teams[s.winner].timeline.length >= WIN_CARDS;
    const w = s.winner === null ? 'Unentschieden' : `${esc(s.teams[s.winner].name)} gewinnt`;
    const lastClaim = s.skipped && s.skipped.claim && s.skipped.claim.ok !== null ? claimHTML({ ...s, phase: 'x' }) : '';
    return h + lastClaim + `<div class="msg win">${I.trophy}<span>${won ? `${w} mit ${WIN_CARDS} Karten!` : `Alle Songs gespielt: ${w}.`}</span></div>${owner ? '<div class="row"><button class="primary" data-act="reset">Neue Partie</button></div>' : ''}`;
  }

  h += claimHTML(s);

  const title = net_ && iAmActive ? 'Du bist dran' : `${name} ist dran`;
  if (s.phase === 'listen' || s.phase === 'challenge') {
    const sub =
      s.phase === 'challenge' ? 'Festgelegt. Die anderen haben jetzt Bedenkzeit.'
      : !net_ ? 'Zuhören, ein Feld wählen (änderbar) und festlegen.'
      : iAmActive ? 'Hör zu, wähle ein Feld (du kannst es ändern) und tippe dann auf „Festlegen“.'
      : `Hör zu. ${name} legt die Platte gleich ab.`;
    h += `<div class="stage"><div class="mystery ${ui.playing ? 'spin' : ''}">${vinyl('', pc(s.active), true)}</div>
      <div><h2>${title}</h2><p class="sub">${sub}</p></div></div>`;
  } else {
    h += `<h2 style="font-size:1.5rem">${title}</h2>`;
  }

  if (s.phase === 'listen') {
    h += boardHTML(s);
    if (iAmActive) {
      h += `<div class="row">
        <button class="primary" data-act="lock" ${s.placement === null ? 'disabled' : ''} style="flex:1;min-height:60px;font-size:1.2rem">Auswahl festlegen</button>
        <button data-act="skip" ${t.tokens < 1 ? 'disabled' : ''}>Song überspringen (1 Token)</button></div>`;
    }
  } else if (s.phase === 'challenge') {
    h += boardHTML(s);
    h += countdownHTML();
    if (!s.challenge) {
      const others = !net_
        ? s.teams.filter((x) => x.id !== s.active && x.tokens >= 1)
        : s.teams.filter((x) => x.id === me && x.id !== s.active && x.tokens >= 1);
      if (ui.challengeTeam !== null) h += `<p class="hint">${esc(s.teams[ui.challengeTeam].name)}: ein anderes Feld wählen.</p>`;
      else h += `<p class="hint">${others.length ? 'Wer anderer Meinung ist, kann jetzt mit 1 Token Einspruch erheben.' : 'Warte auf das Aufdecken.'}</p>`;
      h += `<div class="row">${others
        .map(
          (x) =>
            `<button class="tab ${ui.challengeTeam === x.id ? 'on' : ''}" data-act="chteam" data-t="${x.id}">${avatar(x.id, x.name)}Einspruch${net_ ? '' : `: ${esc(x.name)}`} (1 Token)</button>`
        )
        .join('')}</div>`;
    } else {
      h += `<p class="hint">Einspruch von ${esc(s.teams[s.challenge.team].name)} ist gesetzt.</p>`;
    }
    if (iAmActive) {
      const left = waitLeft();
      h += `<div class="row"><button class="primary" id="revealbtn" data-act="reveal" ${left > 0 ? 'disabled' : ''} style="flex:1;min-height:60px;font-size:1.2rem">${left > 0 ? `Aufdecken in ${Math.ceil(left / 1000)} s` : 'Aufdecken'}</button></div>`;
    } else h += `<p class="hint">${name} deckt nach der Bedenkzeit auf.</p>`;
  } else if (s.phase === 'revealed') {
    const song = s.songs[s.current];
    h += `<div class="reveal" style="--c:var(${decadeVar(song.year)})"><div class="y">${song.year}</div><div class="t">${esc(song.title)}</div><div class="a">${esc(song.artist)}</div></div>`;
    h += resultHTML(s);
    h += boardHTML(s);
    const canJudge = !net_ || me !== s.active;
    h += `<div class="row">
      ${canJudge ? `<button data-act="naming" ${s.namingConfirmed ? 'disabled' : ''}>Titel &amp; Interpret richtig genannt? (+1 Token für ${name})</button>` : ''}
      ${s.winner !== null && owner ? '<button class="primary" data-act="reset">Neue Partie</button>' : ''}
    </div>`;
  }
  h += djBlockHTML();
  return h;
}

function render() {
  const old = document.getElementById('track');
  const left = old ? old.scrollLeft : 0;
  renderBar();
  $('#app').innerHTML =
    ui.role === 'player' ? playerHTML()
    : !state ? (ui.role === 'host' ? lobbyHTML() : setupHTML())
    : fieldHTML();
  const nu = document.getElementById('track');
  if (nu) nu.scrollLeft = left;
}

/* ---------- Mehrgeräte-Modus ---------- */

const withRand = (a) => (a.type === 'SKIP' || a.type === 'NEXT' ? { ...a, r: Math.random() } : a);

function perform(a) {
  if (ui.role === 'player') {
    if (conn) conn.send({ t: 'act', a });
    ui.challengeTeam = null;
    render();
  } else if (ui.role === 'host') {
    const b = playerAction(state, 0, a); // der Host ist Spieler 0 und unterliegt denselben Regeln
    if (b) dispatch(withRand(b));
  } else dispatch(withRand(a));
}

const persistRoom = () =>
  store.set('zs-room', ui.room.code ? { code: ui.room.code, players: ui.room.players.map(({ pid, name }) => ({ pid, name })) } : null);

function pushAll() {
  if (!room) return;
  room.each((pid) => {
    const idx = ui.room.players.findIndex((x) => x.pid === pid);
    return state
      ? { t: 'view', s: viewFor(state, Date.now(), idx), you: idx, play: nowPlayingOf(state), source: ui.source, cid: shareCid() }
      : { t: 'lobby', names: ui.room.players.map((x) => x.name), you: idx, source: ui.source, cid: shareCid() };
  });
}

// Die Client-ID ist kein Geheimnis; der Host verteilt sie, damit Mitspieler sie nicht abtippen müssen.
const shareCid = () => (ui.source === 'spotify' ? sp.getClientId() : '');
function adoptCid(cid) {
  if (cid && !sp.isConnected() && sp.getClientId() !== cid) sp.setClientId(cid);
}

function openRoom(code, retries = 4) {
  ui.role = 'host';
  ui.me = 0;
  if (!ui.room.players.some((p) => p.pid === 'host')) ui.room.players.unshift({ pid: 'host', name: ui.hostName.trim() || 'Spieler 1' });
  ui.room.code = code;
  ui.room.status = 'Verbinde mit dem Vermittler …';
  persistRoom();
  render();
  room = net.hostRoom(code, {
    onOpen: () => { ui.room.status = ''; render(); },
    onError: (e) => {
      if (e.type === 'unavailable-id' && retries > 0) {
        try { room.close(); } catch {}
        setTimeout(() => openRoom(code, retries - 1), 2500);
      } else {
        ui.room.status = `Verbindung zum Vermittler fehlgeschlagen (${e.type || 'Fehler'}). Internet prüfen.`;
        render();
      }
    },
    onJoin: (pid, name) => {
      let p = ui.room.players.find((x) => x.pid === pid);
      if (!p) {
        if (state) return room.send(pid, { t: 'err', msg: 'Das Spiel läuft schon.', fatal: true });
        if (ui.room.players.length >= 6) return room.send(pid, { t: 'err', msg: 'Der Raum ist voll.', fatal: true });
        p = { pid, name: name || `Spieler ${ui.room.players.length + 1}` };
        ui.room.players.push(p);
        persistRoom();
      }
      pushAll();
      render();
    },
    onMessage: (pid, m) => {
      if (m.t !== 'act' || !state) return;
      const a = playerAction(state, ui.room.players.findIndex((x) => x.pid === pid), m.a);
      if (!a) return;
      dispatch(withRand(a));
    },
    onLeave: () => { render(); },
  });
}

function closeRoom() {
  try { room && room.close(); } catch {}
  room = null;
  ui.room = { code: '', players: [], status: '' };
  persistRoom();
  ui.role = 'local';
  ui.me = null;
  setNowPlaying(null, false);
  state = null;
  save();
  render();
}

function joinGame(code, name) {
  ui.role = 'player';
  state = null;
  const pid = store.get('zs-pid') || (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
  store.set('zs-pid', pid);
  ui.join = { ...ui.join, code, name, msg: 'Verbinde …', active: true, connected: false, lobby: [] };
  store.set('zs-join', { code, name });
  if (conn) conn.close();
  let everOpen = false;
  const c = (conn = net.joinRoom(code, {
    pid,
    name,
    onOpen: () => { everOpen = true; ui.join.connected = true; ui.join.msg = ''; render(); },
    onClose: () => {
      ui.join.connected = false;
      ui.join.msg = 'Verbindung getrennt. Verbinde neu …';
      render();
      setTimeout(() => conn === c && c.reconnect(), 3000);
    },
    onError: (e) => {
      if (e.type === 'peer-unavailable' && !everOpen) {
        leaveGame(false);
        ui.join.msg = 'Diesen Raum gibt es nicht. Code prüfen.';
      } else {
        ui.join.msg = 'Verbindungsproblem (' + (e.type || 'Fehler') + '). Verbinde neu …';
        setTimeout(() => conn === c && c.reconnect(), 3000);
      }
      render();
    },
    onData: (m) => {
      if (m.t === 'view') {
        const prev = state;
        state = m.s;
        ui.join.source = m.source || 'tones';
        adoptCid(m.cid);
        setNowPlaying(m.play || null, true);
        ui.me = m.you;
        ui.revealAt = Date.now() + (m.s.wait ?? 0);
        if (!prev || prev.phase !== m.s.phase || m.s.challenge) ui.challengeTeam = null;
        ui.join.connected = true;
        ui.join.msg = '';
      } else if (m.t === 'lobby') {
        state = null;
        ui.me = m.you;
        ui.join.lobby = m.names;
        ui.join.source = m.source || 'tones';
        adoptCid(m.cid);
        ui.join.connected = true;
        ui.join.msg = '';
      } else if (m.t === 'err') {
        ui.join.msg = m.msg;
        if (m.fatal) leaveGame(false);
      }
      render();
    },
  }));
  render();
}

function leaveGame(clearName = true) {
  if (conn) conn.close();
  conn = null;
  store.set('zs-join', null);
  state = null;
  ui.me = null;
  setNowPlaying(null, false);
  ui.join = { ...ui.join, active: false, connected: false, lobby: [], msg: clearName ? '' : ui.join.msg };
  render();
}

/* ---------- Ereignisse ---------- */

function startYearCheck() {
  if (ui.yr.running) return;
  const ctrl = new AbortController();
  ui.yr = { running: true, done: 0, total: ui.sp.songs.filter((x) => !x.checked).length, ctrl, msg: '' };
  render();
  yr.checkAll(ui.sp.songs, {
    signal: ctrl.signal,
    onProgress: (d, t, cur) => { ui.yr.done = d; ui.yr.total = t; ui.sp.songs = cur; sp.saveSongs(cur); if (d % 3 === 0) render(); },
  })
    .then((r) => { ui.sp.songs = r; sp.saveSongs(r); ui.yr = { ...ui.yr, running: false, msg: ctrl.signal.aborted ? 'Abgebrochen. Der Rest kann später geprüft werden.' : '' }; render(); })
    .catch((err) => { ui.yr = { ...ui.yr, running: false, msg: err.message || 'Prüfung fehlgeschlagen. Internet prüfen.' }; render(); });
}

function loadPlaylist() {
  ui.sp.msg = 'Lade …';
  render();
  sp.importPlaylist(ui.sp.plUrl)
    .then((r) => {
      ui.sp.songs = r.songs;
      ui.sp.msg = `${r.songs.length} Songs übernommen, ${r.skipped} ohne Jahr oder lokal übersprungen, ${r.suspect} von Samplern (Jahr evtl. falsch).`;
      render();
      if (r.songs.length) startYearCheck(); // Jahre automatisch prüfen
    })
    .catch((err) => { ui.sp.msg = err.message; render(); });
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  const i = Number(el.dataset.i);
  switch (act) {
    case 'view': ui.view = el.dataset.v; render(); break;
    case 'start': {
      unlockAudio();
      const names = ui.role === 'host'
        ? ui.room.players.map((p) => p.name)
        : [...document.querySelectorAll('[data-name]')].map((x, k) => x.value.trim() || `Spieler ${k + 1}`);
      if (ui.role !== 'host') ui.names = names;
      const rands = Array.from({ length: names.length + 1 }, Math.random);
      dispatch({ type: 'START', songs: songsForGame(), teamNames: names, rands, delay: Number(store.get('zs-delay') ?? 5000) });
      ui.view = 'field';
      render();
      break;
    }
    case 'addp': case 'delp': {
      ui.names = [...document.querySelectorAll('[data-name]')].map((x) => x.value);
      if (act === 'addp' && ui.names.length < 6) ui.names.push(`Spieler ${ui.names.length + 1}`);
      if (act === 'delp' && ui.names.length > 2) ui.names.pop();
      render();
      break;
    }
    case 'scroll': { const tr = document.getElementById('track'); if (tr) tr.scrollBy({ left: Number(el.dataset.d) * 280, behavior: 'smooth' }); break; }
    case 'place': perform({ type: 'PLACE', slot: i }); break;
    case 'chteam': ui.challengeTeam = ui.challengeTeam === Number(el.dataset.t) ? null : Number(el.dataset.t); render(); break;
    case 'challenge': {
      const team = ui.challengeTeam;
      perform({ type: 'CHALLENGE', team, slot: i });
      break;
    }
    case 'lock': perform({ type: 'LOCK' }); break;
    case 'reveal': perform({ type: 'REVEAL' }); break;
    case 'naming': perform({ type: 'CONFIRM_NAMING' }); break;
    case 'skip': perform({ type: 'SKIP' }); break;
    case 'play': unlockAudio(); setMediaSession(); playCurrent(); break;
    case 'pause': pauseCurrent(); break;
    case 'source':
      ui.source = el.dataset.v;
      try { localStorage.setItem('zs-source', ui.source); } catch {}
      render();
      break;
    case 'spconnect': sp.login().catch((err) => { ui.sp.msg = err.message; render(); }); break;
    case 'spdisconnect': sp.disconnect(); ui.sp.devices = []; render(); break;
    case 'spdevs': refreshDevices(); break;
    case 'sploadpl': loadPlaylist(); break;
    case 'yrcheck': startYearCheck(); break;
    case 'mkreconnect': sp.login({ create: true }).catch((err) => { ui.sp.msg = err.message; render(); }); break;
    case 'mkpreset': {
      const p = PRESETS.find((x) => x.id === el.dataset.id);
      if (!p || ui.mk.running) break;
      ui.mk = { running: true, done: 0, total: p.songs.length, msg: '', url: '' };
      render();
      sp.createPlaylist(p.name, p.songs, (d, t) => { ui.mk.done = d; ui.mk.total = t; if (d % 5 === 0) render(); })
        .then((r) => {
          ui.sp.songs = r.songs;
          sp.saveSongs(r.songs);
          ui.mk = { running: false, done: 0, total: 0, url: r.url, msg: `${r.songs.length} Songs angelegt${r.missing.length ? `, ${r.missing.length} nicht gefunden` : ''}.` };
          render();
          startYearCheck();
        })
        .catch((err) => {
          const perm = err.status === 401 || err.status === 403;
          ui.mk = { running: false, done: 0, total: 0, url: '', msg: perm ? 'Spotify lehnt das Anlegen ab. Neu mit Playlist-Rechten verbinden (Trennen, dann „Mit Playlist-Rechten neu verbinden“).' : err.message };
          render();
        });
      break;
    }
    case 'yrstop': ui.yr.ctrl && ui.yr.ctrl.abort(); break;
    case 'yrapply': ui.sp.songs = yr.applyEarlier(ui.sp.songs); sp.saveSongs(ui.sp.songs); render(); break;
    case 'yrdel': ui.sp.songs = yr.removeSong(ui.sp.songs, el.dataset.id); sp.saveSongs(ui.sp.songs); render(); break;
    case 'next': nextSong(); break;
    case 'reset':
      if (window.confirm('Partie wirklich beenden und neu starten?')) {
        state = null;
        setNowPlaying(null, false);
        ui.view = 'field';
        save();
        if (ui.role === 'host') pushAll();
        render();
      }
      break;
    case 'claim': perform({ type: 'CLAIM', team: Number(el.dataset.t) }); break;
    case 'claimok': perform({ type: 'RESOLVE_CLAIM', ok: true }); break;
    case 'claimno': perform({ type: 'RESOLVE_CLAIM', ok: false }); break;
    case 'mode': ui.mode = el.dataset.v; render(); break;
    case 'host-open': unlockAudio(); openRoom(newCode()); break;
    case 'closeroom':
      if (window.confirm('Raum wirklich schließen?')) closeRoom();
      break;
    case 'kick':
      ui.room.players = ui.room.players.filter((p) => p.pid !== el.dataset.pid);
      if (room) room.send(el.dataset.pid, { t: 'err', msg: 'Du wurdest entfernt.', fatal: true });
      persistRoom();
      pushAll();
      render();
      break;
    case 'join-go': {
      const code = cleanCode(ui.join.code);
      const name = ui.join.name.trim();
      if (code.length !== 4) { ui.join.msg = 'Der Raumcode hat 4 Buchstaben.'; render(); break; }
      if (!name) { ui.join.msg = 'Bitte einen Namen eingeben.'; render(); break; }
      unlockAudio();
      joinGame(code, name);
      break;
    }
    case 'leave': leaveGame(); break;
  }
});

['play', 'pause', 'ended'].forEach((ev) =>
  audio.addEventListener(ev, () => {
    if (state) render();
  })
);

async function refreshDevices() {
  try {
    ui.sp.devices = await sp.devices();
    ui.sp.msg = ui.sp.devices.length ? '' : 'Kein Gerät gefunden. Spotify auf dem Gerät öffnen und kurz etwas abspielen.';
  } catch (err) {
    ui.sp.msg = err.message;
  }
  render();
}

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.matches('[data-name]')) ui.names[Number(t.dataset.name)] = t.value;
  else if (t.matches('[data-hostname]')) ui.hostName = t.value;
  else if (t.matches('[data-jcode]')) { ui.join.code = cleanCode(t.value); t.value = ui.join.code; }
  else if (t.matches('[data-jname]')) ui.join.name = t.value;
  else if (t.matches('[data-cid]')) sp.setClientId(t.value);
  else if (t.matches('[data-pl]')) {
    ui.sp.plUrl = t.value;
    // Link eingefügt: sofort laden (und danach Jahre prüfen)
    if (e.inputType === 'insertFromPaste' && sp.parsePlaylistId(t.value)) loadPlaylist();
  }
});
document.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('.yearlist')) ui.yrOpen = e.target.open; }, true);
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-dev]')) { sp.setDevice(e.target.value); render(); }
  else if (e.target.matches('[data-yr]')) {
    ui.sp.songs = yr.setYear(ui.sp.songs, e.target.dataset.yr, e.target.value);
    sp.saveSongs(ui.sp.songs);
    render();
  }
});

setInterval(() => {
  if (!state || state.phase !== 'challenge') return;
  const left = waitLeft();
  const bar = document.querySelector('#cd i');
  const txt = document.querySelector('#cd span');
  const btn = document.getElementById('revealbtn');
  if (bar) bar.style.width = Math.min(100, (1 - left / delayMs()) * 100) + '%';
  if (txt) txt.textContent = left > 0 ? `Bedenkzeit: ${Math.ceil(left / 1000)} s` : 'Bedenkzeit vorbei';
  if (btn) {
    if (left > 0) btn.textContent = `Aufdecken in ${Math.ceil(left / 1000)} s`;
    else if (btn.disabled) render();
  }
}, 200);

(function boot() {
  const url = new URLSearchParams(location.search);
  const roomCode = cleanCode(url.get('raum'));
  const savedRoom = store.get('zs-room');
  const savedJoin = store.get('zs-join');
  if (roomCode) {
    ui.role = 'player';
    state = null;
    ui.join.code = roomCode;
    if (savedJoin && savedJoin.code === roomCode) joinGame(roomCode, savedJoin.name);
  } else if (savedRoom) {
    ui.room.players = savedRoom.players.map((p) => ({ ...p }));
    openRoom(savedRoom.code);
  } else if (savedJoin) {
    ui.role = 'player';
    state = null;
    joinGame(savedJoin.code, savedJoin.name);
  }
})();

setNowPlaying(nowPlayingOf(state), false);
setMediaSession();
render();
sp.handleRedirect()
  .then((m) => { if (m) { ui.source = 'spotify'; ui.sp.msg = m; if (sp.isConnected()) refreshDevices(); else render(); } })
  .catch((err) => { ui.sp.msg = err.message; render(); });
