'use strict';

/* ---------- i18n (strings live in locales/*.js) ---------- */
const SUPPORTED_LANGS = ['pt-BR', 'en'];
let lang = 'en';
const t = (key, vars) =>
  (LOCALES[lang][key] ?? LOCALES.en[key] ?? key).replace(/\{(\w+)\}/g, (_, v) => vars?.[v] ?? '');

/* ---------- Sounds (Web Audio, no files) ---------- */
// Each tone: [frequency Hz, duration s, volume, wave, delay s]
const SOUNDS = {
  softTick:   [[700, .15, .15, 'sine']],
  finalBeep:  [[1800, .06, .5, 'square']],
  reset:      [[660, .1, .4, 'sine'], [990, .18, .4, 'sine', .09]],
  alarm:      [[440, 1.2, .6, 'square']],
  wood:       [[1200, .04, .5, 'triangle']],
  low:        [[330, .2, .4, 'sine']],
  bell:       [[880, 1.4, .35, 'sine'], [1760, .8, .12, 'sine']],
  triple:     [[880, .1, .35, 'square'], [880, .1, .35, 'square', .18], [880, .1, .35, 'square', .36]],
  descending: [[990, .1, .4, 'sine'], [660, .18, .4, 'sine', .09]],
};
const NONE = 'none';
const EVENTS = ['tick', 'final', 'reset', 'end'];
const EVENT_LABEL = { tick: 'eventTick', final: 'eventFinal', reset: 'eventReset', end: 'eventEnd' };
const DEFAULT_SOUNDS = { tick: 'softTick', final: 'finalBeep', reset: 'reset', end: 'alarm' };

let audio;
function ensureAudio() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume();
  } catch (e) {}
}
function play(id) {
  if (state.muted || !audio || !SOUNDS[id]) return;
  try {
    for (const [freq, dur, vol, wave, delay = 0] of SOUNDS[id]) {
      const osc = audio.createOscillator(), gain = audio.createGain(), t0 = audio.currentTime + delay;
      osc.type = wave;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(vol, t0);
      gain.gain.exponentialRampToValueAtTime(.001, t0 + dur);
      osc.connect(gain).connect(audio.destination);
      osc.start(t0);
      osc.stop(t0 + dur);
    }
  } catch (e) {}
}

/* ---------- Storage ---------- */
const STORAGE_KEY = 'timer';
const STORAGE_VERSION = 1;
const newId = () => Math.random().toString(36).slice(2, 10);
// name null = the default name, translated to the current language
const defaultMode = (max = 60) => ({ id: newId(), name: null, max, tick: 10, final: 10, sounds: { ...DEFAULT_SOUNDS } });

const int = (v, min, max, fallback) => (Number.isInteger(v) && v >= min && v <= max ? v : fallback);

function sanitizeMode(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const sounds = {};
  for (const ev of EVENTS) {
    const s = raw.sounds?.[ev];
    sounds[ev] = s === NONE || SOUNDS[s] ? s : DEFAULT_SOUNDS[ev];
  }
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 40) : null,
    max: int(raw.max, 1, 3600, 60),
    tick: int(raw.tick, 0, 3600, 10),
    final: int(raw.final, 0, 3600, 10),
    sounds,
  };
}

function load() {
  let data = null, legacyMax = 0;
  try {
    data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    legacyMax = +localStorage.getItem('max'); // the prototype only stored the time
  } catch (e) {}
  if (data && data.v === STORAGE_VERSION && Array.isArray(data.modes)) {
    const modes = data.modes.map(sanitizeMode).filter(Boolean);
    const seen = new Set();
    for (const m of modes) { while (seen.has(m.id)) m.id = newId(); seen.add(m.id); }
    if (modes.length) return {
      modes,
      current: modes.some(m => m.id === data.current) ? data.current : modes[0].id,
      muted: data.muted === true,
      language: ['auto', ...SUPPORTED_LANGS].includes(data.language) ? data.language : 'auto',
    };
  }
  const m = defaultMode(int(legacyMax, 1, 3600, 60));
  return { modes: [m], current: m.id, muted: false, language: 'auto' };
}
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: STORAGE_VERSION, ...state })); } catch (e) {}
}

const state = load();
const currentMode = () => state.modes.find(m => m.id === state.current);
const modeName = m => m.name ?? t('defaultModeName');

/* ---------- Timer ---------- */
const $ = id => document.getElementById(id);
const THEME = { '': '#1d5e33', warning: '#8a4b00', ended: '#a3201f' };
const ICON = {
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zM20.7 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
};

let phase = 'idle'; // idle | running | paused | ended
let remaining = 0, endsAt = 0, lastSecond = 0;
let wakeLock = null, wantWakeLock = false;

const format = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

function render() {
  const m = currentMode(), s = Math.ceil(remaining / 1000);
  $('time').textContent = format(s);

  const cls = phase === 'ended' ? 'ended' : (phase === 'running' && m.final > 0 && s <= m.final ? 'warning' : '');
  if (document.body.className !== cls) {
    document.body.className = cls;
    document.querySelector('meta[name=theme-color]').content = THEME[cls];
  }

  $('hint').textContent = t(phase === 'idle' ? 'tapToStart' : phase === 'ended' ? 'timeUp' : 'tapToRestart');
  $('pauseLabel').textContent = t(phase === 'paused' ? 'resume' : 'pause');
  $('pause').dataset.paused = phase === 'paused';
  $('pause').disabled = phase === 'idle' || phase === 'ended';

  let isPreset = false;
  document.querySelectorAll('[data-s]').forEach(b => {
    const on = +b.dataset.s === m.max;
    isPreset ||= on;
    b.setAttribute('aria-pressed', on);
  });
  const custom = $('custom');
  if (document.activeElement !== custom) custom.value = isPreset ? '' : m.max;
  custom.classList.toggle('active', !isPreset);

  $('modeName').textContent = modeName(m);
}

function requestWakeLock() {
  if (!navigator.wakeLock || wakeLock || document.visibilityState !== 'visible') return;
  navigator.wakeLock.request('screen').then(lock => {
    wakeLock = lock;
    lock.addEventListener('release', () => { wakeLock = null; });
  }).catch(() => {});
}

function restart() {
  ensureAudio();
  wantWakeLock = true;
  requestWakeLock();
  const m = currentMode();
  remaining = m.max * 1000;
  endsAt = Date.now() + remaining;
  lastSecond = m.max;
  phase = 'running';
  play(m.sounds.reset);
  render();
}

// Stops the countdown and goes back to the current mode's max time.
function stop() {
  phase = 'idle';
  remaining = currentMode().max * 1000;
  render();
}

function setMaxTime(seconds) {
  currentMode().max = seconds;
  save();
  stop();
}

function step() {
  if (phase !== 'running') return;
  const m = currentMode();
  remaining = Math.max(0, endsAt - Date.now());
  const s = Math.ceil(remaining / 1000);
  if (s !== lastSecond && s > 0) {
    if (m.final > 0 && s <= m.final) play(m.sounds.final);
    else if (m.tick > 0 && s % m.tick === 0) play(m.sounds.tick);
  }
  lastSecond = s;
  if (!remaining) {
    phase = 'ended';
    play(m.sounds.end);
    navigator.vibrate?.([300, 100, 300]);
  }
  render();
}

$('area').onclick = restart;
document.querySelectorAll('[data-s]').forEach(b => { b.onclick = () => setMaxTime(+b.dataset.s); });
$('custom').onchange = e => {
  const v = Math.round(+e.target.value);
  if (v > 0) setMaxTime(Math.min(v, 3600));
  e.target.blur();
};
$('custom').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('custom').onblur = render;
$('pause').onclick = () => {
  if (phase === 'running') { remaining = Math.max(0, endsAt - Date.now()); phase = 'paused'; }
  else if (phase === 'paused') { endsAt = Date.now() + remaining; phase = 'running'; }
  render();
};
setInterval(step, 100);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (wantWakeLock) requestWakeLock(); // the lock is released when the tab is hidden
  step();
});
// Audio can only start inside a user gesture (iOS).
addEventListener('pointerdown', ensureAudio, { capture: true });

/* ---------- Mute ---------- */
function renderMute() {
  $('mute').setAttribute('aria-pressed', state.muted);
  $('mutedWarning').hidden = !state.muted;
}
$('mute').onclick = () => { state.muted = !state.muted; save(); renderMute(); };

/* ---------- Sheets (motion in sheets.js) ---------- */
const openSettings = () => { renderModeList(); Sheets.open($('settings')); };
$('openSettings').onclick = openSettings;

/* ---------- Mode menu (quick switch, anchored to the chip) ---------- */
const menu = $('modeMenu');
let swallowClick = false;

function menuItem(label, { checked, onSelect, role = 'menuitem' }) {
  const item = document.createElement('button');
  item.className = 'menu-item';
  item.setAttribute('role', role);
  if (role === 'menuitemradio') item.setAttribute('aria-checked', checked);
  item.tabIndex = -1;
  item.textContent = label;
  item.onclick = () => { closeModeMenu(true); onSelect(); };
  return item;
}

function openModeMenu() {
  menu.replaceChildren(
    ...state.modes.map(m => {
      const item = menuItem(modeName(m), {
        role: 'menuitemradio',
        checked: m.id === state.current,
        onSelect: () => { if (m.id !== state.current) { state.current = m.id; save(); stop(); } },
      });
      const info = document.createElement('small');
      info.textContent = format(m.max);
      item.append(info);
      return item;
    }),
    Object.assign(document.createElement('hr'), { role: 'separator' }),
    menuItem(t('manageModes'), { onSelect: openSettings }),
  );
  menu.classList.add('open');
  $('openModes').setAttribute('aria-expanded', true);
  (menu.querySelector('[aria-checked=true]') || menu.querySelector('.menu-item')).focus();
}

function closeModeMenu(returnFocus) {
  if (!menu.classList.contains('open')) return;
  menu.classList.remove('open');
  $('openModes').setAttribute('aria-expanded', false);
  if (returnFocus) $('openModes').focus({ preventScroll: true });
}

$('openModes').onclick = () => (menu.classList.contains('open') ? closeModeMenu(true) : openModeMenu());

menu.addEventListener('keydown', e => {
  const items = [...menu.querySelectorAll('.menu-item')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
  } else if (e.key === 'Escape' || e.key === 'Tab') {
    e.preventDefault();
    closeModeMenu(true);
  }
});

// A tap outside only closes the menu: it must not also restart the timer.
addEventListener('pointerdown', e => {
  if (!menu.classList.contains('open') || menu.contains(e.target) || $('openModes').contains(e.target)) return;
  closeModeMenu(false);
  swallowClick = true;
}, { capture: true });
addEventListener('click', e => {
  if (!swallowClick) return;
  swallowClick = false;
  e.stopPropagation();
  e.preventDefault();
}, { capture: true });

function renderModeList() {
  $('modeList').replaceChildren(...state.modes.map(m => {
    const li = document.createElement('li');

    const select = document.createElement('button');
    select.className = 'sel';
    select.setAttribute('aria-current', m.id === state.current);
    select.append(modeName(m));
    const info = document.createElement('small');
    info.textContent = format(m.max);
    select.append(info);
    select.onclick = () => {
      if (m.id !== state.current) { state.current = m.id; save(); stop(); }
      Sheets.close($('settings'));
    };

    const edit = document.createElement('button');
    edit.className = 'edit';
    edit.innerHTML = ICON.edit;
    edit.setAttribute('aria-label', t('editNamed', { name: modeName(m) }));
    edit.onclick = () => openEditor(m.id);

    li.append(select, edit);
    return li;
  }));
}

$('newMode').onclick = () => {
  const m = defaultMode();
  let n = state.modes.length + 1;
  while (state.modes.some(x => modeName(x) === t('newModeName', { n }))) n++;
  m.name = t('newModeName', { n });
  state.modes.push(m);
  save();
  renderModeList();
  openEditor(m.id);
};

/* ---------- Mode editor ---------- */
let editingId = null, deleteTimer = 0;
const editing = () => state.modes.find(m => m.id === editingId);

function openEditor(id) {
  editingId = id;
  fillEditor();
  Sheets.open($('editor'));
}

function fillEditor() {
  const m = editing();
  if (!m) return;
  $('editName').value = m.name ?? '';
  $('editName').placeholder = t('defaultModeName');
  $('editMax').value = m.max;
  $('editTick').value = m.tick;
  $('editFinal').value = m.final;
  $('editDelete').disabled = state.modes.length < 2;
  resetDelete();

  $('editSounds').replaceChildren(...EVENTS.map(ev => {
    const row = document.createElement('div');
    row.className = 'sound';

    const label = document.createElement('span');
    label.id = 'sound-label-' + ev;
    label.textContent = t(EVENT_LABEL[ev]);

    const select = document.createElement('select');
    select.className = 'field';
    select.setAttribute('aria-labelledby', label.id);
    for (const id of [NONE, ...Object.keys(SOUNDS)]) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id === NONE ? t('none') : t('sound_' + id);
      select.append(opt);
    }
    select.value = m.sounds[ev];

    const preview = document.createElement('button');
    preview.className = 'play';
    preview.innerHTML = ICON.play;
    const updatePreview = () => {
      preview.disabled = select.value === NONE;
      preview.setAttribute('aria-label', t('play', { sound: select.selectedOptions[0].textContent }));
    };
    updatePreview();

    select.onchange = () => { m.sounds[ev] = select.value; save(); updatePreview(); };
    preview.onclick = () => { ensureAudio(); play(select.value); };

    row.append(label, select, preview);
    return row;
  }));
}

$('editName').oninput = e => {
  const v = e.target.value;
  editing().name = v.trim() ? v.slice(0, 40) : null;
  save();
  render();
};

function bindNumber(id, key, min, max) {
  $(id).onchange = e => {
    const m = editing();
    const value = Math.min(max, Math.max(min, Math.round(+e.target.value) || 0));
    e.target.value = value;
    if (m[key] === value) return;
    m[key] = value;
    save();
    if (m.id === state.current) key === 'max' ? stop() : render();
  };
}
bindNumber('editMax', 'max', 1, 3600);
bindNumber('editTick', 'tick', 0, 3600);
bindNumber('editFinal', 'final', 0, 3600);

$('editDuplicate').onclick = () => {
  const m = editing();
  const copy = { ...structuredClone(m), id: newId(), name: `${modeName(m)} (${t('copy')})`.slice(0, 40) };
  state.modes.splice(state.modes.indexOf(m) + 1, 0, copy);
  save();
  renderModeList();
  editingId = copy.id;
  fillEditor();
};

function resetDelete() {
  clearTimeout(deleteTimer);
  $('editDelete').dataset.confirm = '';
  $('editDelete').textContent = t('delete');
}
// Two taps to delete: the first one asks for confirmation for 3 s.
$('editDelete').onclick = () => {
  const btn = $('editDelete');
  if (!btn.dataset.confirm) {
    btn.dataset.confirm = '1';
    btn.textContent = t('confirmDelete');
    deleteTimer = setTimeout(resetDelete, 3000);
    return;
  }
  if (state.modes.length < 2) return;
  const i = state.modes.findIndex(m => m.id === editingId);
  state.modes.splice(i, 1);
  if (editingId === state.current) {
    state.current = state.modes[Math.max(0, i - 1)].id;
    stop();
  }
  save();
  Sheets.close($('editor'));
};
$('editor').addEventListener('close', () => { resetDelete(); renderModeList(); render(); });

/* ---------- Language ---------- */
function browserLanguage() {
  const list = navigator.languages?.length ? navigator.languages : [navigator.language || ''];
  for (const l of list) {
    const x = l.toLowerCase();
    if (x.startsWith('pt')) return 'pt-BR';
    if (x.startsWith('en')) return 'en';
  }
  return 'en';
}

function applyLanguage() {
  lang = state.language === 'auto' ? browserLanguage() : state.language;
  document.documentElement.lang = lang;
  document.title = t('title');
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-aria]').forEach(el => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  $('language').value = state.language;
  renderModeList();
  if ($('editor').open) fillEditor();
  render();
}
$('language').onchange = e => { state.language = e.target.value; save(); applyLanguage(); };
addEventListener('languagechange', () => { if (state.language === 'auto') applyLanguage(); });

/* ---------- Start ---------- */
remaining = currentMode().max * 1000;
renderMute();
applyLanguage();

if ('serviceWorker' in navigator) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  });
}
