// Éditeur de programmes : une carte par étape, avec des curseurs pour la valeur et la durée.
import { RANGE, DURATIONS, profileSVG, totalDuration, formatDuration, formatLong } from './programs.js';

const $ = (id) => document.getElementById(id);
const frNum = (v) => String(v).replace('.', ',');

let draft = null;       // copie de travail du programme
let callbacks = {};
let ftp = 200;

const nearestDuration = (sec) => DURATIONS.reduce((best, d, i) =>
  Math.abs(d - sec) < Math.abs(DURATIONS[best] - sec) ? i : best, 0);

export function setFill(input) {
  const min = Number(input.min), max = Number(input.max), v = Number(input.value);
  input.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
}

function valueLabel(s) {
  if (s.mode === 'erg') return `Puissance <em>· ${Math.round((s.value / ftp) * 100)} % FTP</em>`;
  return 'Pente';
}
function valueText(s) {
  return s.mode === 'erg' ? `${s.value}<small>W</small>` : `${frNum(s.value)}<small>%</small>`;
}

function stepHTML(s, i, n) {
  const r = RANGE[s.mode];
  return `<div class="step-card ${s.mode}" data-i="${i}">
    <div class="step-head">
      <span class="step-num">${i + 1}</span>
      <div class="seg">
        <button data-act="mode" data-m="erg" aria-pressed="${s.mode === 'erg'}">Watts</button>
        <button data-act="mode" data-m="slope" aria-pressed="${s.mode === 'slope'}">Pente</button>
      </div>
      <div class="step-tools">
        <button data-act="up" aria-label="Monter l'étape" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button data-act="down" aria-label="Descendre l'étape" ${i === n - 1 ? 'disabled' : ''}>↓</button>
        <button data-act="dup" aria-label="Dupliquer l'étape">⧉</button>
        <button data-act="del" aria-label="Supprimer l'étape" ${n === 1 ? 'disabled' : ''}>✕</button>
      </div>
    </div>
    <div class="slider-row"><span data-lbl="value">${valueLabel(s)}</span><span class="fine"><button data-act="dec" aria-label="Diminuer">−</button><output data-out="value">${valueText(s)}</output><button data-act="inc" aria-label="Augmenter">+</button></span></div>
    <input type="range" class="${s.mode}" data-field="value" min="${r.min}" max="${r.max}" step="${r.step}" value="${s.value}" aria-label="Valeur de l'étape ${i + 1}">
    <div class="slider-row"><span>Durée</span><output data-out="duration">${formatDuration(s.duration)}</output></div>
    <input type="range" class="${s.mode}" data-field="duration" min="0" max="${DURATIONS.length - 1}" step="1" value="${nearestDuration(s.duration)}" aria-label="Durée de l'étape ${i + 1}">
  </div>`;
}

function renderSteps() {
  const box = $('ed-steps');
  box.innerHTML = draft.steps.map((s, i) => stepHTML(s, i, draft.steps.length)).join('');
  box.querySelectorAll('input[type=range]').forEach(setFill);
  renderPreview();
}

function renderPreview() {
  $('ed-profile').innerHTML = profileSVG(draft, { height: 64 });
  $('ed-total').textContent = formatLong(totalDuration(draft));
  const n = draft.steps.length;
  $('ed-count').textContent = `${n} étape${n > 1 ? 's' : ''}`;
}

export function openEditor(program, { isNew, ftp: userFtp, onSave, onDelete, onClose }) {
  draft = structuredClone(program);
  ftp = userFtp || 200;
  callbacks = { onSave, onDelete, onClose };
  $('ed-name').value = draft.name;
  $('ed-delete').hidden = isNew;
  renderSteps();
}

// ---------- événements (branchés une seule fois) ----------
$('ed-steps').addEventListener('input', (e) => {
  const input = e.target.closest('input[type=range]');
  if (!input) return;
  const card = input.closest('.step-card');
  const s = draft.steps[Number(card.dataset.i)];
  setFill(input);
  if (input.dataset.field === 'value') {
    s.value = Number(input.value);
    card.querySelector('[data-out=value]').innerHTML = valueText(s);
    card.querySelector('[data-lbl=value]').innerHTML = valueLabel(s);
  } else {
    s.duration = DURATIONS[Number(input.value)];
    card.querySelector('[data-out=duration]').textContent = formatDuration(s.duration);
  }
  renderPreview();
});

$('ed-steps').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const i = Number(btn.closest('.step-card').dataset.i);
  const steps = draft.steps;
  switch (btn.dataset.act) {
    case 'mode': {
      const mode = btn.dataset.m;
      if (steps[i].mode === mode) return;
      steps[i] = { ...steps[i], mode, value: mode === 'erg' ? 150 : 3 };
      break;
    }
    case 'up': [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; break;
    case 'down': [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]; break;
    case 'dup': steps.splice(i + 1, 0, { ...steps[i] }); break;
    case 'del': if (steps.length > 1) steps.splice(i, 1); break;
    case 'dec':
    case 'inc': {
      const r = RANGE[steps[i].mode];
      const v = steps[i].value + (btn.dataset.act === 'inc' ? r.step : -r.step);
      steps[i].value = Math.min(r.max, Math.max(r.min, v));
      const card = btn.closest('.step-card');
      const input = card.querySelector('input[data-field=value]');
      input.value = steps[i].value; setFill(input);
      card.querySelector('[data-out=value]').innerHTML = valueText(steps[i]);
      card.querySelector('[data-lbl=value]').innerHTML = valueLabel(steps[i]);
      renderPreview();
      return;
    }
  }
  renderSteps();
});

document.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
  const last = [...draft.steps].reverse().find((s) => s.mode === b.dataset.add);
  draft.steps.push(last ? { ...last } : { mode: b.dataset.add, value: b.dataset.add === 'erg' ? 150 : 3, duration: 300 });
  renderSteps();
  $('ed-steps').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}));

$('ed-name').addEventListener('input', (e) => { draft.name = e.target.value; });
$('ed-save').addEventListener('click', () => {
  draft.name = draft.name.trim() || 'Programme sans nom';
  callbacks.onSave?.(draft);
});
$('ed-back').addEventListener('click', () => callbacks.onClose?.());
$('ed-delete').addEventListener('click', () => {
  if (confirm(`Supprimer « ${draft.name} » ?`)) callbacks.onDelete?.(draft);
});
