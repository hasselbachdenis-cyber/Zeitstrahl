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
