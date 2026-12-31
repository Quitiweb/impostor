import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.js';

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
