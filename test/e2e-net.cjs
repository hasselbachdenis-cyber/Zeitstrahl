// Mehrgeräte-Test: 3 Geräte (Host spielt mit), lokaler PeerJS-Server auf localhost:9000.
// Vorher: node tools/peer-server.cjs (mit installiertem "peer") und python3 -m http.server 8765
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const URL_ = 'http://localhost:8765/';
const ARGS = ['--disable-features=WebRtcHideLocalIpsWithMdns', '--autoplay-policy=no-user-gesture-required'];

(async () => {
  const browser = await chromium.launch({ args: ARGS });
  const mk = async (vp) => {
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => {
      localStorage.setItem('zs-delay', '1200');
      localStorage.getItem('zs-peerhost') || localStorage.setItem('zs-peerhost', 'localhost:9000');
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    return page;
  };
  const host = await mk({ width: 1024, height: 768 });
  const p1 = await mk({ width: 390, height: 844 });
  const p2 = await mk({ width: 390, height: 844 });
  const pages = [host, p1, p2]; // Index = Spielernummer
  const S = (p) => p.evaluate(() => JSON.parse(JSON.stringify(window.__zs.state)));

  await host.goto(URL_);
  await host.fill('[data-hostname]', 'Host');
  await host.click('[data-act=host-open]');
  await host.waitForSelector('.code');
  await host.waitForFunction(() => !document.body.innerText.includes('Verbinde mit dem Vermittler'));
  const code = (await host.innerText('.code')).trim();
  assert.match(code, /^[A-Z]{4}$/);
  for (const [i, p] of [p1, p2].entries()) {
    await p.goto(URL_ + '?raum=' + code);
    await p.fill('[data-jname]', 'Spieler' + (i + 1));
    await p.click('[data-act=join-go]');
    await p.waitForFunction(() => document.body.innerText.includes('Du bist drin'));
  }
  await host.waitForFunction(() => document.body.innerText.includes('Spieler (3/6)'));
  await host.click('[data-act=start]');
  for (const p of pages) await p.waitForFunction(() => window.__zs.state && window.__zs.state.phase === 'listen');

  // Hilfen
  const allPlay = async (expectId) => {
    for (const p of pages) {
      await p.waitForFunction((id) => window.__zs.ui.nowPlaying && window.__zs.ui.nowPlaying.id === id && window.__zs.ui.playing, expectId, { timeout: 10000 });
    }
  };
  const noLeak = async (song, who) => {
    for (const i of who) {
      const dump = await pages[i].evaluate(() => JSON.stringify(window.__zs.state) + document.documentElement.innerHTML);
      assert.ok(!dump.includes(song.title) && !dump.includes(song.artist), `Gerät ${i} verrät Song`);
    }
  };

  let s = await S(host);
  await allPlay(s.current); // Song startet automatisch auf allen Geräten

  // Überspringen und Ergattern: Überspringer a, Ergatterer a+1, Entscheider a+2
  {
    const a = s.active, c = (a + 1) % 3, j = (a + 2) % 3;
    const oldSong = s.songs[s.current], oldId = s.current;
    await pages[a].click('[data-act=skip]');
    await host.waitForFunction((id) => window.__zs.state.current !== id, oldId);
    s = await S(host);
    await allPlay(s.current); // neuer Song startet überall
    await noLeak(oldSong, [1, 2].filter((i) => true)); // Spieler-Geräte kennen den übersprungenen Song noch nicht
    await pages[c].click('[data-act=claim]');
    await host.waitForFunction(() => window.__zs.state.skipped.claim);
    await pages[j].waitForSelector('[data-act=claimok]');
    assert.ok((await pages[j].innerText('#app')).includes(oldSong.title), 'Entscheider sieht den Song');
    assert.equal((await pages[c].$$('[data-act=claimok]')).length, 0, 'Ergatterer entscheidet nicht selbst');
    if (c !== 0) await noLeak(oldSong, [c]);
    await pages[j].click('[data-act=claimok]');
    await pages[c].waitForFunction((t) => document.body.innerText.includes(t), oldSong.title);
    const s1 = await S(host);
    assert.equal(s1.teams[c].timeline.length, 2);
    assert.equal(s1.teams[c].tokens, 1);
  }

  let challenged = false, named = false;
  for (let turn = 0; turn < 6; turn++) {
    s = await S(host);
    const cur = s.songs[s.current];
    const act = pages[s.active];
    const others = [0, 1, 2].filter((i) => i !== s.active);
    await noLeak(cur, [1, 2]);
    assert.ok((await act.$$('[data-act=place]')).length > 0, 'aktiver Spieler hat Felder');
    for (const i of others) assert.equal((await pages[i].$$('[data-act=place]')).length, 0, 'andere haben keine Felder');
    const yrs = s.teams[s.active].timeline.map((id) => s.songs[id].year);
    const slot = yrs.filter((y) => y < cur.year).length;
    const wrong = slot === 0 ? 1 : 0;
    await act.click(`[data-act=place][data-i="${wrong}"]`);
    await act.click(`[data-act=place][data-i="${slot}"]`);
    await host.waitForFunction((sl) => window.__zs.state.placement === sl, slot);
    for (const i of others) if (i !== 0) assert.equal(await pages[i].evaluate(() => window.__zs.state.placement), null, 'vorläufige Wahl bleibt privat');
    await act.click('[data-act=lock]');
    await host.waitForFunction(() => window.__zs.state.phase === 'challenge');
    await act.waitForSelector('#revealbtn');
    assert.equal(await act.isDisabled('#revealbtn'), true, 'Bedenkzeit läuft');
    for (const i of others) assert.equal((await pages[i].$$('[data-act=reveal]')).length, 0, 'nur der aktive Spieler deckt auf');
    if (turn === 1) {
      const ch = others[0];
      await pages[ch].waitForSelector('[data-act=chteam]');
      await pages[ch].click('[data-act=chteam]');
      await pages[ch].click(`[data-act=challenge][data-i="${wrong}"]`);
      await host.waitForFunction(() => window.__zs.state.challenge);
      challenged = true;
    }
    await act.click('#revealbtn:not([disabled])', { timeout: 10000 });
    for (const p of pages) await p.waitForFunction((t) => document.body.innerText.includes(t), cur.title);
    if (turn === 0) { // Titel/Interpret bestätigen: ein anderer Spieler, nicht der aktive
      assert.equal((await act.$$('[data-act=naming]')).length, 0, 'aktiver bestätigt nicht selbst');
      const before = (await S(host)).teams[s.active].tokens;
      await pages[others[1]].click('[data-act=naming]');
      await host.waitForFunction(({ b, a }) => window.__zs.state.teams[a].tokens === b + 1, { b: before, a: s.active });
      named = true;
    }
    if (turn === 2) {
      await p2.reload();
      await p2.waitForFunction(() => window.__zs.state && window.__zs.state.teams, null, { timeout: 15000 });
      assert.ok((await p2.innerText('#app')).includes('Karten'));
    }
    // Jeder darf den nächsten Song starten: hier ein nicht aktiver Spieler
    const oldId = s.current;
    const nextIdx = (s.active + 1) % 3;
    for (const i of [0, 1, 2].filter((x) => x !== nextIdx)) assert.equal(await pages[i].isDisabled('[data-act=next]'), true, 'nur der nächste Spieler startet');
    await pages[nextIdx].click('[data-act=next]');
    await host.waitForFunction((id) => window.__zs.state.current !== id && window.__zs.state.phase === 'listen', oldId);
    s = await S(host);
    await allPlay(s.current);
  }
  assert.ok(challenged && named);
  for (const p of pages) assert.deepEqual(p.errors, []);
  await browser.close();
  console.log('OK net, Code', code);
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
