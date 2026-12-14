// Spielregeln als reiner Reducer: reduce(state, action) -> state.
// Kein DOM, kein Zufall (Zufallswerte kommen als Zahlen in der Aktion), Zustand ist JSON-fähig.
// Ungültige Aktionen geben denselben Zustand (gleiche Referenz) zurück.

export const WIN_CARDS = 10;
export const START_TOKENS = 2;
export const REVEAL_DELAY_MS = 5000; // Bedenkzeit für die anderen, bevor aufgedeckt werden darf

const clone = (s) => JSON.parse(JSON.stringify(s));
const pick = (list, r = 0) =>
  list[Math.min(list.length - 1, Math.max(0, Math.floor(r * list.length)))];

/** Position `slot` (0..n) ist richtig, wenn links.jahr <= jahr <= rechts.jahr (Ränder offen). */
export function isCorrectSlot(years, slot, year) {
  const left = slot > 0 ? years[slot - 1] : -Infinity;
  const right = slot < years.length ? years[slot] : Infinity;
  return left <= year && year <= right;
}

export const poolOf = (s) => Object.keys(s.songs).filter((id) => !s.played.includes(id));
const yearsOf = (s, t) => s.teams[t].timeline.map((id) => s.songs[id].year);

function insertByYear(s, team, id) {
  const tl = s.teams[team].timeline;
  let idx = tl.findIndex((x) => s.songs[x].year > s.songs[id].year);
  if (idx < 0) idx = tl.length;
  tl.splice(idx, 0, id);
}

function finish(s) {
  s.phase = 'ended';
  s.current = null;
  const counts = s.teams.map((t) => t.timeline.length);
  const max = Math.max(...counts);
  s.winner = counts.filter((c) => c === max).length === 1 ? counts.indexOf(max) : null;
  return s;
}

function draw(s, r) {
  s.placement = null;
  s.challenge = null;
  s.result = null;
  s.namingConfirmed = false;
  s.lockedAt = null;
  const pool = poolOf(s);
  if (pool.length === 0) return finish(s);
  const id = pick(pool, r);
  s.current = id;
  s.played.push(id);
  s.phase = 'listen';
  return s;
}

function start({ songs, teamNames, rands = [], delay }) {
  if (!Array.isArray(songs) || !Array.isArray(teamNames)) return null;
  if (teamNames.length < 2 || teamNames.length > 6 || songs.length < teamNames.length + 1) return null;
  const s = {
    version: 1,
    songs: {},
    teams: [],
    active: 0,
    played: [],
    current: null,
    phase: 'listen',
    placement: null,
    challenge: null,
    result: null,
    namingConfirmed: false,
    winner: null,
    skipped: null,
    lockedAt: null,
    revealDelay: Number.isFinite(delay) && delay >= 0 ? delay : REVEAL_DELAY_MS,
  };
  for (const x of songs) {
    s.songs[String(x.id)] = { id: String(x.id), title: x.title, artist: x.artist, year: x.year, ...(x.uri ? { uri: x.uri } : {}) };
  }
  let k = 0;
  teamNames.forEach((name, i) => {
    const id = pick(poolOf(s), rands[k++] ?? 0);
    s.played.push(id);
    s.teams.push({ id: i, name, tokens: START_TOKENS, timeline: [id] });
  });
  return draw(s, rands[k] ?? 0);
}

export function reduce(state, action) {
  if (action.type === 'START') return start(action) ?? state;
  if (!state) return state;

  switch (action.type) {
    case 'PLACE': {
      const n = state.teams[state.active].timeline.length;
      if (state.phase !== 'listen') return state;
      if (!Number.isInteger(action.slot) || action.slot < 0 || action.slot > n) return state;
      const s = clone(state);
      s.placement = action.slot; // vorläufig: darf bis zum Festlegen geändert werden
      return s;
    }

    case 'LOCK': {
      // Wahl festlegen: ab jetzt läuft die Bedenkzeit für die anderen.
      if (state.phase !== 'listen' || state.placement === null || !Number.isFinite(action.now)) return state;
      const s = clone(state);
      s.phase = 'challenge';
      s.lockedAt = action.now;
      return s;
    }

    case 'SKIP': {
      // Annahme: dasselbe Team bleibt nach dem Überspringen am Zug.
      if (state.phase !== 'listen' || state.teams[state.active].tokens < 1) return state;
      const s = clone(state);
      s.teams[s.active].tokens -= 1;
      s.skipped = { id: s.current, by: s.active, claim: null }; // andere dürfen ihn für 1 Token ergattern
      return draw(s, action.r);
    }

    case 'CHALLENGE': {
      if (state.phase !== 'challenge' || state.challenge) return state;
      const { team, slot } = action;
      const n = state.teams[state.active].timeline.length;
      if (!Number.isInteger(team) || team === state.active || !state.teams[team]) return state;
      if (state.teams[team].tokens < 1) return state;
      if (!Number.isInteger(slot) || slot < 0 || slot > n || slot === state.placement) return state;
      const s = clone(state);
      s.teams[team].tokens -= 1; // in jedem Fall verbraucht
      s.challenge = { team, slot };
      return s;
    }

    case 'REVEAL': {
      if (state.phase !== 'challenge') return state;
      const delay = state.revealDelay ?? REVEAL_DELAY_MS;
      if (!Number.isFinite(action.now) || action.now < state.lockedAt + delay) return state; // Bedenkzeit läuft noch
      const s = clone(state);
      const a = s.active;
      const song = s.songs[s.current];
      const years = yearsOf(s, a); // vor dem Einfügen berechnen
      const activeCorrect = isCorrectSlot(years, s.placement, song.year);
      const challengerCorrect = s.challenge
        ? isCorrectSlot(years, s.challenge.slot, song.year)
        : null;
      let awardedTo = null;
      if (activeCorrect) {
        s.teams[a].timeline.splice(s.placement, 0, s.current);
        awardedTo = a;
      } else if (challengerCorrect) {
        insertByYear(s, s.challenge.team, s.current);
        awardedTo = s.challenge.team;
      }
      s.result = { activeCorrect, challengerCorrect, awardedTo };
      const w = s.teams.findIndex((t) => t.timeline.length >= WIN_CARDS);
      s.winner = w >= 0 ? w : null;
      s.phase = 'revealed';
      return s;
    }

    case 'CONFIRM_NAMING': {
      if (state.phase !== 'revealed' || state.namingConfirmed) return state;
      const s = clone(state);
      s.teams[s.active].tokens += 1;
      s.namingConfirmed = true;
      return s;
    }

    case 'CLAIM': {
      // Ein anderer Spieler setzt 1 Token, um den übersprungenen Song zu ergattern (nur ein Versuch).
      const sk = state.skipped;
      if (!sk || sk.claim || state.phase === 'ended') return state;
      const t = action.team;
      if (!Number.isInteger(t) || !state.teams[t] || t === sk.by || state.teams[t].tokens < 1) return state;
      const s = clone(state);
      s.teams[t].tokens -= 1; // in jedem Fall verbraucht
      s.skipped.claim = { team: t, ok: null };
      return s;
    }

    case 'RESOLVE_CLAIM': {
      // Der DJ entscheidet, ob Titel und Interpret richtig genannt wurden.
      const sk = state.skipped;
      if (!sk || !sk.claim || sk.claim.ok !== null) return state;
      const s = clone(state);
      const ok = !!action.ok;
      s.skipped.claim.ok = ok;
      if (ok) {
        const team = s.skipped.claim.team;
        insertByYear(s, team, s.skipped.id);
        if (s.teams[team].timeline.length >= WIN_CARDS) {
          finish(s);
          s.winner = team;
        }
      }
      return s;
    }

    case 'NEXT': {
      if (state.phase !== 'revealed' || state.winner !== null) return state;
      const s = clone(state);
      s.active = (s.active + 1) % s.teams.length;
      s.skipped = null;
      return draw(s, action.r);
    }

    default:
      return state;
  }
}
