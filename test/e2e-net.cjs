// Mehrgeräte-Test: Host + 2 Spieler gegen einen lokalen PeerJS-Server (localhost:9000).
// Vorher: node peer-server.cjs (aus dem Testordner) und python3 -m http.server 8765
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const URL_ = 'http://localhost:8765/';
const ARGS = ['--disable-features=WebRtcHideLocalIpsWithMdns'];

(async () => {
  const browser = await chromium.launch({ args: ARGS });
  const mk = async (vp) => {
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => localStorage.setItem('zs-delay', '1500'));
    await ctx.addInitScript(() => localStorage.getItem('zs-peerhost') || localStorage.setItem('zs-peerhost', 'localhost:9000'));
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    return page;
  };
  const host = await mk({ width: 1024, height: 768 });
  const p1 = await mk({ width: 390, height: 844 });
  const p2 = await mk({ width: 390, height: 844 });
  const players = [p1, p2];

  await host.goto(URL_);
  await host.click('[data-act=host-open]');
  await host.waitForSelector('.code');
  await host.waitForFunction(() => !document.body.innerText.includes('Verbinde mit dem Vermittler'));
  const code = (await host.innerText('.code')).trim();
  assert.match(code, /^[A-Z]{4}$/);

  for (const [i, p] of players.entries()) {
    await p.goto(URL_ + '?raum=' + code);
    await p.fill('[data-jname]', 'Spieler' + (i + 1));
    await p.click('[data-act=join-go]');
    await p.waitForFunction(() => document.body.innerText.includes('Du bist drin'));
  }
  await host.waitForFunction(() => document.body.innerText.includes('Spieler (2/6)'));
  await host.click('[data-act=start]');
  for (const p of players) await p.waitForFunction(() => window.__zs.state && window.__zs.state.phase === 'listen');

  const hs = () => host.evaluate(() => JSON.parse(JSON.stringify(window.__zs.state)));
  // Überspringen und Ergattern: aktiver Spieler überspringt, der andere ergattert für 1 Token, der DJ entscheidet
  {
    const s0 = await host.evaluate(() => JSON.parse(JSON.stringify(window.__zs.state)));
    const skipper = players[s0.active], claimer = players[1 - s0.active];
    const skippedSong = s0.songs[s0.current];
    await skipper.click('[data-act=skip]');
    await host.waitForFunction(() => window.__zs.state.skipped);
    await claimer.waitForSelector('[data-act=claim]');
    assert.equal((await skipper.$$('[data-act=claim]')).length, 0, 'Überspringer darf nicht ergattern');
    for (const p of players) {
      const dump = await p.evaluate(() => JSON.stringify(window.__zs.state) + document.documentElement.innerHTML);
      assert.ok(!dump.includes(skippedSong.title), 'übersprungener Song vor dem Versuch verdeckt');
    }
    await claimer.click('[data-act=claim]');
    await host.waitForSelector('[data-act=claimok]');
    assert.ok((await host.innerText('#app')).includes(skippedSong.title), 'DJ sieht den Song zur Entscheidung');
    for (const p of players) {
      const dump = await p.evaluate(() => JSON.stringify(window.__zs.state));
      assert.ok(!dump.includes(skippedSong.title), 'Spieler sehen den Song während des Versuchs nicht');
    }
    await host.click('[data-act=claimok]');
    await claimer.waitForFunction((t) => document.body.innerText.includes(t), skippedSong.title);
    const s1 = await host.evaluate(() => JSON.parse(JSON.stringify(window.__zs.state)));
    const ci = 1 - s0.active;
    assert.equal(s1.teams[ci].timeline.length, 2, 'Karte beim Ergatterer');
    assert.equal(s1.teams[ci].tokens, s0.teams[ci].tokens - 1);
    assert.equal(s1.teams[s0.active].tokens, s0.teams[s0.active].tokens - 1);
  }
  let challenged = false;
  for (let turn = 0; turn < 6; turn++) {
    let s = await hs();
    const cur = s.songs[s.current];
    const act = players[s.active], other = players[1 - s.active];
    // Datenschutz: Spielergeräte kennen den laufenden Song nicht
    for (const p of players) {
      const dump = await p.evaluate(() => JSON.stringify(window.__zs.state) + document.documentElement.innerHTML);
      assert.ok(!dump.includes(cur.title) && !dump.includes(cur.artist), 'Spielergerät verrät Song');
    }
    // Nur der aktive Spieler sieht klickbare Felder
    assert.ok((await act.$$('[data-act=place]')).length > 0, 'aktiver Spieler hat Felder');
    assert.equal((await other.$$('[data-act=place]')).length, 0, 'anderer Spieler hat keine Felder');
    assert.equal((await host.$$('[data-act=place]')).length, 0, 'Host hat keine Felder');
    const yrs = s.teams[s.active].timeline.map((id) => s.songs[id].year);
    const slot = yrs.filter((y) => y < cur.year).length;
    const wrong = slot === 0 ? 1 : 0;
    const wrongSlot = slot === 0 ? 1 : 0;
    await act.click(`[data-act=place][data-i="${wrongSlot}"]`); // Wahl ändern
    await act.click(`[data-act=place][data-i="${slot}"]`);
    await host.waitForFunction((sl) => window.__zs.state.placement === sl, slot);
    assert.equal(await other.evaluate(() => window.__zs.state.placement), null, 'vorläufige Wahl bleibt privat');
    assert.equal(await host.evaluate(() => window.__zs.state.phase), 'listen');
    await act.click('[data-act=lock]');
    await host.waitForFunction(() => window.__zs.state.phase === 'challenge');
    await act.waitForSelector('#revealbtn');
    assert.equal(await act.isDisabled('#revealbtn'), true, 'Bedenkzeit läuft: Aufdecken gesperrt');
    assert.equal((await host.$$('[data-act=reveal]')).length, 0, 'DJ deckt nicht auf');
    assert.equal((await other.$$('[data-act=reveal]')).length, 0, 'andere Spieler decken nicht auf');
    if (turn === 1) { // Einspruch
      await other.waitForSelector('[data-act=chteam]');
      await other.click('[data-act=chteam]');
      await other.click(`[data-act=challenge][data-i="${wrong}"]`);
      await host.waitForFunction(() => window.__zs.state.challenge);
      challenged = true;
    }
    await act.click('#revealbtn:not([disabled])', { timeout: 10000 });
    await host.waitForFunction(() => window.__zs.state.phase === 'revealed');
    for (const p of players) await p.waitForFunction((t) => document.body.innerText.includes(t), cur.title);
    assert.ok((await other.$$('[data-act=nextfield]')).length === 0, 'Spieler darf nicht weiterschalten');
    if (turn === 2) { // Neuladen eines Spielers: Wiederverbindung
      await p2.reload();
      await p2.waitForFunction(() => window.__zs.state && window.__zs.state.teams, null, { timeout: 15000 });
      assert.ok((await p2.innerText('#app')).includes('Karten'));
    }
    await host.click('[data-act=nextfield]');
    for (const p of players) await p.waitForFunction(() => window.__zs.state && window.__zs.state.phase === 'listen');
  }
  assert.ok(challenged);
  const final = await hs();
  assert.ok(final.teams[1].tokens <= 2 + 1);
  for (const p of [host, ...players]) assert.deepEqual(p.errors, []);
  await browser.close();
  console.log('OK net, Code', code);
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
