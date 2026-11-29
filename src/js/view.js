import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const CANONICAL_SIZE = 60;

export function createView(host, onViewInteraction = () => {}) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.36;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '3D model. Use arrow keys to rotate and plus or minus to zoom.');
  host.append(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.3, 2500);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.autoRotateSpeed = 2.4;
  controls.addEventListener('start', onViewInteraction);
  controls.zoomToCursor = true;
  controls.minDistance = 12;
  controls.maxDistance = 850;
  controls.maxPolarAngle = Math.PI * .52;
  controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;

  const ambient = new THREE.HemisphereLight(0xfaf7f4, 0x89929e, 2.15);
  const key = new THREE.DirectionalLight(0xffead7, 2.75);
  key.position.set(-36, -60, 105);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { near: 10, far: 240, left: -80, right: 80, top: 80, bottom: -80 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = .15;
  key.shadow.bias = -.0003;
  const rim = new THREE.DirectionalLight(0xffebdc, 1.45);
  rim.position.set(44, 67, 25);
  scene.add(ambient, key, key.target, rim);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.ShadowMaterial({ opacity: .32 }));
  ground.position.z = -.045;
  ground.receiveShadow = true;
  scene.add(ground);
  scene.add(makeGrid());

  const material = new THREE.MeshStandardMaterial({
    color: 0x9d6cfa, roughness: .47, metalness: .03, flatShading: true, side: THREE.DoubleSide
  });
  const model = new THREE.Mesh(new THREE.BufferGeometry(), material);
  model.visible = false;
  model.castShadow = true;
  model.receiveShadow = true;
  scene.add(model);

  let bounds;
  let warpedBounds;
  let original;
  let warp;
  let warpIndex;
  let transitionGeometry;
  let activeView = 'warped';
  let frame = 0;
  let morphFrame = 0;
  let rotationFrame = 0;
  let rotationTime = 0;
  let rotationRequested = false;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  function render(shadow = false) {
    if (shadow) renderer.shadowMap.needsUpdate = true;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      renderer.render(scene, camera);
    });
  }
  controls.addEventListener('change', () => render());
  function pauseAutoRotate() {
    controls.autoRotate = false;
    cancelAnimationFrame(rotationFrame);
    rotationFrame = 0;
    rotationTime = 0;
  }
  function stopAutoRotate() {
    rotationRequested = false;
    pauseAutoRotate();
  }
  function startAutoRotate() {
    if (reducedMotion.matches || !model.visible) return;
    rotationRequested = true;
    if (rotationFrame || document.hidden) return;
    controls.autoRotate = true;
    function rotate(time) {
      const delta = rotationTime ? Math.min((time - rotationTime) / 1000, .1) : 0;
      rotationTime = time;
      if (delta) controls.update(delta);
      rotationFrame = requestAnimationFrame(rotate);
    }
    rotationFrame = requestAnimationFrame(rotate);
  }
  reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) stopAutoRotate(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseAutoRotate();
    else if (rotationRequested) startAutoRotate();
  });

  function panelOverlap() {
    const panel = document.querySelector('.panel');
    if (!panel) return 0;
    const viewRect = host.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const verticalOverlap = Math.min(viewRect.bottom, panelRect.bottom) - Math.max(viewRect.top, panelRect.top);
    if (verticalOverlap <= 0 || panelRect.left >= viewRect.right || panelRect.right <= viewRect.left) return 0;
    return Math.max(0, Math.min(viewRect.width, viewRect.right - panelRect.left));
  }

  function resetCamera() {
    const max = bounds ? Math.max(...bounds.size) : 60;
    const scale = CANONICAL_SIZE / max;
    const height = bounds ? scale * bounds.size[2] : 38;
    const aspect = Math.min((host.clientWidth - panelOverlap()) / Math.max(host.clientHeight, 1), 1);
    controls.target.set(0, 0, height * .45);
    let distance = 151 / Math.max(.55, aspect);
    if (bounds && warpedBounds) {
      const min = bounds.min.map((value, axis) => Math.min(value, warpedBounds.min[axis]));
      const max = bounds.max.map((value, axis) => Math.max(value, warpedBounds.max[axis]));
      const radius = .5 * scale * Math.hypot(...max.map((value, axis) => value - min[axis]));
      const fitAngle = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect);
      distance = Math.max(distance, 1.06 * radius / Math.sin(fitAngle));
      controls.target.x = scale * ((min[0] + max[0] - bounds.min[0] - bounds.max[0]) / 2);
      controls.target.y = scale * ((min[1] + max[1] - bounds.min[1] - bounds.max[1]) / 2);
    }
    camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(0, 1, 0), distance);
    controls.maxDistance = Math.max(850, distance * 2);
    controls.update();
    render();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    const previousAspect = camera.aspect;
    camera.aspect = width / height;
    const overlap = panelOverlap();
    if (overlap) camera.setViewOffset(width, height, overlap / 2, 0, width, height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    if (Math.min(1, previousAspect) !== Math.min(1, camera.aspect) && !model.visible) resetCamera();
    render();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  const panel = document.querySelector('.panel');
  if (panel) resizeObserver.observe(panel);
  canvas.addEventListener('keydown', event => {
    const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
    const up = new THREE.Vector3(0, 0, 1);
    const sideways = new THREE.Vector3().crossVectors(up, offset).normalize();
    switch (event.key) {
      case 'ArrowLeft': offset.applyAxisAngle(up, -.13); break;
      case 'ArrowRight': offset.applyAxisAngle(up, .13); break;
      case 'ArrowUp': offset.applyAxisAngle(sideways, .13); break;
      case 'ArrowDown': offset.applyAxisAngle(sideways, -.13); break;
      case '+': case '=': offset.setLength(Math.max(controls.minDistance, offset.length() * .86)); break;
      case '-': offset.setLength(Math.min(controls.maxDistance, offset.length() * 1.16)); break;
      default: return;
    }
    event.preventDefault();
    onViewInteraction();
    camera.position.copy(controls.target).add(offset);
    controls.update();
    render();
  });

  function animateMorph(target, from = model.morphTargetInfluences?.[0] ?? 0, onComplete = () => {}) {
    cancelAnimationFrame(morphFrame);
    if (!model.morphTargetInfluences) return;
    if (reducedMotion.matches) { model.morphTargetInfluences[0] = target; onComplete(); render(true); return; }
    const start = performance.now();
    function step(now) {
      const t = Math.min(1, (now - start) / 800);
      const eased = t * t * (3 - 2 * t);
      model.morphTargetInfluences[0] = from + (target - from) * eased;
      render(true);
      if (t < 1) morphFrame = requestAnimationFrame(step);
      else { morphFrame = 0; onComplete(); }
    }
    morphFrame = requestAnimationFrame(step);
  }

  function display() {
    const geometry = activeView === 'original' ? original : warp ?? original;
    if (!geometry || model.geometry === geometry) return;
    model.geometry = geometry;
    model.visible = true;
    render(true);
  }

  function updatePositions(positions, attribute) {
    const normalized = attribute.array;
    const scale = CANONICAL_SIZE / Math.max(...bounds.size);
    const centerX = bounds.min[0] + bounds.size[0] / 2;
    const centerY = bounds.min[1] + bounds.size[1] / 2;
    for (let i = 0; i < positions.length; i += 3) {
      normalized[i] = (positions[i] - centerX) * scale;
      normalized[i + 1] = (positions[i + 1] - centerY) * scale;
      normalized[i + 2] = (positions[i + 2] - bounds.min[2]) * scale;
    }
    attribute.needsUpdate = true;
  }

  function geometryFrom(positions, index) {
    const geometry = new THREE.BufferGeometry();
    const attribute = new THREE.BufferAttribute(new Float32Array(positions.length), 3);
    updatePositions(positions, attribute);
    geometry.setAttribute('position', attribute);
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    return geometry;
  }

  return {
    setSource(positions, indices, warpedIndices, sourceBounds) {
      cancelAnimationFrame(morphFrame);
      if (transitionGeometry && transitionGeometry !== model.geometry) transitionGeometry.dispose();
      transitionGeometry = null;
      bounds = sourceBounds;
      warpedBounds = null;
      model.geometry.dispose();
      if (original && model.geometry !== original) original.dispose();
      if (warp && model.geometry !== warp) warp.dispose();
      original = geometryFrom(positions, new THREE.BufferAttribute(indices, 1));
      warp = null;
      warpIndex = new THREE.BufferAttribute(warpedIndices, 1);
      resetCamera();
      display();
    },
    setWarp(positions, basePositions, previousPositions, indices, newBounds, keepOriginal = false) {
      warpedBounds = newBounds;
      cancelAnimationFrame(morphFrame);
      const shown = model.geometry;
      const oldTransition = transitionGeometry;
      const oldWarp = warp;
      let startAttribute;
      // When topology is unchanged, capture the exact shape on screen, even
      // if a previous transition is still in progress.
      if (!indices && shown !== original && shown?.getAttribute('position')?.count === positions.length / 3) {
        const base = shown.getAttribute('position').array;
        const target = shown.morphAttributes.position?.[0]?.array;
        const amount = model.morphTargetInfluences?.[0] ?? 0;
        const current = new Float32Array(base.length);
        for (let i = 0; i < current.length; i++) current[i] = base[i] + ((target?.[i] ?? base[i]) - base[i]) * amount;
        startAttribute = new THREE.BufferAttribute(current, 3);
      }
      if (indices) warpIndex = new THREE.BufferAttribute(indices, 1);
      warp = geometryFrom(basePositions, warpIndex);
      const target = new THREE.BufferAttribute(new Float32Array(positions.length), 3);
      updatePositions(positions, target);
      warp.morphAttributes.position = [target];
      model.frustumCulled = false;
      if (keepOriginal) {
        if (oldTransition && oldTransition !== shown) oldTransition.dispose();
        if (oldWarp && oldWarp !== shown && oldWarp !== oldTransition) oldWarp.dispose();
        return;
      }
      if (!startAttribute) {
        startAttribute = new THREE.BufferAttribute(new Float32Array(positions.length), 3);
        updatePositions(activeView === 'original' ? basePositions : previousPositions, startAttribute);
      }
      transitionGeometry = new THREE.BufferGeometry();
      transitionGeometry.setAttribute('position', startAttribute);
      transitionGeometry.setIndex(warpIndex);
      transitionGeometry.morphAttributes.position = [target];
      model.geometry = transitionGeometry;
      model.updateMorphTargets();
      model.visible = true;
      activeView = 'warped';
      if (oldTransition && oldTransition !== transitionGeometry) oldTransition.dispose();
      if (oldWarp && oldWarp !== oldTransition) oldWarp.dispose();
      animateMorph(1, 0, () => {
        const finished = transitionGeometry;
        model.geometry = warp;
        model.updateMorphTargets();
        model.morphTargetInfluences[0] = 1;
        transitionGeometry = null;
        finished?.dispose();
        render(true);
      });
    },
    switchView(view) {
      if (transitionGeometry) {
        cancelAnimationFrame(morphFrame);
        transitionGeometry.dispose();
        transitionGeometry = null;
      }
      if (warp) {
        const wasWarp = model.geometry === warp;
        model.geometry = warp;
        if (!wasWarp) model.updateMorphTargets();
        activeView = view;
        animateMorph(view === 'warped' ? 1 : 0, wasWarp ? model.morphTargetInfluences[0] : 0);
      } else {
        activeView = view;
        display();
      }
    },
    resetCamera, startAutoRotate, stopAutoRotate
  };
}

function makeGrid() {
  const positions = [];
  for (let step = -28; step <= 28; step++) {
    const value = step * 5;
    positions.push(value, -140, 0, value, 140, 0, -140, value, 0, 140, value, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.ShaderMaterial({
    uniforms: { lineColor: { value: new THREE.Color('#7f959f') } },
    vertexShader: `
      varying vec2 gridPosition;
      void main() {
        gridPosition = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 lineColor;
      varying vec2 gridPosition;
      void main() {
        float fade = 1.0 - smoothstep(26.0, 122.0, length(gridPosition));
        gl_FragColor = vec4(lineColor, fade * 0.65);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false
  });
  return new THREE.LineSegments(geometry, material);
}
