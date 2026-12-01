import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { soundFX } from './audio.js';

// === Constants (Regulation Table Tennis Dimensions in meters) ===
const TABLE_WIDTH = 1.525;
const TABLE_LENGTH = 2.74;
const TABLE_HEIGHT = 0.76;
const TABLE_THICKNESS = 0.04;
const NET_HEIGHT = 0.1525;
const NET_OVERHANG = 0.1525;

const BALL_RADIUS = 0.02;
const GRAVITY = -9.81;
const AIR_DRAG = 0.18;
const TABLE_RESTITUTION = 0.86;
const FLOOR_RESTITUTION = 0.65;

const PADDLE_RADIUS = 0.088;
const PADDLE_HALF_THICK = 0.014;
const PHYSICS_SUBSTEPS = 8;

const DIFFICULTY_CONFIG = {
  easy:   { aiSpeed: 2.3, flightTime: 0.72, spreadX: 0.36, errorChance: 0.16 },
  medium: { aiSpeed: 3.6, flightTime: 0.56, spreadX: 0.48, errorChance: 0.06 },
  hard:   { aiSpeed: 5.4, flightTime: 0.44, spreadX: 0.60, errorChance: 0.01 },
};

// === DOM Elements ===
const canvas = document.getElementById('xr-canvas');
const hudEl = document.getElementById('hud');
const scorePlayerEl = document.getElementById('score-player');
const scoreAiEl = document.getElementById('score-ai');
const rallyEl = document.getElementById('rally-count');
const bestRallyEl = document.getElementById('best-rally');
const statusBannerEl = document.getElementById('status-banner');

const diagSecureEl = document.getElementById('diag-secure');
const diagXrEl = document.getElementById('diag-xr');
const diagVrEl = document.getElementById('diag-vr');
const diagArEl = document.getElementById('diag-ar');
const diagModeEl = document.getElementById('diag-mode');
const diagInputEl = document.getElementById('diag-input');
const diagSpeedEl = document.getElementById('diag-speed');

const btnEnterVr = document.getElementById('btn-enter-vr');
const btnEnterAr = document.getElementById('btn-enter-ar');
const btnServe = document.getElementById('btn-serve');
const btnReset = document.getElementById('btn-reset');
const difficultySelect = document.getElementById('difficulty-select');

// === Three.js Setup ===
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.setClearColor(0x0b1020, 1);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.05,
  40
);
const DESKTOP_CAM_POS = new THREE.Vector3(0, 1.48, 2.02);
const DESKTOP_CAM_LOOK = new THREE.Vector3(0, 0.78, -0.25);
camera.position.copy(DESKTOP_CAM_POS);
camera.lookAt(DESKTOP_CAM_LOOK);

// Lighting
const hemiLight = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.9);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
dirLight.position.set(2.2, 4.2, 2.4);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(1024, 1024);
dirLight.shadow.camera.near = 0.5;
dirLight.shadow.camera.far = 12;
dirLight.shadow.camera.left = -2.5;
dirLight.shadow.camera.right = 2.5;
dirLight.shadow.camera.top = 2.5;
dirLight.shadow.camera.bottom = -2.5;
scene.add(dirLight);

// === Room Environment (hidden automatically during Passthrough MR) ===
const roomGroup = new THREE.Group();
scene.add(roomGroup);

function buildRoom() {
  const floorGeo = new THREE.PlaneGeometry(14, 14);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x131b2e,
    roughness: 0.85,
    metalness: 0.05,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  roomGroup.add(floor);

  const grid = new THREE.GridHelper(12, 24, 0x334155, 0x1e293b);
  grid.position.y = 0.002;
  roomGroup.add(grid);

  // Subtle court boundary on floor
  const ringGeo = new THREE.RingGeometry(2.4, 2.45, 64);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x3b82f6,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.004;
  roomGroup.add(ring);
}
buildRoom();

// === Table Tennis Table ===
const tableGroup = new THREE.Group();
scene.add(tableGroup);

function buildTable() {
  // Tabletop
  const topGeo = new THREE.BoxGeometry(TABLE_WIDTH, TABLE_THICKNESS, TABLE_LENGTH);
  const topMat = new THREE.MeshStandardMaterial({
    color: 0x0f3b6e,
    roughness: 0.48,
    metalness: 0.08,
  });
  const tabletop = new THREE.Mesh(topGeo, topMat);
  tabletop.position.y = TABLE_HEIGHT - TABLE_THICKNESS / 2;
  tabletop.receiveShadow = true;
  tabletop.castShadow = true;
  tableGroup.add(tabletop);

  // White boundary lines
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const lineY = TABLE_HEIGHT + 0.001;
  const lineW = 0.02;

  const sideLeft = new THREE.Mesh(new THREE.PlaneGeometry(lineW, TABLE_LENGTH), lineMat);
  sideLeft.rotation.x = -Math.PI / 2;
  sideLeft.position.set(-TABLE_WIDTH / 2 + lineW / 2, lineY, 0);
  tableGroup.add(sideLeft);

  const sideRight = sideLeft.clone();
  sideRight.position.x = TABLE_WIDTH / 2 - lineW / 2;
  tableGroup.add(sideRight);

  const endNear = new THREE.Mesh(new THREE.PlaneGeometry(TABLE_WIDTH, lineW), lineMat);
  endNear.rotation.x = -Math.PI / 2;
  endNear.position.set(0, lineY, TABLE_LENGTH / 2 - lineW / 2);
  tableGroup.add(endNear);

  const endFar = endNear.clone();
  endFar.position.z = -TABLE_LENGTH / 2 + lineW / 2;
  tableGroup.add(endFar);

  const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(0.006, TABLE_LENGTH), lineMat);
  centerLine.rotation.x = -Math.PI / 2;
  centerLine.position.set(0, lineY, 0);
  tableGroup.add(centerLine);

  // Legs
  const legGeo = new THREE.BoxGeometry(0.05, TABLE_HEIGHT - TABLE_THICKNESS, 0.05);
  const legMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.4 });
  const legOffsets = [
    [-TABLE_WIDTH / 2 + 0.14, -TABLE_LENGTH / 2 + 0.25],
    [ TABLE_WIDTH / 2 - 0.14, -TABLE_LENGTH / 2 + 0.25],
    [-TABLE_WIDTH / 2 + 0.14,  TABLE_LENGTH / 2 - 0.25],
    [ TABLE_WIDTH / 2 - 0.14,  TABLE_LENGTH / 2 - 0.25],
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(lx, (TABLE_HEIGHT - TABLE_THICKNESS) / 2, lz);
    leg.castShadow = true;
    tableGroup.add(leg);
  }

  // Net & Posts
  const fullNetWidth = TABLE_WIDTH + NET_OVERHANG * 2;
  const netGeo = new THREE.PlaneGeometry(fullNetWidth, NET_HEIGHT);
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.9,
  });
  const net = new THREE.Mesh(netGeo, netMat);
  net.position.set(0, TABLE_HEIGHT + NET_HEIGHT / 2, 0);
  tableGroup.add(net);

  const tapeGeo = new THREE.BoxGeometry(fullNetWidth, 0.014, 0.008);
  const tapeMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const tape = new THREE.Mesh(tapeGeo, tapeMat);
  tape.position.set(0, TABLE_HEIGHT + NET_HEIGHT, 0);
  tableGroup.add(tape);

  const postGeo = new THREE.CylinderGeometry(0.012, 0.012, NET_HEIGHT + 0.02, 12);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(side * (fullNetWidth / 2), TABLE_HEIGHT + NET_HEIGHT / 2, 0);
    tableGroup.add(post);
  }
}
buildTable();

// === 3D In-World Scoreboard (visible inside Quest 3 VR & MR) ===
const scoreCanvas = document.createElement('canvas');
scoreCanvas.width = 640;
scoreCanvas.height = 240;
const scoreCtx = scoreCanvas.getContext('2d');
const scoreTex = new THREE.CanvasTexture(scoreCanvas);
scoreTex.colorSpace = THREE.SRGBColorSpace;

const scoreboardMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(1.35, 0.50),
  new THREE.MeshBasicMaterial({ map: scoreTex, transparent: true })
);
scoreboardMesh.position.set(0, 1.72, -1.65);
scene.add(scoreboardMesh);

// === Paddle Factory ===
function createPaddleMesh(rubberColor = 0xdc2626) {
  const paddle = new THREE.Group();

  // Blade
  const bladeGeo = new THREE.CylinderGeometry(PADDLE_RADIUS, PADDLE_RADIUS, 0.01, 28);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0xd6b07c, roughness: 0.65 });
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.rotation.x = Math.PI / 2;
  blade.castShadow = true;
  paddle.add(blade);

  // Front & back rubber
  const rubberGeo = new THREE.CylinderGeometry(PADDLE_RADIUS * 0.96, PADDLE_RADIUS * 0.96, 0.004, 28);
  const frontMat = new THREE.MeshStandardMaterial({ color: rubberColor, roughness: 0.45 });
  const backMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.45 });

  const frontRubber = new THREE.Mesh(rubberGeo, frontMat);
  frontRubber.rotation.x = Math.PI / 2;
  frontRubber.position.z = -0.006;
  paddle.add(frontRubber);

  const backRubber = new THREE.Mesh(rubberGeo, backMat);
  backRubber.rotation.x = Math.PI / 2;
  backRubber.position.z = 0.006;
  paddle.add(backRubber);

  // Handle
  const handleGeo = new THREE.CylinderGeometry(0.014, 0.018, 0.11, 14);
  const handleMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.7 });
  const handle = new THREE.Mesh(handleGeo, handleMat);
  handle.position.set(0, -PADDLE_RADIUS - 0.04, 0);
  handle.castShadow = true;
  paddle.add(handle);

  return paddle;
}

const playerPaddle = createPaddleMesh(0xef4444);
playerPaddle.position.set(0, 0.98, 1.48);
scene.add(playerPaddle);

const aiPaddle = createPaddleMesh(0x2563eb);
aiPaddle.position.set(0, 0.96, -1.48);
aiPaddle.rotation.y = Math.PI;
scene.add(aiPaddle);

// === Ping-Pong Ball & Shadow Marker ===
const ballMesh = new THREE.Mesh(
  new THREE.SphereGeometry(BALL_RADIUS, 24, 18),
  new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 })
);
ballMesh.castShadow = true;
scene.add(ballMesh);

const ballShadowMarker = new THREE.Mesh(
  new THREE.CircleGeometry(BALL_RADIUS * 1.15, 20),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32 })
);
ballShadowMarker.rotation.x = -Math.PI / 2;
ballShadowMarker.position.y = TABLE_HEIGHT + 0.002;
scene.add(ballShadowMarker);

// === WebXR Controllers (Quest 3 Touch Plus) ===
const controllerModelFactory = new XRControllerModelFactory();
const xrControllers = [];
let activePaddleController = null;

function setupXRControllers() {
  for (let i = 0; i < 2; i++) {
    const controller = renderer.xr.getController(i);
    const grip = renderer.xr.getControllerGrip(i);
    grip.add(controllerModelFactory.createControllerModel(grip));
    scene.add(controller);
    scene.add(grip);

    const state = {
      index: i,
      controller,
      grip,
      handedness: null,
      gamepad: null,
      prevButtons: [],
    };

    controller.addEventListener('connected', (event) => {
      state.handedness = event.data.handedness || (i === 0 ? 'right' : 'left');
      state.gamepad = event.data.gamepad || null;
      assignPaddleToBestController();
      updateDiagnostics();
    });

    controller.addEventListener('disconnected', () => {
      state.handedness = null;
      state.gamepad = null;
      if (activePaddleController === controller) {
        activePaddleController = null;
        assignPaddleToBestController();
      }
      updateDiagnostics();
    });

    controller.addEventListener('selectstart', () => {
      soundFX.unlock();
      if (!game.ballActive) {
        serveBall();
      }
    });

    xrControllers.push(state);
  }
}

function assignPaddleToBestController() {
  const right = xrControllers.find((c) => c.handedness === 'right');
  const any = xrControllers.find((c) => c.handedness !== null);
  const chosen = right || any || null;

  activePaddleController = chosen ? chosen.controller : null;

  if (activePaddleController) {
    // Attach paddle directly to Quest 3 controller with ergonomic grip angle
    activePaddleController.add(playerPaddle);
    playerPaddle.position.set(0, 0.02, -0.07);
    playerPaddle.rotation.set(-Math.PI * 0.32, 0, 0);
  } else {
    scene.add(playerPaddle);
    playerPaddle.position.set(0, 0.98, 1.48);
    playerPaddle.rotation.set(0, 0, 0);
  }
}

function triggerHaptic(intensity = 0.65, durationMs = 35) {
  for (const state of xrControllers) {
    if (state.controller === activePaddleController && state.gamepad?.hapticActuators?.length) {
      state.gamepad.hapticActuators[0].pulse(Math.min(1, intensity), durationMs).catch(() => {});
    }
  }
}

setupXRControllers();

// === Game State ===
const game = {
  scorePlayer: 0,
  scoreAi: 0,
  rally: 0,
  bestRally: 0,
  difficulty: 'medium',
  statusText: 'Натисни Space или кликни за сервис!',
  ballActive: false,
  ballPos: new THREE.Vector3(0, TABLE_HEIGHT + 0.25, 0.6),
  ballVel: new THREE.Vector3(0, 0, 0),
  lastHitter: null, // 'player' | 'ai'
  bouncedOnAiSide: false,
  bouncedOnPlayerSide: false,
  hitCooldown: 0,
  aiHitCooldown: 0,
  autoServeTimer: 0,
  xrMode: 'desktop', // 'desktop' | 'immersive-vr' | 'immersive-ar'
};

// Desktop Input State
const mouse = { x: 0, y: 0, rightDown: false, swingTimer: 0 };
const paddleWorldPos = new THREE.Vector3(0, 0.98, 1.48);
const prevPaddleWorldPos = new THREE.Vector3(0, 0.98, 1.48);
const paddleWorldQuat = new THREE.Quaternion();
const paddleVelocity = new THREE.Vector3();

// Reusable math objects
const _invQuat = new THREE.Quaternion();
const _localBall = new THREE.Vector3();
const _localVel = new THREE.Vector3();
const _normalWorld = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();

function setStatus(text) {
  game.statusText = text;
  statusBannerEl.textContent = text;
  redrawScoreboard3D();
}

function updateScoreUI() {
  scorePlayerEl.textContent = String(game.scorePlayer);
  scoreAiEl.textContent = String(game.scoreAi);
  rallyEl.textContent = String(game.rally);
  bestRallyEl.textContent = String(game.bestRally);
  redrawScoreboard3D();
}

function redrawScoreboard3D() {
  const ctx = scoreCtx;
  ctx.clearRect(0, 0, scoreCanvas.width, scoreCanvas.height);

  // Background card
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.6)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(8, 8, scoreCanvas.width - 16, scoreCanvas.height - 16, 22);
  ctx.fill();
  ctx.stroke();

  // Header
  ctx.fillStyle = '#93c5fd';
  ctx.font = 'bold 24px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  const modeLabel = game.xrMode === 'immersive-ar'
    ? 'META QUEST 3 — MIXED REALITY'
    : game.xrMode === 'immersive-vr'
      ? 'META QUEST 3 — WEBXR VR'
      : 'WEBXR TABLE TENNIS';
  ctx.fillText(modeLabel, scoreCanvas.width / 2, 46);

  // Score
  ctx.font = 'bold 64px Segoe UI, sans-serif';
  ctx.fillStyle = '#60a5fa';
  ctx.fillText(`ТИ  ${game.scorePlayer}`, 185, 126);

  ctx.fillStyle = '#94a3b8';
  ctx.fillText(':', scoreCanvas.width / 2, 122);

  ctx.fillStyle = '#f87171';
  ctx.fillText(`${game.scoreAi}  AI`, 455, 126);

  // Rally & Status
  ctx.font = '600 22px Segoe UI, sans-serif';
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(
    `Рали: ${game.rally}   |   Рекорд: ${game.bestRally}   |   ${game.difficulty.toUpperCase()}`,
    scoreCanvas.width / 2,
    172
  );

  ctx.font = '600 20px Segoe UI, sans-serif';
  ctx.fillStyle = '#fde68a';
  ctx.fillText(game.statusText, scoreCanvas.width / 2, 208);

  scoreTex.needsUpdate = true;
}

function resetScores() {
  game.scorePlayer = 0;
  game.scoreAi = 0;
  game.rally = 0;
  game.ballActive = false;
  game.autoServeTimer = 0;
  ballMesh.position.set(0, TABLE_HEIGHT + 0.12, 0.55);
  ballMesh.visible = true;
  updateScoreUI();
  setStatus('Резултатът е нулиран. Готов за сервис!');
}

function serveBall() {
  soundFX.unlock();
  const cfg = DIFFICULTY_CONFIG[game.difficulty];

  // Serve from AI side gently onto the player's half so both VR & Desktop players can start rallying immediately
  const startX = (Math.random() - 0.5) * 0.4;
  const startZ = -1.25;
  const startY = TABLE_HEIGHT + 0.28;

  const targetX = (Math.random() - 0.5) * 0.5;
  const targetZ = 0.65;
  const targetY = TABLE_HEIGHT + BALL_RADIUS;

  const t = cfg.flightTime + 0.14;
  const vx = (targetX - startX) / t;
  const vz = (targetZ - startZ) / t;
  const vy = (targetY - startY - 0.5 * GRAVITY * t * t) / t;

  game.ballPos.set(startX, startY, startZ);
  game.ballVel.set(vx, vy, vz);
  game.ballActive = true;
  game.lastHitter = 'ai';
  game.bouncedOnAiSide = false;
  game.bouncedOnPlayerSide = false;
  game.hitCooldown = 0.1;
  game.aiHitCooldown = 0.35;
  game.rally = 0;
  game.autoServeTimer = 0;

  soundFX.playPaddleHit(3.5);
  updateScoreUI();
  setStatus('Сервис от AI — посрещни топчето!');
}

function awardPoint(winner, reason) {
  if (!game.ballActive) return;
  game.ballActive = false;

  if (winner === 'player') {
    game.scorePlayer += 1;
    soundFX.playPoint(true);
    setStatus(`Точка за теб! (${reason})`);
  } else {
    game.scoreAi += 1;
    soundFX.playPoint(false);
    setStatus(`Точка за AI (${reason})`);
  }

  // Check 11-point match win (win by 2)
  if ((game.scorePlayer >= 11 || game.scoreAi >= 11) && Math.abs(game.scorePlayer - game.scoreAi) >= 2) {
    const champion = game.scorePlayer > game.scoreAi ? 'ТИ ПЕЧЕЛИШ МАЧА!' : 'AI спечели мача!';
    setStatus(`${champion} (${game.scorePlayer}:${game.scoreAi}) — Натисни Сервис за нов мач`);
    updateScoreUI();
    return;
  }

  updateScoreUI();
  game.autoServeTimer = 1.45;
}

// === Desktop Input Listeners ===
window.addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.addEventListener('mousemove', (e) => {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
});

canvas.addEventListener('mousedown', (e) => {
  soundFX.unlock();
  if (e.button === 0) {
    if (!game.ballActive) {
      serveBall();
    } else {
      mouse.swingTimer = 0.16;
    }
  } else if (e.button === 2) {
    mouse.rightDown = true;
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 2) mouse.rightDown = false;
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (!game.ballActive) {
      serveBall();
    } else {
      mouse.swingTimer = 0.16;
    }
  } else if (e.code === 'KeyR') {
    resetScores();
  }
});

btnServe.addEventListener('click', () => {
  if (game.scorePlayer >= 11 || game.scoreAi >= 11) {
    if (Math.abs(game.scorePlayer - game.scoreAi) >= 2) {
      game.scorePlayer = 0;
      game.scoreAi = 0;
    }
  }
  serveBall();
});

btnReset.addEventListener('click', resetScores);

difficultySelect.addEventListener('change', (e) => {
  game.difficulty = e.target.value;
  redrawScoreboard3D();
});

// === WebXR Session Management ===
let currentXRSession = null;

async function startXRSession(mode) {
  if (!navigator.xr || currentXRSession) return;
  soundFX.unlock();

  try {
    const session = await navigator.xr.requestSession(mode, {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    });
    currentXRSession = session;
    game.xrMode = mode;

    // In Mixed Reality (Passthrough), hide virtual floor & make canvas transparent
    const isAR = mode === 'immersive-ar';
    roomGroup.visible = !isAR;
    renderer.setClearColor(0x0b1020, isAR ? 0 : 1);
    hudEl.style.display = 'none';

    session.addEventListener('end', () => {
      currentXRSession = null;
      game.xrMode = 'desktop';
      roomGroup.visible = true;
      renderer.setClearColor(0x0b1020, 1);
      hudEl.style.display = 'flex';
      activePaddleController = null;
      assignPaddleToBestController();
      camera.position.copy(DESKTOP_CAM_POS);
      camera.lookAt(DESKTOP_CAM_LOOK);
      updateDiagnostics();
      redrawScoreboard3D();
    });

    await renderer.xr.setSession(session);
    updateDiagnostics();
    redrawScoreboard3D();
  } catch (err) {
    setStatus(`WebXR грешка (${mode}): ${err.message}`);
  }
}

btnEnterVr.addEventListener('click', () => startXRSession('immersive-vr'));
btnEnterAr.addEventListener('click', () => startXRSession('immersive-ar'));

async function updateDiagnostics() {
  const isSecure = window.isSecureContext;
  diagSecureEl.textContent = isSecure ? 'Да (OK)' : 'Не (изисква HTTPS/localhost)';
  diagSecureEl.className = isSecure ? 'ok' : 'no';

  const hasXR = 'xr' in navigator;
  diagXrEl.textContent = hasXR ? 'Наличен' : 'Не се поддържа';
  diagXrEl.className = hasXR ? 'ok' : 'no';

  diagModeEl.textContent =
    game.xrMode === 'immersive-vr'
      ? 'Quest 3 VR'
      : game.xrMode === 'immersive-ar'
        ? 'Quest 3 Mixed Reality'
        : 'Desktop 3D';

  const connectedCount = xrControllers.filter((c) => c.handedness !== null).length;
  diagInputEl.textContent = connectedCount > 0
    ? `XR контролери (${connectedCount})`
    : 'Мишка + Клавиатура';

  if (hasXR) {
    try {
      const [vrOk, arOk] = await Promise.all([
        navigator.xr.isSessionSupported('immersive-vr'),
        navigator.xr.isSessionSupported('immersive-ar'),
      ]);
      diagVrEl.textContent = vrOk ? 'Поддържа се' : 'Не';
      diagVrEl.className = vrOk ? 'ok' : 'no';
      btnEnterVr.disabled = !vrOk;

      diagArEl.textContent = arOk ? 'Поддържа се' : 'Не';
      diagArEl.className = arOk ? 'ok' : 'no';
      btnEnterAr.disabled = !arOk;
    } catch {
      diagVrEl.textContent = 'Грешка при проверка';
      diagArEl.textContent = 'Грешка при проверка';
    }
  } else {
    diagVrEl.textContent = 'Не';
    diagVrEl.className = 'no';
    diagArEl.textContent = 'Не';
    diagArEl.className = 'no';
  }
}

// === Physics & AI Update ===
function updatePlayerPaddle(dt) {
  prevPaddleWorldPos.copy(paddleWorldPos);

  if (activePaddleController) {
    // XR controller directly drives playerPaddle transform
    playerPaddle.getWorldPosition(paddleWorldPos);
    playerPaddle.getWorldQuaternion(paddleWorldQuat);
  } else {
    // Desktop mouse control
    const targetX = THREE.MathUtils.clamp(mouse.x * 1.05, -1.05, 1.05);
    const targetY = THREE.MathUtils.clamp(0.95 + mouse.y * 0.36, 0.77, 1.38);

    let targetZ = 1.48 - mouse.y * 0.14;
    if (mouse.swingTimer > 0) {
      mouse.swingTimer = Math.max(0, mouse.swingTimer - dt);
      targetZ -= 0.18 * Math.sin((mouse.swingTimer / 0.16) * Math.PI);
    }

    const lerpFactor = Math.min(1, dt * 22);
    playerPaddle.position.x = THREE.MathUtils.lerp(playerPaddle.position.x, targetX, lerpFactor);
    playerPaddle.position.y = THREE.MathUtils.lerp(playerPaddle.position.y, targetY, lerpFactor);
    playerPaddle.position.z = THREE.MathUtils.lerp(playerPaddle.position.z, targetZ, lerpFactor);

    const tiltX = mouse.rightDown ? -0.35 : -0.10;
    const tiltZ = -mouse.x * 0.22;
    playerPaddle.rotation.set(tiltX, 0, tiltZ);

    paddleWorldPos.copy(playerPaddle.position);
    paddleWorldQuat.copy(playerPaddle.quaternion);
  }

  if (dt > 0.0001) {
    paddleVelocity.subVectors(paddleWorldPos, prevPaddleWorldPos).divideScalar(dt);
    // Clamp extreme tracking spikes
    if (paddleVelocity.length() > 14) {
      paddleVelocity.setLength(14);
    }
  }
}

function pollXRButtons() {
  for (const state of xrControllers) {
    const gp = state.gamepad;
    if (!gp || !gp.buttons) continue;

    gp.buttons.forEach((btn, idx) => {
      const wasPressed = state.prevButtons[idx] || false;
      if (btn.pressed && !wasPressed) {
        // Button 4 = A/X, Button 5 = B/Y on Quest Touch Plus
        if (idx === 4 && !game.ballActive) serveBall();
        if (idx === 5) resetScores();
      }
      state.prevButtons[idx] = btn.pressed;
    });
  }
}

function updateAI(dt) {
  const cfg = DIFFICULTY_CONFIG[game.difficulty];
  const targetX = game.ballActive && game.ballVel.z < 0
    ? THREE.MathUtils.clamp(game.ballPos.x, -0.9, 0.9)
    : 0;
  const targetY = game.ballActive && game.ballVel.z < 0
    ? THREE.MathUtils.clamp(game.ballPos.y, 0.80, 1.32)
    : 0.98;

  const step = cfg.aiSpeed * dt;
  aiPaddle.position.x += THREE.MathUtils.clamp(targetX - aiPaddle.position.x, -step, step);
  aiPaddle.position.y += THREE.MathUtils.clamp(targetY - aiPaddle.position.y, -step, step);

  // Subtle paddle tilt toward center
  aiPaddle.rotation.z = -aiPaddle.position.x * 0.25;

  // Check AI return hit
  if (
    game.ballActive &&
    game.aiHitCooldown <= 0 &&
    game.lastHitter === 'player' &&
    game.ballVel.z < 0 &&
    game.ballPos.z <= -1.28 &&
    game.ballPos.z >= -1.72
  ) {
    const dx = game.ballPos.x - aiPaddle.position.x;
    const dy = game.ballPos.y - aiPaddle.position.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= PADDLE_RADIUS + 0.16) {
      // Compute parabolic shot back to player's half
      const miss = Math.random() < cfg.errorChance;
      const aimX = (Math.random() - 0.5) * (miss ? 1.8 : cfg.spreadX * 2);
      const aimZ = miss ? 1.55 : 0.45 + Math.random() * 0.62;
      const aimY = TABLE_HEIGHT + BALL_RADIUS;

      const t = cfg.flightTime;
      const vx = (aimX - game.ballPos.x) / t;
      const vz = (aimZ - game.ballPos.z) / t;
      const vy = (aimY - game.ballPos.y - 0.5 * GRAVITY * t * t) / t;

      game.ballVel.set(vx, vy, vz);
      game.lastHitter = 'ai';
      game.bouncedOnAiSide = false;
      game.bouncedOnPlayerSide = false;
      game.aiHitCooldown = 0.25;
      game.rally += 1;
      if (game.rally > game.bestRally) game.bestRally = game.rally;

      soundFX.playPaddleHit(game.ballVel.length());
      updateScoreUI();
    }
  }
}

function checkPaddleCollision() {
  if (game.hitCooldown > 0) return;

  // Transform ball center into paddle local space
  _invQuat.copy(paddleWorldQuat).invert();
  _localBall.subVectors(game.ballPos, paddleWorldPos).applyQuaternion(_invQuat);

  const radialDist = Math.hypot(_localBall.x, _localBall.y);
  const hitRadius = PADDLE_RADIUS + BALL_RADIUS;
  const hitThick = PADDLE_HALF_THICK + BALL_RADIUS;

  if (radialDist <= hitRadius && Math.abs(_localBall.z) <= hitThick) {
    // Only hit if ball is moving toward paddle OR paddle is swinging forward into ball
    _localVel.copy(game.ballVel).applyQuaternion(_invQuat);

    // Determine forward face normal (pointing toward -Z in world / across the net)
    _normalWorld.set(0, 0, -1).applyQuaternion(paddleWorldQuat).normalize();
    if (_normalWorld.z > 0) _normalWorld.negate();

    // Push ball outside paddle surface to avoid tunneling
    const pushOut = hitThick + 0.004;
    game.ballPos.addScaledVector(_normalWorld, pushOut);

    // Combine physical swing speed with helpful forward arc so beginner rallies feel great
    const swingSpeed = Math.max(2.2, Math.min(7.5, -paddleVelocity.z * 0.85 + paddleVelocity.length() * 0.45 + 3.0));

    const outVx = THREE.MathUtils.clamp(
      paddleVelocity.x * 0.48 + _normalWorld.x * swingSpeed * 0.55,
      -3.0,
      3.0
    );
    const outVz = -THREE.MathUtils.clamp(swingSpeed, 2.8, 6.8);
    // Compute upward velocity so ball clears the net cleanly
    const distToNet = Math.max(0.5, game.ballPos.z);
    const estTime = distToNet / Math.abs(outVz);
    const outVy = THREE.MathUtils.clamp(
      (TABLE_HEIGHT + NET_HEIGHT + 0.14 - game.ballPos.y - 0.5 * GRAVITY * estTime * estTime) / Math.max(0.18, estTime) +
        paddleVelocity.y * 0.22,
      1.3,
      4.6
    );

    game.ballVel.set(outVx, outVy, outVz);
    game.lastHitter = 'player';
    game.bouncedOnAiSide = false;
    game.bouncedOnPlayerSide = false;
    game.hitCooldown = 0.16;

    game.rally += 1;
    if (game.rally > game.bestRally) game.bestRally = game.rally;

    soundFX.playPaddleHit(game.ballVel.length());
    triggerHaptic(Math.min(1, 0.35 + swingSpeed * 0.08), 35);
    updateScoreUI();
    setStatus('Добър удар!');
  }
}

function stepPhysics(dt) {
  if (!game.ballActive) {
    if (game.autoServeTimer > 0) {
      game.autoServeTimer -= dt;
      if (game.autoServeTimer <= 0) serveBall();
    }
    return;
  }

  game.hitCooldown = Math.max(0, game.hitCooldown - dt);
  game.aiHitCooldown = Math.max(0, game.aiHitCooldown - dt);

  const subDt = dt / PHYSICS_SUBSTEPS;
  const halfW = TABLE_WIDTH / 2;
  const halfL = TABLE_LENGTH / 2;

  for (let s = 0; s < PHYSICS_SUBSTEPS; s++) {
    // Gravity & mild air drag
    game.ballVel.y += GRAVITY * subDt;
    game.ballVel.multiplyScalar(1 - AIR_DRAG * subDt);

    const prevZ = game.ballPos.z;
    game.ballPos.addScaledVector(game.ballVel, subDt);

    // Check player paddle collision
    checkPaddleCollision();

    // Net collision (plane z = 0)
    if (
      Math.abs(game.ballPos.x) <= halfW + NET_OVERHANG &&
      game.ballPos.y >= TABLE_HEIGHT &&
      game.ballPos.y <= TABLE_HEIGHT + NET_HEIGHT + BALL_RADIUS
    ) {
      if ((prevZ > 0 && game.ballPos.z <= BALL_RADIUS) || (prevZ < 0 && game.ballPos.z >= -BALL_RADIUS)) {
        game.ballPos.z = prevZ > 0 ? BALL_RADIUS + 0.002 : -BALL_RADIUS - 0.002;
        game.ballVel.z *= -0.35;
        game.ballVel.y *= 0.6;
        soundFX.playNetHit();
      }
    }

    // Tabletop bounce
    const onTableXZ = Math.abs(game.ballPos.x) <= halfW && Math.abs(game.ballPos.z) <= halfL;
    if (
      onTableXZ &&
      game.ballVel.y < 0 &&
      game.ballPos.y - BALL_RADIUS <= TABLE_HEIGHT &&
      game.ballPos.y >= TABLE_HEIGHT - 0.08
    ) {
      game.ballPos.y = TABLE_HEIGHT + BALL_RADIUS;
      game.ballVel.y = Math.abs(game.ballVel.y) * TABLE_RESTITUTION;
      soundFX.playTableBounce(game.ballVel.length());

      const onAiHalf = game.ballPos.z < 0;
      if (game.lastHitter === 'player') {
        if (onAiHalf) {
          if (game.bouncedOnAiSide) {
            awardPoint('player', 'Двоен отскок при AI');
            return;
          }
          game.bouncedOnAiSide = true;
        } else {
          awardPoint('ai', 'Топчето удари твоята половина');
          return;
        }
      } else if (game.lastHitter === 'ai') {
        if (!onAiHalf) {
          if (game.bouncedOnPlayerSide) {
            awardPoint('ai', 'Двоен отскок при теб');
            return;
          }
          game.bouncedOnPlayerSide = true;
        } else {
          awardPoint('player', 'Грешка на AI');
          return;
        }
      }
    }

    // Floor or out-of-bounds
    if (game.ballPos.y <= BALL_RADIUS) {
      game.ballPos.y = BALL_RADIUS;
      game.ballVel.y = Math.abs(game.ballVel.y) * FLOOR_RESTITUTION;
      soundFX.playTableBounce(1.5);

      if (game.lastHitter === 'player') {
        awardPoint(game.bouncedOnAiSide ? 'player' : 'ai', game.bouncedOnAiSide ? 'AI не успя да върне' : 'Аут');
      } else {
        awardPoint(game.bouncedOnPlayerSide ? 'ai' : 'player', game.bouncedOnPlayerSide ? 'Пропусна топчето' : 'AI удари в аут');
      }
      return;
    }

    if (Math.abs(game.ballPos.z) > 3.1 || Math.abs(game.ballPos.x) > 2.4) {
      if (game.lastHitter === 'player') {
        awardPoint(game.bouncedOnAiSide ? 'player' : 'ai', game.bouncedOnAiSide ? 'AI не успя да върне' : 'Аут');
      } else {
        awardPoint(game.bouncedOnPlayerSide ? 'ai' : 'player', game.bouncedOnPlayerSide ? 'Пропусна топчето' : 'AI удари в аут');
      }
      return;
    }
  }
}

// === Main Render Loop ===
let lastTime = performance.now();

renderer.setAnimationLoop((now) => {
  const dt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000));
  lastTime = now;

  if (renderer.xr.isPresenting) {
    pollXRButtons();
  }

  updatePlayerPaddle(dt);
  updateAI(dt);
  stepPhysics(dt);

  // Sync ball visual & table shadow marker
  ballMesh.position.copy(game.ballPos);
  const overTable =
    Math.abs(game.ballPos.x) <= TABLE_WIDTH / 2 &&
    Math.abs(game.ballPos.z) <= TABLE_LENGTH / 2 &&
    game.ballPos.y >= TABLE_HEIGHT;
  ballShadowMarker.visible = game.ballActive && overTable;
  if (ballShadowMarker.visible) {
    ballShadowMarker.position.set(game.ballPos.x, TABLE_HEIGHT + 0.002, game.ballPos.z);
    const scale = THREE.MathUtils.clamp(1.2 - (game.ballPos.y - TABLE_HEIGHT) * 0.6, 0.45, 1.1);
    ballShadowMarker.scale.setScalar(scale);
  }

  // Update speed readout in HUD
  diagSpeedEl.textContent = game.ballActive ? `${game.ballVel.length().toFixed(1)} m/s` : '0.0 m/s';

  renderer.render(scene, camera);
});

// Initialize UI
ballMesh.position.copy(game.ballPos);
updateDiagnostics();
updateScoreUI();
setStatus('Натисни Space или кликни за сервис!');
