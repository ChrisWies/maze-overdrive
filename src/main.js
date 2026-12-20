/**
 * MazeOverdrive — Phase 1 Main Bootstrapper
 * Wires balanceConfig, mazeGenerator, worldRenderer, playerController, and minimap.
 */

import * as balanceConfig from './config/balanceConfig.js';
import * as mazeGenerator from './world/mazeGenerator.js';
import * as worldRenderer from './world/worldRenderer.js';
import * as playerController from './gameplay/playerController.js';
import * as minimap from './ui/minimap.js';

const ui = {
  canvasHost: document.getElementById('game-canvas-host'),
  menuOverlay: document.getElementById('menu-overlay'),
  seedInput: document.getElementById('seed-input'),
  btnRandomSeed: document.getElementById('btn-random-seed'),
  btnLoadSeed: document.getElementById('btn-load-seed'),
  btnPlay: document.getElementById('btn-play'),
  btnCloseOverview: document.getElementById('btn-close-overview'),
  minimapCanvas: document.getElementById('minimap-canvas'),
  overviewCanvas: document.getElementById('overview-canvas'),
  overviewModal: document.getElementById('overview-modal'),
  floorTab: document.getElementById('floor-tab'),
  overviewFloorLabel: document.getElementById('overview-floor-label'),
  overviewSeed: document.getElementById('overview-seed'),
  overviewExplored: document.getElementById('overview-explored'),
  statFps: document.getElementById('stat-fps'),
  statFrame: document.getElementById('stat-frame'),
  statDraws: document.getElementById('stat-draws'),
  statChunks: document.getElementById('stat-chunks'),
  statSeed: document.getElementById('stat-seed'),
  statFloor: document.getElementById('stat-floor'),
  statPos: document.getElementById('stat-pos'),
  statStance: document.getElementById('stat-stance'),
  statExplored: document.getElementById('stat-explored'),
};

let levelData = null;
let paused = true;
let lastTime = 0;
let fpsAccMs = 0;
let fpsFrames = 0;
let telemetryTimer = 0;
let currentFps = 0;
let currentFrameMs = 0;

function setPaused(nextPaused) {
  paused = nextPaused;
  ui.menuOverlay.classList.toggle('is-open', paused);
  if (paused) {
    playerController.clearInputs();
    playerController.exitLock();
  }
}

function updateTelemetryDom(playerState, stats) {
  const floorLabel = balanceConfig.FLOOR_COLORS[playerState.floorIndex]?.label ?? `E${playerState.floorIndex + 1}`;
  const grid = balanceConfig.worldToGrid(playerState.x, playerState.z);
  const exploredPct = `${Math.round(minimap.getExploredRatio(playerState.floorIndex) * 100)}%`;

  ui.statFps.textContent = currentFps > 0 ? String(Math.round(currentFps)) : '--';
  ui.statFrame.textContent = currentFrameMs > 0 ? `${currentFrameMs.toFixed(1)} ms` : '-- ms';
  ui.statDraws.textContent = String(stats.drawCalls);
  ui.statChunks.textContent = `${stats.visibleChunks}/${stats.totalChunks}`;
  ui.statSeed.textContent = levelData.seed;
  ui.statFloor.textContent = floorLabel;
  ui.statPos.textContent = `${grid.gx}, ${grid.gz}`;
  ui.statStance.textContent = playerController.getStanceLabel();
  ui.statExplored.textContent = exploredPct;

  ui.overviewFloorLabel.textContent = floorLabel;
  ui.overviewSeed.textContent = levelData.seed;
  ui.overviewExplored.textContent = exploredPct;
}

function loadLevel(seedStr) {
  const cleaned = (seedStr || '').trim() || mazeGenerator.formatCampaignSeed(1, 1);
  levelData = mazeGenerator.init({ worldId: 1, level: 1, difficulty: 'medium', seed: cleaned });
  ui.seedInput.value = levelData.seed;

  if (!worldRenderer.getDomElement()) {
    worldRenderer.init(ui.canvasHost, levelData);
  } else {
    worldRenderer.rebuildLevel(levelData);
  }

  playerController.init(levelData);
  minimap.setLevel(levelData);
  minimap.toggleOverview(false);

  const playerState = playerController.getState();
  playerController.syncCamera(worldRenderer.getCamera());
  minimap.update(0, { playerState });
  worldRenderer.update(0.016, { playerState });
  updateTelemetryDom(playerState, worldRenderer.getRenderStats());
}

function bindEvents() {
  const domEl = worldRenderer.getDomElement();
  playerController.bindDom(domEl, {
    isPaused: () => paused || minimap.isOverviewOpen(),
    onEscape: () => {
      if (minimap.isOverviewOpen()) {
        minimap.toggleOverview(false);
        return;
      }
      setPaused(!paused);
    },
    onToggleOverview: () => {
      minimap.toggleOverview();
      minimap.update(0, { playerState: playerController.getState() });
      updateTelemetryDom(playerController.getState(), worldRenderer.getRenderStats());
    },
    onPointerLockChange: (locked) => {
      if (!locked && !paused && !minimap.isOverviewOpen()) {
        // Keep playing gracefully without hard-locking users out of mouse-drag / Q/E look
      }
    },
  });

  if (domEl) {
    domEl.addEventListener('click', () => {
      if (!paused && !minimap.isOverviewOpen()) {
        playerController.requestLock();
      }
    });
  }

  ui.btnPlay.addEventListener('click', () => {
    setPaused(false);
    minimap.toggleOverview(false);
    playerController.requestLock();
  });

  ui.btnRandomSeed.addEventListener('click', () => {
    ui.seedInput.value = mazeGenerator.createRandomSeed();
  });

  ui.btnLoadSeed.addEventListener('click', () => {
    loadLevel(ui.seedInput.value);
  });

  ui.seedInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      loadLevel(ui.seedInput.value);
    }
  });

  ui.btnCloseOverview.addEventListener('click', () => {
    minimap.toggleOverview(false);
  });
}

function frame(now) {
  requestAnimationFrame(frame);
  if (lastTime === 0) lastTime = now;
  const rawDtMs = now - lastTime;
  lastTime = now;
  const dt = Math.min(rawDtMs / 1000, 0.05);

  fpsAccMs += rawDtMs;
  fpsFrames += 1;
  telemetryTimer += rawDtMs;

  const activeInputAllowed = !paused && !minimap.isOverviewOpen();
  const playerState = playerController.update(dt, { paused: !activeInputAllowed });
  playerController.syncCamera(worldRenderer.getCamera());
  minimap.update(dt, { playerState });
  worldRenderer.update(dt, { playerState });

  if (telemetryTimer >= 250) {
    currentFrameMs = fpsAccMs / Math.max(1, fpsFrames);
    currentFps = currentFrameMs > 0 ? 1000 / currentFrameMs : 0;
    fpsAccMs = 0;
    fpsFrames = 0;
    telemetryTimer = 0;
    updateTelemetryDom(playerState, worldRenderer.getRenderStats());
  }
}

function boot() {
  balanceConfig.init();
  minimap.init(
    {
      minimapCanvas: ui.minimapCanvas,
      overviewCanvas: ui.overviewCanvas,
      overviewModal: ui.overviewModal,
      floorTabEl: ui.floorTab,
    },
    null,
  );

  const initialSeed = mazeGenerator.formatCampaignSeed(1, 1);
  loadLevel(initialSeed);
  bindEvents();

  // Read-only / inspection handle for automated browser verification and future DevTools
  window.__MAZE_OVERDRIVE__ = {
    version: '0.1.0-p1',
    getState: () => ({
      paused,
      overviewOpen: minimap.isOverviewOpen(),
      seed: levelData?.seed,
      spawn: levelData?.spawn,
      player: playerController.getState(),
      stance: playerController.getStanceLabel(),
      renderStats: worldRenderer.getRenderStats(),
      exploredRatio: minimap.getExploredRatio(),
    }),
    loadLevel,
    setPaused,
    toggleOverview: (force) => minimap.toggleOverview(force),
    modules: {
      balanceConfig,
      mazeGenerator,
      worldRenderer,
      playerController,
      minimap,
    },
  };

  requestAnimationFrame(frame);
}

boot();
