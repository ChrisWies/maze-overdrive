/**
 * MazeOverdrive — Phase 2 Main Bootstrapper
 * Wires balanceConfig, weaponsRegistry, mazeGenerator, worldRenderer,
 * playerController, weapons, and minimap.
 */

import * as balanceConfig from './config/balanceConfig.js';
import * as weaponsRegistry from './config/weaponsRegistry.js';
import * as mazeGenerator from './world/mazeGenerator.js';
import * as worldRenderer from './world/worldRenderer.js';
import * as playerController from './gameplay/playerController.js';
import * as weapons from './gameplay/weapons.js';
import * as minimap from './ui/minimap.js';

const TILE_LABELS = {
  concrete: 'Stahlbeton',
  soft: 'Sandstein',
  brick: 'Roter Ziegel',
  basalt: 'Panzer-Basalt',
  magnet: 'Magnet-Stein',
  half: 'Halbhohe Deckung',
  crate: 'Vorrats-Kiste',
};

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
  statDestroyed: document.getElementById('stat-destroyed'),
  statRicochets: document.getElementById('stat-ricochets'),
  statHp: document.getElementById('stat-hp'),
  hpBarFill: document.getElementById('hp-bar-fill'),
  hitVignette: document.getElementById('hit-vignette'),
  crosshair: document.getElementById('crosshair'),
  targetInfo: document.getElementById('target-info'),
  hudToast: document.getElementById('hud-toast'),
  ricochetBadge: document.getElementById('ricochet-badge'),
  weaponSlots: Array.from(document.querySelectorAll('.weapon-slot')),
  ammoClub: document.getElementById('ammo-club'),
  ammoPistol: document.getElementById('ammo-pistol'),
  ammoMg: document.getElementById('ammo-mg'),
  ammoLaser: document.getElementById('ammo-laser'),
};

let levelData = null;
let paused = true;
let lastTime = 0;
let fpsAccMs = 0;
let fpsFrames = 0;
let telemetryTimer = 0;
let currentFps = 0;
let currentFrameMs = 0;
let toastTimer = 0;

function showToast(msg, isWarn = false, duration = 2.0) {
  if (!ui.hudToast || !msg) return;
  ui.hudToast.textContent = msg;
  ui.hudToast.classList.toggle('is-warn', isWarn);
  ui.hudToast.classList.add('is-visible');
  toastTimer = duration;
}

function setPaused(nextPaused) {
  paused = nextPaused;
  ui.menuOverlay.classList.toggle('is-open', paused);
  if (paused) {
    weapons.setFiring(false);
    playerController.clearInputs();
    playerController.exitLock();
  }
}

function updateCombatHud(playerState, weaponsState) {
  // Vitality HP bar & hit vignette
  const hp = Math.round(playerState.hp);
  const maxHp = Math.round(playerState.maxHp);
  const hpPct = maxHp > 0 ? Math.max(0, Math.min(100, (playerState.hp / playerState.maxHp) * 100)) : 0;
  ui.statHp.textContent = `${hp} / ${maxHp}`;
  ui.hpBarFill.style.width = `${hpPct}%`;
  ui.hpBarFill.classList.toggle('is-low', hpPct <= 30);

  const hitDur = balanceConfig.WEAPONS_CONFIG.hitFlashDuration || 0.35;
  ui.hitVignette.style.opacity = playerState.lastHitTimer > 0
    ? String(Math.min(1, (playerState.lastHitTimer / hitDur) * 0.9))
    : '0';

  // Weapon bar active state & ammo
  for (const btn of ui.weaponSlots) {
    const slot = Number(btn.dataset.slot);
    btn.classList.toggle('is-active', slot === weaponsState.activeSlot);
  }
  ui.ammoClub.textContent = '∞';
  ui.ammoPistol.textContent = String(Math.floor(weaponsState.ammo.pistol ?? 0));
  ui.ammoMg.textContent = String(Math.floor(weaponsState.ammo.mg ?? 0));
  ui.ammoLaser.textContent = String(Math.floor(weaponsState.ammo.laser ?? 0));

  // Crosshair & target readout
  const target = weaponsState.targetInfo;
  const preview = weaponsState.ricochetPreview;
  const selfRisk = Boolean(preview?.selfHitRisk);
  const isConcretePreview = Boolean(preview?.active);

  ui.crosshair.classList.toggle('is-concrete', isConcretePreview && !selfRisk);
  ui.crosshair.classList.toggle('is-danger', selfRisk);
  ui.ricochetBadge.classList.toggle('is-visible', isConcretePreview);
  ui.ricochetBadge.classList.toggle('is-danger', selfRisk);
  ui.ricochetBadge.textContent = selfRisk ? 'EIGENTREFFER!' : 'RICOCHET 3×';

  if (target && target.dist <= 32 && !paused && !minimap.isOverviewOpen()) {
    const label = TILE_LABELS[target.tileName] || target.tileName;
    let text = `${label} · ${Math.ceil(target.hp)}/${target.maxHp} HP`;
    if (target.isConcrete) {
      text = selfRisk
        ? `${label} · Querschläger trifft dich!`
        : `${label} · 3× Abpraller`;
    } else if (target.isCrate) {
      text = `${label} · Nur Laserkeule [1]`;
    }
    ui.targetInfo.textContent = text;
    ui.targetInfo.classList.add('is-visible');
    ui.targetInfo.classList.toggle('is-concrete', target.isConcrete && !selfRisk);
    ui.targetInfo.classList.toggle('is-danger', selfRisk);
    ui.targetInfo.classList.toggle('is-crate', target.isCrate);
  } else {
    ui.targetInfo.classList.remove('is-visible', 'is-concrete', 'is-danger', 'is-crate');
  }

  ui.statDestroyed.textContent = String(weaponsState.stats.blocksDestroyed);
  ui.statRicochets.textContent = String(weaponsState.stats.ricochets);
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

function handlePlayerHit(dmg, meta = {}) {
  const res = playerController.applyDamage(dmg, meta);
  if (meta.source === 'ricochet') {
    showToast(`Querschläger-Eigentraffer! -${dmg} HP`, true, 1.4);
  }
  if (res.zeroHp) {
    showToast('Lebenspunkte bei 0 — Respawn mit vollen HP!', true, 2.4);
    playerController.resetHp();
    if (levelData?.spawn) {
      const s = playerController.getState();
      playerController.importState({
        ...s,
        x: levelData.spawn.x,
        y: levelData.spawn.y ?? 0,
        z: levelData.spawn.z,
        yaw: levelData.spawn.yaw ?? 0,
        hp: s.maxHp,
      });
    }
  }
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
  weapons.init(levelData, { includeP2Showcase: true });
  minimap.setLevel(levelData);
  minimap.toggleOverview(false);

  const playerState = playerController.getState();
  const weaponsState = weapons.getState();
  playerController.syncCamera(worldRenderer.getCamera());
  minimap.update(0, { playerState });
  worldRenderer.update(0.016, { playerState, weaponsState });
  updateTelemetryDom(playerState, worldRenderer.getRenderStats());
  updateCombatHud(playerState, weaponsState);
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
      weapons.setFiring(false);
      minimap.toggleOverview();
      minimap.update(0, { playerState: playerController.getState() });
      updateTelemetryDom(playerController.getState(), worldRenderer.getRenderStats());
    },
    onFireStart: () => {
      if (paused || minimap.isOverviewOpen()) return;
      playerController.requestLock();
      weapons.setFiring(true);
    },
    onFireEnd: () => {
      weapons.setFiring(false);
    },
    onSelectSlot: (slot) => {
      weapons.selectSlot(slot);
      updateCombatHud(playerController.getState(), weapons.getState());
    },
    onCycleWeapon: (delta) => {
      weapons.cycleWeapon(delta);
      updateCombatHud(playerController.getState(), weapons.getState());
    },
  });

  for (const btn of ui.weaponSlots) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const slot = Number(btn.dataset.slot);
      weapons.selectSlot(slot);
      updateCombatHud(playerController.getState(), weapons.getState());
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

  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) {
      ui.hudToast.classList.remove('is-visible');
    }
  }

  const activeInputAllowed = !paused && !minimap.isOverviewOpen();
  const playerState = playerController.update(dt, { paused: !activeInputAllowed });
  playerController.syncCamera(worldRenderer.getCamera());

  const aimRay = playerController.getAimRay();
  const weaponEvents = weapons.update(dt, {
    levelData,
    playerState,
    aimRay,
    paused: !activeInputAllowed,
    onPlayerHit: handlePlayerHit,
  });

  if (weaponEvents.notices?.length > 0) {
    showToast(weaponEvents.notices[0], false, 2.0);
  }

  const freshPlayerState = playerController.getState();
  const weaponsState = weapons.getState();
  minimap.update(dt, { playerState: freshPlayerState });
  worldRenderer.update(dt, {
    playerState: freshPlayerState,
    weaponsState,
    weaponEvents,
  });

  updateCombatHud(freshPlayerState, weaponsState);

  if (telemetryTimer >= 250) {
    currentFrameMs = fpsAccMs / Math.max(1, fpsFrames);
    currentFps = currentFrameMs > 0 ? 1000 / currentFrameMs : 0;
    fpsAccMs = 0;
    fpsFrames = 0;
    telemetryTimer = 0;
    updateTelemetryDom(freshPlayerState, worldRenderer.getRenderStats());
  }
}

function boot() {
  balanceConfig.init();
  weaponsRegistry.init();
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
    version: '0.2.0-p2',
    getState: () => ({
      paused,
      overviewOpen: minimap.isOverviewOpen(),
      seed: levelData?.seed,
      spawn: levelData?.spawn,
      player: playerController.getState(),
      weapons: weapons.getState(),
      stance: playerController.getStanceLabel(),
      renderStats: worldRenderer.getRenderStats(),
      exploredRatio: minimap.getExploredRatio(),
    }),
    loadLevel,
    setPaused,
    toggleOverview: (force) => minimap.toggleOverview(force),
    modules: {
      balanceConfig,
      weaponsRegistry,
      mazeGenerator,
      worldRenderer,
      playerController,
      weapons,
      minimap,
    },
  };

  requestAnimationFrame(frame);
}

boot();
