export const ranges = {
  amplitude: [0, 30, .25],
  cycles: [.5, 5, .05],
  direction: [-180, 180, .25],
  phase: [0, 360, .25],
  angle: [-180, 180, 1]
};

const parameters = {
  wave: ['amplitude', 'cycles', 'direction', 'phase'],
  twist: ['angle']
};

export function defaultEffect(kind) {
  return kind === 'wave'
    ? { kind, enabled: true, amplitude: 15, cycles: 1.25, direction: 0, phase: 0 }
    : { kind, enabled: true, angle: 65 };
}

function decodeRows(value) {
  const [version, pin, ...rows] = value.split('~');
  if (version !== '1' || (pin !== '0' && pin !== '1')) throw new Error('The share link format is invalid.');
  const effects = rows.map(row => {
    const [code, enabled, ...values] = row.split(',');
    const kind = code === 'w' ? 'wave' : code === 't' ? 'twist' : null;
    const keys = parameters[kind];
    if (!keys || keys.length !== values.length || (enabled !== '0' && enabled !== '1')) {
      throw new Error('The effects in the share link are invalid.');
    }
    const effect = { kind, enabled: enabled === '1', axis: 'z' };
    for (const [index, key] of keys.entries()) {
      const [min, max, step] = ranges[key];
      const input = values[index];
      const number = Number(input);
      if (!input.trim() || !Number.isFinite(number) || number < min || number > max) {
        throw new Error('The share link contains out-of-range settings.');
      }
      const decimals = (String(step).split('.')[1] ?? '').length;
      effect[key] = Number((Math.round(number / step) * step).toFixed(decimals));
    }
    return effect;
  });
  return { pin: pin === '1', effects };
}

// Short keys preserve effect order; disabled effects are intentionally omitted.
export function writeSettingsParams(params, { bottom = 'none', effects }) {
  for (const key of [...params.keys()]) {
    if (['p', 'f', 'w', 't', 'fx', 'pin'].includes(key) || /^effect\d+(?:\.|$)/.test(key)) params.delete(key);
  }
  params.set('f', bottom === 'flat' ? '1' : bottom === 'cut' ? '2' : '0');
  for (const effect of effects) {
    if (!effect.enabled) continue;
    const key = effect.kind === 'wave' ? 'w' : 't';
    const values = parameters[effect.kind].map(name => effect[name]);
    if (effect.axis === 'x') values.push('x');
    params.append(key, values.join('_'));
  }
}

export function readSettingsParams(params) {
  if (!params.has('f') && !params.has('p')) return null;
  const flat = params.get('f');
  if (flat !== null && flat !== '1' && flat !== '0' && flat !== '2') throw new Error('The share link format is invalid.');
  const rows = [];
  const axes = [];
  for (const [key, value] of params) {
    if (key !== 'w' && key !== 't') continue;
    if (rows.length >= 100) throw new Error('The share link has too many effects.');
    const values = value.split('_');
    axes.push(values.at(-1) === 'x' ? (values.pop(), 'x') : 'z');
    rows.push([key, '1', ...values].join(','));
  }
  const decoded = decodeRows(['1', '0', ...rows].join('~'));
  delete decoded.pin;
  decoded.bottom = flat === '1' ? 'flat' : flat === '2' ? 'cut' : 'none';
  decoded.effects.forEach((effect, index) => { effect.axis = axes[index]; });
  return decoded;
}

export function randomEffects(random = Math.random) {
  const roll = (min, max) => min + Math.floor(random() * (max - min + 1));
  const count = roll(1, 3);
  return Array.from({ length: count }, (_, index) => {
    const axis = random() < .12 ? 'x' : 'z';
    if (index > 0 && random() < .55) {
      return { kind: 'twist', enabled: true, axis, angle: roll(25, 100) * (random() < .5 ? -1 : 1) };
    }
    return {
      kind: 'wave', enabled: true, axis, amplitude: roll(24, 68) / 4,
      cycles: roll(3, 10) / 4, direction: roll(-180, 180), phase: roll(0, 359)
    };
  });
}
