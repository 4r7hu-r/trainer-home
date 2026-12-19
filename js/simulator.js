// Faux home trainer : même interface que FtmsTrainer, pour tester sans matériel.

const MASS = 80;      // cycliste + vélo, kg
const CDA = 0.32;     // m²
const CRR = 0.004;
const RHO = 1.225;
const G = 9.81;

// Vitesse (km/h) atteinte sur route pour une puissance et une pente données.
export function speedFromPower(power, gradePercent) {
  const slope = Math.atan(gradePercent / 100);
  const a = MASS * G * (CRR * Math.cos(slope) + Math.sin(slope));
  const b = 0.5 * RHO * CDA;
  const f = (v) => v * (a + b * v * v) - power;
  let lo = a < 0 ? Math.sqrt(-a / (3 * b)) : 0;
  let hi = 40;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return Math.max(0, (lo + hi) / 2) * 3.6;
}

export class SimulatedTrainer {
  constructor({ onData, onLog, onDisconnect } = {}) {
    this.onData = onData || (() => {});
    this.onLog = onLog || (() => {});
    this.onDisconnect = onDisconnect || (() => {});
    this.powerRange = { min: 0, max: 1500, step: 1 };
    this.mode = 'erg';
    this.target = 150;
    this.grade = 0;
    this.cadenceGoal = 88;
    this.cadence = 0;
    this.power = 0;
    this.timer = null;
    this.logRaw = false;
    this.isSimulation = true;
  }

  get name() { return 'Simulateur'; }

  async connect() {
    this.onLog('Démarrage du simulateur…');
    await new Promise((r) => setTimeout(r, 500));
    this.timer = setInterval(() => this._tick(), 500);
    this.onLog('Simulateur prêt.');
  }

  async reconnect() { return this.connect(); }

  _tick() {
    const noise = (n) => (Math.random() - 0.5) * 2 * n;
    // la cadence suit l'objectif réglé par le curseur, avec un peu de bruit
    this.cadence += (this.cadenceGoal - this.cadence) * 0.3 + noise(1.5);
    if (this.cadenceGoal === 0 && this.cadence < 3) this.cadence = 0;
    this.cadence = Math.max(0, this.cadence);

    let goal;
    if (this.cadence < 20) goal = 0;
    else if (this.mode === 'erg') goal = this.target;
    else goal = Math.max(60, 190 + this.grade * 18) * (this.cadence / 88);
    this.power += (goal - this.power) * 0.35 + (goal > 0 ? noise(6) : 0);
    this.power = Math.max(0, this.power);
    if (goal === 0 && this.power < 5) this.power = 0;

    const grade = this.mode === 'slope' ? this.grade : 0;
    const speed = this.power > 0 ? speedFromPower(this.power, grade) : 0;
    this.onData({ power: Math.round(this.power), cadence: Math.round(this.cadence), speed });
  }

  async setTargetPower(watts) {
    this.mode = 'erg';
    this.target = watts;
    this.onLog(`[sim] puissance cible ${watts} W`);
  }

  async setGrade(percent) {
    this.mode = 'slope';
    this.grade = percent;
    this.onLog(`[sim] pente ${percent} %`);
  }

  disconnect() {
    clearInterval(this.timer);
    this.timer = null;
    this.onDisconnect({ expected: true });
  }
}
