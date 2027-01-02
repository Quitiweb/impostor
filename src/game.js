// Reglas del juego. No sabe nada de HTTP: recibe acciones y calcula qué ve cada jugador.
import { randomInt, randomBytes } from 'node:crypto';
import { pickWord } from './words.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 20;
const AVATAR_LIMITS = [8, 6, 6, 8]; // color, ojos, boca, complemento

const rand = (n) => randomInt(n);

export class GameError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const fail = (message, status) => { throw new GameError(message, status); };

/** Impostores recomendados según cuántos juegan. */
export function impostorsFor(n) {
  if (n < 7) return 1;
  if (n < 11) return 2;
  if (n < 16) return 3;
  return 4;
}
/** Nunca puede haber tantos impostores que ganen nada más empezar. */
export const maxImpostors = (n) => Math.max(1, Math.min(4, Math.floor((n - 1) / 2)));

function cleanName(raw) {
  const name = String(raw ?? '').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!name) fail('Escribe tu nombre');
  if ([...name].length > 14) fail('El nombre puede tener 14 letras como mucho');
  return name;
}
function cleanAvatar(raw) {
  return AVATAR_LIMITS.map((max, i) => {
    const v = Array.isArray(raw) ? raw[i] : 0;
    return Number.isInteger(v) && v >= 0 && v < max ? v : 0;
  });
}

/**
 * Lo que se recuerda entre salas: palabras que ya han salido y quién lleva una racha de impostor.
 * Así, crear una sala nueva no repite palabras ni olvida las rachas.
 */
export class History {
  constructor({ words = [], streaks = [] } = {}) {
    this.words = new Set(words);
    this.streaks = new Map(streaks); // nombre -> partidas seguidas de impostor
  }

  toJSON() { return { words: [...this.words], streaks: [...this.streaks].slice(-500) }; }

  static key(name) { return name.toLocaleLowerCase('es'); }

  /** Sorteo con pesos: cada partida seguida de impostor reduce a la mitad las papeletas, sin llegar a cero. */
  drawImpostors(players, count) {
    const pool = players.map((p) => ({ id: p.id, tickets: 64 >> Math.min(6, this.streaks.get(History.key(p.name)) ?? 0) }));
    const chosen = new Set();
    while (chosen.size < count) {
      let ticket = rand(pool.reduce((sum, p) => sum + p.tickets, 0));
      const i = pool.findIndex((p) => (ticket -= p.tickets) < 0);
      chosen.add(pool.splice(i, 1)[0].id);
    }
    for (const p of players) {
      const key = History.key(p.name);
      const streak = chosen.has(p.id) ? (this.streaks.get(key) ?? 0) + 1 : 0;
      this.streaks.delete(key);
      if (streak) this.streaks.set(key, streak);
    }
    return chosen;
  }
}

export class Room {
  constructor(code, history = new History()) {
    this.history = history;
    this.code = code;
    this.version = 1;
    this.phase = 'lobby'; // lobby · reveal · turns · vote · verdict · guess · end
    this.players = new Map(); // id -> jugador, en orden de llegada
    this.creatorId = null;
    this.hostId = null;
    this.settings = { impostors: 0, laps: 1, hint: true, words: 'mix', openVotes: false, maxTies: 3, kids: false }; // impostors 0 = automático
    this.game = null;
  }

  touch() { this.version++; }

  // ---------- guardar y recuperar ----------
  toJSON() {
    const g = this.game;
    const { history, ...room } = this; // el historial se guarda aparte, es común a todas las salas
    return {
      ...room, players: [...this.players.values()],
      game: g && { ...g, people: [...g.people.values()] },
    };
  }

  static fromJSON({ used = [], ...data }, history) {
    const byId = (list) => new Map(list.map((p) => [p.id, p]));
    const room = new Room(data.code, history);
    used.forEach((word) => room.history.words.add(word)); // formato anterior: cada sala tenía su lista
    const { settings } = room;
    Object.assign(room, data, {
      settings: { ...settings, ...data.settings }, // por si la versión nueva trae ajustes que antes no había
      players: byId(data.players),
      version: data.version + 1000, // mayor que cualquier versión que ya tenga un móvil
    });
    try {
      if (data.game) room.game = { ties: 0, ...room.settings, ...data.game, people: byId(data.game.people) };
      for (const id of room.players.keys()) room.view(id);
    } catch { // partida incompatible con esta versión: se conserva la sala, con sus jugadores y puntos
      room.game = null;
      room.phase = 'lobby';
    }
    return room;
  }

  // ---------- jugadores ----------
  join(rawName, rawAvatar) {
    if (this.players.size >= MAX_PLAYERS) fail('La sala está llena', 409);
    const name = cleanName(rawName);
    const same = (p) => p.name.localeCompare(name, 'es', { sensitivity: 'base' }) === 0;
    if ([...this.players.values()].some(same)) fail(`Ya hay alguien que se llama ${name}`, 409);
    const player = {
      id: randomBytes(5).toString('hex'),
      token: randomBytes(18).toString('base64url'),
      name, avatar: cleanAvatar(rawAvatar), connected: true, score: 0,
    };
    this.players.set(player.id, player);
    if (!this.creatorId) this.creatorId = player.id;
    if (!this.hostId) this.hostId = player.id;
    this.touch();
    return player;
  }

  byToken(token) {
    if (!token) return null;
    for (const p of this.players.values()) if (p.token === token) return p;
    return null;
  }

  setConnected(id, connected) {
    const p = this.players.get(id);
    if (!p || p.connected === connected) return;
    p.connected = connected;
    if (connected && id === this.creatorId) this.hostId = id; // quien invitó recupera el mando
    this.touch();
  }

  /** Si el anfitrión se queda sin conexión, otro puede seguir la partida. */
  replaceHost() {
    if (this.players.get(this.hostId)?.connected) return;
    const next = [...this.players.values()].find((p) => p.connected);
    if (next) { this.hostId = next.id; this.touch(); }
  }

  remove(id) {
    if (!this.players.delete(id)) return;
    if (this.creatorId === id) this.creatorId = null;
    if (this.hostId === id) {
      const all = [...this.players.values()];
      this.hostId = (all.find((p) => p.connected) ?? all[0])?.id ?? null;
      this.creatorId = this.hostId;
    }
    const g = this.game;
    const person = g?.people.get(id);
    if (person) {
      person.left = true;
      if (this.phase === 'guess' && g.verdict.out === id) this.finish('group');
      else if (person.alive && !['end', 'lobby'].includes(this.phase)) {
        person.alive = false;
        delete g.votes[id];
        for (const [voter, target] of Object.entries(g.votes)) if (target === id) delete g.votes[voter];
        g.queue = g.queue.filter((t, i) => i < g.pos || t.id !== id);
        if (!['verdict', 'guess'].includes(this.phase)) {
          const winner = this.winner();
          if (winner) this.finish(winner);
          else this.settle();
        }
      }
    }
    this.touch();
  }

  // ---------- partida ----------
  alive() { return [...this.game.people.values()].filter((p) => p.alive); }

  winner() {
    const alive = this.alive();
    const impostors = alive.filter((p) => p.impostor).length;
    if (impostors === 0) return 'group';
    if (impostors >= alive.length - impostors) return 'impostors';
    return null;
  }

  start() {
    const players = [...this.players.values()];
    if (players.length < MIN_PLAYERS) fail(`Hacen falta ${MIN_PLAYERS} jugadores como mínimo`);
    const count = Math.min(this.settings.impostors || impostorsFor(players.length), maxImpostors(players.length));
    const ids = players.map((p) => p.id);
    const impostors = this.history.drawImpostors(players, count);
    const { word, category } = pickWord(this.settings.kids ? 'infantil' : this.settings.words, this.history.words, rand);
    this.game = {
      word, category, count, hint: this.settings.hint, laps: this.settings.laps,
      openVotes: this.settings.openVotes, maxTies: this.settings.maxTies, ties: 0,
      people: new Map(players.map((p) => [p.id, {
        id: p.id, name: p.name, avatar: p.avatar, impostor: impostors.has(p.id),
        alive: true, ready: false, left: false,
      }])),
      round: 0, starter: ids[rand(ids.length)], queue: [], pos: 0, votes: {}, verdict: null, result: null,
    };
    this.phase = 'reveal';
  }

  startTurns() {
    const g = this.game;
    const all = [...g.people.values()];
    const from = all.findIndex((p) => p.id === g.starter);
    const order = [...all.slice(from), ...all.slice(0, from)].filter((p) => p.alive);
    g.round++;
    g.queue = [];
    for (let lap = 1; lap <= g.laps; lap++) order.forEach((p) => g.queue.push({ id: p.id, lap }));
    g.pos = 0;
    g.votes = {};
    g.verdict = null;
    g.starter = order[1 % order.length].id; // la siguiente ronda la empieza otro
    this.phase = 'turns';
  }

  /** Avanza de fase si ya se ha cumplido lo que se esperaba. */
  settle(force = false) {
    const g = this.game;
    if (this.phase === 'reveal' && (force || this.alive().every((p) => p.ready))) this.startTurns();
    else if (this.phase === 'turns' && g.pos >= g.queue.length) this.phase = 'vote';
    else if (this.phase === 'vote' && (force || this.alive().every((p) => g.votes[p.id]))) this.countVotes();
  }

  countVotes() {
    const g = this.game;
    const tally = {};
    for (const target of Object.values(g.votes)) tally[target] = (tally[target] ?? 0) + 1;
    const top = Math.max(0, ...Object.values(tally));
    const leaders = Object.keys(tally).filter((id) => tally[id] === top);
    const out = leaders.length === 1 ? g.people.get(leaders[0]) : null; // el empate no echa a nadie
    if (out) out.alive = false;
    g.ties = out ? 0 : g.ties + 1; // empates seguidos
    g.verdict = { out: out?.id ?? null, impostor: out?.impostor ?? false, tally, votes: { ...g.votes } };
    this.phase = 'verdict';
  }

  afterVerdict() {
    const g = this.game;
    const winner = this.winner();
    const out = g.people.get(g.verdict.out);
    // El último impostor pillado tiene una oportunidad: adivinar la palabra.
    if (winner === 'group' && out?.impostor && !out.left) this.phase = 'guess';
    else if (winner) this.finish(winner);
    else if (g.ties >= g.maxTies) this.finish('impostors', { byTies: true });
    else this.startTurns();
  }

  finish(winner, { guessed = false, byTies = false } = {}) {
    const g = this.game;
    g.result = { winner, guessed, byTies };
    for (const person of g.people.values()) {
      const player = this.players.get(person.id);
      if (!player) continue;
      if (winner === 'impostors' && person.impostor) player.score += 2;
      if (winner === 'group' && !person.impostor) player.score += 1;
    }
    this.phase = 'end';
  }

  // ---------- acciones ----------
  act(player, action) {
    const { type } = action;
    const g = this.game;
    const me = g?.people.get(player.id);
    const host = () => player.id === this.hostId || fail('Eso solo lo puede hacer el anfitrión', 403);
    const during = (...phases) => phases.includes(this.phase) || fail('La partida ya ha avanzado', 409);
    const playing = () => me?.alive || fail('Ahora mismo no estás jugando', 403);

    switch (type) {
      case 'settings': {
        host(); during('lobby');
        const s = action.settings ?? {};
        if ([0, 1, 2, 3, 4].includes(s.impostors)) this.settings.impostors = s.impostors;
        if ([1, 2, 3].includes(s.laps)) this.settings.laps = s.laps;
        if (typeof s.hint === 'boolean') this.settings.hint = s.hint;
        if ([3, 4, 5].includes(s.maxTies)) this.settings.maxTies = s.maxTies;
        if (typeof s.kids === 'boolean') this.settings.kids = s.kids;
        if (typeof s.openVotes === 'boolean') this.settings.openVotes = s.openVotes;
        if (['mix', 'andaluz', 'general'].includes(s.words)) this.settings.words = s.words;
        break;
      }
      case 'start': host(); during('lobby', 'end'); this.start(); break;
      case 'lobby': host(); during('end'); this.phase = 'lobby'; this.game = null; break;
      case 'ready': during('reveal'); playing(); me.ready = true; this.settle(); break;
      case 'begin': host(); during('reveal'); this.settle(true); break;
      case 'pass': { // pasa el turno quien habla, o el anfitrión por alguien que no responde
        during('turns');
        const current = g.queue[g.pos].id;
        if (action.target !== current || g.pos !== action.pos) fail('Ese turno ya ha pasado', 409);
        if (player.id !== current) host();
        g.pos++;
        this.settle();
        break;
      }
      case 'vote': {
        during('vote'); playing();
        const target = g.people.get(action.target);
        if (!target?.alive || target.id === player.id) fail('No puedes votar a esa persona');
        g.votes[player.id] = target.id;
        this.settle();
        break;
      }
      case 'closeVote':
        host(); during('vote');
        if (!Object.keys(g.votes).length) fail('Todavía no ha votado nadie');
        this.settle(true);
        break;
      case 'next': host(); during('verdict'); this.afterVerdict(); break;
      case 'judge': // quien sabe la palabra dice si el impostor la ha acertado
        during('guess');
        if (!me || me.impostor) fail('Lo tiene que decir alguien que sepa la palabra', 403);
        this.finish(action.correct === true ? 'impostors' : 'group', { guessed: action.correct === true });
        break;
      case 'kick':
        host();
        if (action.target === player.id) fail('No puedes echarte a ti mismo');
        this.remove(action.target);
        break;
      case 'leave': this.remove(player.id); break;
      default: fail('Acción desconocida');
    }
    this.touch();
  }

  // ---------- lo que ve cada uno ----------
  /** Con votación a ciegas, al móvil solo llega cuántos votos tiene cada uno, no de quién son. */
  verdictView() {
    const { votes, ...verdict } = this.game.verdict;
    return this.game.openVotes ? { ...verdict, votes } : verdict;
  }

  /** Nunca incluye nada secreto que ese jugador no deba saber, ni mirando la red del navegador. */
  view(playerId) {
    const n = this.players.size;
    const g = this.game;
    const out = {
      code: this.code, version: this.version, phase: this.phase, you: playerId, host: this.hostId,
      settings: { ...this.settings }, auto: impostorsFor(n), max: maxImpostors(n), min: MIN_PLAYERS,
      players: [...this.players.values()].map(({ id, name, avatar, connected, score }) =>
        ({ id, name, avatar, connected, score })),
      game: null,
    };
    if (!g) return out;

    const me = g.people.get(playerId);
    const ended = this.phase === 'end';
    out.game = {
      count: g.count, round: g.round, laps: g.laps, hint: g.hint, openVotes: g.openVotes, ties: g.ties, maxTies: g.maxTies,
      people: [...g.people.values()].map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar, alive: p.alive, left: p.left, ready: p.ready,
        voted: p.id in g.votes, ...(ended && { impostor: p.impostor }),
      })),
      turn: this.phase === 'turns' ? { ...g.queue[g.pos], pos: g.pos } : null,
      order: this.phase === 'turns'
        ? g.queue.map((t, i) => ({ ...t, done: i < g.pos })).filter((t) => t.lap === g.queue[g.pos].lap)
        : null,
      myVote: g.votes[playerId] ?? null,
      verdict: ['verdict', 'guess'].includes(this.phase) ? this.verdictView() : null,
      result: g.result,
      card: me ? {
        impostor: me.impostor,
        word: me.impostor ? null : g.word,
        category: me.impostor && g.hint ? g.category : null, // el grupo no sabe qué pista tiene el impostor
      } : null,
      ...(ended && { word: g.word, category: g.category }),
    };
    return out;
  }
}
