import qrcode from './qrcode.js';
import { avatarSvg, randomAvatar, PARTS } from './avatar.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = { // en modo privado puede fallar: se juega igual, pero sin recordar nada
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin memoria */ } },
};

const roomInUrl = () => location.pathname.match(/^\/sala\/(\w+)/)?.[1]?.toUpperCase() ?? null;
let code = roomInUrl();
let token = code && store.get(`sala:${code}`);
let state = null;
let offline = false;
let picked = null; // a quién voy a votar, antes de confirmar
let origins = {};
let busy = false;
const saved = store.get('yo');
const me = {
  name: saved?.name ?? '',
  avatar: Array.isArray(saved?.avatar) && saved.avatar.length === 4 ? saved.avatar : randomAvatar(),
};

// ---------- servidor ----------
async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      ...options,
      headers: { 'content-type': 'application/json', ...(token && { 'x-token': token }) },
    });
  } catch (cause) {
    throw Object.assign(new Error('Sin conexión con la sala'), { cause, network: cause.name !== 'AbortError', aborted: cause.name === 'AbortError' });
  }
  const body = await res.json().catch(() => null);
  // Mientras el servidor despierta o se actualiza contesta otro por él: eso es «sin conexión», no «la sala no existe».
  if (!body || (!res.ok && !body.known)) throw Object.assign(new Error('Conectando con el juego, prueba en unos segundos'), { network: true });
  if (!res.ok) throw Object.assign(new Error(body.error), { status: res.status });
  return body;
}
const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) });

let poll = null;
let hiddenAt = Infinity;
async function listen() {
  poll?.abort();
  const mine = poll = new AbortController();
  while (poll === mine && token) {
    try {
      const next = await request(`rooms/${code}/state?v=${state?.version ?? 0}`, { signal: mine.signal });
      if (poll !== mine) return;
      const wasOffline = offline;
      offline = false;
      if (!apply(next) && wasOffline) render();
    } catch (err) {
      if (err.aborted || poll !== mine) return;
      if (err.status === 401 || err.status === 404) return quit(err.message);
      offline = true;
      render();
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (document.hidden && Date.now() - hiddenAt > 10 * 60_000) return; // pestaña olvidada: se reconecta al volver a ella
  }
}
let build = null; // versión de la web con la que se ha cargado esta página
function apply(next) {
  if (build && next.build !== build) { location.reload(); return true; } // hay versión nueva: se recarga y sigue en la sala
  build = next.build;
  if (!state) store.set('ultima', code);
  if (state && next.version < state.version) return false; // respuesta atrasada
  const before = state;
  state = next;
  if (before?.phase !== next.phase) { picked = null; closeCard(); if (before) scrollTo(0, 0); }
  if (picked && !next.game?.people.find((p) => p.id === picked)?.alive) picked = null;
  if (myTurn(next) && !myTurn(before)) navigator.vibrate?.([120, 60, 120]);
  render();
  return true;
}
const myTurn = (s) => s?.phase === 'turns' && s.game.turn.id === s.you;

function forget() { // ya no estoy en esta sala
  store.set(`sala:${code}`, null);
  if (store.get('ultima') === code) store.set('ultima', null);
}
function quit(message) {
  poll?.abort();
  poll = null;
  if (code) forget();
  token = null; state = null; offline = false;
  if (message === 'Esta sala ya no existe') { code = null; history.replaceState(null, '', '/'); }
  render();
  if (message) toast(message);
}

async function send(action) {
  if (busy) return;
  busy = true;
  try {
    const next = await post(`rooms/${code}/action`, action);
    if (next.left) { forget(); code = null; history.replaceState(null, '', '/'); quit(); } else apply(next);
  } catch (err) { toast(err.message); } finally { busy = false; }
}

// Al desbloquear el móvil se vuelve a conectar al momento.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); closeCard(); } else if (token) { listen(); keepAwake(); }
});
let lock = null;
async function keepAwake() { // solo disponible con https
  try { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; }
}

// ---------- pantallas ----------
const player = (id) => state.game?.people.find((p) => p.id === id) ?? state.players.find((p) => p.id === id);
const isHost = () => state.you === state.host;
const iPlay = () => state.game?.people.find((p) => p.id === state.you)?.alive;
const names = (list) => new Intl.ListFormat('es', { type: 'conjunction' }).format(list.map((p) => p.name));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const btn = (act, label, cls = 'main', data = '') => `<button type="button" class="${cls}" data-act="${act}" ${data}>${label}</button>`;
const waiting = (text) => `<p class="wait">${esc(text)}</p>`;
const hostName = () => state.players.find((p) => p.id === state.host)?.name ?? 'el anfitrión';

const RULES = `<details class="rules"><summary>Cómo se juega</summary><ol>
  <li>Todos veis la misma palabra secreta en el móvil, menos los impostores, que solo ven la categoría.</li>
  <li>Por turnos, cada uno dice en voz alta una palabra relacionada con la secreta. Ni muy clara, que el impostor la pilla, ni muy rara, que sospechan de ti.</li>
  <li>Al acabar la ronda, votáis quién creéis que es el impostor. El más votado queda fuera. Si hay empate, no sale nadie y se juega otra ronda.</li>
  <li>Cuidado con los empates: si hay 3 seguidos, ganan los impostores. El anfitrión puede subirlo a 4 o 5.</li>
  <li>Si pilláis a todos los impostores, el último puede salvarse adivinando la palabra. Si no la acierta, gana el grupo.</li>
  <li>Los impostores ganan si quedan tantos como los demás.</li>
</ol><p>Hay 1 impostor hasta 6 jugadores, 2 de 7 a 10, 3 de 11 a 15 y 4 desde 16. El grupo gana 1 punto por cabeza; cada impostor, 2.</p></details>`;

function entryScreen() {
  const last = !code && store.get('ultima');
  const rows = PARTS.map((p, i) => `<div class="part">
      ${btn('part', '‹', 'arrow', `data-i="${i}" data-d="-1" aria-label="${p.label} anterior"`)}
      <span>${p.label}</span>
      ${btn('part', '›', 'arrow', `data-i="${i}" data-d="1" aria-label="${p.label} siguiente"`)}
    </div>`).join('');
  return {
    head: code
      ? `<h1>Te están esperando</h1><p class="lead">Ponte nombre y cara para entrar en la sala.</p>`
      : `<h1 class="logo">El Impostor</h1><p class="lead">Todos saben la palabra menos uno. Cada uno con su móvil y a disimular.</p>`,
    body: `${last ? `<div class="back-in">${btn('rejoin', `Volver a la sala ${esc(last)}`)}<p>O crea otra nueva:</p></div>` : ''}<form id="entry">
      <div class="maker"><div class="face">${avatarSvg(me.avatar)}${btn('dice', 'Sorpréndeme', 'small')}</div><div class="parts">${rows}</div></div>
      <label for="name">Tu nombre</label>
      <input id="name" name="name" maxlength="14" autocomplete="nickname" autocapitalize="words" enterkeyhint="go" required value="${esc(me.name)}">
      <button class="main">${code ? 'Entrar en la sala' : 'Crear sala'}</button>
    </form>${code ? btn('home', 'Prefiero crear otra sala', 'link') : ''}${RULES}`,
  };
}

function inviteUrl() {
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const base = origins.publicUrl || (local && origins.lanUrl) || location.origin;
  return `${base}/sala/${code}`;
}
/** WhatsApp no deja tocar enlaces con IP: se manda uno con dominio que lleva a la misma sala. */
function shareUrl() {
  const url = inviteUrl();
  const m = url.match(/^http:\/\/((?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d+)+)(?::(\d+))?\/sala\/(\w+)$/);
  return m && origins.linkUrl ? `${origins.linkUrl}/#${m[1].replaceAll('.', '-')}-${m[2] ?? 80}-${m[3]}` : url;
}
const qrCache = {};
function qrSvg(text) {
  if (!qrCache[text]) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    qrCache[text] = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
  }
  return qrCache[text];
}
const choice = (key, options) => `<div class="choice" role="group">${options.map(([value, label]) =>
  btn('set', label, '', `data-key="${key}" data-value='${JSON.stringify(value)}' aria-pressed="${state.settings[key] === value}"`)).join('')}</div>`;

function lobbyScreen() {
  const { players, min, settings, auto, max } = state;
  const missing = min - players.length;
  const list = players.map((p) => `<li class="${p.connected ? '' : 'away'}">${avatarSvg(p.avatar)}<b>${esc(p.name)}</b>
      <small>${p.id === state.host ? 'Anfitrión' : p.connected ? '&nbsp;' : 'Sin conexión'}</small>
      ${isHost() && p.id !== state.you ? btn('kick', '×', 'kick', `data-id="${p.id}" aria-label="Sacar a ${esc(p.name)}"`) : ''}</li>`).join('');
  const url = inviteUrl();
  const text = encodeURIComponent(`¡Vente a jugar al impostor!\n${shareUrl()}`);
  const counts = [[0, `Auto (${Math.min(auto, max)})`], ...[1, 2, 3, 4].filter((n) => n <= max).map((n) => [n, String(n)])];
  const count = Math.min(settings.impostors || auto, max);
  return {
    head: `<h1>${players.length === 1 ? 'Invita a los demás' : `Ya sois ${players.length}`}</h1>`,
    body: `
      <div class="invite">
        <div class="qr" role="img" aria-label="Código QR para entrar en la sala">${qrSvg(url)}</div>
        <div><p>Que escaneen el código o mándales el enlace.</p>
          <a class="small" href="https://wa.me/?text=${text}" target="_blank" rel="noopener">WhatsApp</a>
          ${btn('copy', 'Copiar enlace', 'small')}</div>
      </div>
      <ul class="people">${list}</ul>
      ${isHost() ? `<div class="settings">
          <h2>Impostores</h2>${choice('impostors', counts)}
          <h2>Modo</h2>${choice('kids', [[false, 'Adulto'], [true, 'Infantil']])}
          ${settings.kids ? '' : `<h2>Palabras</h2>${choice('words', [['mix', 'Mezcla'], ['andaluz', 'Andaluzas'], ['general', 'De todas partes']])}`}
          <h2>Turnos antes de votar</h2>${choice('laps', [[1, '1'], [2, '2'], [3, '3']])}
          <h2>El impostor ve la categoría</h2>${choice('hint', [[true, 'Sí'], [false, 'No']])}
          <h2>Votación</h2>${choice('openVotes', [[false, 'A ciegas'], [true, 'Se ve quién vota']])}
          <h2>Empates seguidos para que ganen los impostores</h2>${choice('maxTies', [[3, '3'], [4, '4'], [5, '5']])}
        </div>
        <div class="dock">${missing > 0
          ? `<button class="main" disabled>${missing === 1 ? 'Falta 1 jugador' : `Faltan ${missing} jugadores`}</button>`
          : btn('start', 'Empezar la partida')}</div>`
        : waiting(`${settings.kids ? 'Modo infantil. ' : ''}Habrá ${plural(count, 'impostor', 'impostores')}. ${hostName()} empieza la partida cuando estéis todos.`)}
      ${btn('leave', 'Salir de la sala', 'link')}${RULES}`,
  };
}

const chip = (p, cls = '', extra = '') => `<li class="${cls}">${avatarSvg(p.avatar)}<b>${esc(p.name)}</b>${extra}</li>`;

function revealScreen() {
  const { people, count } = state.game;
  const ready = people.find((p) => p.id === state.you)?.ready;
  const pending = people.filter((p) => p.alive && !p.ready);
  return {
    head: `<h1>${iPlay() ? 'Mira tu tarjeta' : 'La partida ha empezado'}</h1><p class="lead">${iPlay()
      ? `Que no la vea nadie. Hay ${plural(count, 'impostor', 'impostores')} en la sala.`
      : 'Has llegado con la partida empezada. Entras en la siguiente.'}</p>`,
    body: `${iPlay() && !ready ? btn('ready', 'Ya la he visto') : waiting(`Falta por mirar: ${names(pending)}`)}
      ${isHost() && (ready || !iPlay()) ? btn('begin', 'Empezar sin esperar', 'link') : ''}`,
  };
}

function turnsScreen() {
  const { turn, order, round, laps } = state.game;
  const now = player(turn.id);
  const mine = turn.id === state.you;
  const title = `Ronda ${round}${laps > 1 ? `, turno ${turn.lap} de ${laps}` : ''}`;
  const list = order.map((t, i) => chip(player(t.id), t.done ? 'done' : t.id === turn.id ? 'now' : '',
    t.done ? '<small>Ya ha hablado</small>' : `<small>${i + 1}.º</small>`)).join('');
  const data = `data-id="${turn.id}" data-pos="${turn.pos}"`;
  return {
    head: `<p class="round">${title}</p><div class="speaker">${avatarSvg(now.avatar)}<h1>${mine ? 'Te toca' : `Habla ${esc(now.name)}`}</h1></div>
      <p class="lead">${mine ? 'Di en voz alta una palabra relacionada y pasa el turno.' : 'Escucha bien lo que dice.'}</p>`,
    body: `${mine ? btn('pass', 'Ya la he dicho, paso turno', 'main', data) : ''}
      <ul class="people order">${list}</ul>
      ${isHost() && !mine ? btn('pass', `Pasar el turno de ${esc(now.name)}`, 'link', data) : ''}`,
  };
}

function voteScreen() {
  const { people, myVote } = state.game;
  const alive = people.filter((p) => p.alive);
  const voted = alive.filter((p) => p.voted).length;
  const canVote = iPlay();
  const choiceId = picked ?? myVote;
  const list = alive.map((p) => {
    const inner = `${avatarSvg(p.avatar)}<b>${esc(p.name)}</b><small>${p.voted ? 'Ha votado' : 'Pensando'}</small>`;
    return canVote && p.id !== state.you
      ? `<li><button type="button" data-act="pick" data-id="${p.id}" aria-pressed="${choiceId === p.id}">${inner}</button></li>`
      : `<li class="${p.id === state.you ? 'self' : ''}">${inner}</li>`;
  }).join('');
  const change = picked && picked !== myVote;
  return {
    head: `<h1>¿Quién es el impostor?</h1><p class="lead">Discutidlo y votad cada uno en su móvil. ${state.game.openVotes ? 'Al final se verá quién ha votado a quién.' : 'El voto es secreto: solo se verá cuántos tiene cada uno.'}${state.game.ties === state.game.maxTies - 1 ? ' <b>Si empatáis otra vez, ganan los impostores.</b>' : ''}</p>`,
    body: `<ul class="people vote">${list}</ul>
      ${canVote ? `<div class="dock">${change ? btn('vote', `Votar a ${esc(player(picked).name)}`)
        : `<button class="main" disabled>${myVote ? `Has votado a ${esc(player(myVote).name)}` : 'Elige a alguien'}</button>`}</div>` : ''}
      ${waiting(`${voted} de ${alive.length} votos`)}
      ${isHost() && voted ? btn('closeVote', 'Cerrar la votación ya', 'link') : ''}`,
  };
}

function votesList({ tally, votes }) {
  const from = (id) => Object.keys(votes).filter((voter) => votes[voter] === id).map(player);
  return `<ul class="tally">${Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([id, n]) =>
    `<li>${avatarSvg(player(id).avatar)}<div><b>${esc(player(id).name)}: ${plural(n, 'voto', 'votos')}</b>${votes ? `<span>De ${esc(names(from(id)))}</span>` : ''}</div></li>`).join('')}</ul>`;
}

function verdictScreen() {
  const { verdict, ties, maxTies } = state.game;
  const out = verdict.out && player(verdict.out);
  const head = out
    ? `<div class="speaker ${verdict.impostor ? 'caught' : ''}">${avatarSvg(out.avatar)}<h1>${esc(out.name)} ${verdict.impostor ? 'era impostor' : 'no era impostor'}</h1></div>
       <p class="lead">${verdict.impostor ? '¡Pillado!' : 'Os habéis equivocado y queda fuera.'}</p>`
    : `<h1>Empate ${ties} de ${maxTies}</h1><p class="lead">${ties < maxTies ? 'No sale nadie. Toca otra ronda.' : 'No sale nadie y se acabaron las rondas: ganan los impostores.'}</p>`;
  return {
    head,
    body: `${votesList(verdict)}${isHost() ? `<div class="dock">${btn('next', 'Continuar')}</div>` : waiting(`Esperando a ${hostName()}`)}`,
  };
}

function guessScreen() {
  const out = player(state.game.verdict.out);
  const mine = out.id === state.you;
  const judge = state.game.card && !state.game.card.impostor;
  return {
    head: `<div class="speaker caught">${avatarSvg(out.avatar)}<h1>${mine ? 'Tu última oportunidad' : `Última oportunidad de ${esc(out.name)}`}</h1></div>
      <p class="lead">${mine ? 'Di en voz alta cuál crees que es la palabra. Si aciertas, ganas.' : 'Tiene que decir la palabra secreta en voz alta. Un solo intento.'}</p>`,
    body: judge ? `<div class="pair">${btn('judge', 'La ha acertado', 'main', 'data-ok="1"')}${btn('judge', 'Ha fallado', 'main alt')}</div>`
      : waiting(mine ? 'Los demás dirán si has acertado.' : 'Los demás dirán si ha acertado.'),
  };
}

function plaque(word, category) {
  const longest = Math.max(...word.split(' ').map((w) => w.length));
  const size = longest > 11 ? 'xs' : longest > 8 || word.length > 14 ? 's' : '';
  return `<span class="plaque"><span class="cat">${esc(category ?? 'Sin pista')}</span><span class="word ${size}">${esc(word)}</span></span>`;
}

function endScreen() {
  const { result, people, word, category } = state.game;
  const impostors = people.filter((p) => p.impostor);
  const groupWon = result.winner === 'group';
  const several = impostors.length > 1;
  const scores = [...state.players].sort((a, b) => b.score - a.score);
  return {
    head: `<h1>${groupWon ? 'Gana el grupo' : several ? 'Ganan los impostores' : 'Gana el impostor'}</h1>
      <p class="lead">${result.byTies ? `${state.game.maxTies} empates seguidos y no los habéis pillado.` : result.guessed ? 'Lo habéis pillado, pero ha acertado la palabra.' : groupWon ? 'No se os escapa una.' : 'Os la han colado.'}</p>`,
    body: `<p class="round">La palabra era</p>${plaque(word, category)}
      <p class="round">${several ? 'Los impostores eran' : 'El impostor era'}</p><ul class="people">${impostors.map((p) => chip(p)).join('')}</ul>
      <p class="round">Puntos</p><ol class="scores">${scores.map((p) => `<li>${avatarSvg(p.avatar)}<b>${esc(p.name)}</b><span>${p.score}</span></li>`).join('')}</ol>
      ${isHost() ? `<div class="dock">${state.players.length < state.min ? '' : btn('start', 'Otra partida')}${btn('lobby', 'Cambiar ajustes o invitar', 'link')}</div>` : waiting(`${hostName()} puede empezar otra partida.`)}
      ${btn('leave', 'Salir de la sala', 'link')}`,
  };
}

const SCREENS = { lobby: lobbyScreen, reveal: revealScreen, turns: turnsScreen, vote: voteScreen, verdict: verdictScreen, guess: guessScreen, end: endScreen };

const painted = {};
function paint(id, html) { // solo se toca lo que cambia
  if (painted[id] === html) return;
  const focus = document.activeElement;
  const key = focus?.dataset?.act && $(id).contains(focus) ? { ...focus.dataset } : null;
  painted[id] = html;
  $(id).innerHTML = html;
  if (key) [...$(id).querySelectorAll('[data-act]')].find((b) => Object.entries(key).every(([k, v]) => b.dataset[k] === v))?.focus({ preventScroll: true });
}

function render() {
  const joining = !token;
  const screen = joining ? entryScreen() : state ? SCREENS[state.phase]() : { head: '<h1>Entrando en la sala</h1>', body: '' };
  document.body.dataset.phase = joining ? 'entry' : state?.phase ?? 'loading';
  document.body.classList.toggle('my-turn', !joining && myTurn(state));
  const mine = !joining && state && state.players.find((p) => p.id === state.you);
  paint('top', `<span class="brand">El Impostor</span>${offline ? '<span class="offline">Reconectando</span>' : mine ? `<span class="me">${avatarSvg(mine.avatar)}${esc(mine.name)}</span>` : ''}`);
  paint('head', screen.head);
  paint('body', screen.body);

  const card = !joining && ['reveal', 'turns', 'vote', 'guess'].includes(state?.phase) && state.game.card;
  $('card').hidden = !card;
  if (!card) closeCard();
  const front = document.querySelector('#card .front');
  const html = !card ? '' : card.impostor ? plaque('Eres el impostor', card.category) : plaque(card.word, 'Tu palabra');
  if (painted.front !== html) { painted.front = html; front.innerHTML = html; }
}

// ---------- tarjeta secreta: solo se ve mientras se mantiene pulsada ----------
const card = $('card');
const openCard = () => card.classList.add('open');
function closeCard() { card.classList.remove('open'); }
card.addEventListener('pointerdown', (e) => { if (e.button === 0) openCard(); });
for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, closeCard);
card.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); openCard(); } });
card.addEventListener('keyup', closeCard);
card.addEventListener('blur', closeCard);
card.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- acciones ----------
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200);
}

async function copyLink() {
  const url = shareUrl();
  try {
    await navigator.clipboard.writeText(url);
  } catch { // sin https no hay portapapeles moderno
    const box = document.createElement('textarea');
    box.value = url;
    box.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    if (!ok) { prompt('Copia el enlace:', url); return; }
  }
  toast('Enlace copiado');
}

const keepName = () => { const input = $('name'); if (input) me.name = input.value; };
const ACTIONS = {
  part({ i, d }) { keepName(); me.avatar[i] = (me.avatar[i] + Number(d) + PARTS[i].size) % PARTS[i].size; render(); },
  dice() { keepName(); me.avatar = randomAvatar(); render(); },
  home() { keepName(); code = null; history.pushState(null, '', '/'); render(); },
  rejoin() {
    code = store.get('ultima');
    token = store.get(`sala:${code}`);
    history.pushState(null, '', `/sala/${code}`);
    render();
    if (token) listen();
  },
  copy: copyLink,
  set: ({ key, value }) => send({ type: 'settings', settings: { [key]: JSON.parse(value) } }),
  kick: ({ id }) => confirm(`¿Sacar a ${player(id).name} de la sala?`) && send({ type: 'kick', target: id }),
  leave: () => confirm('¿Salir de la sala?') && send({ type: 'leave' }),
  pick({ id }) { picked = id; render(); },
  vote: () => send({ type: 'vote', target: picked }),
  pass: ({ id, pos }) => send({ type: 'pass', target: id, pos: Number(pos) }),
  judge: ({ ok }) => send({ type: 'judge', correct: ok === '1' }),
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const { act, ...data } = el.dataset;
  if (token) keepAwake();
  (ACTIONS[act] ?? (() => send({ type: act })))(data);
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  keepName();
  me.name = me.name.trim();
  store.set('yo', me);
  try {
    const joined = await post(code ? `rooms/${code}/join` : 'rooms', me);
    code = joined.code;
    token = joined.token;
    store.set(`sala:${code}`, token);
    history.replaceState(null, '', `/sala/${code}`);
    keepAwake();
    listen();
  } catch (err) {
    if (err.status === 404) quit(err.message); else toast(err.message);
  } finally { busy = false; }
});

window.addEventListener('popstate', () => location.reload());

render();
if (token) listen();
request('info').then((info) => { origins = info; if (state) render(); }).catch(() => {});
