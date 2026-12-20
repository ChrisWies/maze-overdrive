/**
 * MazeOverdrive — Phase 3 Main Bootstrapper
 * Wires all ES modules: balanceConfig, weaponsRegistry, mazeGenerator, worldRenderer,
 * playerController, weapons, botManager, items, audio, minimap, and ui.
 */

import * as balanceConfig from './config/balanceConfig.js';
import * as weaponsRegistry from './config/weaponsRegistry.js';
import * as mazeGenerator from './world/mazeGenerator.js';
import * as worldRenderer from './world/worldRenderer.js';
import * as playerController from './gameplay/playerController.js';
import * as weapons from './gameplay/weapons.js';
import * as botManager from './gameplay/botManager.js';
import * as items from './gameplay/items.js';
import * as audio from './audio/audio.js';
import * as minimap from './ui/minimap.js';
import * as ui from './ui/ui.js';
import * as devMode from './tools/devMode.js';

let levelData = null;
let paused = true;
let lastTime = 0;
let fpsAccMs = 0;
let fpsFrames = 0;
let telemetryTimer = 0;
let currentFps = 0;
let currentFrameMs = 0;

let activeWorldId = 1;
let activeLevelNum = 1;
let activeDifficulty = 'medium';
let retriesLeft = balanceConfig.CORE_LOOP_CONFIG.maxLevelRetries ?? 3;
let savedSkillXp = 0;
let savedSkillScore = 0;

function setPaused(nextPaused) {
  paused = Boolean(nextPaused);
  ui.setMenuOpen(paused && items.getState().phase === 'playing');
  if (paused) {
    weapons.setFiring(false);
    playerController.clearInputs();
    playerController.exitLock();
  }
}

function handleToggleMute() {
  audio.unlock();
  const muted = audio.toggleMute();
  ui.syncMuteButtons(muted);
  ui.showToast(muted ? 'Ton stummgeschaltet' : 'Ton aktiviert', false, 1.2);
}

function handleToggleDevMode(force) {
  const isOpen = devMode.toggle(force);
  if (isOpen) {
    weapons.setFiring(false);
    playerController.clearInputs();
    playerController.exitLock();
  }
  return isOpen;
}

function handleToggleCheats() {
  return devMode.toggleCheats({ playerController, weapons });
}

function handleRevealMap() {
  if (!levelData?.floors) return;
  const { TILE } = balanceConfig;
  for (const floor of levelData.floors) {
    floor.explored.fill(1);
    let walkable = 0;
    for (let i = 0; i < floor.cells.length; i++) {
      if (floor.cells[i] === TILE.EMPTY) walkable++;
    }
    floor.exploredCount = floor.totalWalkableCount || walkable;
  }
  minimap.update(0, {
    playerState: playerController.getState(),
    botsState: botManager.getState(),
    itemsState: items.getState(),
  });
}

function handlePlayerHit(dmg, meta = {}) {
  const res = playerController.applyDamage(dmg, meta);
  audio.playPlayerHit(dmg >= 14);
  if (meta.source === 'ricochet') {
    ui.showToast(`Querschläger-Eigentreffer! -${Math.round(dmg)} HP`, true, 1.4);
  }
  if (res.zeroHp && items.getState().phase === 'playing') {
    items.setPhase('dead');
    playerController.setDead(true);
    weapons.setFiring(false);
    playerController.clearInputs();
    playerController.exitLock();
    audio.playPlayerDeath();
    audio.setMusicMode('off');
    ui.showGameOver({
      cause: 'dead',
      retriesLeft,
      stats: botManager.getState().stats,
      itemsState: items.getState(),
      playerState: playerController.getState(),
    });
  }
}

function handleBotHit(botId, dmg, meta = {}) {
  const res = botManager.damageBot(botId, dmg, meta);
  if (res.killed) {
    const gained = playerController.addXp(res.xp);
    audio.playBotDestroyed(res.botType, res.point, playerController.getState());
    if (res.dropAmmo) {
      const kind = res.dropAmmo.weaponId === 'laser'
        ? 'ammo_laser'
        : res.dropAmmo.weaponId === 'pistol'
          ? 'ammo_pistol'
          : 'ammo_mg';
      items.spawnDrop({
        kind,
        x: res.point.x,
        y: 0,
        z: res.point.z,
        floorIndex: res.floorIndex ?? 0,
        payload: { weaponId: res.dropAmmo.weaponId, ammo: { [res.dropAmmo.weaponId]: res.dropAmmo.amount } },
      });
    }
    if (res.dropMedkit) {
      items.spawnDrop({
        kind: 'medkit_small',
        x: res.point.x + 0.45,
        y: 0,
        z: res.point.z,
        floorIndex: res.floorIndex ?? 0,
        payload: { heal: res.dropMedkit.heal },
      });
    }
    const label = res.botType === 'elite' ? 'ELITE' : res.botType === 'hunter' ? 'HUNTER' : 'SCOUT';
    ui.showToast(`${label} eliminiert! +${gained} XP${res.headshot ? ' (Kopftreffer!)' : ''}`, false, 1.8);
  }
  return res;
}

function handleSpawnerHit(spawnerId, dmg) {
  const res = botManager.damageSpawner(spawnerId, dmg);
  if (res.destroyed) {
    const gained = playerController.addXp(res.xp);
    audio.playBotDestroyed('elite', res.point, playerController.getState());
    if (res.ammoDrop) {
      items.spawnDrop({
        kind: 'ammo_mg',
        x: res.point.x,
        y: 0,
        z: res.point.z,
        floorIndex: res.floorIndex ?? 0,
        payload: { weaponId: 'mg', ammo: { ...res.ammoDrop } },
      });
    }
    ui.showToast(`Bot-Zentrale zerstört! +${gained} XP (+Munition)`, false, 2.4);
  }
  return res;
}

function handleInteractSwitch() {
  if (!levelData || paused || devMode.isOpen() || minimap.isOverviewOpen() || items.getState().phase !== 'playing') {
    return false;
  }
  const ps = playerController.getState();
  const radius = balanceConfig.getBalanceValue(
    'VERTICAL_CONFIG.switchInteractRadius',
    balanceConfig.VERTICAL_CONFIG.switchInteractRadius,
  );
  const near = mazeGenerator.findNearbySwitchStair(ps.x, ps.z, ps.floorIndex, radius, levelData);
  if (!near || near.stair.active) return false;
  const res = mazeGenerator.activateSwitchStair(near.stair.id, levelData);
  if (res.activated) {
    audio.playSwitchActivate();
    items.invalidateCompassCache();
    ui.showToast('Schalter-Podest aktiviert! Treppe eingerastet', false, 2.2);
    return true;
  }
  return false;
}

function handleSwitchActivateByShot(switchId) {
  const res = mazeGenerator.activateSwitchStair(switchId, levelData);
  if (res.activated) {
    audio.playSwitchActivate();
    items.invalidateCompassCache();
  }
  return res;
}

function loadLevel(seedStr, opts = {}) {
  const cleaned = (seedStr || '').trim() || mazeGenerator.formatCampaignSeed(activeWorldId, activeLevelNum);
  const parsed = mazeGenerator.parseCampaignSeed(cleaned);
  if (opts.worldId !== undefined) activeWorldId = opts.worldId;
  else if (parsed) activeWorldId = parsed.worldId;
  if (opts.level !== undefined) activeLevelNum = opts.level;
  else if (parsed) activeLevelNum = parsed.level;
  if (opts.difficulty) activeDifficulty = opts.difficulty;
  else activeDifficulty = ui.getDifficultyValue() || activeDifficulty;

  if (opts.resetRetries !== false) {
    retriesLeft = balanceConfig.CORE_LOOP_CONFIG.maxLevelRetries ?? 3;
  }

  levelData = mazeGenerator.generateLevel({
    worldId: opts.worldId ?? parsed?.worldId ?? activeWorldId,
    level: opts.level ?? parsed?.level ?? activeLevelNum,
    difficulty: activeDifficulty,
    seed: cleaned,
  });

  ui.setSeedInputValue(levelData.seed);
  ui.setDifficultyValue(activeDifficulty);
  ui.hideEndModals();

  if (!worldRenderer.getDomElement()) {
    worldRenderer.init(document.getElementById('game-canvas-host'), levelData);
  } else {
    worldRenderer.rebuildLevel(levelData);
  }

  playerController.init(levelData);
  // Carry XP/score from previous level unless explicitly reset
  if (opts.resetProgress) {
    savedSkillXp = 0;
    savedSkillScore = 0;
  }
  if (savedSkillXp > 0 || savedSkillScore > 0) {
    const ps = playerController.getState();
    playerController.importState({ ...ps, xp: savedSkillXp, score: savedSkillScore });
  }

  weapons.init(levelData, { includeP2Showcase: true });
  items.init(levelData);
  botManager.init(levelData);
  minimap.setLevel(levelData);
  minimap.toggleOverview(false);
  audio.setMusicMode('explore');

  const ps = playerController.getState();
  const ws = weapons.getState();
  const bs = botManager.getState();
  const is = items.getState();
  const compassTarget = items.getCompassTarget(ps, levelData);
  playerController.syncCamera(worldRenderer.getCamera());
  minimap.update(0, { playerState: ps, botsState: bs, itemsState: is, compassTarget });
  worldRenderer.update(0.016, { playerState: ps, weaponsState: ws, botsState: bs, itemsState: is });
  ui.update(0, {
    playerState: ps,
    weaponsState: ws,
    itemsState: is,
    compassTarget,
    nearbySwitch: null,
    paused,
    overviewOpen: minimap.isOverviewOpen(),
  });
  ui.updateTelemetry({
    levelData,
    playerState: ps,
    renderStats: worldRenderer.getRenderStats(),
    exploredRatio: minimap.getExploredRatio(ps.floorIndex),
    fps: currentFps,
    frameMs: currentFrameMs,
    botsState: bs,
    retriesLeft,
  });
}

function handleRetryLevel() {
  audio.unlock();
  if (retriesLeft <= 0) {
    ui.showToast('Keine Versuche mehr — starte Neues Spiel!', true, 2.0);
    handleNewGame();
    return;
  }
  retriesLeft -= 1;
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  loadLevel(levelData.seed, {
    worldId: levelData.worldId,
    level: levelData.level,
    difficulty: activeDifficulty,
    resetRetries: false,
  });
  setPaused(false);
  playerController.requestLock();
  ui.showToast(`Level neu gestartet (${retriesLeft}/3 Versuche übrig)`, false, 2.0);
}

function handleNewGame() {
  audio.unlock();
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  activeWorldId = 1;
  activeLevelNum = 1;
  loadLevel(mazeGenerator.formatCampaignSeed(1, 1), {
    worldId: 1,
    level: 1,
    difficulty: activeDifficulty,
    resetRetries: true,
    resetProgress: true,
  });
  setPaused(false);
  playerController.requestLock();
}

function handleNextLevel() {
  audio.unlock();
  const ps = playerController.getState();
  savedSkillXp = ps.xp;
  savedSkillScore = ps.score;
  activeLevelNum = Math.min(100, (levelData?.level ?? activeLevelNum) + 1);
  activeWorldId = levelData?.worldId ?? activeWorldId;
  const nextSeed = mazeGenerator.formatCampaignSeed(activeWorldId, activeLevelNum);
  loadLevel(nextSeed, {
    worldId: activeWorldId,
    level: activeLevelNum,
    difficulty: activeDifficulty,
    resetRetries: true,
    resetProgress: false,
  });
  setPaused(false);
  playerController.requestLock();
  const fl = levelData.floors[0];
  ui.showToast(`Level ${activeLevelNum} gestartet (${fl.w}×${fl.h})`, false, 2.2);
}

function bindEvents() {
  const domEl = worldRenderer.getDomElement();
  playerController.bindDom(domEl, {
    isPaused: () => paused || devMode.isOpen() || minimap.isOverviewOpen() || items.getState().phase !== 'playing',
    onPointerLockChange: (locked) => {
      if (!locked && !paused && !devMode.isOpen() && !minimap.isOverviewOpen() && items.getState().phase === 'playing') {
        setPaused(true);
      }
    },
    onEscape: () => {
      if (devMode.isOpen()) {
        handleToggleDevMode(false);
        return;
      }
      if (items.getState().phase !== 'playing') return;
      if (minimap.isOverviewOpen()) {
        minimap.toggleOverview(false);
        return;
      }
      setPaused(!paused);
    },
    onToggleOverview: () => {
      if (devMode.isOpen() || items.getState().phase !== 'playing') return;
      weapons.setFiring(false);
      const isOpen = minimap.toggleOverview();
      if (isOpen) {
        playerController.clearInputs();
        playerController.exitLock();
      }
      const ps = playerController.getState();
      minimap.update(0, {
        playerState: ps,
        botsState: botManager.getState(),
        itemsState: items.getState(),
        compassTarget: items.getCompassTarget(ps, levelData),
      });
    },
    onFireStart: () => {
      audio.unlock();
      if (paused || devMode.isOpen() || minimap.isOverviewOpen() || items.getState().phase !== 'playing') return;
      playerController.requestLock();
      weapons.setFiring(true);
    },
    onFireEnd: () => {
      weapons.setFiring(false);
    },
    onSelectSlot: (slot) => {
      if (devMode.isOpen()) return;
      weapons.selectSlot(slot);
    },
    onCycleWeapon: (delta) => {
      if (devMode.isOpen()) return;
      weapons.cycleWeapon(delta);
    },
    onInteract: handleInteractSwitch,
  });

  const btnDevMenu = document.getElementById('btn-devmode-menu');
  if (btnDevMenu) {
    btnDevMenu.addEventListener('click', () => handleToggleDevMode(true));
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.code === 'F2' || e.key === 'F2') && !e.repeat) {
        e.preventDefault();
        handleToggleDevMode();
        return;
      }
      if (
        e.ctrlKey &&
        e.altKey &&
        !e.shiftKey &&
        (e.code === 'KeyC' || e.key === 'c' || e.key === 'C') &&
        !e.repeat
      ) {
        e.preventDefault();
        handleToggleCheats();
        return;
      }
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyN' && !e.repeat) {
        handleToggleMute();
      }
    },
    { capture: true },
  );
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

  const isStatePlaying = items.getState().phase === 'playing';
  const activeInputAllowed = !paused && !devMode.isOpen() && !minimap.isOverviewOpen() && isStatePlaying;

  if (activeInputAllowed) {
    mazeGenerator.update(dt);
  }

  // 1. Player update + footstep/ladder sound + fall-hole landing damage
  const playerState = playerController.update(dt, { paused: !activeInputAllowed && !playerController.getState().dead });
  if (activeInputAllowed) {
    playerController.resolveEntityCollisions(botManager.getCollidableEntities());
  }
  const stepEv = playerController.consumeStepEvent();
  if (stepEv && activeInputAllowed) {
    if (stepEv.ladder) audio.playLadderStep();
    else audio.playPlayerStep(stepEv.crouched);
  }
  const fallEv = playerController.consumeFallEvent();
  if (fallEv && activeInputAllowed) {
    audio.playFallLand(true);
    handlePlayerHit(fallEv.damage, { source: 'fall' });
    ui.showToast(`Fallloch! -${Math.round(fallEv.damage)} HP`, true, 1.8);
  }
  playerController.syncCamera(worldRenderer.getCamera());

  // 2. Weapons update (checks bots, spawner hit cylinders & switch pedestals!)
  const aimRay = playerController.getAimRay();
  const weaponEvents = weapons.update(dt, {
    levelData,
    playerState: playerController.getState(),
    aimRay,
    paused: !activeInputAllowed,
    bots: botManager.getHitTargets(playerState.floorIndex),
    spawners: botManager.getSpawnerHitTargets(playerState.floorIndex),
    onBotHit: handleBotHit,
    onSpawnerHit: handleSpawnerHit,
    onPlayerHit: handlePlayerHit,
    onSwitchActivate: handleSwitchActivateByShot,
  });

  // Weapon audio triggers
  for (const s of weaponEvents.shotsFired || []) {
    audio.playWeaponFire(s.weaponId);
  }
  for (const b of weaponEvents.concreteBounces || []) {
    audio.playRicochet(b.point, playerState);
  }
  if (weaponEvents.wallDestroyed?.length > 0) {
    audio.playWallHit(true, weaponEvents.wallDestroyed[0].point, playerState);
    items.invalidateCompassCache();
  } else if (weaponEvents.wallHits?.length > 0) {
    audio.playWallHit(false, weaponEvents.wallHits[0].point, playerState);
  }
  if (weaponEvents.notices?.length > 0) {
    ui.showToast(weaponEvents.notices[0], false, 2.0);
  }

  // 3. Items / Cores / Countdown update
  const itemEvents = items.update(dt, {
    playerState: playerController.getState(),
    paused: !activeInputAllowed,
    onHeal: (amt) => playerController.heal(amt),
    onAddShield: (amt, cap) => playerController.addShield(amt, cap),
    onRefillAmmo: (map) => {
      weapons.refillAmmo(map);
      return true;
    },
    onAddXp: (amt, bonus) => playerController.addXp(amt, bonus),
  });

  for (const c of itemEvents.coresCollected || []) {
    audio.playPickup('core', c.index);
  }
  for (const _p of itemEvents.pickupsCollected || []) {
    audio.playPickup('item');
  }
  for (const _d of itemEvents.dispensersUsed || []) {
    audio.playPickup('dispenser');
  }
  if (itemEvents.trackerPing) {
    ui.triggerTrackerLed();
    audio.playTrackerPing(itemEvents.trackerPing.intensity);
  }
  if (itemEvents.countdownStarted) {
    audio.setMusicMode('countdown');
  }
  if (itemEvents.notices?.length > 0) {
    ui.showToast(itemEvents.notices[0], itemEvents.countdownStarted || itemEvents.mazeExploded, 2.6);
  }
  if (itemEvents.mazeExploded) {
    playerController.setDead(true);
    playerController.triggerScreenShake(0.6);
    weapons.setFiring(false);
    playerController.clearInputs();
    playerController.exitLock();
    audio.playPlayerDeath();
    audio.setMusicMode('off');
    ui.showGameOver({
      cause: 'exploded',
      retriesLeft,
      stats: botManager.getState().stats,
      itemsState: items.getState(),
      playerState: playerController.getState(),
    });
  } else if (itemEvents.levelVictory) {
    weapons.setFiring(false);
    playerController.clearInputs();
    playerController.exitLock();
    audio.playVictory();
    audio.setMusicMode('off');
    const nextLv = Math.min(100, (levelData?.level ?? 1) + 1);
    const nextSz = balanceConfig.getLevelSize(levelData?.worldId ?? 1, nextLv);
    ui.showVictory({
      level: levelData?.level ?? 1,
      nextLevel: nextLv,
      nextSize: nextSz,
      escapeBonus: itemEvents.levelVictory.escapeBonus,
      elapsedTime: itemEvents.levelVictory.elapsedTime,
      botStats: botManager.getState().stats,
      weaponStats: weapons.getState().stats,
      playerState: playerController.getState(),
    });
  }

  // 4. Bot Manager AI + Spawners + Projectiles (pass pickups across all floors)
  const freshItemsState = items.getState();
  const botEvents = botManager.update(dt, {
    levelData,
    playerState: playerController.getState(),
    paused: !activeInputAllowed,
    countdownActive: freshItemsState.countdownActive,
    pickups: items.getAvailablePickups(null),
    onBotConsumePickup: (id) => items.consumePickupByBot(id),
    onPlayerHit: handlePlayerHit,
  });

  const listener = playerController.getState();
  for (const a of botEvents.botAlerts || []) {
    audio.playBotAlert(a.type, a, listener);
  }
  for (const s of botEvents.botShots || []) {
    audio.playWeaponFire(s.weaponId, s, listener);
  }
  for (const st of botEvents.botSteps || []) {
    audio.playBotStep(st.type, st, listener);
  }
  for (const sp of botEvents.spawnerSpawns || []) {
    audio.playSpawnerSpawn(sp, listener);
    ui.showToast('Bot-Zentrale hat einen neuen Scout erzeugt!', true, 1.8);
  }

  // 5. Audio, Minimap, Renderer, UI
  const freshPlayer = playerController.getState();
  const freshWeapons = weapons.getState();
  const freshBots = botManager.getState();
  const finalItems = items.getState();
  const compassTarget = items.getCompassTarget(freshPlayer, levelData);
  const swRadius = balanceConfig.getBalanceValue(
    'VERTICAL_CONFIG.switchInteractRadius',
    balanceConfig.VERTICAL_CONFIG.switchInteractRadius,
  );
  const nearbySwitch = mazeGenerator.findNearbySwitchStair(
    freshPlayer.x,
    freshPlayer.z,
    freshPlayer.floorIndex,
    swRadius,
    levelData,
  );

  audio.update(dt, {
    paused: !activeInputAllowed,
    countdownActive: finalItems.countdownActive && finalItems.phase === 'playing',
    countdownRemaining: finalItems.countdownRemaining,
    playerState: freshPlayer,
  });

  minimap.update(dt, {
    playerState: freshPlayer,
    botsState: freshBots,
    itemsState: finalItems,
    compassTarget,
  });

  worldRenderer.update(dt, {
    playerState: freshPlayer,
    weaponsState: freshWeapons,
    botsState: freshBots,
    itemsState: finalItems,
    weaponEvents,
  });

  ui.update(dt, {
    playerState: freshPlayer,
    weaponsState: freshWeapons,
    itemsState: finalItems,
    compassTarget,
    nearbySwitch,
    paused,
    overviewOpen: minimap.isOverviewOpen(),
  });

  devMode.update(dt, { botsState: freshBots });

  if (telemetryTimer >= 250) {
    currentFrameMs = fpsAccMs / Math.max(1, fpsFrames);
    currentFps = currentFrameMs > 0 ? 1000 / currentFrameMs : 0;
    fpsAccMs = 0;
    fpsFrames = 0;
    telemetryTimer = 0;
    ui.updateTelemetry({
      levelData,
      playerState: freshPlayer,
      renderStats: worldRenderer.getRenderStats(),
      exploredRatio: minimap.getExploredRatio(freshPlayer.floorIndex),
      fps: currentFps,
      frameMs: currentFrameMs,
      botsState: freshBots,
      retriesLeft,
    });
  }
}

function boot() {
  balanceConfig.init();
  weaponsRegistry.init();
  audio.init();

  minimap.init(
    {
      minimapCanvas: document.getElementById('minimap-canvas'),
      overviewCanvas: document.getElementById('overview-canvas'),
      overviewModal: document.getElementById('overview-modal'),
      floorTabEl: document.getElementById('floor-tab'),
      floorTabsEl: document.getElementById('floor-tabs'),
      overviewFloorTabsEl: document.getElementById('overview-floor-tabs'),
    },
    null,
  );

  ui.init({
    onPlay: () => {
      audio.unlock();
      setPaused(false);
      minimap.toggleOverview(false);
      playerController.requestLock();
    },
    onRandomSeed: () => {
      ui.setSeedInputValue(mazeGenerator.createRandomSeed());
    },
    onLoadSeed: (seedVal) => {
      audio.unlock();
      loadLevel(seedVal, { resetRetries: true, resetProgress: false });
    },
    onDifficultyChange: (diff) => {
      activeDifficulty = diff;
    },
    onCloseOverview: () => {
      minimap.toggleOverview(false);
    },
    onToggleMute: handleToggleMute,
    onRetryLevel: handleRetryLevel,
    onNewGame: handleNewGame,
    onNextLevel: handleNextLevel,
    onSelectSlot: (slot) => {
      weapons.selectSlot(slot);
    },
  });

  devMode.init(document.getElementById('dev-panel'), {
    playerController,
    weapons,
    onOpenChange: (isOpen) => {
      if (isOpen) {
        weapons.setFiring(false);
        playerController.clearInputs();
        playerController.exitLock();
      }
    },
    onParamChange: () => {
      botManager.syncAllBotsLiveParams();
      audio.refreshLiveAudioParams();
    },
    onAmmoChange: (weaponId, val) => {
      const el = document.getElementById(`ammo-${weaponId}`);
      if (el) el.textContent = String(val);
    },
    onCheatChange: (on) => {
      ui.showToast(
        on
          ? 'Cheat-Modus AN (Unverwundbar + Unendlich Munition)'
          : 'Cheat-Modus AUS (Zustand wiederhergestellt)',
        on,
        2.0,
      );
    },
    onRevealMap: handleRevealMap,
    onLoadLevel3: () => {
      audio.unlock();
      loadLevel(mazeGenerator.formatCampaignSeed(activeWorldId, 3), {
        worldId: activeWorldId,
        level: 3,
        difficulty: activeDifficulty,
        resetRetries: true,
      });
    },
  });

  const initialSeed = mazeGenerator.formatCampaignSeed(1, 1);
  loadLevel(initialSeed, { worldId: 1, level: 1, difficulty: 'medium' });
  bindEvents();
  ui.syncMuteButtons(audio.isMuted());

  window.__MAZE_OVERDRIVE__ = {
    version: '0.4.1-p4.1',
    getState: () => ({
      paused,
      devOpen: devMode.isOpen(),
      cheatsActive: devMode.isCheatsActive(),
      overviewOpen: minimap.isOverviewOpen(),
      seed: levelData?.seed,
      worldId: levelData?.worldId,
      level: levelData?.level,
      floorCount: levelData?.floorCount ?? levelData?.floors?.length ?? 1,
      ladders: levelData?.ladders || [],
      holes: levelData?.holes || [],
      switchStairs: levelData?.switchStairs || [],
      size: levelData?.floors?.[0]?.w,
      spawn: levelData?.spawn,
      exit: levelData?.exit,
      retriesLeft,
      player: playerController.getState(),
      weapons: weapons.getState(),
      bots: botManager.getState(),
      items: items.getState(),
      compass: items.getCompassTarget(playerController.getState(), levelData),
      stance: playerController.getStanceLabel(),
      renderStats: worldRenderer.getRenderStats(),
      exploredRatio: minimap.getExploredRatio(),
      muted: audio.isMuted(),
    }),
    loadLevel,
    setPaused,
    toggleOverview: (force) => minimap.toggleOverview(force),
    toggleDevMode: handleToggleDevMode,
    toggleCheats: handleToggleCheats,
    retryLevel: handleRetryLevel,
    nextLevel: handleNextLevel,
    modules: {
      balanceConfig,
      weaponsRegistry,
      mazeGenerator,
      worldRenderer,
      playerController,
      weapons,
      botManager,
      items,
      audio,
      minimap,
      ui,
      devMode,
    },
  };

  requestAnimationFrame(frame);
}

boot();
