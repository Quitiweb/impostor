import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';
import http from 'node:http';
import { Room } from '../src/game.js';
import { fileStore, redisStore } from '../src/store.js';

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
    server = createServer({ store: fileStore(file) });
    await new Promise((r) => server.listen(0, r));
    base = `http://127.0.0.1:${server.address().port}`;
  };
  const close = async () => { await server.saveNow(); server.release(); server.closeAllConnections(); server.close(); };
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
  await close();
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

test('un archivo estropeado o antiguo no impide arrancar', async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'impostor-')), 'rooms.json');
  writeFileSync(file, '{mal');
  const count = async () => { const server = createServer({ store: fileStore(file) }); await server.ready(); return server.roomCount(); };
  assert.equal(await count(), 0);
  const players = [{ id: 'a', token: 't', name: 'Ana', avatar: [0, 0, 0, 0], connected: true, score: 5 }];
  writeFileSync(file, JSON.stringify([{ used: Date.now(), room: { code: 'ABC234', version: 3, phase: 'vote', players, used: [], hostId: 'a', creatorId: 'a', settings: {}, game: { people: null } } }]));
  assert.equal(await count(), 1);
  const room = Room.fromJSON(JSON.parse(readFileSync(file, 'utf8'))[0].room);
  assert.equal(room.phase, 'lobby');
  assert.equal(room.players.get('a').score, 5);
  assert.equal(room.settings.maxTies, 3);
});

test('en internet: la versión nueva releva a la vieja sin perder nada', async (t) => {
  // imitación mínima de la API de Upstash
  const db = {};
  let broken = false;
  const redis = http.createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const [, script, , owner, rooms, me, value] = JSON.parse(text);
    let result;
    if (script.startsWith('if')) { result = db[owner] === me ? 1 : 0; if (result) db[rooms] = value; } else { db[owner] = me; result = db[rooms] ?? null; }
    res.statusCode = broken ? 500 : 200;
    res.end(JSON.stringify(broken ? { error: 'caído' } : { result }));
  });
  await new Promise((r) => redis.listen(0, r));
  const servers = [];
  const start = async () => {
    const server = createServer({ store: redisStore(`http://127.0.0.1:${redis.address().port}`, 'x') });
    servers.push(server);
    await new Promise((r) => server.listen(0, r));
    return `http://127.0.0.1:${server.address().port}`;
  };
  t.after(() => [...servers, redis].forEach((s) => { s.closeAllConnections(); s.close(); }));
  const call = async (base, url, token, body) => {
    const res = await fetch(base + url, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: token ? { 'x-token': token } : {} });
    return { status: res.status, ...(await res.json()) };
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const old = await start();
  const a = await call(old, '/api/rooms', null, { name: 'Ana' });
  const b = await call(old, `/api/rooms/${a.code}/join`, null, { name: 'Luis' });
  const fresh = await start(); // arranca la nueva mientras se sigue jugando en la vieja
  await call(old, `/api/rooms/${a.code}/join`, null, { name: 'Eva' });
  await wait(150);

  const seen = await call(old, `/api/rooms/${a.code}/state?v=0`, b.token);
  const stuck = call(old, `/api/rooms/${a.code}/state?v=${seen.version}`, b.token); // un móvil sigue esperando en la vieja
  const moved = await call(fresh, `/api/rooms/${a.code}/action`, a.token, { type: 'start' });
  assert.equal(moved.players.length, 3);
  assert.equal(moved.phase, 'reveal');
  await wait(150);
  const saved = db['impostor:rooms'];
  await servers[0].saveNow(); // la vieja intenta guardar: no puede, y suelta a quien esperaba
  assert.equal((await stuck).status, 503);
  assert.equal(db['impostor:rooms'], saved);
  assert.equal((await call(fresh, `/api/rooms/${a.code}/state?v=0`, b.token)).phase, 'reveal');

  // si el almacén falla al cargar, no se dice que la sala no existe ni se borra nada
  broken = true;
  const third = await start();
  assert.equal((await call(third, `/api/rooms/${a.code}/state?v=0`, b.token)).status, 503);
  broken = false;
  assert.equal((await call(third, `/api/rooms/${a.code}/state?v=0`, b.token)).phase, 'reveal');
});
