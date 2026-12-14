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
  $('#bar').innerHTML = state
    ? `${logo}
       <button class="tab ${ui.view === 'dj' ? 'on' : ''}" data-act="view" data-v="dj">${I.dj}DJ</button>
       <button class="tab ${ui.view === 'field' ? 'on' : ''}" data-act="view" data-v="field">${I.board}Spielfeld</button>
       <button data-act="reset">Neu</button>`
    : logo;
}

const minSongs = () => ui.names.length + 1;
const canStart = () => ui.source === 'tones' || (ui.sp.songs.length >= minSongs() && !!sp.getDevice());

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
      <div><label for="dev">Wiedergabegerät</label>
      <select id="dev" data-dev>${'<option value="">– wählen –</option>' + x.devices.map((d) => `<option value="${esc(d.id)}" ${d.id === sp.getDevice() ? 'selected' : ''}>${esc(d.name)} (${esc(d.type)})</option>`).join('')}</select></div>`;
  }
  if (x.msg) h += `<div class="msg">${esc(x.msg)}</div>`;
  return h;
}

function setupHTML() {
  return `<div class="hero">${vinyl('spin', '#ff6b57')}
      <div><h1>Zeitstrahl</h1><p>Eine Platte läuft verdeckt. Leg sie an die richtige Stelle deiner Zeitleiste.</p></div></div>
    <section class="panel"><h2>Songquelle</h2>
      <div class="seg">
        <button class="tab ${ui.source === 'tones' ? 'on' : ''}" data-act="source" data-v="tones">Testtöne</button>
        <button class="tab ${ui.source === 'spotify' ? 'on' : ''}" data-act="source" data-v="spotify">Spotify</button>
      </div>
      ${ui.source === 'spotify' ? spotifySetupHTML() : `<p class="hint">Erfundene Beispiel-Songs mit Testtönen (${SAMPLE_SONGS.length} Songs).</p>`}
    </section>
    <section class="panel"><h2>Spieler</h2>
      ${ui.names.map((n, i) => `<div class="player-in">${avatar(i, n)}<input type="text" aria-label="Spieler ${i + 1}" data-name="${i}" value="${esc(n)}"></div>`).join('')}
      <div class="row">
        <button data-act="addp" ${ui.names.length >= 6 ? 'disabled' : ''}>+ Spieler</button>
        <button data-act="delp" ${ui.names.length <= 2 ? 'disabled' : ''}>− Spieler</button>
      </div>
    </section>
    <div class="row"><button class="primary" data-act="start" ${canStart() ? '' : 'disabled'} style="flex:1;min-height:60px;font-size:1.2rem">Spiel starten</button></div>`;
}

function djHTML() {
  const s = state;
  const playing = ui.playing;
  const status =
    s.phase === 'ended' ? 'Keine Songs mehr' : s.winner !== null ? 'Spiel beendet' : playing ? 'Song läuft' : 'Pausiert';
  const canNext = s.phase === 'revealed' && s.winner === null;
  return `<div class="dj ${playing ? 'playing' : ''}">
    <div class="disc">${vinyl(playing ? 'spin' : '', '#ffc233', true)}</div>
    <div class="status"><span class="eq"><i></i><i></i><i></i><i></i></span>${status}</div>
    <div class="ctrl">
      <button class="primary" data-act="play" ${s.current ? '' : 'disabled'}>${I.play}Play</button>
      <button data-act="pause" ${s.current ? '' : 'disabled'}>${I.pause}Pause</button>
      <button class="wide" data-act="next" ${canNext ? '' : 'disabled'}>${I.next}Nächster Song</button>
    </div>
    ${ui.err ? `<div class="msg bad">${esc(ui.err)}</div>` : ''}
    <p class="hint">${canNext ? '' : 'Nächster Song ist erst nach dem Aufdecken möglich.'}</p>
  </div>`;
}

function card(song) {
  return `<div class="card" style="--c:var(${decadeVar(song.year)})"><div class="y">${song.year}</div><div><div class="t">${esc(song.title)}</div><div class="a">${esc(song.artist)}</div></div></div>`;
}

function slotHTML(i, mode, s) {
  const marks = [];
  if (s.phase === 'challenge') {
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
  const mode =
    s.phase === 'listen' ? 'place' : s.phase === 'challenge' && !s.challenge && ui.challengeTeam !== null ? 'challenge' : null;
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

function fieldHTML() {
  const s = state;
  const t = s.teams[s.active];
  let h = scoreHTML(s);

  if (s.phase === 'ended') {
    const w = s.winner === null ? 'Unentschieden' : `${esc(s.teams[s.winner].name)} gewinnt`;
    return h + `<div class="msg win">${I.trophy}<span>Alle Songs gespielt: ${w}.</span></div><div class="row"><button class="primary" data-act="reset">Neue Partie</button></div>`;
  }

  if (s.phase === 'listen' || s.phase === 'challenge') {
    h += `<div class="stage"><div class="mystery ${ui.playing ? 'spin' : ''}">${vinyl('', pc(s.active), true)}</div>
      <div><h2>${esc(t.name)} ist dran</h2><p class="sub">${s.phase === 'listen' ? 'Platte im DJ-Modus abspielen, zuhören und ein Feld auf der Zeitleiste wählen.' : 'Position gesetzt.'}</p></div></div>`;
  } else {
    h += `<h2 style="font-size:1.5rem">${esc(t.name)} ist dran</h2>`;
  }

  if (s.phase === 'listen') {
    h += boardHTML(s);
    h += `<div class="row"><button data-act="skip" ${t.tokens < 1 ? 'disabled' : ''}>Song überspringen (1 Token)</button></div>`;
  } else if (s.phase === 'challenge') {
    h += boardHTML(s);
    if (!s.challenge) {
      const others = s.teams.filter((x) => x.id !== s.active && x.tokens >= 1);
      if (ui.challengeTeam !== null) h += `<p class="hint">${esc(s.teams[ui.challengeTeam].name)}: ein anderes Feld wählen.</p>`;
      else h += `<p class="hint">Ein Gegner kann jetzt mit 1 Token Einspruch erheben.</p>`;
      h += `<div class="row">${others
        .map(
          (x) =>
            `<button class="tab ${ui.challengeTeam === x.id ? 'on' : ''}" data-act="chteam" data-t="${x.id}">${avatar(x.id, x.name)}Einspruch: ${esc(x.name)} (1 Token)</button>`
        )
        .join('')}</div>`;
    } else {
      h += `<p class="hint">Einspruch von ${esc(s.teams[s.challenge.team].name)} ist gesetzt.</p>`;
    }
    h += `<div class="row"><button class="primary" data-act="reveal" style="flex:1;min-height:60px;font-size:1.2rem">Aufdecken</button></div>`;
  } else if (s.phase === 'revealed') {
    const song = s.songs[s.current];
    h += `<div class="reveal" style="--c:var(${decadeVar(song.year)})"><div class="y">${song.year}</div><div class="t">${esc(song.title)}</div><div class="a">${esc(song.artist)}</div></div>`;
    h += resultHTML(s);
    h += boardHTML(s);
    h += `<div class="row">
      <button data-act="naming" ${s.namingConfirmed ? 'disabled' : ''}>Titel &amp; Interpret richtig genannt? (+1 Token für ${esc(t.name)})</button>
      ${s.winner === null ? '<button class="primary" data-act="nextfield">Nächster Song</button>' : '<button class="primary" data-act="reset">Neue Partie</button>'}
    </div>`;
  }
  return h;
}

function render() {
  const old = document.getElementById('track');
  const left = old ? old.scrollLeft : 0;
  renderBar();
  $('#app').innerHTML = !state ? setupHTML() : ui.view === 'dj' ? djHTML() : fieldHTML();
  const nu = document.getElementById('track');
  if (nu) nu.scrollLeft = left;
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
    case 'scroll': { const tr = document.getElementById('track'); if (tr) tr.scrollBy({ left: Number(el.dataset.d) * 280, behavior: 'smooth' }); break; }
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
