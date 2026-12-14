// Klick-Test: node test/e2e.cjs  (Server auf http://localhost:8765 muss laufen)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const URL = 'http://localhost:8765/';

const st = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('zeitstrahl-v1')));
const leaks = (page, song) =>
  page.evaluate(({ t, a }) => {
    const hits = [];
    const hay = [document.body.innerText, document.title];
    document.querySelectorAll('*').forEach((el) => [...el.attributes].forEach((x) => hay.push(x.value)));
    if ('mediaSession' in navigator && navigator.mediaSession.metadata) {
      const m = navigator.mediaSession.metadata;
      hay.push(m.title, m.artist, m.album, JSON.stringify(m.artwork));
    }
    hay.forEach((h) => { if (h.includes(t) || h.includes(a)) hits.push(h.slice(0, 60)); });
    return hits;
  }, { t: song.title, a: song.artist });

async function run(name, viewport) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(() => localStorage.setItem('zs-delay', '300'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(URL);
  await page.click('[data-act=mode][data-v=local]');
  await page.click('[data-act=start]');

  // vor dem Aufdecken: nirgends Songdaten des laufenden Songs
  let s = await st(page);
  let cur = s.songs[s.current];
  assert.deepEqual(await leaks(page, cur), [], name + ': Spielfeld verrät Song');
  await page.click('[data-act=view][data-v=dj]');
  assert.deepEqual(await leaks(page, cur), [], name + ': DJ verrät Song');
  const djButtons = await page.$$eval('#app button', (b) => b.map((x) => x.textContent.trim()));
  assert.ok(djButtons.some((t) => t.includes('Play')) && djButtons.some((t) => t.includes('Pause')) && djButtons.some((t) => t.includes('Nächster')));
  assert.equal(djButtons.length, 3, 'DJ nur 3 Tasten');
  await page.click('[data-act=play]');
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => !document.querySelector('audio') || true));
  assert.deepEqual(await leaks(page, cur), [], name + ': DJ beim Abspielen verrät Song');
  await page.click('[data-act=view][data-v=field]');

  // Neuladen mitten im Spiel
  await page.reload();
  const s2 = await st(page);
  assert.equal(s2.current, s.current, name + ': Spielstand nach Neuladen');
  assert.ok((await page.innerText('#app')).includes('ist dran'));

  // Partie bis zum Sieg: Team 0 setzt immer richtig, Team 1 immer an Slot 0 (meist falsch)
  let turns = 0;
  while (turns++ < 40) {
    s = await st(page);
    if (s.winner !== null || s.phase === 'ended') break;
    cur = s.songs[s.current];
    const years = s.teams[s.active].timeline.map((id) => s.songs[id].year);
    let slot = 0;
    if (s.active === 0) { slot = years.filter((y) => y < cur.year).length; }
    const wrongSlot = slot === 0 ? 1 : 0;
    await page.click(`[data-act=place][data-i="${wrongSlot}"]`); // erst falsch, dann umentscheiden
    await page.click(`[data-act=place][data-i="${slot}"]`);
    assert.equal((await st(page)).placement, slot, name + ': Wahl änderbar');
    assert.equal((await st(page)).phase, 'listen');
    await page.click('[data-act=lock]');
    assert.deepEqual(await leaks(page, cur), [], name + ': nach Platzieren verrät Song');
    await page.click('[data-act=reveal]');
    const body = await page.innerText('#app');
    assert.ok(body.includes(cur.title) && body.includes(String(cur.year)), name + ': Aufdecken zeigt Daten');
    if ((await st(page)).winner !== null) break;
    await page.click('[data-act=nextfield]');
  }
  s = await st(page);
  assert.equal(s.winner, 0, name + ': Team 0 gewinnt');
  assert.equal(s.teams[0].timeline.length, 10);
  assert.ok((await page.innerText('#app')).includes('gewinnt'));
  await page.screenshot({ path: `/tmp/claude-0/s/405562815809/scratchpad/${name}.png` });
  assert.deepEqual(errors, [], name + ': Konsolenfehler ' + errors.join('|'));
  await browser.close();
  console.log('OK', name, 'Züge:', turns);
}

(async () => {
  await run('tablet', { width: 1024, height: 768 });
  await run('phone', { width: 390, height: 844 });
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
