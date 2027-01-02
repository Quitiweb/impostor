import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';
import { Room } from '../src/game.js';

test('crear, entrar por enlace y enterarse al momento', async (t) => {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, { token, body } = {}) => {
    const res = await fetch(base + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: token ? { 'x-token': token } : {} });
    return { status: res.status, data: await res.json() };
  };
  const { data: a } = await call('/api/rooms', { body: { name: 'Ana', avatar: [1, 1, 1, 1] } });
  const { data: first } = await call(`/api/rooms/${a.code}/state?v=0`, { token: a.token });
  const pending = call(`/api/rooms/${a.code}/state?v=${first.version}`, { token: a.token });
  const { data: b } = await call(`/api/rooms/${a.code}/join`, { body: { name: 'Luis' } });
  assert.equal((await pending).data.players.length, 2);
  assert.ok(!JSON.stringify((await call(`/api/rooms/${a.code}/state?v=0`, { token: b.token })).data).includes(a.token));

  assert.equal((await call(`/api/rooms/${a.code}/state`)).status, 401);
  assert.equal((await call('/api/rooms/NOPE/state')).status, 404);
  assert.equal((await call(`/api/rooms/${a.code}/action`, { token: b.token, body: { type: 'start' } })).status, 403);
  assert.equal((await call('/api/rooms', { body: { name: 'x'.repeat(5000) } })).status, 413);
  assert.equal((await fetch(`${base}/sala/${a.code}`)).status, 200);
  assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 404);

  // al echar a alguien, su móvil se entera
  const { data: now } = await call(`/api/rooms/${a.code}/state?v=0`, { token: b.token });
  const kicked = call(`/api/rooms/${a.code}/state?v=${now.version}`, { token: b.token });
  const target = now.players.find((p) => p.name === 'Luis').id;
  let res = await call(`/api/rooms/${a.code}/action`, { token: a.token, body: { type: 'kick', target } });
  assert.equal(res.status, 200);
  let k = await kicked;
  if (k.status === 200) k = await call(`/api/rooms/${a.code}/state?v=0`, { token: b.token });
  assert.equal(k.status, 401);
});

test('al reiniciar, la partida sigue donde estaba', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'impostor-'));
  const file = path.join(dir, 'data', 'rooms.json');
  let server, base;
  const open = async () => {
    server = createServer({ file });
    await new Promise((r) => server.listen(0, r));
    base = `http://127.0.0.1:${server.address().port}`;
  };
  const close = () => { server.saveNow(); server.closeAllConnections(); server.close(); };
  t.after(close);
  const call = async (url, token, body) => (await fetch(base + url, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: token ? { 'x-token': token } : {},
  })).json();

  await open();
  const host = await call('/api/rooms', null, { name: 'Ana' });
  const tokens = [host.token];
  for (const name of ['Luis', 'Eva', 'Leo']) tokens.push((await call(`/api/rooms/${host.code}/join`, null, { name })).token);
  await call(`/api/rooms/${host.code}/action`, host.token, { type: 'start' });
  for (const token of tokens) await call(`/api/rooms/${host.code}/action`, token, { type: 'ready' });
  const views = () => Promise.all(tokens.map((token) => call(`/api/rooms/${host.code}/state?v=0`, token)));
  const before = await views();
  close();
  await open();
  const after = await views();
  after.forEach((view, i) => {
    assert.equal(view.phase, 'turns');
    assert.deepEqual(view.game, before[i].game);
    assert.equal(view.host, before[i].host);
    assert.ok(view.version > before[i].version);
  });
  const { turn } = after[0].game; // y se puede seguir jugando
  const next = await call(`/api/rooms/${host.code}/action`, host.token, { type: 'pass', target: turn.id, pos: turn.pos });
  assert.equal(next.game.turn.pos, 1);
});

test('un archivo estropeado o antiguo no impide arrancar', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'impostor-')), 'rooms.json');
  writeFileSync(file, '{mal');
  assert.equal(createServer({ file }).roomCount(), 0);
  const players = [{ id: 'a', token: 't', name: 'Ana', avatar: [0, 0, 0, 0], connected: true, score: 5 }];
  writeFileSync(file, JSON.stringify([{ used: Date.now(), room: { code: 'ABC234', version: 3, phase: 'vote', players, used: [], hostId: 'a', creatorId: 'a', settings: {}, game: { people: null } } }]));
  assert.equal(createServer({ file }).roomCount(), 1);
  const room = Room.fromJSON(JSON.parse(readFileSync(file, 'utf8'))[0].room);
  assert.equal(room.phase, 'lobby');
  assert.equal(room.players.get('a').score, 5);
  assert.equal(room.settings.maxTies, 3);
});
