// =========================================================================
// Three.js 3D 場景：心靈氣象觀測站
// 效能優化重點：
//   • 依裝置分級畫質 (像素比、陰影解析度、抗鋸齒)，並以 FPS 監測自動降級
//   • 共用幾何體 / 材質、漣漪物件池，避免執行期配置與記憶體洩漏
//   • CanvasTexture 只在資料變動時重繪；波形螢幕限制 30fps
//   • 分頁隱藏時停止渲染迴圈；滑鼠 hover 射線檢測以 rAF 節流、觸控裝置略過
//   • 直向手機自動調整視角 FOV 與鏡頭距離 (RWD for 3D)
// =========================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { appState } from './state.js';
import { LEVELS } from './data.js';

export function isWebGLAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

/**
 * @param {object} opts
 * @param {HTMLElement} opts.container
 * @param {(id:string)=>void} opts.onObjectClick
 * @param {(meta:{name:string}|null)=>void} opts.onHover
 * @param {(dt:number, elapsed:number)=>number} opts.onFrame  回傳正念呼吸脈動值 0~1
 */
export function createWorld({ container, onObjectClick, onHover, onFrame }) {
  // ---------------------------------------------------------------------
  // 0. 裝置畫質分級
  // ---------------------------------------------------------------------
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 600;
  const lowCores = (navigator.hardwareConcurrency || 8) <= 4;
  const lowMem = (navigator.deviceMemory || 8) <= 4;
  const tier = coarse || smallScreen || lowCores || lowMem ? 'low' : 'high';
  const MAX_DPR = tier === 'high' ? 2 : 1.5;
  let currentDPR = Math.min(window.devicePixelRatio || 1, MAX_DPR);

  // ---------------------------------------------------------------------
  // 1. 場景、鏡頭、渲染器、控制器
  // ---------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xdcebe2, 0.016);

  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 160);
  camera.position.set(11.5, 6.8, 13.5);

  const renderer = new THREE.WebGLRenderer({
    antialias: (window.devicePixelRatio || 1) < 2 || tier === 'high',
    powerPreference: 'high-performance',
    stencil: false
  });
  renderer.setPixelRatio(currentDPR);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = tier === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.domElement.setAttribute('tabindex', '0');
  container.appendChild(renderer.domElement);

  const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(0, 2.2, 0);
  controls.minDistance = 4.2;
  controls.maxDistance = 26;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.minPolarAngle = 0.18;
  controls.zoomToCursor = tier === 'high';

  // 天空穹頂
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x6fb1c9) },
      bottomColor: { value: new THREE.Color(0xf6ecd8) },
      offset: { value: 12 },
      exponent: { value: 0.65 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPosition;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPosition = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition + offset).y;
        gl_FragColor = vec4(mix(bottomColor, topColor, max(pow(max(h, 0.0), exponent), 0.0)), 1.0);
      }`
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(85, 32, 16), skyMat));

  // 燈光
  scene.add(new THREE.AmbientLight(0xfff6e8, 0.55));
  const hemiLight = new THREE.HemisphereLight(0xcfe8f7, 0x8da47e, 0.65);
  hemiLight.position.set(0, 25, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.45);
  sunLight.position.set(14, 22, 12);
  sunLight.castShadow = true;
  const shadowSize = tier === 'high' ? 2048 : 1024;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sunLight.shadow.camera, { near: 2, far: 55, left: -18, right: 18, top: 18, bottom: -18 });
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);

  const warmIndoorLight = new THREE.PointLight(0xffcf8b, 1.3, 18);
  warmIndoorLight.position.set(0, 5.6, 0);
  scene.add(warmIndoorLight);

  const loungeLight = new THREE.PointLight(0xffb974, 0.9, 10);
  loungeLight.position.set(4.5, 2.8, 2.2);
  scene.add(loungeLight);

  // ---------------------------------------------------------------------
  // 2. 共用材質與幾何體
  // ---------------------------------------------------------------------
  const M = {
    wood: new THREE.MeshStandardMaterial({ color: 0xa67449, roughness: 0.68, metalness: 0.05 }),
    darkWood: new THREE.MeshStandardMaterial({ color: 0x6b472b, roughness: 0.72, metalness: 0.06 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xc9c6bc, roughness: 0.85, metalness: 0.02 }),
    grass: new THREE.MeshStandardMaterial({ color: 0x7da671, roughness: 0.92 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.28, metalness: 0.82 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xe6f7f5, transparent: true, opacity: 0.28, roughness: 0.08, metalness: 0.05,
      transmission: tier === 'high' ? 0.35 : 0, depthWrite: false
    }),
    leafDark: new THREE.MeshStandardMaterial({ color: 0x5c8d58, roughness: 0.85 }),
    leafLight: new THREE.MeshStandardMaterial({ color: 0x73a665, roughness: 0.85 }),
    lantern: new THREE.MeshStandardMaterial({ color: 0xffe4a0, emissive: 0xffb347, emissiveIntensity: 1.2 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xf6d2b8, roughness: 0.6 }),
    eye: new THREE.MeshBasicMaterial({ color: 0x1e293b }),
    leg: new THREE.MeshStandardMaterial({ color: 0x3b4d5e, roughness: 0.8 })
  };
  const G = {
    step: new THREE.BoxGeometry(2.2, 0.12, 0.9),
    pillar: new THREE.CylinderGeometry(0.18, 0.22, 5.4, 16),
    rib: new THREE.BoxGeometry(0.16, 0.22, 7.6),
    trunk: new THREE.CylinderGeometry(0.22, 0.34, 2.4, 10),
    crown1: new THREE.DodecahedronGeometry(1.45, 1),
    crown2: new THREE.DodecahedronGeometry(1.05, 1),
    spoke: new THREE.BoxGeometry(2.55, 0.08, 0.08),
    paddle: new THREE.BoxGeometry(0.12, 0.42, 0.62),
    thermoRing: new THREE.TorusGeometry(0.56, 0.035, 12, 32),
    sliderTrack: new THREE.BoxGeometry(0.06, 0.04, 0.55),
    sliderKnob: new THREE.BoxGeometry(0.16, 0.14, 0.12),
    led: new THREE.SphereGeometry(0.055, 12, 12),
    steam: new THREE.SphereGeometry(0.045, 8, 8),
    ripple: new THREE.RingGeometry(0.28, 0.36, 36),
    arm: new THREE.CylinderGeometry(0.075, 0.065, 0.56, 12),
    leg: new THREE.CylinderGeometry(0.09, 0.08, 0.82, 12),
    head: new THREE.SphereGeometry(0.23, 20, 20),
    hair: new THREE.SphereGeometry(0.245, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
    eye: new THREE.SphereGeometry(0.026, 8, 8),
    torso: new THREE.CylinderGeometry(0.24, 0.28, 0.72, 16)
  };

  /** 建立適用 3D 螢幕的 CanvasTexture (sRGB、各向異性、不受色調映射影響) */
  function makeCanvasTexture(canvas) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    return tex;
  }
  const screenMaterial = (map, extra = {}) =>
    new THREE.MeshBasicMaterial({ map, toneMapped: false, ...extra });

  // 互動物件
  const interactables = [];
  const registerInteractable = (object, meta) => {
    object.userData.interactMeta = meta;
    interactables.push(object);
  };

  const add = (parent, mesh, { cast = false, receive = false } = {}) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  };

  // ---------------------------------------------------------------------
  // 3. 建築與庭園
  // ---------------------------------------------------------------------
  const ground = add(scene, new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 0.5, 64), M.grass), { receive: true });
  ground.position.y = -0.25;

  const deck = add(scene, new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.6, 0.36, 48), M.wood), { cast: true, receive: true });
  deck.position.y = 0.18;

  const innerFloor = add(scene, new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.38, 32), M.stone), { receive: true });
  innerFloor.position.y = 0.18;

  for (let i = 0; i < 6; i++) {
    const step = add(scene, new THREE.Mesh(G.step, M.stone), { receive: true });
    step.position.set(0, 0.06, 9.2 + i * 1.25);
  }

  const pillarCount = 8;
  for (let i = 0; i < pillarCount; i++) {
    const angle = (i / pillarCount) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(angle) * 7.4;
    const pz = Math.sin(angle) * 7.4;

    add(scene, new THREE.Mesh(G.pillar, M.darkWood), { cast: true, receive: true }).position.set(px, 2.9, pz);

    const rib = add(scene, new THREE.Mesh(G.rib, M.darkWood), { cast: true });
    rib.position.set(px * 0.5, 6.2, pz * 0.5);
    rib.lookAt(0, 7.3, 0);

    if (i !== 1 && i !== 2) {
      const nextAngle = ((i + 1) / pillarCount) * Math.PI * 2 + Math.PI / 8;
      const nx = Math.cos(nextAngle) * 7.4;
      const nz = Math.sin(nextAngle) * 7.4;
      const len = Math.hypot(nx - px, nz - pz);
      const rail = add(scene, new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.12), M.wood), { cast: true });
      rail.position.set((px + nx) / 2, 1.15, (pz + nz) / 2);
      rail.lookAt(nx, 1.15, nz);
      rail.rotateY(Math.PI / 2);
    }
  }

  const roofRing = add(scene, new THREE.Mesh(new THREE.TorusGeometry(7.45, 0.22, 16, 48), M.darkWood), { cast: true });
  roofRing.rotation.x = Math.PI / 2;
  roofRing.position.y = 5.55;

  const glassDome = new THREE.Mesh(new THREE.SphereGeometry(7.4, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.34), M.glass);
  glassDome.position.y = 3.1;
  glassDome.renderOrder = 2;
  scene.add(glassDome);

  // 水池與水車
  const pondGroup = new THREE.Group();
  pondGroup.position.set(10.5, 0.05, -2.5);
  scene.add(pondGroup);

  const pondRim = add(pondGroup, new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.35, 12, 32), M.stone), { receive: true });
  pondRim.rotation.x = Math.PI / 2;
  pondRim.position.y = 0.18;

  const pondWater = new THREE.Mesh(
    new THREE.CircleGeometry(2.75, 32),
    new THREE.MeshStandardMaterial({ color: 0x4ca6a8, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.85 })
  );
  pondWater.rotation.x = -Math.PI / 2;
  pondWater.position.y = 0.16;
  pondGroup.add(pondWater);

  const waterwheelGroup = new THREE.Group();
  waterwheelGroup.position.set(0, 1.45, 0);
  pondGroup.add(waterwheelGroup);

  const wheelRimGeo = new THREE.TorusGeometry(1.3, 0.08, 12, 24);
  const wheelRim1 = new THREE.Mesh(wheelRimGeo, M.darkWood);
  wheelRim1.position.z = 0.25;
  const wheelRim2 = new THREE.Mesh(wheelRimGeo, M.darkWood);
  wheelRim2.position.z = -0.25;
  waterwheelGroup.add(wheelRim1, wheelRim2);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(G.spoke, M.wood);
    spoke.rotation.z = a;
    waterwheelGroup.add(spoke);
    const paddle = add(waterwheelGroup, new THREE.Mesh(G.paddle, M.wood), { cast: true });
    paddle.position.set(Math.cos(a) * 1.32, Math.sin(a) * 1.32, 0);
    paddle.rotation.z = a;
  }
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.2, 16), M.darkWood);
  wheelHub.rotation.x = Math.PI / 2;
  waterwheelGroup.add(wheelHub);

  const postGeo = new THREE.BoxGeometry(0.18, 1.8, 0.18);
  const wheelPost1 = new THREE.Mesh(postGeo, M.darkWood);
  wheelPost1.position.set(0, 0.85, 0.72);
  const wheelPost2 = new THREE.Mesh(postGeo, M.darkWood);
  wheelPost2.position.set(0, 0.85, -0.72);
  pondGroup.add(wheelPost1, wheelPost2);

  registerInteractable(waterwheelGroup, { id: 'waterwheel', name: '禪風木造水車（點擊切換水流聲與加速）' });

  // 樹木 (共用幾何與材質)
  function createTree(x, z, scale = 1) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);
    add(g, new THREE.Mesh(G.trunk, M.darkWood), { cast: true }).position.y = 1.2;
    add(g, new THREE.Mesh(G.crown1, M.leafDark), { cast: true }).position.y = 3.1;
    add(g, new THREE.Mesh(G.crown2, M.leafLight), { cast: true }).position.set(0.6, 3.8, 0.3);
    scene.add(g);
  }
  [[-11.5, -6, 1.15], [-12.5, 4.5, 0.95], [11.5, 6.5, 1.1], [8.5, -10.5, 1.25], [-6.5, -12, 1.0]]
    .forEach(([x, z, s]) => createTree(x, z, s));

  const lanternBaseGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.9, 6);
  const lanternBoxGeo = new THREE.BoxGeometry(0.36, 0.36, 0.36);
  const lanternRoofGeo = new THREE.ConeGeometry(0.55, 0.38, 6);
  function createStoneLantern(x, z) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    add(g, new THREE.Mesh(lanternBaseGeo, M.stone), { cast: true }).position.y = 0.45;
    g.add(new THREE.Mesh(lanternBoxGeo, M.lantern)).position.y = 1.08;
    g.add(new THREE.Mesh(lanternRoofGeo, M.stone)).position.y = 1.45;
    scene.add(g);
  }
  createStoneLantern(-2.4, 9.6);
  createStoneLantern(2.4, 9.6);
  createStoneLantern(8.2, -5.2);

  // ---------------------------------------------------------------------
  // 4. 中央 3D 心情溫度計塔 + 呼吸光環 + 主控台
  // ---------------------------------------------------------------------
  const thermoGroup = new THREE.Group();
  thermoGroup.position.set(0, 0.36, -0.4);
  scene.add(thermoGroup);

  add(thermoGroup, new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.5, 32), M.darkWood), { cast: true }).position.y = 0.25;

  const thermoGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 4.2, 32, 1, true), M.glass);
  thermoGlass.position.y = 2.6;
  thermoGlass.renderOrder = 2;
  thermoGroup.add(thermoGlass);

  for (let i = 0; i <= 4; i++) {
    const ring = new THREE.Mesh(G.thermoRing, M.brass);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.8 + i * 0.9;
    thermoGroup.add(ring);
  }

  const liquidMat = new THREE.MeshStandardMaterial({ color: 0x2ecc71, emissive: 0x27ae60, emissiveIntensity: 0.75, roughness: 0.2 });
  const liquidMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1, 24), liquidMat);
  liquidMesh.position.y = 1.0;
  thermoGroup.add(liquidMesh);

  const orbMat = new THREE.MeshStandardMaterial({ color: 0x52e0a8, emissive: 0x2ecc71, emissiveIntensity: 1.1, roughness: 0.15 });
  const energyOrb = new THREE.Mesh(new THREE.SphereGeometry(0.46, 32, 24), orbMat);
  energyOrb.position.y = 5.15;
  thermoGroup.add(energyOrb);

  const breathHaloMat = new THREE.MeshBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
  const breathHalo = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.85, 48), breathHaloMat);
  breathHalo.rotation.x = -Math.PI / 2;
  breathHalo.position.y = 0.08;
  thermoGroup.add(breathHalo);

  registerInteractable(thermoGroup, { id: 'thermometer', name: '巨型 3D 心情溫度計塔（點擊開啟心情量表）' });

  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(0, 0.36, 1.85);
  scene.add(consoleGroup);
  add(consoleGroup, new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.95, 0.85), M.darkWood), { cast: true }).position.y = 0.48;

  const consoleSliders = [];
  const consoleLeds = [];
  for (let i = 0; i < 5; i++) {
    const sx = -0.9 + i * 0.45;
    consoleGroup.add(new THREE.Mesh(G.sliderTrack, M.stone)).position.set(sx, 0.97, 0.05);
    const knob = new THREE.Mesh(G.sliderKnob, M.brass);
    knob.position.set(sx, 1.04, 0.26);
    consoleGroup.add(knob);
    consoleSliders.push(knob);
    const ledMat = new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 1.2 });
    consoleGroup.add(new THREE.Mesh(G.led, ledMat)).position.set(sx, 0.98, -0.28);
    consoleLeds.push(ledMat);
  }

  // ---------------------------------------------------------------------
  // 5. 動態 3D 儀表板 (CanvasTexture)
  // ---------------------------------------------------------------------
  // (A) 主弧形大螢幕
  const mainCanvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 });
  const mainCtx = mainCanvas.getContext('2d');
  const mainTex = makeCanvasTexture(mainCanvas);
  const mainScreen = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 5.6, 2.5, 32, 1, true, Math.PI * 0.82, Math.PI * 0.36),
    screenMaterial(mainTex, { side: THREE.DoubleSide })
  );
  mainScreen.position.set(0, 3.1, -0.2);
  scene.add(mainScreen);

  function drawMainScreen() {
    const ctx = mainCtx;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#142620';
    ctx.fillRect(0, 0, 1024, 512);
    ctx.strokeStyle = '#48b895';
    ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, 996, 484);

    ctx.fillStyle = '#e8f7f0';
    ctx.font = 'bold 34px "Noto Sans TC", sans-serif';
    ctx.fillText('🌡️ 心靈氣象觀測站・即時情緒監測儀表', 44, 68);

    const lv = LEVELS[appState.level];
    ctx.beginPath();
    ctx.arc(175, 245, 105, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 18;
    ctx.stroke();

    const ratio = Math.min(appState.totalScore / 20, 1);
    if (ratio > 0) {
      ctx.beginPath();
      ctx.arc(175, 245, 105, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.strokeStyle = lv.css;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.lineCap = 'butt';
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 74px "Inter", sans-serif';
    ctx.fillText(String(appState.totalScore), 175, 265);
    ctx.font = '22px "Noto Sans TC", sans-serif';
    ctx.fillStyle = '#a7d7c5';
    ctx.fillText('前 5 題總分', 175, 305);
    ctx.fillStyle = lv.css;
    ctx.font = 'bold 28px "Noto Sans TC", sans-serif';
    ctx.fillText(lv.name, 175, 405);

    ctx.textAlign = 'left';
    const labels = ['1. 睡眠困難', '2. 緊張不安', '3. 苦惱動怒', '4. 憂鬱低落', '5. 自我價值'];
    labels.forEach((lbl, idx) => {
      const y = 135 + idx * 62;
      const val = appState.scores[idx];
      ctx.fillStyle = '#d7efe4';
      ctx.font = '24px "Noto Sans TC", sans-serif';
      ctx.fillText(lbl, 355, y);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(520, y - 22, 390, 26);
      ctx.fillStyle = val <= 1 ? '#34d399' : val === 2 ? '#fbbf24' : '#f87171';
      ctx.fillRect(520, y - 22, (val / 4) * 390, 26);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 24px "Inter", sans-serif';
      ctx.fillText(`${val} 分`, 925, y);
    });

    ctx.fillStyle = 'rgba(72, 184, 149, 0.2)';
    ctx.fillRect(40, 435, 944, 48);
    ctx.fillStyle = '#fef3c7';
    ctx.font = '23px "Noto Sans TC", sans-serif';
    const slogan = appState.scores[5] >= 2
      ? '💛 您並不孤單，請撥打安心專線 1925 或尋求專業陪伴，我們都在。'
      : appState.level === 0
        ? '🌿 內心晴朗穩定！記得每天給自己一個深呼吸與溫柔微笑。'
        : '🌤️ 察覺情緒就是療癒的開始，試試正念呼吸或與信任的人聊聊吧。';
    ctx.fillText(slogan, 60, 467);
    mainTex.needsUpdate = true;
  }

  // (B) 左側類比指針儀表
  const gaugeGroup = new THREE.Group();
  gaugeGroup.position.set(-4.6, 1.9, -2.1);
  gaugeGroup.rotation.y = Math.PI * 0.26;
  scene.add(gaugeGroup);
  add(gaugeGroup, new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.45, 0.16), M.darkWood), { cast: true });

  const gaugeNeedles = [];
  const gaugeDials = [];
  const gaugeTitles = ['睡眠品質儀', '內心平靜儀', '情緒壓力表'];
  const dialGeo = new THREE.CircleGeometry(0.42, 32);
  const bezelGeo = new THREE.TorusGeometry(0.43, 0.04, 12, 32);
  const needleGeo = new THREE.BoxGeometry(0.035, 0.32, 0.02);
  const needleMat = new THREE.MeshStandardMaterial({ color: 0xd9463e });

  function drawDial(ctx, title) {
    ctx.clearRect(0, 0, 256, 256);
    ctx.fillStyle = '#faf8f2';
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2d4a3e';
    ctx.lineWidth = 8;
    ctx.stroke();
    for (let t = 0; t <= 10; t++) {
      const a = Math.PI * 0.8 + (t / 10) * Math.PI * 1.4;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * 84, 128 + Math.sin(a) * 84);
      ctx.lineTo(128 + Math.cos(a) * 105, 128 + Math.sin(a) * 105);
      ctx.strokeStyle = t > 7 ? '#e11d48' : '#334155';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.fillStyle = '#1e3a2f';
    ctx.font = 'bold 26px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, 128, 200);
  }

  gaugeTitles.forEach((title, idx) => {
    const gx = -1.05 + idx * 1.05;
    const c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
    const ctx = c.getContext('2d');
    drawDial(ctx, title);
    const tex = makeCanvasTexture(c);
    gaugeDials.push({ ctx, tex, title });

    gaugeGroup.add(new THREE.Mesh(dialGeo, screenMaterial(tex))).position.set(gx, 0.05, 0.09);
    gaugeGroup.add(new THREE.Mesh(bezelGeo, M.brass)).position.set(gx, 0.05, 0.09);

    const pivot = new THREE.Group();
    pivot.position.set(gx, 0.05, 0.12);
    const needle = new THREE.Mesh(needleGeo, needleMat);
    needle.position.y = 0.13;
    pivot.add(needle);
    gaugeGroup.add(pivot);
    gaugeNeedles.push(pivot);
  });

  // (C) 右側波形示波器
  const waveCanvas = Object.assign(document.createElement('canvas'), { width: 512, height: 320 });
  const waveCtx = waveCanvas.getContext('2d');
  const waveTex = makeCanvasTexture(waveCanvas);

  // 網格背景預先繪製到離屏 canvas，每幀只需 drawImage
  const waveBg = Object.assign(document.createElement('canvas'), { width: 512, height: 320 });
  {
    const b = waveBg.getContext('2d');
    b.fillStyle = '#0d1f1c';
    b.fillRect(0, 0, 512, 320);
    b.strokeStyle = 'rgba(72, 184, 149, 0.16)';
    b.lineWidth = 1;
    b.beginPath();
    for (let x = 0; x < 512; x += 32) { b.moveTo(x + 0.5, 0); b.lineTo(x + 0.5, 320); }
    for (let y = 0; y < 320; y += 32) { b.moveTo(0, y + 0.5); b.lineTo(512, y + 0.5); }
    b.stroke();
  }

  const waveGroup = new THREE.Group();
  waveGroup.position.set(4.6, 2.0, -2.1);
  waveGroup.rotation.y = -Math.PI * 0.26;
  scene.add(waveGroup);
  add(waveGroup, new THREE.Mesh(new THREE.BoxGeometry(3.1, 2.0, 0.16), M.darkWood), { cast: true });
  waveGroup.add(new THREE.Mesh(new THREE.PlaneGeometry(2.85, 1.75), screenMaterial(waveTex))).position.z = 0.09;

  function drawWaveScreen(elapsed, breathPulse) {
    const ctx = waveCtx;
    const breathing = appState.breathingActive;
    ctx.drawImage(waveBg, 0, 0);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7ee8c7';
    ctx.font = 'bold 22px "Noto Sans TC", sans-serif';
    ctx.fillText(breathing ? '🧘 正念呼吸 4-4-6 節律波' : '📈 即時心靈平靜波形監測', 20, 36);

    const freq = breathing ? 0.018 : 0.025 + appState.totalScore * 0.0018;
    const amp = breathing ? 35 + breathPulse * 55 : 40 + appState.totalScore * 1.4;
    const speed = elapsed * (breathing ? 2.2 : 3.4);
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 4) {
      const y = 175 + Math.sin(x * freq + speed) * amp * Math.sin((x / 512) * Math.PI);
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = breathing ? '#5eead4' : '#34d399';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    waveTex.needsUpdate = true;
  }

  // (D) 求助資源立牌
  const standeeCanvas = Object.assign(document.createElement('canvas'), { width: 512, height: 768 });
  const sCtx = standeeCanvas.getContext('2d');
  const standeeTex = makeCanvasTexture(standeeCanvas);

  function drawStandee() {
    const c = sCtx;
    c.textAlign = 'left';
    c.fillStyle = '#fcfaf2';
    c.fillRect(0, 0, 512, 768);
    c.fillStyle = '#1f6f54';
    c.fillRect(0, 0, 512, 110);
    c.fillStyle = '#ffffff';
    c.font = 'bold 34px "Noto Sans TC", sans-serif';
    c.fillText('💛 暖心支持與求助資源', 65, 68);

    c.fillStyle = '#243b31';
    c.font = 'bold 26px "Noto Sans TC", sans-serif';
    c.fillText('心情溫度計分級參考', 36, 165);
    c.font = '22px "Noto Sans TC", sans-serif';
    [
      '• 0–5 分：一般正常範圍',
      '• 6–9 分：輕度困擾，找親友談談',
      '• 10–14 分：中度困擾，建議專業諮詢',
      '• 15 分以上：重度困擾，尋求精神醫療',
      '★ 自殺想法 ≥ 2 分：優先尋求專業協助'
    ].forEach((line, i) => {
      c.fillStyle = i === 4 ? '#be123c' : '#374151';
      c.fillText(line, 36, 215 + i * 44);
    });

    c.fillStyle = '#fef3c7';
    c.fillRect(30, 455, 452, 275);
    c.strokeStyle = '#f59e0b';
    c.lineWidth = 4;
    c.strokeRect(30, 455, 452, 275);
    c.fillStyle = '#92400e';
    c.font = 'bold 28px "Noto Sans TC", sans-serif';
    c.fillText('24 小時免費傾聽與陪伴', 56, 505);
    c.fillStyle = '#1f2937';
    c.font = 'bold 30px "Noto Sans TC", sans-serif';
    c.fillText('📞 安心專線：1925 (依舊愛我)', 56, 565);
    c.fillText('📞 生命線專線：1995', 56, 625);
    c.fillText('📞 張老師專線：1980', 56, 685);
    standeeTex.needsUpdate = true;
  }

  const standeeGroup = new THREE.Group();
  standeeGroup.position.set(-5.1, 1.55, 3.2);
  standeeGroup.rotation.y = Math.PI * 0.35;
  scene.add(standeeGroup);
  add(standeeGroup, new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.25, 0.1), M.wood), { cast: true });
  standeeGroup.add(new THREE.Mesh(new THREE.PlaneGeometry(1.38, 2.1), screenMaterial(standeeTex))).position.z = 0.06;

  // ---------------------------------------------------------------------
  // 6. 星象儀、茶座與頌缽、小精靈「心心」
  // ---------------------------------------------------------------------
  const orreryGroup = new THREE.Group();
  orreryGroup.position.set(-3.2, 1.35, 1.2);
  scene.add(orreryGroup);
  add(orreryGroup, new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.52, 1.0, 20), M.darkWood), { cast: true }).position.y = -0.5;

  const orreryCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.26, 1),
    new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 0.9, roughness: 0.2 })
  );
  orreryCore.position.y = 0.45;
  const orreryRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.025, 12, 32), M.brass);
  orreryRing1.position.y = 0.45;
  const orreryRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.022, 12, 32), M.brass);
  orreryRing2.position.y = 0.45;
  orreryGroup.add(orreryCore, orreryRing1, orreryRing2);
  registerInteractable(orreryGroup, { id: 'orrery', name: '心靈平衡星象儀（點擊切換舒緩旋轉）' });

  const loungeGroup = new THREE.Group();
  loungeGroup.position.set(4.1, 0.36, 2.3);
  scene.add(loungeGroup);
  add(loungeGroup, new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.0, 0.12, 28), M.wood), { cast: true }).position.y = 0.72;
  loungeGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.35, 0.72, 16), M.darkWood)).position.y = 0.36;

  loungeGroup.add(new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.1, 0.18, 16),
    new THREE.MeshStandardMaterial({ color: 0xfef9ef, roughness: 0.3 })
  )).position.set(-0.35, 0.87, 0.25);

  const steamParticles = [];
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Mesh(G.steam, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false }));
    p.position.set(-0.35 + (Math.random() - 0.5) * 0.08, 1.0 + i * 0.12, 0.25);
    p.userData.offset = i * 0.4;
    loungeGroup.add(p);
    steamParticles.push(p);
  }

  const singingBowl = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 24, 16, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0xe6b84c, metalness: 0.85, roughness: 0.22, emissive: 0xb45309, emissiveIntensity: 0.25, side: THREE.DoubleSide })
  );
  singingBowl.position.set(0.32, 0.92, -0.1);
  loungeGroup.add(singingBowl);
  registerInteractable(singingBowl, { id: 'bowl', name: '療癒金屬頌缽（點擊敲響共鳴與光波漣漪）' });

  // 頌缽漣漪物件池 (重複使用，不再動態建立/丟棄)
  const ripplePool = Array.from({ length: 6 }, () => {
    const ring = new THREE.Mesh(G.ripple, new THREE.MeshBasicMaterial({
      color: 0xfde68a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false
    }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(4.42, 1.25, 2.2);
    ring.visible = false;
    ring.userData.life = 0;
    scene.add(ring);
    return ring;
  });
  function spawnBowlRipple() {
    const ring = ripplePool.find((r) => !r.visible) ||
      ripplePool.reduce((a, b) => (a.userData.life > b.userData.life ? a : b));
    ring.userData.life = 0;
    ring.visible = true;
  }

  const botGroup = new THREE.Group();
  const botBody = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.1 }));
  const botVisor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.2), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.1 }));
  botVisor.position.set(0, 0.04, 0.24);
  const botEyeGeo = new THREE.SphereGeometry(0.045, 10, 10);
  const botEyeMat = new THREE.MeshBasicMaterial({ color: 0x5eead4 });
  const botEyeL = new THREE.Mesh(botEyeGeo, botEyeMat);
  botEyeL.position.set(-0.1, 0.05, 0.34);
  const botEyeR = new THREE.Mesh(botEyeGeo, botEyeMat);
  botEyeR.position.set(0.1, 0.05, 0.34);
  const botHalo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 10, 24), botEyeMat);
  botHalo.rotation.x = Math.PI / 2;
  botHalo.position.y = 0.45;
  botGroup.add(botBody, botVisor, botEyeL, botEyeR, botHalo);
  scene.add(botGroup);
  registerInteractable(botGroup, { id: 'bot', name: '療癒小精靈「心心」（點擊啟動正念呼吸引導）' });

  // ---------------------------------------------------------------------
  // 7. 人物：諮商師「小晴」、訪客「小宇」
  // ---------------------------------------------------------------------
  function buildCharacter({ shirtColor, vestColor, hairColor, seated = false }) {
    const char = new THREE.Group();
    const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.7 });
    const vestMat = new THREE.MeshStandardMaterial({ color: vestColor, roughness: 0.65 });
    const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.8 });

    add(char, new THREE.Mesh(G.torso, vestMat), { cast: true }).position.y = seated ? 0.92 : 1.18;

    const headGroup = new THREE.Group();
    const headBaseY = seated ? 1.48 : 1.74;
    headGroup.position.y = headBaseY;
    add(headGroup, new THREE.Mesh(G.head, M.skin), { cast: true });
    headGroup.add(new THREE.Mesh(G.hair, hairMat)).position.y = 0.03;
    headGroup.add(new THREE.Mesh(G.eye, M.eye)).position.set(-0.08, 0.02, 0.21);
    headGroup.add(new THREE.Mesh(G.eye, M.eye)).position.set(0.08, 0.02, 0.21);
    char.add(headGroup);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.32, seated ? 1.18 : 1.44, 0);
    rightArmPivot.add(new THREE.Mesh(G.arm, shirtMat)).position.y = -0.24;
    char.add(rightArmPivot);

    const leftArm = new THREE.Mesh(G.arm, shirtMat);
    leftArm.position.set(-0.32, seated ? 0.96 : 1.2, 0.08);
    leftArm.rotation.x = -0.35;
    char.add(leftArm);

    if (!seated) {
      char.add(new THREE.Mesh(G.leg, M.leg)).position.set(-0.12, 0.42, 0);
      char.add(new THREE.Mesh(G.leg, M.leg)).position.set(0.12, 0.42, 0);
    } else {
      const seat = add(char, new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.48, 0.72), new THREE.MeshStandardMaterial({ color: 0xd9cbb8, roughness: 0.9 })), { cast: true });
      seat.position.set(0, 0.24, -0.05);
    }

    Object.assign(char.userData, { headGroup, rightArmPivot, headBaseY, waveTimer: 0 });
    return char;
  }

  const counselor = buildCharacter({ shirtColor: 0xffffff, vestColor: 0x5ca48a, hairColor: 0x3d2b1f });
  counselor.position.set(-1.65, 0.36, 0.9);
  counselor.rotation.y = 0.42;
  const tablet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.03), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
  tablet.position.set(-0.32, 1.15, 0.32);
  tablet.rotation.x = -0.6;
  counselor.add(tablet);
  scene.add(counselor);
  registerInteractable(counselor, { id: 'counselor', name: '心理諮商師 小晴（點擊互動與暖心對話）' });

  const visitor = buildCharacter({ shirtColor: 0xe6a86c, vestColor: 0x7a9bb8, hairColor: 0x262220, seated: true });
  visitor.position.set(5.2, 0.36, 2.8);
  visitor.rotation.y = -1.1;
  const visitorHaloMat = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.85 });
  const visitorHalo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 10, 24), visitorHaloMat);
  visitorHalo.rotation.x = Math.PI / 2;
  visitorHalo.position.y = 1.92;
  visitor.add(visitorHalo);
  scene.add(visitor);
  registerInteractable(visitor, { id: 'visitor', name: '訪客 小宇（點擊關心聊天或遞上一杯熱茶）' });

  const characters = { counselor, visitor };

  // ---------------------------------------------------------------------
  // 8. 鏡頭運鏡 + RWD 視角
  // ---------------------------------------------------------------------
  const CAMERA_PRESETS = {
    overview: { pos: new THREE.Vector3(11.5, 6.8, 13.5), target: new THREE.Vector3(0, 2.2, 0) },
    thermometer: { pos: new THREE.Vector3(0.4, 3.2, 6.4), target: new THREE.Vector3(0, 2.6, -0.4) },
    counselor: { pos: new THREE.Vector3(-3.6, 2.3, 4.0), target: new THREE.Vector3(-1.6, 1.6, 0.9) },
    lounge: { pos: new THREE.Vector3(2.2, 2.6, 6.2), target: new THREE.Vector3(4.5, 1.2, 2.4) },
    waveform: { pos: new THREE.Vector3(2.0, 2.6, 2.6), target: new THREE.Vector3(4.6, 2.0, -2.1) }
  };

  // 以「水平視角」為基準：直向手機時放大垂直 FOV 並拉遠鏡頭，讓主體不被裁切
  const BASE_VFOV = 46;
  const TARGET_HFOV_HALF_TAN = Math.tan(THREE.MathUtils.degToRad(27));
  let distScale = 1;

  function applyResponsiveCamera(width, height) {
    const aspect = width / height;
    camera.aspect = aspect;
    const neededHalfTan = TARGET_HFOV_HALF_TAN / aspect;
    const neededVFov = THREE.MathUtils.radToDeg(2 * Math.atan(neededHalfTan));
    camera.fov = THREE.MathUtils.clamp(neededVFov, BASE_VFOV, 70);
    const actualHalfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    distScale = THREE.MathUtils.clamp(neededHalfTan / actualHalfTan, 1, 1.6);
    controls.maxDistance = 26 * distScale;
    camera.updateProjectionMatrix();
  }

  const tmpV = new THREE.Vector3();
  function presetPosition(key) {
    const p = CAMERA_PRESETS[key];
    return tmpV.copy(p.pos).sub(p.target).multiplyScalar(distScale).add(p.target).clone();
  }

  let camAnim = null;
  function flyTo(key) {
    const p = CAMERA_PRESETS[key];
    if (!p) return;
    camAnim = {
      startPos: camera.position.clone(),
      endPos: presetPosition(key),
      startTarget: controls.target.clone(),
      endTarget: p.target.clone(),
      t: 0
    };
  }

  // ---------------------------------------------------------------------
  // 9. 射線檢測 (點擊 / hover)
  // ---------------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downPos = null;

  function getHitMeta(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(interactables, true);
    for (const hit of hits) {
      let o = hit.object;
      while (o) {
        if (o.userData.interactMeta) return o.userData.interactMeta;
        o = o.parent;
      }
    }
    return null;
  }

  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => {
    downPos = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });

  // hover：只對滑鼠，並以 rAF 節流
  let hoverQueued = null;
  let lastHoverId = null;
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    if (!hoverQueued) {
      requestAnimationFrame(() => {
        const { x, y } = hoverQueued;
        hoverQueued = null;
        const meta = getHitMeta(x, y);
        const id = meta ? meta.id : null;
        if (id !== lastHoverId) {
          lastHoverId = id;
          el.style.cursor = meta ? 'pointer' : '';
          onHover?.(meta);
        }
      });
    }
    hoverQueued = { x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointerleave', () => {
    lastHoverId = null;
    el.style.cursor = '';
    onHover?.(null);
  });

  el.addEventListener('pointerup', (e) => {
    if (!downPos || downPos.id !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (dist >= (e.pointerType === 'mouse' ? 6 : 10)) return; // 過濾拖曳手勢
    const meta = getHitMeta(e.clientX, e.clientY);
    if (meta) onObjectClick?.(meta.id);
  });

  // ---------------------------------------------------------------------
  // 10. 尺寸自適應 (ResizeObserver 涵蓋旋轉螢幕、分割視窗、PWA 視窗變化)
  // ---------------------------------------------------------------------
  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    applyResponsiveCamera(w, h);
    renderer.setSize(w, h, false);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  // 初始鏡頭依螢幕比例套用
  camera.position.copy(presetPosition('overview'));

  // ---------------------------------------------------------------------
  // 11. 動畫主迴圈
  // ---------------------------------------------------------------------
  const clock = new THREE.Clock();
  const targetColor = new THREE.Color();
  const ledColor = new THREE.Color();
  let currentLiquidHeight = 0.5;
  let renderedVersion = -1;
  let waveAccum = 1;
  let frameCount = 0;

  // FPS 監測：持續低於 45fps 時逐步降低像素比
  let fpsFrames = 0;
  let fpsTime = 0;
  function monitorFps(dt) {
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime < 2) return;
    const fps = fpsFrames / fpsTime;
    fpsFrames = 0;
    fpsTime = 0;
    if (fps < 45 && currentDPR > 1) {
      currentDPR = Math.max(1, currentDPR - 0.25);
      renderer.setPixelRatio(currentDPR);
      resize();
    }
  }

  function onScoresChanged() {
    drawMainScreen();
    for (let i = 0; i < 5; i++) {
      const v = appState.scores[i];
      ledColor.setHex(v <= 1 ? 0x34d399 : v === 2 ? 0xfbbf24 : 0xf87171);
      consoleLeds[i].color.copy(ledColor);
      consoleLeds[i].emissive.copy(ledColor);
    }
  }

  function tick() {
    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = clock.elapsedTime;
    frameCount++;
    monitorFps(rawDt);

    if (renderedVersion !== appState.version) {
      renderedVersion = appState.version;
      onScoresChanged();
    }

    // 外部 (UI) 每幀邏輯，回傳呼吸脈動
    const breathPulse = onFrame ? onFrame(dt, elapsed) : 0;

    // 鏡頭運鏡
    if (camAnim) {
      camAnim.t = Math.min(camAnim.t + dt * 1.4, 1);
      const ease = 1 - Math.pow(1 - camAnim.t, 3);
      camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
      controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
      if (camAnim.t >= 1) camAnim = null;
    }
    controls.update();

    // 溫度計液柱
    const targetH = 0.4 + (appState.totalScore / 20) * 3.6;
    currentLiquidHeight += (targetH - currentLiquidHeight) * Math.min(dt * 4.5, 1);
    liquidMesh.scale.y = currentLiquidHeight;
    liquidMesh.position.y = 0.55 + currentLiquidHeight * 0.5;

    targetColor.setHex(LEVELS[appState.level].hex);
    const k = Math.min(dt * 3, 1);
    liquidMat.color.lerp(targetColor, k);
    liquidMat.emissive.lerp(targetColor, k);
    orbMat.color.lerp(targetColor, k);
    orbMat.emissive.lerp(targetColor, k);
    visitorHaloMat.color.lerp(targetColor, k);
    energyOrb.scale.setScalar(1 + Math.sin(elapsed * 2.4) * 0.08);

    // 主控台推桿
    for (let i = 0; i < 5; i++) {
      const targetZ = 0.26 - (appState.scores[i] / 4) * 0.44;
      const s = consoleSliders[i];
      s.position.z += (targetZ - s.position.z) * Math.min(dt * 6, 1);
    }

    // 指針儀表
    const ratios = [
      1 - appState.scores[0] / 4,
      1 - (appState.scores[1] + appState.scores[2]) / 8,
      appState.totalScore / 20
    ];
    for (let i = 0; i < 3; i++) {
      const pivot = gaugeNeedles[i];
      pivot.rotation.z += (2.1 - ratios[i] * 4.2 - pivot.rotation.z) * Math.min(dt * 4, 1);
    }

    // 水車、星象儀
    waterwheelGroup.rotation.z -= dt * (appState.waterwheelFast ? 2.4 : 0.75);
    const orrerySpeed = appState.orreryCalm ? 0.35 : 0.65 + appState.totalScore * 0.08;
    orreryCore.rotation.y += dt * orrerySpeed;
    orreryRing1.rotation.x = elapsed * orrerySpeed;
    orreryRing1.rotation.y = elapsed * orrerySpeed * 0.7;
    orreryRing2.rotation.y = -elapsed * orrerySpeed * 0.9;
    orreryRing2.rotation.z = elapsed * orrerySpeed * 0.5;

    // 小精靈巡航
    botGroup.position.set(Math.cos(elapsed * 0.55) * 3.4, 2.65 + Math.sin(elapsed * 2.2) * 0.22, Math.sin(elapsed * 0.55) * 2.8);
    botGroup.rotation.y = -elapsed * 0.55;

    // 熱茶蒸氣
    if (appState.teaBoostTimer > 0) appState.teaBoostTimer -= dt;
    const boosted = appState.teaBoostTimer > 0;
    const steamSpeed = boosted ? 1.4 : 0.55;
    for (const p of steamParticles) {
      const cycle = (elapsed * steamSpeed + p.userData.offset) % 1.4;
      p.position.y = 0.96 + cycle * 0.75;
      p.material.opacity = (1 - cycle / 1.4) * (boosted ? 0.85 : 0.42);
    }

    // 頌缽漣漪
    for (const r of ripplePool) {
      if (!r.visible) continue;
      r.userData.life += dt;
      r.scale.setScalar(1 + r.userData.life * 4.2);
      r.material.opacity = Math.max(0, 0.9 - r.userData.life * 0.75);
      if (r.userData.life > 1.25) r.visible = false;
    }

    // 人物動畫
    let idx = 0;
    for (const ch of [counselor, visitor]) {
      const u = ch.userData;
      u.headGroup.position.y = u.headBaseY + Math.sin(elapsed * 2.1 + idx++) * 0.015;
      if (u.waveTimer > 0) {
        u.waveTimer -= dt;
        u.rightArmPivot.rotation.z = 2.4 + Math.sin(elapsed * 12) * 0.35;
        u.headGroup.rotation.x = Math.sin(elapsed * 6) * 0.12;
      } else {
        u.rightArmPivot.rotation.z *= 0.9;
        u.headGroup.rotation.x *= 0.9;
      }
    }

    // 呼吸光環與燈光
    if (appState.breathingActive) {
      breathHalo.scale.setScalar(1 + breathPulse * 0.55);
      breathHaloMat.opacity = 0.25 + breathPulse * 0.45;
      warmIndoorLight.intensity = 1.2 + breathPulse * 0.8;
    } else {
      breathHalo.scale.setScalar(1 + Math.sin(elapsed * 1.5) * 0.05);
      breathHaloMat.opacity = 0.18;
      warmIndoorLight.intensity = 1.3;
    }

    // 波形螢幕：限制約 30fps 重繪
    waveAccum += dt;
    if (waveAccum >= 1 / 30) {
      waveAccum = 0;
      drawWaveScreen(elapsed, breathPulse);
    }

    // 低階裝置：陰影隔幀更新
    if (tier === 'low') {
      renderer.shadowMap.autoUpdate = false;
      if (frameCount % 2 === 0) renderer.shadowMap.needsUpdate = true;
    }

    renderer.render(scene, camera);
  }

  // 分頁隱藏時停止渲染，回來時重設時鐘避免跳幀
  let running = false;
  function start() {
    if (running) return;
    running = true;
    clock.getDelta();
    renderer.setAnimationLoop(tick);
  }
  function stop() {
    running = false;
    renderer.setAnimationLoop(null);
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));

  // WebGL context 遺失處理
  el.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    stop();
  });
  el.addEventListener('webglcontextrestored', () => start());

  // 初次繪製所有 Canvas 螢幕
  function redrawStaticScreens() {
    drawStandee();
    gaugeDials.forEach((d) => {
      drawDial(d.ctx, d.title);
      d.tex.needsUpdate = true;
    });
    drawMainScreen();
  }
  redrawStaticScreens();

  return {
    start,
    stop,
    flyTo,
    spawnBowlRipple,
    redrawStaticScreens,
    waveCharacter(id, seconds) {
      if (characters[id]) characters[id].userData.waveTimer = seconds;
    },
    /** 預先渲染一幀並編譯著色器，避免首次互動卡頓 */
    warmup() {
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
    },
    tier
  };
}
