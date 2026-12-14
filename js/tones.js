// Erzeugt kurze Test-WAVs (pro Song-ID eine andere Tonhöhe/Melodie) und liefert eine blob:-URL.
// Gespielt wird über ein HTMLAudioElement, wie später bei echten Dateien.
const cache = new Map();

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function toneUrl(id) {
  if (cache.has(id)) return cache.get(id);
  const seed = hash(id);
  const r = rng(seed);
  const sr = 22050;
  const secs = 14;
  const n = sr * secs;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true);
  v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);

  const base = 196 * Math.pow(2, (seed % 12) / 12); // Tonhöhe je Song
  const scale = [0, 2, 4, 7, 9];
  const noteLen = Math.floor(sr * 0.35);
  for (let k = 0; k * noteLen < n; k++) {
    const deg = scale[Math.floor(r() * 5)] + (r() < 0.3 ? 12 : 0);
    const f = base * Math.pow(2, deg / 12);
    for (let i = 0; i < noteLen && k * noteLen + i < n; i++) {
      const t = i / sr;
      const env = Math.exp(-t * 5) * Math.min(1, i / 200);
      const x = (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * env * 0.4;
      v.setInt16(44 + (k * noteLen + i) * 2, Math.max(-1, Math.min(1, x)) * 32767, true);
    }
  }
  const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  cache.set(id, url);
  return url;
}

let silent = null;
/** 0,1 s Stille: wird beim ersten Tippen abgespielt, damit spätere Songs automatisch starten dürfen. */
export function silentUrl() {
  if (silent) return silent;
  const n = 2205, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 22050, true); v.setUint32(28, 44100, true); v.setUint16(32, 2, true);
  v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  silent = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  return silent;
}
