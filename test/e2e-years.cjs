// Jahresprüfung gegen Attrappen (Spotify und MusicBrainz): node test/e2e-years.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const URL_ = 'http://localhost:8765/';
const tracks = Array.from({ length: 5 }, (_, i) => ({
  track: { id: 'id' + i, uri: 'spotify:track:id' + i, name: 'Geheimtitel' + i, artists: [{ name: 'Geheimband' + i }], album: { release_date: (1960 + i * 5) + '-01-01', album_type: i === 4 ? 'compilation' : 'album' } },
}));
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1024, height: 900 } })).newPage();
  const errors = [];
  const mbq = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('zs-delay', '1'));
  await page.route('https://accounts.spotify.com/authorize**', (r) => r.fulfill({ status: 302, headers: { location: URL_ + '?code=abc' } }));
  await page.route('https://accounts.spotify.com/api/token', (r) => r.fulfill({ json: { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 } }));
  await page.route('https://api.spotify.com/v1/**', (r) => {
    const u = r.request().url();
    if (u.includes('/me/player/devices')) return r.fulfill({ json: { devices: [] } });
    if (u.includes('/playlists/')) return r.fulfill({ json: { items: tracks, next: null } });
    return r.fulfill({ status: 204, body: '' });
  });
  await page.route('https://musicbrainz.org/ws/2/recording**', (r) => {
    const q = decodeURIComponent(r.request().url());
    mbq.push(q);
    const i = Number(q.match(/Geheimtitel(\d)/)[1]);
    const date = { 0: '1950-03-01', 1: '1965', 2: '1975', 3: null, 4: '1964' }[i];
    const recordings = date ? [{ title: 'Geheimtitel' + i, 'artist-credit': [{ name: 'Geheimband' + i }], 'first-release-date': date }] : [];
    r.fulfill({ json: { recordings }, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto(URL_);
  await page.click('[data-act=source][data-v=spotify]');
  await page.fill('[data-cid]', 'cid');
  await page.click('[data-act=spconnect]');
  await page.waitForSelector('[data-act=sploadpl]');
  await page.fill('[data-pl]', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
  await page.click('[data-act=sploadpl]');
  await page.waitForFunction(() => document.body.innerText.includes('5 Songs'));
  const beforeCheck = await page.evaluate(() => document.body.innerText);
  assert.ok(!beforeCheck.includes('Geheimtitel'), 'Titel ohne Aufklappen unsichtbar');
  await page.click('[data-act=yrcheck]', { timeout: 5000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Prüfe ') && document.body.innerText.includes('bestätigt'), null, { timeout: 15000 });
  const t = await page.evaluate(() => document.body.innerText);
  assert.match(t, /1 bestätigt · 2 früher bei MusicBrainz · 1 später · 1 nicht gefunden/);
  assert.ok(!t.includes('Geheimtitel'), 'Titel bleiben verdeckt, bis man die Liste öffnet');
  assert.equal(mbq.length, 5);
  await page.click('[data-act=yrapply]');
  const songs = () => page.evaluate(() => JSON.parse(localStorage.getItem('zs-spotify-songs')));
  let s = await songs();
  assert.equal(s.find((x) => x.id === 'id0').year, 1950);
  assert.equal(s.find((x) => x.id === 'id0').yearSpotify, 1960);
  await page.click('.yearlist summary');
  await page.fill('[data-yr=id3]', '1972');
  await page.dispatchEvent('[data-yr=id3]', 'change');
  s = await songs();
  assert.equal(s.find((x) => x.id === 'id3').year, 1972);
  assert.ok(await page.$eval('.yearlist', (d) => d.open), 'Liste bleibt offen');
  await page.click('[data-act=yrdel][data-id=id2]');
  s = await songs();
  assert.equal(s.length, 4);
  await page.reload();
  assert.equal((await songs()).find((x) => x.id === 'id0').year, 1950, 'bleibt nach Neuladen');
  assert.deepEqual(errors, []);
  await page.screenshot({ path: process.env.SHOT || '/tmp/years.png' });
  await browser.close();
  console.log('OK years');
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
