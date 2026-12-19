// Pilotage d'un home trainer via le standard Bluetooth FTMS (Fitness Machine Service).
// Fonctionne avec tout trainer compatible FTMS, dont le Van Rysel D500.

export const FTMS_SERVICE = 0x1826;
const INDOOR_BIKE_DATA = 0x2ad2;
const CONTROL_POINT = 0x2ad9;
const MACHINE_STATUS = 0x2ada;
const POWER_RANGE = 0x2ad8;

const OP = {
  REQUEST_CONTROL: 0x00,
  RESET: 0x01,
  SET_TARGET_POWER: 0x05,
  START: 0x07,
  SET_SIMULATION: 0x11,
  RESPONSE: 0x80,
};

const RESULT = {
  0x01: 'succès',
  0x02: 'commande non supportée',
  0x03: 'paramètre invalide',
  0x04: 'échec',
  0x05: 'contrôle refusé',
};

// Décode une trame "Indoor Bike Data" (0x2AD2).
// Certains trainers découpent les données sur plusieurs trames : on ne renvoie
// que les champs présents, l'appelant fusionne.
export function parseIndoorBikeData(dv) {
  const out = {};
  if (dv.byteLength < 2) return out;
  const flags = dv.getUint16(0, true);
  let o = 2;
  const has = (n) => o + n <= dv.byteLength;

  // bit 0 "More Data" : à 0, la vitesse instantanée est présente
  if (!(flags & 0x0001)) { if (!has(2)) return out; out.speed = dv.getUint16(o, true) / 100; o += 2; }
  if (flags & 0x0002) { if (!has(2)) return out; o += 2; } // vitesse moyenne
  if (flags & 0x0004) { if (!has(2)) return out; out.cadence = dv.getUint16(o, true) / 2; o += 2; }
  if (flags & 0x0008) { if (!has(2)) return out; o += 2; } // cadence moyenne
  if (flags & 0x0010) {
    if (!has(3)) return out;
    out.distance = dv.getUint8(o) | (dv.getUint8(o + 1) << 8) | (dv.getUint8(o + 2) << 16);
    o += 3;
  }
  if (flags & 0x0020) { if (!has(2)) return out; out.resistance = dv.getInt16(o, true); o += 2; }
  if (flags & 0x0040) { if (!has(2)) return out; out.power = dv.getInt16(o, true); o += 2; }
  if (flags & 0x0080) { if (!has(2)) return out; o += 2; } // puissance moyenne
  if (flags & 0x0100) { if (!has(5)) return out; o += 5; } // énergie
  if (flags & 0x0200) { if (!has(1)) return out; out.heartRate = dv.getUint8(o); o += 1; }
  return out;
}

export function toHex(dv) {
  const bytes = [];
  for (let i = 0; i < dv.byteLength; i++) bytes.push(dv.getUint8(i).toString(16).padStart(2, '0'));
  return bytes.join(' ');
}

export class FtmsTrainer {
  constructor({ onData, onLog, onDisconnect, acceptAllDevices = false } = {}) {
    this.onData = onData || (() => {});
    this.onLog = onLog || (() => {});
    this.onDisconnect = onDisconnect || (() => {});
    this.acceptAllDevices = acceptAllDevices;
    this.device = null;
    this.cp = null;
    this.pending = null;
    this.queue = Promise.resolve();
    this.powerRange = { min: 0, max: 1500, step: 1 };
    this.userDisconnect = false;
    this.logRaw = false;
    this.isSimulation = false;
  }

  get name() { return this.device?.name || 'Home trainer'; }

  static isSupported() { return typeof navigator !== 'undefined' && !!navigator.bluetooth; }

  async connect() {
    if (!FtmsTrainer.isSupported()) {
      throw new Error("Ce navigateur ne gère pas le Bluetooth. Sur iPhone, ouvre la page dans l'app Bluefy.");
    }
    const options = this.acceptAllDevices
      ? { acceptAllDevices: true, optionalServices: [FTMS_SERVICE] }
      : { filters: [{ services: [FTMS_SERVICE] }] };
    this.device = await navigator.bluetooth.requestDevice(options);
    this.device.addEventListener('gattserverdisconnected', () => this._handleDisconnect());
    await this._setup();
  }

  async reconnect() {
    if (!this.device) throw new Error('Aucun appareil à reconnecter');
    await this._setup();
  }

  async _setup() {
    this.userDisconnect = false;
    this.onLog(`Connexion à ${this.name}…`);
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(FTMS_SERVICE);

    const data = await svc.getCharacteristic(INDOOR_BIKE_DATA);
    data.addEventListener('characteristicvaluechanged', (e) => {
      const dv = e.target.value;
      if (this.logRaw) this.onLog(`← données ${toHex(dv)}`);
      this.onData(parseIndoorBikeData(dv));
    });
    await data.startNotifications();

    this.cp = await svc.getCharacteristic(CONTROL_POINT);
    this.cp.addEventListener('characteristicvaluechanged', (e) => this._handleResponse(e.target.value));
    await this.cp.startNotifications();

    try {
      const status = await svc.getCharacteristic(MACHINE_STATUS);
      status.addEventListener('characteristicvaluechanged', (e) => {
        if (this.logRaw) this.onLog(`← statut ${toHex(e.target.value)}`);
      });
      await status.startNotifications();
    } catch { /* facultatif */ }

    try {
      const dv = await (await svc.getCharacteristic(POWER_RANGE)).readValue();
      this.powerRange = { min: dv.getInt16(0, true), max: dv.getInt16(2, true), step: dv.getUint16(4, true) || 1 };
      this.onLog(`Plage de puissance : ${this.powerRange.min}–${this.powerRange.max} W`);
    } catch { /* facultatif */ }

    await this._command([OP.REQUEST_CONTROL]);
    await this._command([OP.START]).catch((err) => this.onLog(`Démarrage ignoré : ${err.message}`));
    this.onLog('Prêt.');
  }

  _handleDisconnect() {
    this.cp = null;
    if (this.pending) { this.pending.reject(new Error('Connexion perdue')); this.pending = null; }
    this.onLog('Déconnecté.');
    this.onDisconnect({ expected: this.userDisconnect });
  }

  _handleResponse(dv) {
    if (this.logRaw) this.onLog(`← réponse ${toHex(dv)}`);
    if (dv.byteLength < 3 || dv.getUint8(0) !== OP.RESPONSE || !this.pending) return;
    const op = dv.getUint8(1);
    const code = dv.getUint8(2);
    if (op !== this.pending.op) return;
    const { resolve, reject } = this.pending;
    this.pending = null;
    if (code === 0x01) resolve();
    else { const err = new Error(RESULT[code] || `code ${code}`); err.code = code; reject(err); }
  }

  // Les commandes sont envoyées une par une : le trainer répond à chacune.
  _command(bytes) {
    const run = () => this._send(bytes);
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  async _send(bytes, retried = false) {
    if (!this.cp) throw new Error('Trainer non connecté');
    const payload = new Uint8Array(bytes);
    const done = new Promise((resolve, reject) => {
      this.pending = { op: bytes[0], resolve, reject };
      setTimeout(() => {
        if (this.pending?.op === bytes[0]) { this.pending = null; reject(new Error('pas de réponse du trainer')); }
      }, 3000);
    });
    if (this.logRaw) this.onLog(`→ commande ${[...payload].map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);
    if (this.cp.writeValueWithResponse) await this.cp.writeValueWithResponse(payload);
    else await this.cp.writeValue(payload);
    try {
      await done;
    } catch (err) {
      // Le trainer a "oublié" qu'on avait la main : on la redemande une fois.
      if (err.code === 0x05 && !retried && bytes[0] !== OP.REQUEST_CONTROL) {
        await this._send([OP.REQUEST_CONTROL], true);
        return this._send(bytes, true);
      }
      throw err;
    }
  }

  // Mode ERG : le trainer maintient la puissance quelle que soit la cadence.
  setTargetPower(watts) {
    const w = Math.round(Math.min(this.powerRange.max, Math.max(this.powerRange.min, watts)));
    return this._command([OP.SET_TARGET_POWER, w & 0xff, (w >> 8) & 0xff]);
  }

  // Mode pente : le trainer simule une route avec ce pourcentage.
  setGrade(percent, { windSpeed = 0, crr = 0.004, cw = 0.51 } = {}) {
    const wind = Math.round(windSpeed * 1000);
    const g = Math.round(percent * 100);
    return this._command([
      OP.SET_SIMULATION,
      wind & 0xff, (wind >> 8) & 0xff,
      g & 0xff, (g >> 8) & 0xff,
      Math.round(crr / 0.0001) & 0xff,
      Math.round(cw / 0.01) & 0xff,
    ]);
  }

  disconnect() {
    this.userDisconnect = true;
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
  }
}
