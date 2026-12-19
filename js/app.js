import { FtmsTrainer } from './ftms.js';
import { SimulatedTrainer } from './simulator.js';
import { PowerChart } from './chart.js';
import {
  loadPrograms, savePrograms, newProgram, loadSettings, saveSettings,
  profileSVG, totalDuration, formatDuration, formatLong, describeStep, zoneOf,
} from './programs.js';
import { openEditor, setFill } from './editor.js';

const $ = (id) => document.getElementById(id);
const fr1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fr2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const STEPS = { erg: 10, slope: 5 };
const LIMITS = { erg: [50, 1500], slope: [-10, 15] }; // limites du D500
const LAST_KEY = 'trainer-home.last.v1';

const state = {
  trainer: null,
  mode: 'erg',
  target: { erg: 150, slope: 0 },
  live: { power: 0, cadence: 0, speed: 0 },
  lastActive: 0,
  session: null,
  wakeLock: null,
  reconnectTries: 0,
  programs: loadPrograms(),
  settings: loadSettings(),
  selected: null,   // id du programme choisi à l'accueil (null = séance libre)
  run: null,        // programme en cours
};

const chart = new PowerChart($('chart'));

// ---------- journal / messages ----------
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

function show(screen) {
  for (const id of ['home-screen', 'editor-screen', 'ride-screen']) $(id).hidden = id !== screen;
  window.scrollTo(0, 0);
}

// ---------- bips (changement d'étape) ----------
let audio;
function unlockAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch { /* pas de son */ }
}
function beep(freq = 880, dur = 0.12) {
  if (!audio) return;
  try {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.25, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + dur);
  } catch { /* ignore */ }
}

// ---------- accueil : liste des séances ----------
function pickHTML(p, { editable }) {
  const n = p.steps.length;
  return `<button class="pick" role="radio" data-id="${p.id}" aria-checked="${state.selected === p.id}">
      <div><div class="pick-title">${esc(p.name)}</div>
      <div class="pick-meta">${formatLong(totalDuration(p))} · ${n} étape${n > 1 ? 's' : ''}</div></div>
      ${editable ? `<span class="pick-edit" data-edit="${p.id}">Modifier</span>` : ''}
      ${profileSVG(p, { height: 30 })}
    </button>`;
}

function renderHome() {
  const free = `<button class="pick free" role="radio" data-id="" aria-checked="${state.selected === null}">
      <div><div class="pick-title">Séance libre</div>
      <div class="pick-meta">Tu règles les watts ou la pente à la volée</div></div>
      <span class="pick-icon">🚴</span>
    </button>`;
  $('pick-list').innerHTML = free + state.programs.map((p) => pickHTML(p, { editable: true })).join('');
  $('opt-ftp').value = state.settings.ftp;
  renderLastSession();
}

function renderLastSession() {
  let last = null;
  try { last = JSON.parse(localStorage.getItem(LAST_KEY)); } catch { /* rien */ }
  const el = $('last-session');
  if (!last) { el.hidden = true; return; }
  const date = new Date(last.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  el.innerHTML = `<div class="label">Dernière séance · ${date}</div>
    <div><strong>${formatDuration(last.moving)}</strong><span>durée</span></div>
    <div><strong>${fr1.format(last.distance / 1000)} km</strong><span>distance</span></div>
    <div><strong>${last.avg} W</strong><span>moyenne</span></div>`;
  el.hidden = false;
}

$('pick-list').addEventListener('click', (e) => {
  const edit = e.target.closest('[data-edit]');
  if (edit) {
    e.stopPropagation();
    const p = state.programs.find((x) => x.id === edit.dataset.edit);
    if (p) editProgram(p, false);
    return;
  }
  const pick = e.target.closest('.pick');
  if (!pick) return;
  state.selected = pick.dataset.id || null;
  $('pick-list').querySelectorAll('.pick').forEach((b) => b.setAttribute('aria-checked', b === pick));
});

// ---------- éditeur ----------
function editProgram(program, isNew) {
  openEditor(program, {
    isNew,
    ftp: state.settings.ftp,
    onSave(p) {
      const i = state.programs.findIndex((x) => x.id === p.id);
      if (i >= 0) state.programs[i] = p; else state.programs.push(p);
      if (!savePrograms(state.programs)) toast("Impossible d'enregistrer sur cet appareil");
      state.selected = p.id;
      renderHome(); show('home-screen');
      toast('Programme enregistré');
    },
    onDelete(p) {
      state.programs = state.programs.filter((x) => x.id !== p.id);
      savePrograms(state.programs);
      if (state.selected === p.id) state.selected = null;
      renderHome(); show('home-screen');
    },
    onClose() { show('home-screen'); },
  });
  show('editor-screen');
}
$('btn-new-program').addEventListener('click', () => editProgram(newProgram(), true));

// ---------- connexion ----------
function newSession() {
  return { start: Date.now(), moving: 0, distance: 0, energy: 0, max: 0 };
}

async function start(simulated) {
  unlockAudio();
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
    if (err.name === 'NotFoundError') return; // liste fermée par l'utilisateur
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
  show('ride-screen');
  requestWakeLock();

  const program = state.programs.find((p) => p.id === state.selected);
  if (program) startProgram(program);
  else { renderTarget(); sendTarget(true); renderRun(); }
}

function stop() {
  saveLastSession();
  state.run = null;
  state.trainer?.disconnect();
  state.trainer = null;
  releaseWakeLock();
  show('home-screen');
  renderHome();
  $('btn-connect').disabled = $('btn-sim').disabled = false;
  setStatus('off', 'Déconnecté');
}

function saveLastSession() {
  const s = state.session;
  if (!s || s.moving < 60) return;
  const last = { date: Date.now(), moving: s.moving, distance: s.distance, avg: Math.round(s.energy / s.moving), max: s.max };
  try { localStorage.setItem(LAST_KEY, JSON.stringify(last)); } catch { /* rien */ }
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

// ---------- programme en cours ----------
function startProgram(program) {
  state.run = { program, i: 0, left: program.steps[0].duration, elapsed: 0, paused: false, total: totalDuration(program) };
  applyStep();
  toast(`C'est parti : ${program.name}`);
}

function applyStep() {
  const { program, i } = state.run;
  const s = program.steps[i];
  state.mode = s.mode;
  state.target[s.mode] = s.value;
  renderTarget();
  sendTarget(true);
  renderRun();
}

function nextStep() {
  const r = state.run;
  r.elapsed += r.left;
  r.i++;
  if (r.i >= r.program.steps.length) {
    beep(660, 0.15); setTimeout(() => beep(880, 0.15), 180); setTimeout(() => beep(1100, 0.3), 360);
    toast('Programme terminé, bravo ! Tu peux continuer en séance libre.');
    state.run = null;
    renderRun();
    return;
  }
  r.left = r.program.steps[r.i].duration;
  beep(1100, 0.3);
  applyStep();
}

function tickProgram() {
  const r = state.run;
  if (!r || r.paused) return;
  r.left--;
  r.elapsed++;
  if (r.left > 0 && r.left <= 3) beep(880, 0.08);
  if (r.left <= 0) nextStep(); else renderRun();
}

function renderRun() {
  const r = state.run;
  $('run-card').hidden = !r;
  $('btn-program').hidden = !!r;
  if (!r) return;
  const steps = r.program.steps;
  const s = steps[r.i];
  const next = steps[r.i + 1];
  $('run-name').textContent = r.program.name;
  $('run-step').textContent = `Étape ${r.i + 1}/${steps.length} · ${describeStep(s)}`;
  $('run-left').textContent = formatDuration(Math.max(0, r.left));
  $('run-left').parentElement.classList.toggle('soon', r.left <= 10);
  $('run-next-text').textContent = next ? `${describeStep(next)} · ${formatDuration(next.duration)}` : 'Fin';
  $('run-elapsed').textContent = formatDuration(r.elapsed);
  $('run-total').textContent = formatDuration(r.total);
  $('run-profile').innerHTML = profileSVG(r.program, { progress: Math.min(1, r.elapsed / r.total), height: 40 });
  $('run-pause').setAttribute('aria-pressed', r.paused);
  $('run-pause').textContent = r.paused ? '▶' : '❚❚';
}

$('run-pause').addEventListener('click', () => {
  if (!state.run) return;
  state.run.paused = !state.run.paused;
  toast(state.run.paused ? 'Programme en pause (la consigne reste active)' : 'Programme relancé');
  renderRun();
});
$('run-next').addEventListener('click', () => { if (state.run) nextStep(); });
$('run-quit').addEventListener('click', () => {
  if (state.run && confirm('Quitter le programme et continuer en séance libre ?')) { state.run = null; renderRun(); }
});

// feuille « Lancer un programme »
$('btn-program').addEventListener('click', () => {
  $('dlg-list').innerHTML = state.programs.length
    ? state.programs.map((p) => pickHTML(p, { editable: false })).join('')
    : '<p class="lead">Aucun programme. Crée-en un depuis l\'accueil.</p>';
  $('program-dialog').showModal();
});
$('dlg-close').addEventListener('click', () => $('program-dialog').close());
$('dlg-list').addEventListener('click', (e) => {
  const pick = e.target.closest('.pick');
  const p = pick && state.programs.find((x) => x.id === pick.dataset.id);
  if (!p) return;
  $('program-dialog').close();
  startProgram(p);
});

// ---------- données ----------
function onData(d) {
  Object.assign(state.live, d);
  // on roule si les jambes tournent (ou, à défaut de cadence, si la puissance est nette)
  if ((d.cadence ?? 0) > 0 || (d.cadence == null && (d.power ?? 0) > 10)) state.lastActive = Date.now();
  renderLive();
}

// Une fois par seconde : chronomètre, distance, moyenne, graphique, programme.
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
    tickProgram(); // le programme s'arrête tout seul quand tu ne pédales plus
  }
  chart.push(power || 0, state.mode === 'erg' ? state.target.erg : null);
  $('m-time').textContent = formatDuration(s.moving);
  $('m-distance').textContent = fr2.format(s.distance / 1000);
  $('m-avg').textContent = s.moving ? Math.round(s.energy / s.moving) : 0;
  $('m-max').textContent = s.max;
  $('metric-time').classList.toggle('paused', !moving);
}, 1000);

function renderLive() {
  const { power, cadence, speed } = state.live;
  const p = Math.round(power || 0);
  $('m-power').textContent = p;
  $('m-cadence').textContent = Math.round(cadence || 0);
  $('m-speed').textContent = fr1.format(speed || 0);
  const z = zoneOf(p, state.settings.ftp);
  document.documentElement.style.setProperty('--zone', z.color);
  $('zone').textContent = `${z.id} · ${z.name}`;
  $('zone-fill').style.width = `${Math.min(100, (p / (state.settings.ftp * 1.5)) * 100)}%`;
}

// ---------- consigne ----------
function renderTarget() {
  const erg = state.mode === 'erg';
  const v = state.target[state.mode];
  $('target-value').textContent = erg ? v : fr1.format(v).replace(',0', '').replace('-', '−');
  $('target-unit').textContent = erg ? 'W' : '%';
  $('target-label').textContent = erg ? 'Puissance cible' : 'Pente simulée';
  $('target-hint').textContent = erg
    ? `± ${STEPS.erg} W · ${Math.round((v / state.settings.ftp) * 100)} % FTP`
    : `± ${STEPS.slope} %`;
  document.querySelector('.control').classList.toggle('slope', !erg);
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

// Les boutons calent la valeur sur le multiple du pas suivant (ex. pente 3 % → + → 5 %)
function step(dir) {
  const [min, max] = LIMITS[state.mode];
  const inc = STEPS[state.mode];
  const cur = state.target[state.mode];
  const v = dir > 0 ? Math.floor(cur / inc + 1e-9) * inc + inc : Math.ceil(cur / inc - 1e-9) * inc - inc;
  state.target[state.mode] = Math.min(max, Math.max(min, v));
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

// ---------- mise à jour forcée ----------
// Retélécharge chaque fichier sans passer par le cache, puis recharge la page.
const APP_FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css', 'fonts/inter-var.woff2',
  'js/app.js', 'js/ftms.js', 'js/simulator.js', 'js/chart.js', 'js/programs.js', 'js/editor.js'];
async function forceUpdate() {
  if (state.trainer && !confirm('La mise à jour va couper la séance en cours. Continuer ?')) return;
  const btn = $('btn-update');
  btn.classList.add('spin');
  btn.disabled = true;
  const urls = new Set(APP_FILES);
  document.querySelectorAll('link[rel=stylesheet], script[src]').forEach((el) => urls.add(el.getAttribute('href') || el.getAttribute('src')));
  try {
    if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k);
    const regs = await navigator.serviceWorker?.getRegistrations?.();
    for (const r of regs || []) await r.unregister();
    await Promise.all([...urls].map((u) => fetch(u, { cache: 'reload' }).catch(() => {})));
  } catch { /* on recharge quand même */ }
  try { sessionStorage.setItem('trainer-home.updated', '1'); } catch { /* rien */ }
  location.replace(`${location.pathname}?maj=${Date.now()}`);
}
$('btn-update').addEventListener('click', forceUpdate);
try {
  if (sessionStorage.getItem('trainer-home.updated')) {
    sessionStorage.removeItem('trainer-home.updated');
    history.replaceState(null, '', location.pathname);
    setTimeout(() => toast(`Application à jour (${document.querySelector('.version').textContent.replace('Trainer home ', '')})`), 300);
  }
} catch { /* rien */ }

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
  setFill(e.target);
  if (state.trainer?.isSimulation) state.trainer.cadenceGoal = v;
});
$('opt-raw').addEventListener('change', (e) => { if (state.trainer) state.trainer.logRaw = e.target.checked; });
$('opt-ftp').addEventListener('change', (e) => {
  const v = Math.round(Number(e.target.value));
  if (v >= 80 && v <= 500) { state.settings.ftp = v; saveSettings(state.settings); }
  else e.target.value = state.settings.ftp;
});

if (!FtmsTrainer.isSupported()) {
  $('bt-hint').textContent = "Ce navigateur ne gère pas le Bluetooth. Sur iPhone, ouvre cette page dans l'app Bluefy. Sur ordinateur, utilise Chrome ou Edge. Le mode simulation fonctionne partout.";
}
setFill($('sim-cadence'));
setStatus('off', 'Déconnecté');
renderHome();
renderTarget();
log('Application chargée (v0.3.3).');
