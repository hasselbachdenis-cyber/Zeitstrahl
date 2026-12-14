// Fertige Playlist anlegen gegen Attrappen: node test/e2e-presets.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const URL_ = 'http://localhost:8765/';
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1024, height: 900 } })).newPage();
  const errors = []; const calls = []; let scope = '';
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://accounts.spotify.com/authorize**', (r) => {
    scope = new URL(r.request().url()).searchParams.get('scope');
    r.fulfill({ status: 302, headers: { location: URL_ + '?code=abc' } });
  });
  await page.route('https://accounts.spotify.com/api/token', (r) => r.fulfill({ json: { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, scope } }));
  await page.route('https://musicbrainz.org/**', (r) => r.fulfill({ json: { recordings: [] }, headers: { 'access-control-allow-origin': '*' } }));
  await page.route('https://api.spotify.com/v1/**', (r) => {
    const u = new URL(r.request().url()); const m = r.request().method();
    calls.push(m + ' ' + u.pathname);
    if (u.pathname.endsWith('/me/player/devices')) return r.fulfill({ json: { devices: [] } });
    if (u.pathname.endsWith('/search')) {
      const q = u.searchParams.get('q');
      const mm = q.match(/track:"(.+?)" artist:"(.+?)"/);
      if (!mm || mm[1].startsWith('Nope')) return r.fulfill({ json: { tracks: { items: [] } } });
      const id = Buffer.from(mm[1] + mm[2]).toString('hex').slice(0, 20);
      return r.fulfill({ json: { tracks: { items: [{ id, uri: 'spotify:track:' + id, name: mm[1], artists: [{ name: mm[2] }], album: { name: 'A', release_date: '1980-01-01', album_type: 'album' } }] } } });
    }
    if (u.pathname.endsWith('/me/playlists') && m === 'POST') return r.fulfill({ json: { id: 'PL1', external_urls: { spotify: 'https://open.spotify.com/playlist/PL1' } } });
    if (u.pathname.endsWith('/playlists/PL1/items') && m === 'POST') { calls.push('BODY ' + r.request().postData().length); return r.fulfill({ json: { snapshot_id: 'x' } }); }
    return r.fulfill({ status: 204, body: '' });
  });
  await page.goto(URL_);
  await page.click('[data-act=source][data-v=spotify]');
  await page.fill('[data-cid]', 'cid');
  await page.click('[data-act=spconnect]');
  await page.waitForSelector('[data-act=mkreconnect]');
  assert.ok(!scope.includes('playlist-modify'), 'Normales Login ohne Schreibrechte');
  await page.click('[data-act=mkreconnect]');
  await page.waitForSelector('[data-act=mkpreset]');
  assert.ok(scope.includes('playlist-modify-private'), 'Neuverbinden fragt Schreibrechte an');
  await page.click('[data-act=mkpreset]');
  await page.waitForFunction(() => document.body.innerText.includes('Songs angelegt'), null, { timeout: 20000 });
  const t = await page.evaluate(() => document.body.innerText);
  assert.match(t, /6\d Songs angelegt/);
  assert.ok(calls.includes('POST /v1/me/playlists'));
  assert.ok(calls.some((c) => c === 'POST /v1/playlists/PL1/items'));
  assert.ok(!t.includes('Stairway'), 'Songtitel bleiben verdeckt');
  assert.equal(await page.$eval('a[href*=PL1]', (a) => a.textContent.includes('Spotify')), true);
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('OK presets');
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
