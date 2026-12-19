// Programmes d'entraînement : stockage local, programmes fournis, profil graphique.

const KEY = 'trainer-home.programs.v1';
const SETTINGS_KEY = 'trainer-home.settings.v1';

// valeurs possibles des curseurs de l'éditeur
export const RANGE = {
  erg: { min: 50, max: 1500, step: 5 },   // D500 : 1500 W max
  slope: { min: -10, max: 15, step: 1 },
};
// durées proposées par le curseur (en secondes)
export const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 420, 480, 540, 600,
  720, 900, 1200, 1500, 1800, 2400, 2700, 3600];

const uid = () => Math.random().toString(36).slice(2, 10);
const m = (min) => min * 60;
const erg = (value, duration) => ({ mode: 'erg', value, duration });
const slope = (value, duration) => ({ mode: 'slope', value, duration });

function defaults() {
  const intervals = [];
  for (let i = 0; i < 5; i++) intervals.push(erg(230, m(3)), erg(110, m(2)));
  return [
    { id: 'demo-warmup', name: 'Échauffement progressif', steps: [erg(100, m(5)), erg(130, m(5)), erg(160, m(5)), erg(110, m(5))] },
    { id: 'demo-intervals', name: 'Intervalles 5 × 3 min', steps: [erg(120, m(10)), ...intervals, erg(100, m(5))] },
    { id: 'demo-climb', name: 'Col virtuel', steps: [slope(0, m(5)), slope(4, m(5)), slope(6, m(5)), slope(8, m(4)), slope(5, m(5)), slope(0, m(5))] },
  ];
}

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export function loadPrograms() {
  const list = read(KEY);
  return Array.isArray(list) ? list : defaults();
}
export function savePrograms(list) { return write(KEY, list); }

export function newProgram() {
  return { id: uid(), name: 'Nouveau programme', steps: [erg(120, m(5)), erg(180, m(5)), erg(100, m(5))] };
}

export function loadSettings() {
  return { ftp: 200, ...(read(SETTINGS_KEY) || {}) };
}
export function saveSettings(s) { return write(SETTINGS_KEY, s); }

export const totalDuration = (p) => p.steps.reduce((t, s) => t + s.duration, 0);

export function formatDuration(sec) {
  const h = Math.floor(sec / 3600);
  const mm = Math.floor((sec % 3600) / 60);
  const ss = Math.floor(sec % 60);
  if (h) return `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return `${mm}:${String(ss).padStart(2, '0')}`;
}

export function formatLong(sec) {
  const h = Math.floor(sec / 3600);
  const mm = Math.round((sec % 3600) / 60);
  return h ? `${h} h ${String(mm).padStart(2, '0')}` : `${mm} min`;
}

export function describeStep(s) {
  return s.mode === 'erg' ? `${s.value} W` : `${String(s.value).replace('.', ',')} %`;
}

// Hauteur relative d'une étape (0 à 1) pour le profil
function level(s, maxW) {
  if (s.mode === 'erg') return Math.max(0.08, s.value / maxW);
  return 0.1 + ((s.value - RANGE.slope.min) / (RANGE.slope.max - RANGE.slope.min)) * 0.85;
}

// Profil du programme en SVG (barres proportionnelles à la durée).
export function profileSVG(program, { progress = null, height = 48 } = {}) {
  const total = totalDuration(program) || 1;
  const maxW = Math.max(300, ...program.steps.filter((s) => s.mode === 'erg').map((s) => s.value));
  let x = 0;
  const bars = program.steps.map((s) => {
    const w = (s.duration / total) * 100;
    const h = level(s, maxW) * height;
    const bar = `<rect x="${x.toFixed(3)}" y="${(height - h).toFixed(2)}" width="${Math.max(0.2, w - 0.3).toFixed(3)}" height="${h.toFixed(2)}" rx="0.6" class="${s.mode}"/>`;
    x += w;
    return bar;
  }).join('');
  const cursor = progress == null ? '' :
    `<rect x="0" y="0" width="${(progress * 100).toFixed(3)}" height="${height}" class="done"/>` +
    `<line x1="${(progress * 100).toFixed(3)}" x2="${(progress * 100).toFixed(3)}" y1="0" y2="${height}" class="cursor"/>`;
  return `<svg viewBox="0 0 100 ${height}" preserveAspectRatio="none" class="profile" aria-hidden="true">${bars}${cursor}</svg>`;
}

// Zones de puissance (modèle de Coggan) par rapport à la FTP
const ZONES = [
  [0.55, 'Z1', 'Récupération', '#8a8f98'],
  [0.75, 'Z2', 'Endurance', '#6366f1'],
  [0.90, 'Z3', 'Tempo', '#27a644'],
  [1.05, 'Z4', 'Seuil', '#f5c938'],
  [1.20, 'Z5', 'VO2 max', '#ff8a1a'],
  [Infinity, 'Z6', 'Anaérobie', '#eb5757'],
];
export function zoneOf(power, ftp) {
  const r = power / (ftp || 200);
  const [, id, name, color] = ZONES.find(([lim]) => r < lim);
  return { id, name, color };
}
