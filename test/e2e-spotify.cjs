// Spotify-Ablauf gegen eine Attrappe (kein echter Spotify-Zugriff): node test/e2e-spotify.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const URL_ = 'http://localhost:8765/';

const tracks = Array.from({ length: 12 }, (_, i) => ({
  track: { id: 'id' + i, uri: 'spotify:track:id' + i, name: 'Geheimtitel' + i, artists: [{ name: 'Geheimband' + i }], album: { release_date: (1960 + i * 5) + '-01-01', album_type: 'album' } },
}));

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1024, height: 768 } })).newPage();
  const calls = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://accounts.spotify.com/authorize**', (r) => r.fulfill({ status: 302, headers: { location: URL_ + '?code=abc' } }));
  await page.route('https://accounts.spotify.com/api/token', (r) => {
    calls.push('token:' + r.request().postData());
    r.fulfill({ json: { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 } });
  });
  await page.route('https://api.spotify.com/v1/**', (r) => {
    const u = r.request().url(); const m = r.request().method();
    calls.push(m + ' ' + u.replace('https://api.spotify.com/v1', '') + ' ' + (r.request().postData() || ''));
    assert.equal(r.request().headers().authorization, 'Bearer AT');
    if (u.includes('/me/player/devices')) return r.fulfill({ json: { devices: [{ id: 'dev1', name: 'Wohnzimmer-Box', type: 'Speaker' }] } });
    if (u.includes('/playlists/')) return r.fulfill({ json: { items: tracks, next: null } });
    return r.fulfill({ status: 204, body: '' });
  });
  await page.goto(URL_);
  await page.click('[data-act=source][data-v=spotify]');
  await page.fill('[data-cid]', 'meine-client-id');
  await page.click('[data-act=spconnect]');
  await page.waitForSelector('[data-act=sploadpl]');
  assert.ok(calls.find((c) => c.startsWith('token:') && c.includes('code_verifier=') && c.includes('client_id=meine-client-id')));
  await page.fill('[data-pl]', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=x');
  await page.click('[data-act=sploadpl]');
  await page.waitForFunction(() => document.body.innerText.includes('12 Songs'));
  await page.selectOption('[data-dev]', 'dev1');
  await page.click('[data-act=mode][data-v=local]');
  assert.equal(await page.isDisabled('[data-act=start]'), false);
  await page.click('[data-act=start]');

  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem('zeitstrahl-v1')));
  let s = await st();
  const cur = s.songs[s.current];
  assert.ok(cur.uri.startsWith('spotify:track:'));
  await page.click('[data-act=view][data-v=dj]');
  await page.click('[data-act=play]');
  await page.waitForFunction(() => document.body.innerText.includes('Song läuft'));
  const play = calls.find((c) => c.startsWith('PUT /me/player/play?device_id=dev1'));
  assert.ok(play && play.includes(cur.uri), 'play mit URI und Gerät');
  const text = await page.evaluate(() => document.body.innerText + document.documentElement.innerHTML);
  assert.ok(!text.includes(cur.title) && !text.includes(cur.artist) && !text.includes('Geheimtitel'), 'DJ verrät nichts');
  const meta = await page.evaluate(() => JSON.stringify(navigator.mediaSession.metadata && { t: navigator.mediaSession.metadata.title, a: navigator.mediaSession.metadata.artist }));
  assert.ok(!meta.includes('Geheim'));
  await page.click('[data-act=pause]');
  assert.ok(calls.some((c) => c.startsWith('PUT /me/player/pause')));
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('OK spotify');
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
