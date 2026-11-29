import { activeEffects, MAX_BYTES } from './mesh.js';
import { defaultEffect, randomEffects, ranges, readSettingsParams, writeSettingsParams } from './settings.js';
import { createView } from './view.js';

const find = id => document.getElementById(id);
const ui = {
  sample: find('load-sample'), open: find('open-file'), file: find('file-input'),
  scene: find('scene'), name: find('model-name'), info: find('mesh-info'),
  status: find('viewport-status'), drop: find('drop-target'), camera: find('reset-camera'),
  reset: find('reset-settings'), randomize: find('randomize'), fields: find('parameters'),
  bottom: find('bottom-mode'),
  effectKind: find('effect-kind'), addEffect: find('add-effect'), effectList: find('effect-list'),
  effectTemplate: find('effect-template'), effectOrder: find('effect-order'),
  share: find('share-settings'), shareDialog: find('share-dialog'), shareUrl: find('share-url'),
  export: find('export'), report: find('export-report'),
  views: [...document.querySelectorAll('[data-view]')]
};
const effectNames = { wave: 'Wave', twist: 'Twist' };
const number = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 3 });
const format = value => value !== 0 && Math.abs(value) < .001 ? value.toExponential(2) : number.format(value);
const worker = new Worker(new URL('./mesh-worker.js', import.meta.url), { type: 'module' });

let preview;
try {
  preview = createView(ui.scene, cancelViewRotation);
} catch {
  ui.camera.hidden = true;
}

let model;
let loadTicket = 0;
let loading = false;
let pendingName;
let sampleBuffer;
let effects = [];
let nextEffectId = 0;
let activeView = 'warped';
let revision = 0;
let appliedRevision = 0;
let applying;
let applyFrame = 0;
let exportTicket = 0;
let checking;
let statusTimer = 0;
let urlTimer = 0;
let failed = false;
// Shared links must keep their encoded settings instead of being randomized.
const hasSharedSettings = ['f', 'p'].some(key => new URL(window.location.href).searchParams.has(key));
let autoRandomPending = !hasSharedSettings;
let autoRandomTimer;
let initialSpinTimer;
let initialSpinRevision = 0;
let viewInteracted = false;
function cancelViewRotation() {
  viewInteracted = true;
  clearTimeout(initialSpinTimer);
  initialSpinRevision = 0;
  preview?.stopAutoRotate();
}
function cancelAutoRandom() {
  if (!autoRandomPending) return;
  autoRandomPending = false;
  clearTimeout(autoRandomTimer);
  ui.randomize.classList.remove('auto-press');
  if (model && appliedRevision === revision) preview?.switchView(activeView);
}
for (const event of ['pointerdown', 'keydown']) {
  document.addEventListener(event, cancelAutoRandom, { once: true });
}
function scheduleInitialRandom() {
  if (!autoRandomPending) return;
  autoRandomTimer = setTimeout(() => {
    if (!autoRandomPending || ui.randomize.disabled) return;
    ui.randomize.classList.add('auto-press');
    autoRandomTimer = setTimeout(() => {
      ui.randomize.classList.remove('auto-press');
      if (!autoRandomPending || ui.randomize.disabled) return;
      autoRandomPending = false;
      replaceSettings({ bottom: ui.bottom.value, effects: randomEffects() });
      initialSpinRevision = revision;
    }, 650);
  }, 500);
}

function showStatus(message = '', toast = false, duration = 0) {
  clearTimeout(statusTimer);
  const fallback = !preview && model ? 'WebGL 2 is required for the 3D preview.' : '';
  ui.status.textContent = message || fallback;
  ui.status.hidden = !(message || fallback);
  ui.status.classList.toggle('toast', toast || Boolean(fallback));
  if (duration) statusTimer = setTimeout(() => showStatus(), duration);
}

function refresh() {
  const ready = Boolean(model) && !loading && !failed;
  ui.fields.disabled = !ready;
  ui.bottom.disabled = !ready;
  ui.camera.disabled = !ready;
  ui.reset.disabled = !ready;
  ui.randomize.disabled = !ready || !model.bounds.size[2];
  ui.addEffect.disabled = ui.randomize.disabled;
  ui.share.disabled = !ready;
  ui.effectOrder.hidden = effects.length < 2;
  for (const button of ui.views) {
    button.disabled = !ready;
    button.setAttribute('aria-pressed', String(button.dataset.view === activeView));
  }
  ui.open.disabled = failed;
  ui.sample.disabled = failed;
  ui.export.disabled = !ready || Boolean(checking) || (activeView === 'warped' && appliedRevision !== revision);
  ui.export.textContent = checking ? 'Checking mesh…' :
    activeView === 'original' ? 'Export original STL' : 'Export STL';
  if (!model) return;
  const dimensions = activeView === 'original' ? model.bounds : model.warpedBounds ?? model.bounds;
  const triangles = activeView === 'original' ? model.originalTriangles : model.warpedTriangles;
  ui.info.textContent = `${dimensions.size.map(format).join(' × ')} mm · ${format(triangles)} triangles`;
}

function clearExport() {
  exportTicket++;
  ui.report.hidden = true;
  ui.report.replaceChildren();
}

function selectView(view) {
  if (activeView !== view) clearExport();
  activeView = view;
  preview?.switchView(view);
  refresh();
}

function amplitudeInMillimeters(amplitude) {
  return Math.max(...model.bounds.size) * amplitude / 100;
}

function syncSettingsUrl(push = false) {
  clearTimeout(urlTimer);
  const url = new URL(window.location.href);
  writeSettingsParams(url.searchParams, { effects, bottom: ui.bottom.value });
  if (url.href !== window.location.href) {
    const method = push ? 'pushState' : 'replaceState';
    window.history[method](window.history.state, '', url.href);
  }
  return url;
}

async function shareSettings() {
  const current = syncSettingsUrl();
  const link = new URL(current.pathname, current.origin);
  writeSettingsParams(link.searchParams, { effects, bottom: ui.bottom.value });
  try {
    await window.navigator.clipboard.writeText(link.href);
    showStatus('Settings link copied', true, 3000);
  } catch {
    ui.shareUrl.value = link.href;
    if (!ui.shareDialog.open) ui.shareDialog.showModal();
    ui.shareUrl.select();
  }
}

function applyLatest() {
  if (!model || loading || failed || applying || applyFrame || appliedRevision === revision) return;
  applyFrame = requestAnimationFrame(() => {
    applyFrame = 0;
    if (loading || failed || applying || appliedRevision === revision) return;
    applying = revision;
    worker.postMessage({
      type: 'warp', model: model.id, revision, geometryKey: model.geometryKey,
      settings: {
        bottom: ui.bottom.value,
        flat: ui.bottom.value === 'flat',
        effects: effects.map(({ id, open, ...effect }) => effect.kind === 'wave'
          ? { ...effect, amplitude: amplitudeInMillimeters(effect.amplitude) } : effect)
      }
    });
  });
}

function settingsChanged(updateUrl = true) {
  revision++;
  activeView = 'warped';
  clearExport();
  refresh();
  applyLatest();
  if (updateUrl) {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(syncSettingsUrl, 400);
  }
}

function defaultSettings() {
  return { bottom: 'flat', effects: [defaultEffect('wave')] };
}

function setSettings(settings) {
  ui.bottom.value = settings.bottom ?? (settings.flat ? 'flat' : 'none');
  effects = settings.effects.map((effect, index) => ({ ...effect, id: ++nextEffectId, open: index === 0 }));
  renderEffects();
  settingsChanged(false);
}

function restoreSettings() {
  clearTimeout(urlTimer);
  if (!model) return;
  const params = new URL(window.location.href).searchParams;
  let settings = defaultSettings();
  if (params.has('f') || params.has('p')) {
    try {
      settings = readSettingsParams(params);
    } catch (error) {
      showStatus(error.message, true, 5500);
    }
  }
  setSettings(settings);
}

function replaceSettings(settings) {
  syncSettingsUrl();
  setSettings(settings);
  syncSettingsUrl(true);
}

function effectSummary(effect) {
  if (!effect.enabled) return 'Disabled';
  if (effect.kind === 'wave') return `${format(amplitudeInMillimeters(effect.amplitude))} mm · ${format(effect.direction)}°`;
  return `${format(effect.angle)}°`;
}

function renderEffects(focusId) {
  const section = document.createDocumentFragment();
  const units = { amplitude: ' mm', cycles: ' cycles', direction: '°', phase: '°', angle: '°' };
  let focus;
  for (const [index, effect] of effects.entries()) {
    const row = ui.effectTemplate.content.firstElementChild.cloneNode(true);
    row.dataset.kind = effect.kind;
    row.id = `effect-${effect.id}`;
    row.open = effect.open;
    row.addEventListener('toggle', () => {
      if (row.isConnected) effect.open = row.open;
    });
    const title = `${index + 1}. ${effectNames[effect.kind]}`;
    row.querySelector('[data-title]').textContent = title;
    const summary = row.querySelector('[data-summary]');
    const enabled = row.querySelector('[data-enabled]');
    enabled.checked = effect.enabled;
    enabled.setAttribute('aria-label', `Enable ${title}`);
    function updateSummary() {
      summary.textContent = effectSummary(effect);
      row.classList.toggle('inactive', !effect.enabled);
    }
    enabled.addEventListener('input', () => {
      effect.enabled = enabled.checked;
      updateSummary();
      settingsChanged();
    });
    row.querySelector('[data-controls]').append(find(`${effect.kind}-template`).content.cloneNode(true));
    const axisButtons = [...row.querySelectorAll('[data-axis]')];
    function updateAxisControls() {
      const axis = effect.axis ?? 'z';
      for (const button of axisButtons) button.setAttribute('aria-pressed', String(button.dataset.axis === axis));
      const presets = row.querySelectorAll('[data-direction] span');
      if (presets.length) { presets[0].textContent = axis === 'x' ? '+Y' : '+X'; presets[1].textContent = axis === 'x' ? '+Z' : '+Y'; }
    }
    updateAxisControls();
    for (const button of axisButtons) button.addEventListener('click', () => {
      if ((effect.axis ?? 'z') === button.dataset.axis) return;
      effect.axis = button.dataset.axis;
      updateAxisControls();
      settingsChanged();
    });
    for (const input of row.querySelectorAll('[data-param]')) {
      const key = input.dataset.param;
      input.id = `effect-${effect.id}-${key}`;
      row.querySelector(`[data-label="${key}"]`).htmlFor = input.id;
      const output = row.querySelector(`[data-value="${key}"]`);
      output.setAttribute('for', input.id);
      const [min, max, step] = ranges[key];
      input.min = min;
      input.max = max;
      input.step = step;
      const presets = key === 'direction' ? [...row.querySelectorAll('[data-direction]')] : [];
      input.value = effect[key];
      function showValue() {
        const value = key === 'amplitude' ? amplitudeInMillimeters(effect[key]) : effect[key];
        output.value = `${format(value)}${units[key]}`;
        input.setAttribute('aria-valuetext', output.value);
        for (const button of presets) {
          button.setAttribute('aria-pressed', String(value === Number(button.dataset.direction)));
        }
        updateSummary();
      }
      showValue();
      function changeValue() {
        const value = input.valueAsNumber;
        if (effect[key] === value) return;
        effect[key] = value;
        showValue();
        settingsChanged();
      }
      input.addEventListener('input', changeValue);
      for (const button of presets) {
        button.addEventListener('click', () => {
          input.value = button.dataset.direction;
          changeValue();
        });
      }
    }
    for (const button of row.querySelectorAll('[data-move]')) {
      const next = index + Number(button.dataset.move);
      button.disabled = next < 0 || next >= effects.length;
      button.setAttribute('aria-label', `Move ${title} ${button.textContent.toLowerCase()}`);
      button.addEventListener('click', () => {
        [effects[index], effects[next]] = [effects[next], effects[index]];
        renderEffects(effect.id);
        settingsChanged();
      });
    }
    const remove = row.querySelector('[data-remove]');
    remove.setAttribute('aria-label', `Remove ${title}`);
    remove.addEventListener('click', () => {
      effects.splice(index, 1);
      const neighbour = effects[Math.min(index, effects.length - 1)];
      renderEffects(neighbour?.id);
      settingsChanged();
      if (!neighbour) ui.addEffect.focus();
    });
    if (effect.id === focusId) focus = row.querySelector('summary');
    section.append(row);
  }
  ui.effectList.replaceChildren(section);
  focus?.focus();
}

function addEffect() {
  if (ui.addEffect.disabled) return;
  for (const effect of effects) effect.open = false;
  const effect = { ...defaultEffect(ui.effectKind.value), id: ++nextEffectId, open: true };
  effects.push(effect);
  renderEffects(effect.id);
  settingsChanged();
}

async function loadModel(name, read) {
  if (failed) return;
  const ticket = ++loadTicket;
  loading = true;
  clearExport();
  showStatus(`Loading ${name}…`, Boolean(model));
  refresh();
  try {
    const buffer = await read();
    if (ticket !== loadTicket) return;
    worker.postMessage({ type: 'load', model: ticket, buffer }, [buffer]);
    pendingName = name;
  } catch (error) {
    if (ticket === loadTicket) loadFailed(error.message);
  }
}

function loadFailed(message) {
  loading = false;
  ui.name.textContent = model?.name ?? 'STL model';
  if (!model) ui.info.textContent = 'Load an STL or load Benchy';
  showStatus(message, Boolean(model));
  refresh();
  applyLatest();
}

function openSample() {
  loadModel('3DBenchy.stl', async () => {
    if (!sampleBuffer) {
      const response = await fetch(new URL('../assets/3DBenchy.stl', import.meta.url));
      if (!response.ok) throw new Error('Could not load Benchy. Please try again.');
      sampleBuffer = await response.arrayBuffer();
    }
    return sampleBuffer.slice(0);
  });
}

function openFile(file) {
  if (!file) return;
  loadModel(file.name, () => {
    if (!/\.stl$/i.test(file.name)) throw new Error('Choose a file with the .stl extension.');
    if (file.size > MAX_BYTES) throw new Error('Choose an STL file of 64 MB or less.');
    return file.arrayBuffer();
  });
}

function saveBinary(buffer, name) {
  const url = URL.createObjectURL(new Blob([buffer], { type: 'model/stl' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  showStatus(`Saved ${name}`, true, 3500);
}

function exportCurrentModel() {
  if (ui.export.disabled || !model) return;
  ui.report.hidden = true;
  const selectedEffects = [...new Set(activeEffects(effects).map(effect => effect.kind))];
  const suffix = activeView === 'original' || !selectedEffects.length ? 'original' : selectedEffects.join('-');
  checking = { id: ++exportTicket, name: `${model.name.replace(/\.stl$/i, '')}-${suffix}.stl` };
  worker.postMessage({ type: 'export', model: model.id, revision, view: activeView, ticket: checking.id });
  refresh();
}

function finishExport(report, buffer, name) {
  const warnings = [];
  if (report.open) warnings.push(`The original mesh has ${format(report.open)} open edges.`);
  if (report.nonManifold) warnings.push(`The original mesh has ${format(report.nonManifold)} non-manifold edges.`);
  if (report.degenerate) {
    const detail = !report.original && report.inputDegenerate ? ` (${format(report.inputDegenerate)} in the original STL)` : '';
    warnings.push(`There are ${format(report.degenerate)} nearly zero-area triangles${detail}.`);
  }
  if (report.intersection === 'found') warnings.push('Possible self-intersections were found.');
  if (report.intersection === 'also-in-source') warnings.push('Possible self-intersections were also found in the original model.');
  if (report.intersection === 'incomplete') warnings.push('The self-intersection check timed out.');
  if (report.limited) warnings.push('The triangle limit was reached; some deformations may appear coarse.');
  saveBinary(buffer, name);
  if (!warnings.length) return;
  const heading = document.createElement('p');
  heading.textContent = 'Mesh check';
  const list = document.createElement('ul');
  for (const warning of warnings) {
    const item = document.createElement('li');
    item.textContent = warning;
    list.append(item);
  }
  ui.report.replaceChildren(heading, list);
  ui.report.setAttribute('role', 'status');
  ui.report.hidden = false;
}

worker.addEventListener('message', ({ data }) => {
  if (data.type === 'loaded' && data.model === loadTicket) {
    const replacingModel = Boolean(model);
    model = {
      id: data.model, name: pendingName, bounds: data.bounds,
      originalTriangles: data.indices.length / 3, warpedTriangles: data.warpedIndices.length / 3,
      geometryKey: 'base', limited: data.limited
    };
    appliedRevision = 0;
    applying = null;
    checking = null;
    loading = false;
    ui.name.textContent = model.name;
    worker.postMessage({ type: 'use', model: model.id });
    preview?.setSource(data.positions, data.indices, data.warpedIndices, data.bounds);
    if (!replacingModel && autoRandomPending) preview?.switchView('original');
    showStatus(data.limited ? 'Some faces reached the subdivision limit.' : '', true, 4000);
    if (replacingModel) {
      renderEffects();
      settingsChanged(false);
    } else {
      restoreSettings();
      if (hasSharedSettings && !viewInteracted) initialSpinRevision = revision;
    }
  }
  if (data.type === 'warped' && data.model === model?.id) {
    applying = null;
    appliedRevision = data.revision;
    if (data.revision === revision) {
      model.warpedBounds = data.bounds;
      model.geometryKey = data.geometryKey;
      if (data.indices) model.warpedTriangles = data.indices.length / 3;
      preview?.setWarp(data.positions, data.basePositions, data.previousPositions, data.indices, data.bounds, autoRandomPending);
      if (data.limited && !model.limited) showStatus('Some faces reached the subdivision limit.', true, 4000);
      model.limited = data.limited;
    }
    refresh();
    if (data.revision === revision && autoRandomPending) scheduleInitialRandom();
    if (data.revision === revision && data.revision === initialSpinRevision) {
      initialSpinRevision = 0;
      clearTimeout(initialSpinTimer);
      initialSpinTimer = setTimeout(() => preview?.startAutoRotate(), 1000);
    }
    applyLatest();
  }
  if (data.type === 'exported' && data.ticket === checking?.id) {
    const { id, name } = checking;
    checking = null;
    if (id === exportTicket && data.model === model?.id && !loading) finishExport(data.report, data.buffer, name);
    refresh();
  }
  if (data.type === 'error') {
    if (data.operation === 'load' && data.model === loadTicket) loadFailed(data.message);
    if (data.operation === 'warp' && data.model === model?.id) {
      applying = null;
      if (data.revision === revision) showStatus(data.message, true);
      else applyLatest();
      refresh();
    }
    if (data.operation === 'export' && data.ticket === checking?.id) {
      checking = null;
      if (data.ticket === exportTicket) showStatus(data.message, true);
      refresh();
    }
  }
});
worker.addEventListener('error', () => {
  failed = true;
  showStatus('Could not start mesh processing. Reload the page.');
  refresh();
});

ui.sample.addEventListener('click', openSample);
ui.open.addEventListener('click', () => ui.file.click());
ui.file.addEventListener('change', () => {
  openFile(ui.file.files[0]);
  ui.file.value = '';
});
ui.camera.addEventListener('click', () => { cancelViewRotation(); preview?.resetCamera(); });
ui.reset.addEventListener('click', () => {
  ui.effectKind.value = 'wave';
  replaceSettings(defaultSettings());
});
ui.randomize.addEventListener('click', () => replaceSettings({ bottom: ui.bottom.value, effects: randomEffects() }));
ui.share.addEventListener('click', shareSettings);
ui.export.addEventListener('click', exportCurrentModel);
ui.addEffect.addEventListener('click', addEffect);
for (const button of ui.views) button.addEventListener('click', () => selectView(button.dataset.view));
ui.bottom.addEventListener('change', () => settingsChanged());
window.addEventListener('popstate', restoreSettings);

let dragDepth = 0;
function isFileDrag(event) {
  return event.dataTransfer?.types.includes('Files');
}
window.addEventListener('dragenter', event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  dragDepth++;
  ui.drop.hidden = false;
});
window.addEventListener('dragover', event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});
window.addEventListener('dragleave', event => {
  if (!dragDepth) return;
  if (--dragDepth === 0) ui.drop.hidden = true;
});
window.addEventListener('drop', event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  dragDepth = 0;
  ui.drop.hidden = true;
  openFile(event.dataTransfer.files[0]);
});

openSample();
