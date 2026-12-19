// Petit graphique temps réel de la puissance (dernières minutes).

export class PowerChart {
  constructor(canvas, { seconds = 180 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.max = seconds;
    this.points = [];
    new ResizeObserver(() => this._resize()).observe(canvas);
    this._resize();
  }

  _resize() {
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = width; this.h = height;
    this.draw();
  }

  push(power, target) {
    this.points.push({ power, target });
    if (this.points.length > this.max) this.points.shift();
    this.draw();
  }

  clear() { this.points = []; this.draw(); }

  draw() {
    const { ctx, w, h, points } = this;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const css = getComputedStyle(document.documentElement);
    const grid = css.getPropertyValue('--line').trim();
    const accent = css.getPropertyValue('--chart-line').trim();
    const targetColor = css.getPropertyValue('--accent').trim();
    const muted = css.getPropertyValue('--muted').trim();

    const peak = points.reduce((m, p) => Math.max(m, p.power, p.target ?? 0), 0);
    const top = Math.max(300, Math.ceil((peak * 1.15) / 100) * 100);
    const y = (v) => h - (v / top) * (h - 6) - 3;
    const x = (i) => (i / (this.max - 1)) * w;

    ctx.lineWidth = 1;
    ctx.strokeStyle = grid;
    ctx.fillStyle = muted;
    ctx.font = '11px ui-monospace, Menlo, monospace';
    for (let v = 100; v < top; v += 100) {
      ctx.beginPath(); ctx.moveTo(0, Math.round(y(v)) + 0.5); ctx.lineTo(w, Math.round(y(v)) + 0.5); ctx.stroke();
      ctx.fillText(`${v}`, 4, y(v) - 3);
    }
    if (points.length < 2) return;
    const offset = this.max - points.length;

    // aire + courbe de puissance
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(x(i + offset), y(p.power)) : ctx.moveTo(x(i + offset), y(p.power))));
    ctx.lineTo(x(points.length - 1 + offset), h); ctx.lineTo(x(offset), h); ctx.closePath();
    ctx.globalAlpha = 0.08; ctx.fillStyle = accent; ctx.fill(); ctx.globalAlpha = 1;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(x(i + offset), y(p.power)) : ctx.moveTo(x(i + offset), y(p.power))));
    ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke();

    // consigne ERG en pointillés
    ctx.setLineDash([4, 4]); ctx.strokeStyle = targetColor; ctx.lineWidth = 1.5;
    ctx.beginPath();
    let drawing = false;
    points.forEach((p, i) => {
      if (p.target == null) { drawing = false; return; }
      if (drawing) ctx.lineTo(x(i + offset), y(p.target)); else ctx.moveTo(x(i + offset), y(p.target));
      drawing = true;
    });
    ctx.stroke(); ctx.setLineDash([]);
  }
}
