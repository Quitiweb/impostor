// Dónde se guardan las salas para que sobrevivan a un reinicio: un archivo en casa, o Redis (Upstash) en internet.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export function fileStore(file) {
  let works = true;
  return {
    delay: 300,
    async load() {
      try { return readFileSync(file, 'utf8'); } catch (err) {
        if (err.code !== 'ENOENT') console.error('No se han podido leer las salas:', err.message);
        return null;
      }
    },
    async save(text) {
      if (!works) return true;
      try {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
        renameSync(`${file}.tmp`, file); // de golpe, para no dejar nunca un archivo a medias
      } catch (err) {
        console.error('No se pueden guardar las salas; se perderán al reiniciar:', err.message);
        works = false;
      }
      return true;
    },
  };
}

/**
 * Al publicar una versión, el servidor viejo y el nuevo conviven un rato. Manda el último que ha cargado las salas:
 * el otro ya no puede guardar, y así no pisa la partida con datos atrasados.
 */
const LOAD = "redis.call('SET', KEYS[1], ARGV[1]) return redis.call('GET', KEYS[2])";
const SAVE = "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET', KEYS[2], ARGV[2]) return 1";
const KEYS = ['2', 'impostor:owner', 'impostor:rooms'];

export function redisStore(url, token) {
  const me = randomUUID();
  async function command(...args) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) throw new Error(`Redis: ${body.error ?? res.status}`);
    return body.result;
  }
  return {
    delay: 50,
    load: () => command('EVAL', LOAD, ...KEYS, me),
    /** Devuelve false si otro servidor ha tomado el relevo. */
    save: async (text) => (await command('EVAL', SAVE, ...KEYS, me, text)) === 1,
  };
}
