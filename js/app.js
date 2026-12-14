import { reduce, WIN_CARDS } from './rules.js';
import { SAMPLE_SONGS } from './sample.js';
import { toneUrl } from './tones.js';
import * as sp from './spotify.js';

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
    state ? localStorage.setItem(KEY, JSON.stringify(state)) : localStorage.removeItem(KEY);
  } catch {}
}

let state = load();
const ui = {
  view: 'field', challengeTeam: null, names: ['Spieler 1', 'Spieler 2'],
  source: (() => { try { return localStorage.getItem('zs-source') || 'tones'; } catch { return 'tones'; } })(),
  sp: { songs: sp.loadSongs(), devices: [], msg: '', plUrl: '' },
  playing: false, err: '',
};
const audio = new Audio();
let loadedId = null;

const uriOf = (id) => (state && id && state.songs[id] ? state.songs[id].uri : undefined);

function syncAudio() {
  const id = state && state.current;
  if (id === loadedId) return;
  audio.pause();
  if (loadedId && uriOf(loadedId)) sp.pause().catch(() => {});
  sp.forget();
  ui.playing = false;
  loadedId = id;
  if (id && !uriOf(id)) audio.src = toneUrl(id);
  else audio.removeAttribute('src');
}

async function playCurrent() {
  if (!state || !state.current) return;
  ui.err = '';
  try {
    const uri = uriOf(state.current);
    if (uri) await sp.play(uri);
    else await audio.play();
    ui.playing = true;
  } catch {
    ui.err = uriOf(state.current)
      ? 'Wiedergabe nicht möglich. Spotify-Gerät prüfen (Premium nötig, Spotify auf dem Gerät geöffnet).'
      : 'Wiedergabe nicht möglich.';
  }
  render();
}

async function pauseCurrent() {
  try {
    if (state && uriOf(state.current)) await sp.pause();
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
  const next = reduce(state, action);
  if (next === state) return false;
  state = next;
  ui.challengeTeam = null;
  save();
  syncAudio();
  render();
  return true;
}

function nextSong() {
  if (state && state.phase === 'revealed' && state.winner === null) {
    if (dispatch({ type: 'NEXT', r: Math.random() })) playCurrent();
  }
}

/* ---------- Ansichten ---------- */

function renderBar() {
  $('#bar').innerHTML = state
    ? `<span class="brand">ZEITSTRAHL</span>
       <button class="tab ${ui.view === 'dj' ? 'on' : ''}" data-act="view" data-v="dj">DJ</button>
       <button class="tab ${ui.view === 'field' ? 'on' : ''}" data-act="view" data-v="field">Spielfeld</button>
       <button data-act="reset">Neu</button>`
    : '<span class="brand">ZEITSTRAHL</span>';
}

const minSongs = () => ui.names.length + 1;
const canStart = () => ui.source === 'tones' || (ui.sp.songs.length >= minSongs() && !!sp.getDevice());

function spotifySetupHTML() {
  const x = ui.sp;
  let h = `<p class="hint">Die App schickt nur Befehle an ein Spotify-Gerät (Premium nötig). Titel und Interpret werden nie angezeigt.
    Spiele auf einem anderen Gerät als diesem (z. B. Lautsprecher oder zweites Handy), sonst zeigt die Spotify-App den Song.</p>
    <label>Client-ID aus dem Spotify-Developer-Dashboard</label>
    <input type="text" data-cid value="${esc(sp.getClientId())}" autocomplete="off">
    <p class="hint">Dort als Redirect-URI eintragen:<br><code>${esc(sp.redirectUri())}</code></p>`;
  if (!sp.isConnected()) {
    h += `<div class="row"><button class="primary" data-act="spconnect">Mit Spotify verbinden</button></div>`;
  } else {
    h += `<label>Playlist-Link</label><input type="text" data-pl value="${esc(x.plUrl)}" autocomplete="off">
      <div class="row"><button data-act="sploadpl">Playlist laden</button>
      <button data-act="spdevs">Geräte suchen</button>
      <button data-act="spdisconnect">Trennen</button></div>
      <p class="hint">${x.songs.length} Songs geladen (mindestens ${minSongs()} nötig).</p>
      <label>Wiedergabegerät</label>
      <select data-dev>${'<option value="">– wählen –</option>' + x.devices.map((d) => `<option value="${esc(d.id)}" ${d.id === sp.getDevice() ? 'selected' : ''}>${esc(d.name)} (${esc(d.type)})</option>`).join('')}</select>`;
  }
  if (x.msg) h += `<div class="msg">${esc(x.msg)}</div>`;
  return h;
}

function setupHTML() {
  return `<h2>Neue Partie</h2>
    <div class="row">
      <button class="tab ${ui.source === 'tones' ? 'on' : ''}" data-act="source" data-v="tones">Testtöne</button>
      <button class="tab ${ui.source === 'spotify' ? 'on' : ''}" data-act="source" data-v="spotify">Spotify</button>
    </div>
    ${ui.source === 'spotify' ? spotifySetupHTML() : `<p class="hint">Erfundene Beispiel-Songs mit Testtönen (${SAMPLE_SONGS.length} Songs).</p>`}
    ${ui.names.map((n, i) => `<label>Spieler ${i + 1}</label><input type="text" data-name="${i}" value="${esc(n)}">`).join('')}
    <div class="row">
      <button data-act="addp" ${ui.names.length >= 6 ? 'disabled' : ''}>+ Spieler</button>
      <button data-act="delp" ${ui.names.length <= 2 ? 'disabled' : ''}>− Spieler</button>
      <button class="primary" data-act="start" ${canStart() ? '' : 'disabled'}>Spiel starten</button></div>`;
}

function djHTML() {
  const s = state;
  const playing = ui.playing;
  const status =
    s.phase === 'ended' ? 'Keine Songs mehr' : s.winner !== null ? 'Spiel beendet' : playing ? 'Song läuft' : 'Pausiert';
  const canNext = s.phase === 'revealed' && s.winner === null;
  return `<div class="dj">
    <div class="status">${status}</div>
    <div class="row"><button class="big primary" data-act="play" ${s.current ? '' : 'disabled'}>▶ Play</button>
    <button class="big" data-act="pause" ${s.current ? '' : 'disabled'}>⏸ Pause</button></div>
    <button class="big" data-act="next" ${canNext ? '' : 'disabled'}>⏭ Nächster Song</button>
    ${ui.err ? `<div class="msg bad">${esc(ui.err)}</div>` : ''}
    <p class="hint" style="text-align:center">${canNext ? '' : 'Nächster Song ist erst nach dem Aufdecken möglich.'}</p>
  </div>`;
}

function card(song) {
  return `<div class="card"><div class="y">${song.year}</div><div class="t">${esc(song.title)}</div><div class="a">${esc(song.artist)}</div></div>`;
}

function slotHTML(i, mode, s) {
  const marks = [];
  if (s.phase === 'challenge') {
    if (s.placement === i) marks.push(`<span class="mark a">${esc(s.teams[s.active].name)}</span>`);
    if (s.challenge && s.challenge.slot === i) marks.push(`<span class="mark c">${esc(s.teams[s.challenge.team].name)}</span>`);
  }
  const can = mode && !(mode === 'challenge' && i === s.placement);
  return `<button class="slot ${marks.length ? 'has' : ''}" ${can ? `data-act="${mode}" data-i="${i}"` : 'disabled'}>${marks.join('') || (can ? '＋' : '')}</button>`;
}

function timelineHTML(s) {
  const tl = s.teams[s.active].timeline;
  const interactive = s.phase === 'listen' || s.phase === 'challenge';
  const mode =
    s.phase === 'listen' ? 'place' : s.phase === 'challenge' && !s.challenge && ui.challengeTeam !== null ? 'challenge' : null;
  let h = '<div class="tl">';
  for (let i = 0; i <= tl.length; i++) {
    if (interactive) h += slotHTML(i, mode, s);
    if (i < tl.length) h += card(s.songs[tl[i]]);
  }
  return h + '</div>';
}

function scoreHTML(s) {
  return `<div class="score">${s.teams
    .map(
      (t, i) =>
        `<div class="chip ${i === s.active ? 'act' : ''}"><b>${esc(t.name)}</b><span>${t.timeline.length}/${WIN_CARDS} Karten · ${t.tokens} Token</span></div>`
    )
    .join('')}</div>`;
}

function resultHTML(s) {
  const r = s.result;
  const a = esc(s.teams[s.active].name);
  const c = s.challenge ? esc(s.teams[s.challenge.team].name) : '';
  let h = '';
  if (r.activeCorrect) h += `<div class="msg ok">Richtig! ${a} bekommt die Karte.</div>`;
  else if (r.awardedTo !== null) h += `<div class="msg bad">${a} lag falsch – ${c} lag richtig und bekommt die Karte.</div>`;
  else h += `<div class="msg bad">${a} lag falsch${s.challenge ? `, ${c} ebenfalls` : ''}. Die Karte verfällt.</div>`;
  if (s.winner !== null) h += `<div class="msg win">🏆 ${esc(s.teams[s.winner].name)} gewinnt mit ${WIN_CARDS} Karten!</div>`;
  return h;
}

function fieldHTML() {
  const s = state;
  const t = s.teams[s.active];
  let h = scoreHTML(s);

  if (s.phase === 'ended') {
    const w = s.winner === null ? 'Unentschieden' : `${esc(s.teams[s.winner].name)} gewinnt`;
    return h + `<div class="msg win">Alle Songs gespielt – ${w}.</div><div class="row"><button class="primary" data-act="reset">Neue Partie</button></div>`;
  }

  h += `<h2>${esc(t.name)} ist dran</h2>`;

  if (s.phase === 'listen') {
    h += `<p class="hint">Song im DJ-Modus abspielen, zuhören und die Position im Zeitstrahl wählen (＋).</p>`;
    h += timelineHTML(s);
    h += `<div class="row"><button data-act="skip" ${t.tokens < 1 ? 'disabled' : ''}>Song überspringen (1 Token)</button></div>`;
  } else if (s.phase === 'challenge') {
    h += timelineHTML(s);
    if (!s.challenge) {
      const others = s.teams.filter((x) => x.id !== s.active && x.tokens >= 1);
      if (ui.challengeTeam !== null) h += `<p class="hint">${esc(s.teams[ui.challengeTeam].name)}: andere Position wählen (＋).</p>`;
      else h += `<p class="hint">Position gesetzt. Ein Gegner kann jetzt mit 1 Token Einspruch erheben.</p>`;
      h += `<div class="row">${others
        .map(
          (x) =>
            `<button class="tab ${ui.challengeTeam === x.id ? 'on' : ''}" data-act="chteam" data-t="${x.id}">Einspruch: ${esc(x.name)} (1 Token)</button>`
        )
        .join('')}</div>`;
    } else {
      h += `<p class="hint">Einspruch von ${esc(s.teams[s.challenge.team].name)} ist gesetzt.</p>`;
    }
    h += `<div class="row"><button class="primary" data-act="reveal">Aufdecken</button></div>`;
  } else if (s.phase === 'revealed') {
    const song = s.songs[s.current];
    h += `<div class="reveal"><div class="y">${song.year}</div><div class="t">${esc(song.title)}</div><div class="a">${esc(song.artist)}</div></div>`;
    h += resultHTML(s);
    h += timelineHTML(s);
    h += `<div class="row">
      <button data-act="naming" ${s.namingConfirmed ? 'disabled' : ''}>Titel &amp; Interpret richtig genannt? (+1 Token für ${esc(t.name)})</button>
      ${s.winner === null ? '<button class="primary" data-act="nextfield">Nächster Song</button>' : '<button class="primary" data-act="reset">Neue Partie</button>'}
    </div>`;
  }
  return h;
}

function render() {
  renderBar();
  $('#app').innerHTML = !state ? setupHTML() : ui.view === 'dj' ? djHTML() : fieldHTML();
}

/* ---------- Ereignisse ---------- */

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  const i = Number(el.dataset.i);
  switch (act) {
    case 'view': ui.view = el.dataset.v; render(); break;
    case 'start': {
      const names = [...document.querySelectorAll('[data-name]')].map((x, k) => x.value.trim() || `Spieler ${k + 1}`);
      ui.names = names;
      const rands = Array.from({ length: names.length + 1 }, Math.random);
      dispatch({ type: 'START', songs: ui.source === 'spotify' ? ui.sp.songs : SAMPLE_SONGS, teamNames: names, rands });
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
    case 'place': dispatch({ type: 'PLACE', slot: i }); break;
    case 'chteam': ui.challengeTeam = ui.challengeTeam === Number(el.dataset.t) ? null : Number(el.dataset.t); render(); break;
    case 'challenge': {
      const team = ui.challengeTeam;
      dispatch({ type: 'CHALLENGE', team, slot: i });
      break;
    }
    case 'reveal': dispatch({ type: 'REVEAL' }); break;
    case 'naming': dispatch({ type: 'CONFIRM_NAMING' }); break;
    case 'skip': dispatch({ type: 'SKIP', r: Math.random() }); break;
    case 'nextfield': dispatch({ type: 'NEXT', r: Math.random() }); break;
    case 'play': setMediaSession(); playCurrent(); break;
    case 'pause': pauseCurrent(); break;
    case 'source':
      ui.source = el.dataset.v;
      try { localStorage.setItem('zs-source', ui.source); } catch {}
      render();
      break;
    case 'spconnect': sp.login().catch((err) => { ui.sp.msg = err.message; render(); }); break;
    case 'spdisconnect': sp.disconnect(); ui.sp.devices = []; render(); break;
    case 'spdevs': refreshDevices(); break;
    case 'sploadpl':
      ui.sp.msg = 'Lade …';
      render();
      sp.importPlaylist(ui.sp.plUrl)
        .then((r) => {
          ui.sp.songs = r.songs;
          ui.sp.msg = `${r.songs.length} Songs übernommen, ${r.skipped} ohne Jahr oder lokal übersprungen, ${r.suspect} von Samplern (Jahr evtl. falsch).`;
          render();
        })
        .catch((err) => { ui.sp.msg = err.message; render(); });
      break;
    case 'next': nextSong(); break;
    case 'reset':
      if (window.confirm('Partie wirklich beenden und neu starten?')) {
        audio.pause();
        state = null;
        loadedId = null;
        ui.view = 'field';
        save();
        render();
      }
      break;
  }
});

['play', 'pause', 'ended'].forEach((ev) =>
  audio.addEventListener(ev, () => {
    if (state && ui.view === 'dj') render();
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
  else if (t.matches('[data-cid]')) sp.setClientId(t.value);
  else if (t.matches('[data-pl]')) ui.sp.plUrl = t.value;
});
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-dev]')) { sp.setDevice(e.target.value); render(); }
});

syncAudio();
setMediaSession();
render();
sp.handleRedirect()
  .then((m) => { if (m) { ui.source = 'spotify'; ui.sp.msg = m; if (sp.isConnected()) refreshDevices(); else render(); } })
  .catch((err) => { ui.sp.msg = err.message; render(); });
