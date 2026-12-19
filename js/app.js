import { FtmsTrainer } from './ftms.js';
import { SimulatedTrainer } from './simulator.js';
import { PowerChart } from './chart.js';

const $ = (id) => document.getElementById(id);
const fr1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fr2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const STEPS = { erg: 10, slope: 0.5 };
const LIMITS = { erg: [50, 1000], slope: [-10, 15] };

const state = {
  trainer: null,
  mode: 'erg',
  target: { erg: 150, slope: 0 },
  live: { power: 0, cadence: 0, speed: 0 },
  lastActive: 0,
  session: null,
  wakeLock: null,
  reconnectTries: 0,
};

const chart = new PowerChart($('chart'));

// ---------- journal ----------
const logLines = [];
function log(msg) {
  const t = new Date().toLocaleTimeString('fr-FR');
  logLines.push(`${t}  ${msg}`);
  if (logLines.length > 200) logLines.shift();
  $('log').textContent = logLines.join('\n');
  $('log').scrollTop = $('log').scrollHeight;
}

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

function setStatus(kind, text) {
  $('status').dataset.kind = kind;
  $('status-text').textContent = text;
}

// ---------- connexion ----------
function newSession() {
  return { start: Date.now(), moving: 0, distance: 0, energy: 0, max: 0 };
}

async function start(simulated) {
  const handlers = { onData, onLog: log, onDisconnect };
  const trainer = simulated
    ? new SimulatedTrainer(handlers)
    : new FtmsTrainer({ ...handlers, acceptAllDevices: $('opt-all').checked });
  trainer.logRaw = $('opt-raw').checked;

  setStatus('busy', 'Connexion…');
  $('btn-connect').disabled = $('btn-sim').disabled = true;
  try {
    await trainer.connect();
  } catch (err) {
    $('btn-connect').disabled = $('btn-sim').disabled = false;
    setStatus('off', 'Déconnecté');
    if (err.name === 'NotFoundError') return; // l'utilisateur a fermé la liste
    log(`Erreur : ${err.message}`);
    toast(err.message);
    return;
  }

  state.trainer = trainer;
  state.reconnectTries = 0;
  state.session = newSession();
  chart.clear();
  setStatus('on', trainer.name);
  $('sim-panel').hidden = !simulated;
  $('connect-screen').hidden = true;
  $('ride-screen').hidden = false;
  requestWakeLock();
  renderTarget();
  sendTarget(true);
}

function stop() {
  state.trainer?.disconnect();
  state.trainer = null;
  releaseWakeLock();
  $('ride-screen').hidden = true;
  $('connect-screen').hidden = false;
  $('btn-connect').disabled = $('btn-sim').disabled = false;
  setStatus('off', 'Déconnecté');
}

async function onDisconnect({ expected }) {
  if (expected || !state.trainer) return;
  const trainer = state.trainer;
  setStatus('busy', 'Connexion perdue…');
  while (state.reconnectTries < 3 && state.trainer === trainer) {
    state.reconnectTries++;
    await new Promise((r) => setTimeout(r, 1500 * state.reconnectTries));
    try {
      await trainer.reconnect();
      state.reconnectTries = 0;
      setStatus('on', trainer.name);
      toast('Reconnecté');
      sendTarget(true);
      return;
    } catch (err) {
      log(`Reconnexion ${state.reconnectTries}/3 échouée : ${err.message}`);
    }
  }
  if (state.trainer === trainer) {
    toast('Connexion perdue avec le home trainer');
    stop();
  }
}

// ---------- données ----------
function onData(d) {
  Object.assign(state.live, d);
  // on roule si les jambes tournent (ou, à défaut de cadence, si la puissance est nette)
  if ((d.cadence ?? 0) > 0 || (d.cadence == null && (d.power ?? 0) > 10)) state.lastActive = Date.now();
  renderLive();
}

// Une fois par seconde : chronomètre, distance, moyenne, graphique.
setInterval(() => {
  const s = state.session;
  if (!state.trainer || !s) return;
  const { power, speed } = state.live;
  const moving = Date.now() - state.lastActive < 3000;
  if (moving) {
    s.moving += 1;
    s.distance += (speed || 0) / 3.6;
    s.energy += power || 0;
    s.max = Math.max(s.max, power || 0);
  }
  chart.push(power || 0, state.mode === 'erg' ? state.target.erg : null);
  $('m-time').textContent = formatTime(s.moving);
  $('m-distance').textContent = fr2.format(s.distance / 1000);
  $('m-avg').textContent = s.moving ? Math.round(s.energy / s.moving) : 0;
  $('m-max').textContent = s.max;
  $('m-time').closest('.metric').classList.toggle('paused', !moving);
}, 1000);

function renderLive() {
  const { power, cadence, speed } = state.live;
  $('m-power').textContent = Math.round(power || 0);
  $('m-cadence').textContent = Math.round(cadence || 0);
  $('m-speed').textContent = fr1.format(speed || 0);
}

function formatTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// ---------- consigne ----------
function renderTarget() {
  const v = state.target[state.mode];
  $('target-value').textContent = state.mode === 'erg' ? v : fr1.format(v);
  $('target-unit').textContent = state.mode === 'erg' ? 'W' : '%';
  $('target-label').textContent = state.mode === 'erg' ? 'Puissance cible' : 'Pente simulée';
  document.querySelectorAll('.mode').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === state.mode));
}

let sendTimer;
function sendTarget(now = false) {
  clearTimeout(sendTimer);
  const run = async () => {
    const t = state.trainer;
    if (!t) return;
    try {
      if (state.mode === 'erg') await t.setTargetPower(state.target.erg);
      else await t.setGrade(state.target.slope);
    } catch (err) {
      log(`Commande refusée : ${err.message}`);
      toast(`Le trainer a refusé la consigne (${err.message})`);
    }
  };
  // on attend que l'utilisateur ait fini d'appuyer avant d'envoyer
  if (now) run(); else sendTimer = setTimeout(run, 350);
}

function step(dir) {
  const [min, max] = LIMITS[state.mode];
  const v = state.target[state.mode] + dir * STEPS[state.mode];
  state.target[state.mode] = Math.min(max, Math.max(min, Math.round(v * 10) / 10));
  renderTarget();
  sendTarget();
}

// ---------- écran allumé ----------
async function requestWakeLock() {
  try { state.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* non supporté */ }
}
function releaseWakeLock() { state.wakeLock?.release?.().catch(() => {}); state.wakeLock = null; }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.trainer) requestWakeLock();
});

// ---------- interface ----------
$('btn-connect').addEventListener('click', () => start(false));
$('btn-sim').addEventListener('click', () => start(true));
$('btn-stop').addEventListener('click', () => {
  if (confirm('Terminer la séance ?')) stop();
});
$('btn-minus').addEventListener('click', () => step(-1));
$('btn-plus').addEventListener('click', () => step(1));
document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => {
  if (state.mode === b.dataset.mode) return;
  state.mode = b.dataset.mode;
  renderTarget();
  sendTarget(true);
}));
$('sim-cadence').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  $('sim-cadence-value').textContent = v;
  if (state.trainer?.isSimulation) state.trainer.cadenceGoal = v;
});
$('opt-raw').addEventListener('change', (e) => { if (state.trainer) state.trainer.logRaw = e.target.checked; });

if (!FtmsTrainer.isSupported()) {
  $('bt-hint').textContent = "Ce navigateur ne gère pas le Bluetooth. Sur iPhone, ouvre cette page dans l'app Bluefy. Sur ordinateur, utilise Chrome ou Edge. Le mode simulation fonctionne partout.";
}
setStatus('off', 'Déconnecté');
renderTarget();
log('Application chargée.');
