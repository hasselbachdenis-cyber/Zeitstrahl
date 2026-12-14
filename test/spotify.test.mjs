import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaylistId, mapTrack } from '../js/spotify.js';

test('Playlist-ID aus Link, URI und nackter ID', () => {
  assert.equal(parsePlaylistId('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(parsePlaylistId('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(parsePlaylistId('37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(parsePlaylistId('hallo'), null);
  assert.equal(parsePlaylistId(''), null);
});

test('mapTrack: Jahr, Interpreten, Sampler-Markierung, Aussortieren', () => {
  const t = { id: 'a1', uri: 'spotify:track:a1', name: 'X', artists: [{ name: 'P' }, { name: 'Q' }], album: { release_date: '1984-05-01', album_type: 'album' } };
  assert.deepEqual(mapTrack(t), { id: 'a1', uri: 'spotify:track:a1', title: 'X', artist: 'P, Q', year: 1984, suspect: false });
  assert.equal(mapTrack({ ...t, album: { release_date: '1999', album_type: 'compilation' } }).suspect, true);
  assert.equal(mapTrack({ ...t, is_local: true }), null);
  assert.equal(mapTrack({ ...t, album: {} }), null);
  assert.equal(mapTrack(null), null);
});

import { pickTrack } from '../js/spotify.js';
import { PRESETS } from '../js/presets.js';

test('pickTrack: nimmt Studio-Original, meidet Live und Sampler, prüft Interpret', () => {
  const t = (id, name, artist, album, date, type = 'album') => ({ id, uri: 'spotify:track:' + id, name, artists: [{ name: artist }], album: { name: album, release_date: date, album_type: type } });
  const items = [
    t('1', 'Paranoid', 'Black Sabbath', 'Greatest Hits', '2009', 'compilation'),
    t('2', 'Paranoid - Live', 'Black Sabbath', 'Reunion', '1998'),
    t('3', 'Paranoid (2009 Remaster)', 'Black Sabbath', 'Paranoid', '1970-09-18'),
    t('4', 'Paranoid', 'Tribute Band', 'Paranoid', '1999'),
  ];
  assert.equal(pickTrack(items, 'Paranoid', 'Black Sabbath').id, '3');
  assert.equal(pickTrack(items, 'Iron Man', 'Black Sabbath'), null);
  assert.equal(pickTrack([], 'x', 'y'), null);
});

test('Presets: keine Dubletten, Titel und Interpret gefüllt', () => {
  for (const p of PRESETS) {
    const keys = p.songs.map(([a, b]) => (a + '|' + b).toLowerCase());
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(p.songs.every(([a, b]) => a && b));
    assert.ok(p.songs.length >= 50);
  }
});
