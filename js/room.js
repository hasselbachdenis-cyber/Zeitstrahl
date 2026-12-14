// Reine Funktionen für den Mehrgeräte-Modus (getestet, ohne Netzwerk).

/** Was ein Spieler-Gerät sehen darf: kein Songkatalog, kein laufender Song vor dem Aufdecken, keine Spotify-URIs. */
export function viewFor(s, now = Date.now(), forIdx = -1) {
  if (!s) return null;
  const v = JSON.parse(JSON.stringify(s));
  const keep = new Set(v.teams.flatMap((t) => t.timeline));
  if (v.phase === 'revealed' && v.current) keep.add(v.current);
  v.songs = {};
  for (const id of keep) {
    const x = s.songs[id];
    v.songs[id] = { id, title: x.title, artist: x.artist, year: x.year };
  }
  v.played = [];
  // Vorläufige Wahl sieht nur der aktive Spieler selbst.
  if (v.phase === 'listen' && forIdx !== v.active) v.placement = null;
  if (v.phase === 'challenge' && s.lockedAt != null) v.wait = Math.max(0, s.lockedAt + (s.revealDelay ?? 5000) - now);
  delete v.lockedAt;
  if (v.skipped) {
    // Der übersprungene Song bleibt für Spieler verdeckt, bis der Versuch entschieden ist.
    const c = v.skipped.claim;
    const done = c && c.ok !== null;
    const judge = c && c.ok === null && forIdx !== c.team; // alle außer dem Ergatterer dürfen entscheiden und sehen den Song
    if (done || judge) {
      const x = s.songs[v.skipped.id];
      v.songs[v.skipped.id] = { id: x.id, title: x.title, artist: x.artist, year: x.year };
    } else delete v.skipped.id;
  }
  if (v.phase !== 'revealed') v.current = v.current ? '?' : null;
  return v;
}

/** Aktion eines Spielers -> erlaubte Aktion für den Reducer oder null. */
export function playerAction(state, idx, a) {
  if (!state || !a || idx < 0) return null;
  switch (a.type) {
    case 'PLACE': return idx === state.active ? { type: 'PLACE', slot: a.slot } : null;
    case 'NEXT': return idx === (state.active + 1) % state.teams.length ? { type: 'NEXT' } : null; // nur wer als Nächster dran ist
    case 'CONFIRM_NAMING': return idx !== state.active ? { type: 'CONFIRM_NAMING' } : null;
    case 'RESOLVE_CLAIM': {
      const c = state.skipped && state.skipped.claim;
      return c && idx !== c.team ? { type: 'RESOLVE_CLAIM', ok: !!a.ok } : null;
    }
    case 'LOCK': return idx === state.active ? { type: 'LOCK' } : null;
    case 'REVEAL': return idx === state.active ? { type: 'REVEAL' } : null;
    case 'SKIP': return idx === state.active ? { type: 'SKIP' } : null;
    case 'CLAIM': return { type: 'CLAIM', team: idx };
    case 'CHALLENGE': return { type: 'CHALLENGE', team: idx, slot: a.slot };
    default: return null;
  }
}

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const newCode = (rand = Math.random) => Array.from({ length: 4 }, () => ALPHA[Math.floor(rand() * ALPHA.length)]).join('');
export const cleanCode = (t) => String(t || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

/** Was gerade abgespielt werden soll: nur für die Wiedergabe, wird nie angezeigt. */
export function nowPlayingOf(s) {
  return s && s.current && s.songs[s.current] ? { id: s.current, uri: s.songs[s.current].uri } : null;
}
