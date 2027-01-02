import test from 'node:test';
import assert from 'node:assert/strict';
import { ANDALUZAS, GENERALES, INFANTILES } from '../src/words.js';
import { Room, History, impostorsFor, maxImpostors } from '../src/game.js';

function setup(n, settings = {}) {
  const room = new Room('TEST');
  const ps = Array.from({ length: n }, (_, i) => room.join(`J${i}`, [0, 0, 0, 0]));
  Object.assign(room.settings, settings);
  room.act(ps[0], { type: 'start' });
  const people = [...room.game.people.values()];
  const find = (id) => ps.find((p) => p.id === id);
  return {
    room, ps, host: ps[0],
    imps: people.filter((p) => p.impostor).map((p) => find(p.id)),
    civs: people.filter((p) => !p.impostor).map((p) => find(p.id)),
    ready() { ps.forEach((p) => room.act(p, { type: 'ready' })); },
    talk() {
      while (room.phase === 'turns') {
        const { id } = room.game.queue[room.game.pos];
        room.act(find(id), { type: 'pass', target: id, pos: room.game.pos });
      }
    },
    vote(target, other) {
      for (const p of room.alive()) room.act(find(p.id), { type: 'vote', target: p.id === target.id ? other.id : target.id });
    },
  };
}

test('número de impostores según jugadores', () => {
  assert.deepEqual([3, 6, 7, 10, 11, 15, 16, 20].map(impostorsFor), [1, 1, 2, 2, 3, 3, 4, 4]);
  for (let n = 3; n <= 20; n++) assert.ok(impostorsFor(n) <= maxImpostors(n));
});

test('la palabra no llega nunca al impostor ni a quien mira', () => {
  for (const hint of [true, false]) {
    const s = setup(7, { hint });
    const late = s.room.join('Tarde', []);
    const check = () => {
      for (const p of [...s.imps, late]) {
        const json = JSON.stringify(s.room.view(p.id));
        assert.ok(!json.includes(s.room.game.word), `se filtra en ${s.room.phase}`);
        if (!hint) assert.ok(!json.includes(s.room.game.category));
      }
      for (const p of [...s.civs, late]) for (const q of s.room.view(p.id).game.people) assert.ok(!('impostor' in q));
      assert.equal(s.room.view(s.civs[0].id).game.card.word, s.room.game.word);
      for (const p of s.civs) assert.ok(!JSON.stringify(s.room.view(p.id)).includes(s.room.game.category), 'el grupo no ve la categoría');
      for (const p of s.imps) assert.equal(s.room.view(p.id).game.card.category, hint ? s.room.game.category : null);
      assert.equal(s.room.view(late.id).game.card, null);
    };
    check(); s.ready(); check(); s.talk(); check();
    s.vote(s.imps[0], s.civs[0]); check();
    s.room.act(s.host, { type: 'next' }); check(); s.talk();
    s.vote(s.imps[1], s.civs[0]); s.room.act(s.host, { type: 'next' });
    assert.equal(s.room.phase, 'guess'); check();
    s.room.act(s.civs[0], { type: 'judge', correct: false });
    assert.equal(s.room.view(late.id).game.word, s.room.game.word);
    assert.equal(s.room.players.get(s.civs[0].id).score, 1);
  }
});

test('el impostor pillado gana si acierta la palabra', () => {
  const s = setup(4);
  s.ready(); s.talk(); s.vote(s.imps[0], s.civs[0]);
  s.room.act(s.host, { type: 'next' });
  assert.throws(() => s.room.act(s.imps[0], { type: 'judge', correct: true }));
  s.room.act(s.civs[1], { type: 'judge', correct: true });
  assert.deepEqual(s.room.game.result, { winner: 'impostors', guessed: true, byTies: false });
  assert.equal(s.room.players.get(s.imps[0].id).score, 2);
});

test('gana el impostor cuando quedan dos', () => {
  const s = setup(3);
  s.ready(); s.talk(); s.vote(s.civs[0], s.civs[1]);
  assert.equal(s.room.game.verdict.impostor, false);
  s.room.act(s.host, { type: 'next' });
  assert.equal(s.room.game.result.winner, 'impostors');
});

test('con empate no sale nadie y empieza otra persona', () => {
  const s = setup(4);
  s.ready();
  const first = s.room.game.queue[0].id;
  s.talk();
  s.ps.forEach((p, i) => s.room.act(p, { type: 'vote', target: s.ps[(i + 1) % 4].id }));
  assert.equal(s.room.game.verdict.out, null);
  s.room.act(s.host, { type: 'next' });
  assert.equal(s.room.phase, 'turns');
  assert.notEqual(s.room.game.queue[0].id, first);
});

test('varios turnos antes de votar y sin saltos por doble toque', () => {
  const s = setup(4, { laps: 2 });
  s.ready();
  assert.equal(s.room.game.queue.length, 8);
  const { id } = s.room.game.queue[0];
  s.room.act(s.host, { type: 'pass', target: id, pos: 0 });
  assert.throws(() => s.room.act(s.host, { type: 'pass', target: id, pos: 0 }));
  assert.equal(s.room.game.pos, 1);
});

test('si alguien se va, la partida sigue o termina', () => {
  for (const phase of ['reveal', 'turns', 'vote', 'verdict', 'guess']) {
    for (const who of ['imp', 'civ', 'current']) {
      const s = setup(5);
      if (phase !== 'reveal') s.ready();
      if (['vote', 'verdict', 'guess'].includes(phase)) s.talk();
      if (['verdict', 'guess'].includes(phase)) s.vote(s.imps[0], s.civs[0]);
      if (phase === 'guess') s.room.act(s.host, { type: 'next' });
      const id = who === 'imp' ? s.imps[0].id : who === 'civ' ? s.civs[0].id : s.room.game.queue[s.room.game.pos]?.id ?? s.civs[1].id;
      const left = s.ps.find((p) => p.id === id);
      s.room.act(left, { type: 'leave' });
      for (const p of s.room.players.keys()) s.room.view(p);
      if (id === s.imps[0].id) {
        if (s.room.phase === 'verdict') s.room.act(s.room.players.get(s.room.hostId), { type: 'next' });
        assert.equal(s.room.game.result?.winner, 'group', `${phase}/${who}`);
      } else assert.ok(s.room.phase !== 'end');
    }
  }
});

test('solo el anfitrión manda, y recupera el mando al volver', () => {
  const s = setup(3);
  assert.throws(() => s.room.act(s.ps[1], { type: 'begin' }), /anfitrión/);
  s.room.setConnected(s.host.id, false);
  s.room.replaceHost();
  assert.equal(s.room.hostId, s.ps[1].id);
  s.room.setConnected(s.host.id, true);
  assert.equal(s.room.hostId, s.host.id);
});

test('nombres: ni vacíos, ni repetidos, ni larguísimos', () => {
  const room = new Room('X');
  room.join(' Ana ', null);
  assert.throws(() => room.join('ana', []), /Ya hay/);
  assert.throws(() => room.join('  ', []));
  assert.throws(() => room.join('x'.repeat(15), []));
});

test('no se repiten palabras hasta gastarlas', () => {
  const s = setup(3, { words: 'andaluz' });
  const seen = new Set([s.room.game.word]);
  for (let i = 0; i < 100; i++) { s.room.phase = 'end'; s.room.act(s.host, { type: 'start' }); seen.add(s.room.game.word); }
  assert.equal(seen.size, 101);
});

test('votación a ciegas por defecto: no se envía quién vota a quién', () => {
  for (const openVotes of [undefined, true]) {
    const s = setup(5, openVotes ? { openVotes } : {});
    s.ready(); s.talk();
    s.room.act(s.civs[0], { type: 'vote', target: s.imps[0].id });
    assert.equal(s.room.view(s.civs[1].id).game.myVote, null);
    s.vote(s.imps[0], s.civs[0]);
    const check = () => s.ps.forEach((p) => {
      const { verdict } = s.room.view(p.id).game;
      assert.equal(verdict.tally[s.imps[0].id], 4);
      assert.equal('votes' in verdict, Boolean(openVotes));
    });
    check();
    s.room.act(s.host, { type: 'next' });
    assert.equal(s.room.phase, 'guess'); check();
  }
});

test('con varios empates seguidos ganan los impostores', () => {
  const tie = (s) => {
    s.talk();
    const alive = s.ps.filter((p) => s.room.game.people.get(p.id).alive);
    alive.forEach((p, i) => s.room.act(p, { type: 'vote', target: alive[(i + 1) % alive.length].id }));
    s.room.act(s.host, { type: 'next' });
  };
  for (const maxTies of [3, 4, 5]) {
    const s = setup(5);
    s.room.phase = 'lobby';
    s.room.act(s.host, { type: 'settings', settings: { maxTies } });
    s.room.act(s.host, { type: 'start' });
    s.ready();
    for (let i = 1; i < maxTies; i++) { tie(s); assert.equal(s.room.phase, 'turns'); }
    tie(s);
    assert.deepEqual(s.room.game.result, { winner: 'impostors', guessed: false, byTies: true });
  }
  // si sale alguien, la cuenta vuelve a cero
  const s = setup(6);
  assert.equal(s.room.settings.maxTies, 3);
  s.ready(); tie(s); tie(s);
  s.talk(); s.vote(s.civs[0], s.civs[1]); s.room.act(s.host, { type: 'next' });
  tie(s); tie(s);
  assert.equal(s.room.phase, 'turns');
  tie(s);
  assert.equal(s.room.game.result.byTies, true);
});

test('una sala nueva no repite las palabras de la anterior', () => {
  const history = new History();
  const seen = [];
  for (let r = 0; r < 20; r++) { // 20 salas de 5 partidas, guardando y recuperando entre medias
    const room = new Room(`R${r}`, new History(JSON.parse(JSON.stringify(history))));
    room.history = history;
    const ps = ['A', 'B', 'C'].map((n) => room.join(n, []));
    room.settings.words = 'andaluz';
    for (let i = 0; i < 5; i++) { room.phase = 'end'; room.act(ps[0], { type: 'start' }); seen.push(room.game.word); }
  }
  assert.equal(new Set(seen).size, 100);
});

test('sorteo de impostores: justo entre todos y con pocas rachas', () => {
  const players = Array.from({ length: 6 }, (_, i) => ({ id: String(i), name: `J${i}` }));
  const history = new History();
  const N = 60000;
  const total = Array(6).fill(0);
  let repeats = 0;
  let last = new Set();
  for (let k = 0; k < N; k++) {
    const now = history.drawImpostors(players, 2);
    assert.equal(now.size, 2);
    for (const id of now) { total[id]++; if (last.has(id)) repeats++; }
    last = now;
  }
  for (const t of total) assert.ok(Math.abs(t / N - 1 / 3) < 0.015, `reparto ${t / N}`);
  const rate = repeats / (2 * N);
  assert.ok(rate > 0.1 && rate < 0.25, `repite ${rate}`); // antes 0,33; nunca cero, para no delatar inocentes
});

test('modo infantil: solo palabras infantiles, y apagado por defecto', () => {
  const kids = new Set(Object.values(INFANTILES).flat());
  const s = setup(3);
  assert.equal(s.room.settings.kids, false);
  s.room.phase = 'lobby';
  s.room.act(s.host, { type: 'settings', settings: { kids: true } });
  for (let i = 0; i < 300; i++) {
    s.room.act(s.host, { type: 'start' });
    assert.ok(kids.has(s.room.game.word) && s.room.game.category in INFANTILES);
    s.room.phase = 'end';
  }
});

test('listas de palabras: sin repetir dentro de cada modo y que quepan en la tarjeta', () => {
  for (const packs of [{ ...ANDALUZAS, ...GENERALES }, INFANTILES]) {
    const all = Object.values(packs).flat();
    assert.equal(new Set(all).size, all.length);
    for (const w of all) assert.ok(w.length <= 26, w);
  }
});
