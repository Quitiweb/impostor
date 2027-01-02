// Servidor HTTP sin dependencias. Las salas viven en memoria y se copian fuera para sobrevivir a un reinicio (store.js).
// Los móviles se enteran de los cambios con "long polling": funciona en cualquier wifi, proxy o túnel.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createHash, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Room, History, GameError } from './game.js';
import { fileStore, redisStore } from './store.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// Web con el index.html de la raíz (GitHub Pages). Solo se usa para invitar cuando se juega por la wifi.
const LINK_URL = (process.env.LINK_URL ?? 'https://quitiweb.github.io/impostor').replace(/\/+$/, '');
const MAX_ROOMS = 500;
const POLL_MS = 20_000;
const AWAY_MS = 8_000; // sin noticias de un móvil: aparece como desconectado
const HOST_AWAY_MS = 40_000; // y si es el anfitrión, el mando pasa a otro
const ROOM_TTL_MS = 48 * 3600_000;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

function lanAddress() {
  const all = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal);
  return (all.find((i) => i.address.startsWith('192.168.')) ?? all[0])?.address ?? null;
}

/** Cambia cuando cambia la web: así los móviles saben que tienen que recargar. */
function webVersion() {
  const hash = createHash('sha1');
  for (const name of readdirSync(PUBLIC).sort()) if (TYPES[path.extname(name)]) hash.update(readFileSync(path.join(PUBLIC, name)));
  return hash.digest('hex').slice(0, 10);
}

export function createServer({ store = null } = {}) {
  const build = webVersion();
  const rooms = new Map(); // code -> { room, waiters: Set, seen: Map(id -> {timer, open}), used }

  let history = new History();

  // ---------- guardar y recuperar ----------
  let loading = null; // promesa de carga; null = este servidor no lleva las salas
  let saveTimer = null;
  let saving = null;
  let dirty = false;

  /** Se carga con la primera petición y no al arrancar: hasta entonces puede estar jugándose en el servidor viejo. */
  function ready() {
    loading ??= load().catch((err) => {
      loading = null;
      console.error('No se han podido recuperar las salas:', err.message);
      throw new GameError('Recuperando las salas, prueba en unos segundos', 503);
    });
    return loading;
  }

  async function load() {
    const text = store && await store.load(); // si falla, no se sigue: empezar de cero borraría las salas guardadas
    if (!text) return;
    let data;
    try { data = JSON.parse(text); } catch (err) { console.error('Salas guardadas ilegibles:', err.message); return; }
    try { history = new History(data.history); } catch { /* se empieza de cero */ }
    for (const saved of Array.isArray(data) ? data : data.rooms ?? []) {
      if (Date.now() - saved.used > ROOM_TTL_MS) continue;
      try {
        const room = Room.fromJSON(saved.room, history);
        const entry = { room, waiters: new Set(), seen: new Map(), used: saved.used };
        rooms.set(room.code, entry);
        for (const id of room.players.keys()) markSeen(entry, id, 0); // si no vuelven, saldrán sin conexión
      } catch (err) { console.error('Sala descartada:', err.message); }
    }
  }

  /** Otro servidor lleva ya las salas: los móviles que esperan aquí se vuelven a conectar y llegan a él. */
  function release() {
    loading = null;
    for (const entry of rooms.values()) {
      for (const waiter of [...entry.waiters]) waiter.drop();
      for (const s of entry.seen.values()) s.timers.forEach(clearTimeout);
    }
    rooms.clear();
    history = new History();
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    dirty = true;
    saving ??= (async () => {
      while (dirty && store && loading) {
        dirty = false;
        const data = { history, rooms: [...rooms.values()].map(({ room, used }) => ({ room, used })) };
        if (!await store.save(JSON.stringify(data))) release();
      }
    })().catch((err) => {
      console.error('No se han podido guardar las salas:', err.message);
      saveTimer ??= setTimeout(saveNow, 3000).unref();
    }).finally(() => { saving = null; });
    return saving;
  }
  const save = () => { if (store) saveTimer ??= setTimeout(saveNow, store.delay).unref(); };

  function newRoom() {
    if (rooms.size >= MAX_ROOMS) throw new GameError('Hay demasiadas salas abiertas, prueba en un rato', 503);
    let code;
    do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
    const entry = { room: new Room(code, history), waiters: new Set(), seen: new Map(), used: Date.now() };
    rooms.set(code, entry);
    return entry;
  }

  function notify(entry) {
    save();
    for (const waiter of [...entry.waiters]) if (waiter.since !== entry.room.version) waiter.reply();
  }

  function markSeen(entry, id, delta) {
    const s = entry.seen.get(id) ?? { open: 0, timers: [] };
    entry.seen.set(id, s);
    s.open += delta;
    s.timers.forEach(clearTimeout);
    s.timers = [];
    if (s.open > 0) { entry.room.setConnected(id, true); return; }
    s.timers = [
      setTimeout(() => { entry.room.setConnected(id, false); notify(entry); }, AWAY_MS),
      setTimeout(() => { if (entry.room.hostId === id) { entry.room.replaceHost(); notify(entry); } }, HOST_AWAY_MS),
    ];
    s.timers.forEach((t) => t.unref());
  }

  const sweep = setInterval(() => {
    for (const [code, entry] of rooms) if (Date.now() - entry.used > ROOM_TTL_MS) rooms.delete(code);
  }, 600_000);
  sweep.unref();

  function json(res, status, body) {
    if (res.writableEnded || res.destroyed) return;
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  async function readBody(req) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) throw new GameError('Demasiados datos', 413);
      chunks.push(chunk);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
      if (body && typeof body === 'object') return body;
    } catch { /* se responde abajo */ }
    throw new GameError('Datos no válidos');
  }

  async function api(req, res, url) {
    const [, , resource, code, verb] = url.pathname.split('/');
    if (resource === 'info' && req.method === 'GET') {
      const lan = lanAddress();
      const publicUrl = process.env.PUBLIC_URL?.replace(/\/+$/, '') || null;
      return json(res, 200, { publicUrl, linkUrl: LINK_URL || null, lanUrl: lan && `http://${lan}:${req.socket.localPort}` });
    }
    if (resource !== 'rooms') throw new GameError('No existe', 404);
    await ready();

    if (!code && req.method === 'POST') {
      const body = await readBody(req);
      const entry = newRoom();
      try {
        const p = entry.room.join(body.name, body.avatar);
        markSeen(entry, p.id, 0);
        save();
        return json(res, 201, { code: entry.room.code, token: p.token });
      } catch (err) { rooms.delete(entry.room.code); throw err; }
    }

    const entry = rooms.get(String(code).toUpperCase());
    if (!entry) throw new GameError('Esta sala ya no existe', 404);
    entry.used = Date.now();
    const { room } = entry;

    if (verb === 'join' && req.method === 'POST') {
      const body = await readBody(req);
      const p = room.join(body.name, body.avatar);
      markSeen(entry, p.id, 0);
      notify(entry);
      return json(res, 201, { code: room.code, token: p.token });
    }

    const player = room.byToken(req.headers['x-token']);
    if (!player) throw new GameError('No estás en esta sala', 401);

    if (verb === 'state' && req.method === 'GET') {
      markSeen(entry, player.id, 1);
      notify(entry);
      const waiter = { since: Number(url.searchParams.get('v')) || 0 };
      let open = true;
      const close = () => {
        if (!open) return;
        open = false;
        clearTimeout(waiter.timer);
        entry.waiters.delete(waiter);
        if (room.players.has(player.id)) markSeen(entry, player.id, -1);
      };
      waiter.drop = () => { close(); json(res, 503, { error: 'Reconectando' }); };
      waiter.reply = () => {
        close();
        if (room.players.has(player.id)) json(res, 200, { ...room.view(player.id), build });
        else json(res, 401, { known: true, error: 'Ya no estás en esta sala' });
      };
      res.on('close', close);
      if (waiter.since !== room.version) return waiter.reply();
      waiter.timer = setTimeout(waiter.reply, POLL_MS);
      entry.waiters.add(waiter);
      return;
    }

    if (verb === 'action' && req.method === 'POST') {
      const body = await readBody(req);
      if (!room.players.has(player.id)) throw new GameError('No estás en esta sala', 401);
      room.act(player, body);
      if (!room.players.size) rooms.delete(room.code);
      notify(entry);
      return json(res, 200, room.players.has(player.id) ? { ...room.view(player.id), build } : { left: true });
    }
    throw new GameError('No existe', 404);
  }

  async function files(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new GameError('No permitido', 405);
    let name;
    try { name = decodeURIComponent(url.pathname); } catch { throw new GameError('No existe', 404); }
    const page = name === '/' || /^\/sala\/\w+\/?$/.test(name);
    const file = path.join(PUBLIC, page ? 'index.html' : name);
    if (!file.startsWith(PUBLIC) || !TYPES[path.extname(file)]) throw new GameError('No existe', 404);
    let data;
    try { data = await readFile(file); } catch { throw new GameError('No existe', 404); }
    if (page) {
      // La vista previa de WhatsApp necesita la dirección completa de la imagen.
      const host = /^[\w.:[\]-]+$/.test(req.headers.host ?? '') ? req.headers.host : 'localhost';
      const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const origin = process.env.PUBLIC_URL?.replace(/\/+$/, '') || `${proto}://${host}`;
      data = data.toString().replaceAll('__ORIGIN__', origin);
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)],
      'cache-control': name.startsWith('/fonts/') ? 'public, max-age=31536000' : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      await (url.pathname.startsWith('/api/') ? api : files)(req, res, url);
    } catch (err) {
      if (!(err instanceof GameError)) console.error(err);
      const known = err instanceof GameError;
      json(res, known ? err.status : 500, { known, error: known ? err.message : 'Algo ha fallado en el servidor' });
    }
  });
  server.on('close', () => { clearInterval(sweep); clearTimeout(saveTimer); });
  return Object.assign(server, { ready, saveNow, release, roomCount: () => rooms.size });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { PORT, PUBLIC_URL, ROOMS_FILE, UPSTASH_REDIS_REST_URL: redisUrl, UPSTASH_REDIS_REST_TOKEN: redisToken } = process.env;
  const port = Number(PORT) || 3000;
  const online = Boolean(redisUrl && redisToken);
  const store = online ? redisStore(redisUrl, redisToken)
    : fileStore(ROOMS_FILE || fileURLToPath(new URL('../data/rooms.json', import.meta.url)));
  const server = createServer({ store });
  if (!online) await server.ready();
  server.listen(port, () => {
    const lan = lanAddress();
    console.log('\n  El Impostor está en marcha\n');
    console.log(`  En este ordenador:        http://localhost:${port}`);
    if (lan) console.log(`  En los móviles (wifi):    http://${lan}:${port}`);
    if (PUBLIC_URL) console.log(`  Dirección pública:        ${PUBLIC_URL}`);
    console.log(`  Salas guardadas en:       ${online ? 'Redis' : 'este ordenador'}`);
    if (server.roomCount()) console.log(`  Salas recuperadas:        ${server.roomCount()}`);
    console.log('\n  Para pararlo: Ctrl + C\n');
  });
  let closing = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
      if (closing) return;
      closing = true;
      await server.saveNow();
      server.release();
      setTimeout(() => process.exit(0), 100); // tiempo para avisar a los móviles que estaban esperando
    });
  }
}
