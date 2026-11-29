const canvas = document.getElementById('logo-canvas');
const context = canvas.getContext('2d');
const source = document.createElement('canvas');
const waved = document.createElement('canvas');
const width = 300;
const height = 76;
const scale = Math.min(window.devicePixelRatio || 1, 2);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

for (const surface of [canvas, source, waved]) {
  surface.width = width * scale;
  surface.height = height * scale;
}
const text = source.getContext('2d');
text.scale(scale, scale);
text.fillStyle = '#c6a0ff';
text.font = '900 64px Arial, sans-serif';
text.textAlign = 'center';
text.textBaseline = 'middle';
text.fillText('benchy', width / 2, 35);

let lastWave;
let lastTwist;
function draw(wave, twist) {
  if (wave === lastWave && twist === lastTwist) return;
  lastWave = wave;
  lastTwist = twist;
  const waveContext = waved.getContext('2d');
  waveContext.clearRect(0, 0, waved.width, waved.height);
  context.clearRect(0, 0, canvas.width, canvas.height);
  const strip = Math.max(1, Math.round(scale));
  // Displace thin strips of the whole word, so the letters bend with the wave.
  for (let x = 0; x < source.width; x += strip) {
    const offset = (Math.sin(x / scale / width * Math.PI * 8 + .45) + .45 * Math.sin(x / scale / width * Math.PI * 14 - .8)) * wave * scale;
    waveContext.drawImage(source, x, 0, strip, source.height, x, offset, strip, source.height);
  }
  // Shear each horizontal strip to give the word a twist as well as a wave.
  for (let y = 0; y < waved.height; y += strip) {
    const offset = (Math.sin((y / scale / height - .5) * Math.PI * 5) + .35 * Math.sin(y / scale / height * Math.PI * 9)) * twist * scale;
    context.drawImage(waved, 0, y, waved.width, strip, offset, y, waved.width, strip);
  }
}

const poses = [
  { wave: -10, twist: -11 },
  { wave: 12, twist: 12 },
  { wave: -10, twist: -11 }
];
function ease(t) { return t * t * (3 - 2 * t); }
function animate(time) {
  if (reducedMotion.matches) { draw(0, 0); return; }
  // Each pose holds before a short deformation into the next one.
  const phase = (time % 5200) / 2600;
  const segment = Math.floor(phase);
  const progress = Math.max(0, Math.min(1, (phase - segment - .72) / .28));
  const t = ease(progress);
  const from = poses[segment];
  const to = poses[segment + 1];
  draw(from.wave + (to.wave - from.wave) * t, from.twist + (to.twist - from.twist) * t);
  requestAnimationFrame(animate);
}
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) draw(0, 0);
  else requestAnimationFrame(animate);
});
requestAnimationFrame(animate);
