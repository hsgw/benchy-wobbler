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

export function encodeSettings({ pin, effects }) {
  const rows = effects.map(effect => [
    effect.kind === 'wave' ? 'w' : 't',
    effect.enabled ? 1 : 0,
    ...parameters[effect.kind].map(key => effect[key])
  ].join(','));
  return ['1', pin ? '1' : '0', ...rows].join('~');
}

export function decodeSettings(value) {
  const [version, pin, ...rows] = value.split('~');
  if (version !== '1' || (pin !== '0' && pin !== '1')) throw new Error('共有リンクの形式が正しくありません。');
  const effects = rows.map(row => {
    const [code, enabled, ...values] = row.split(',');
    const kind = code === 'w' ? 'wave' : code === 't' ? 'twist' : null;
    const keys = parameters[kind];
    if (!keys || keys.length !== values.length || (enabled !== '0' && enabled !== '1')) {
      throw new Error('共有リンクのエフェクトが正しくありません。');
    }
    const effect = { kind, enabled: enabled === '1' };
    for (const [index, key] of keys.entries()) {
      const [min, max, step] = ranges[key];
      const input = values[index];
      const number = Number(input);
      if (!input.trim() || !Number.isFinite(number) || number < min || number > max) {
        throw new Error('共有リンクに範囲外の設定値があります。');
      }
      const decimals = (String(step).split('.')[1] ?? '').length;
      effect[key] = Number((Math.round(number / step) * step).toFixed(decimals));
    }
    return effect;
  });
  return { pin: pin === '1', effects };
}

export function randomEffects(random = Math.random) {
  const roll = (min, max) => min + Math.floor(random() * (max - min + 1));
  const count = roll(1, 3);
  return Array.from({ length: count }, (_, index) => {
    if (index > 0 && random() < .55) {
      return { kind: 'twist', enabled: true, angle: roll(25, 100) * (random() < .5 ? -1 : 1) };
    }
    return {
      kind: 'wave', enabled: true, amplitude: roll(24, 68) / 4,
      cycles: roll(3, 10) / 4, direction: roll(-180, 180), phase: roll(0, 359)
    };
  });
}
