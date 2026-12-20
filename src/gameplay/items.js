/**
 * MazeOverdrive — Pure JS Core Loop, Reactor Cores, Pickups, Dispenser & Escape Countdown
 * Zero DOM/Three.js imports so Node unit tests verify the entire win/loss loop directly.
 */

import {
  TILE,
  WORLD_METRICS,
  DIFFICULTY,
  CORE_LOOP_CONFIG,
  AUDIO_CONFIG,
  getBalanceValue,
  getGlobalSpeedScale,
  gridToWorldCenter,
} from '../config/balanceConfig.js';
import { mulberry32, hashSeed } from '../world/mazeGenerator.js';

let levelRef = null;
let rngFn = mulberry32(1);
let state = createDefaultState();

function createDefaultState() {
  return {
    phase: 'playing', // 'playing' | 'victory' | 'exploded' | 'dead'
    cores: [],
    coresCollected: 0,
    totalCores: CORE_LOOP_CONFIG.coreCount,
    exit: null,
    pickups: [],
    dispensers: [],
    nextPickupId: 1,
    countdownActive: false,
    countdownDuration: 0,
    countdownRemaining: 0,
    elapsedTime: 0,
    trackerTimer: 0,
    trackerIntensity: 0,
    escapeBonus: 0,
    stats: {
      pickupsCollected: 0,
      medkitsCollected: 0,
      ammoCollected: 0,
      shieldsCollected: 0,
      dispensersUsed: 0,
    },
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function buildEmptyEvents() {
  return {
    coresCollected: [],
    pickupsCollected: [],
    dispensersUsed: [],
    countdownStarted: false,
    levelVictory: null,
    mazeExploded: false,
    trackerPing: null,
    notices: [],
  };
}

function isCellOccupied(usedSet, w, gx, gz) {
  return usedSet.has(gz * w + gx);
}

function markOccupied(usedSet, w, gx, gz) {
  usedSet.add(gz * w + gx);
}

function collectOpenCandidates(floor, spawn, minDistSq, usedSet) {
  const list = [];
  for (let gz = 1; gz < floor.h - 1; gz++) {
    for (let gx = 1; gx < floor.w - 1; gx++) {
      if (floor.cells[gz * floor.w + gx] !== TILE.EMPTY) continue;
      if (isCellOccupied(usedSet, floor.w, gx, gz)) continue;
      const dx = gx - spawn.gx;
      const dz = gz - spawn.gz;
      if (dx * dx + dz * dz < minDistSq) continue;
      list.push({ gx, gz });
    }
  }
  return list;
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

export function init(levelData, opts = {}) {
  levelRef = levelData || null;
  state = createDefaultState();
  if (!levelData || !levelData.floors?.[0]) return getState();

  const floor = levelData.floors[0];
  const seedInt = (levelData.seedHash ?? hashSeed(levelData.seed || 'W01-L001')) ^ 0x17e45;
  rngFn = typeof opts.rng === 'function' ? opts.rng : mulberry32(seedInt >>> 0);

  const used = new Set();
  const spawn = levelData.spawn || { gx: 1, gz: 1, floorIndex: 0 };
  markOccupied(used, floor.w, spawn.gx, spawn.gz);

  // 1. Place Reactor Cores (up to CORE_LOOP_CONFIG.coreCount, using candidateCoreSpawns)
  const targetCoreCount = getBalanceValue('CORE_LOOP_CONFIG.coreCount', CORE_LOOP_CONFIG.coreCount);
  const coreCandidates = Array.isArray(levelData.candidateCoreSpawns) ? levelData.candidateCoreSpawns : [];
  for (let i = 0; i < coreCandidates.length && state.cores.length < targetCoreCount; i++) {
    const c = coreCandidates[i];
    if (isCellOccupied(used, floor.w, c.gx, c.gz)) continue;
    markOccupied(used, floor.w, c.gx, c.gz);
    const wp = gridToWorldCenter(c.gx, c.gz, c.floorIndex ?? 0);
    state.cores.push({
      id: state.cores.length + 1,
      gx: c.gx,
      gz: c.gz,
      x: wp.x,
      y: wp.y,
      z: wp.z,
      floorIndex: c.floorIndex ?? 0,
      collected: false,
    });
  }
  state.totalCores = state.cores.length;

  // 2. Place Exit Portal
  if (levelData.exit) {
    const ex = levelData.exit;
    markOccupied(used, floor.w, ex.gx, ex.gz);
    state.exit = {
      gx: ex.gx,
      gz: ex.gz,
      x: ex.x,
      y: ex.y ?? 0,
      z: ex.z,
      floorIndex: ex.floorIndex ?? 0,
      active: false,
    };
  } else {
    // Fallback if a minimal test arena has no exit
    const open = collectOpenCandidates(floor, spawn, 4, used);
    const pick = open[open.length - 1] || { gx: spawn.gx, gz: spawn.gz };
    const wp = gridToWorldCenter(pick.gx, pick.gz, 0);
    markOccupied(used, floor.w, pick.gx, pick.gz);
    state.exit = {
      gx: pick.gx,
      gz: pick.gz,
      x: wp.x,
      y: wp.y,
      z: wp.z,
      floorIndex: 0,
      active: false,
    };
  }

  // 3. Place 1 Ammo Dispenser away from spawn
  const hallSpots = [];
  if (Array.isArray(levelData.rooms)) {
    for (const r of levelData.rooms) {
      if (floor.cells[r.cz * floor.w + r.cx] !== TILE.EMPTY) continue;
      if (isCellOccupied(used, floor.w, r.cx, r.cz)) continue;
      const dSq = (r.cx - spawn.gx) ** 2 + (r.cz - spawn.gz) ** 2;
      if (dSq >= 16) hallSpots.push({ gx: r.cx, gz: r.cz, dSq });
    }
  }
  hallSpots.sort((a, b) => b.dSq - a.dSq);
  const dispenserPool = hallSpots.length > 0 ? hallSpots : collectOpenCandidates(floor, spawn, 9, used);
  if (dispenserPool.length > 0) {
    const dSpot = dispenserPool[0];
    markOccupied(used, floor.w, dSpot.gx, dSpot.gz);
    const wp = gridToWorldCenter(dSpot.gx, dSpot.gz, 0);
    state.dispensers.push({
      id: 1,
      gx: dSpot.gx,
      gz: dSpot.gz,
      x: wp.x,
      y: wp.y,
      z: wp.z,
      floorIndex: 0,
      cooldown: 0,
      ready: true,
    });
  }

  // 4. Scatter Medkits, Ammo Packs, and Weak Shields
  const diffPreset = DIFFICULTY[levelData.difficulty] || DIFFICULTY.medium;
  const sizeScale = Math.max(1, (floor.w * floor.h) / 400); // 1.0 at 20x20
  const medkitCount = Math.max(3, Math.round(3.5 * Math.sqrt(sizeScale)));
  const ammoCount = Math.max(5, Math.round(6 * Math.sqrt(sizeScale) * diffPreset.ammoBuffer));
  const shieldCount = Math.max(2, Math.round(2 * Math.sqrt(sizeScale)));

  let openCells = collectOpenCandidates(floor, spawn, 16, used);
  if (openCells.length < medkitCount + ammoCount + shieldCount) {
    openCells = collectOpenCandidates(floor, spawn, 4, used);
  }
  shuffleInPlace(openCells, rngFn);

  const medkitKinds = ['medkit_small', 'medkit_medium', 'medkit_small', 'medkit_large'];
  const ammoKinds = ['ammo_mg', 'ammo_pistol', 'ammo_laser', 'ammo_mg'];
  const queue = [];
  for (let i = 0; i < medkitCount; i++) queue.push(medkitKinds[i % medkitKinds.length]);
  for (let i = 0; i < ammoCount; i++) queue.push(ammoKinds[i % ammoKinds.length]);
  for (let i = 0; i < shieldCount; i++) queue.push('shield_weak');

  const medkitCfg = getBalanceValue('CORE_LOOP_CONFIG.medkitHeal', CORE_LOOP_CONFIG.medkitHeal);
  const ammoCfg = getBalanceValue('CORE_LOOP_CONFIG.ammoPickup', CORE_LOOP_CONFIG.ammoPickup);
  const shieldCfg = getBalanceValue('CORE_LOOP_CONFIG.shieldPickup', CORE_LOOP_CONFIG.shieldPickup);

  let cursor = 0;
  for (const kind of queue) {
    if (cursor >= openCells.length) break;
    const cell = openCells[cursor++];
    markOccupied(used, floor.w, cell.gx, cell.gz);
    const wp = gridToWorldCenter(cell.gx, cell.gz, 0);
    let payload = {};
    if (kind === 'medkit_small') payload = { heal: medkitCfg.small };
    else if (kind === 'medkit_medium') payload = { heal: medkitCfg.medium };
    else if (kind === 'medkit_large') payload = { heal: medkitCfg.large };
    else if (kind === 'ammo_pistol') payload = { weaponId: 'pistol', ammo: { pistol: ammoCfg.pistol } };
    else if (kind === 'ammo_mg') payload = { weaponId: 'mg', ammo: { mg: ammoCfg.mg } };
    else if (kind === 'ammo_laser') payload = { weaponId: 'laser', ammo: { laser: ammoCfg.laser } };
    else if (kind === 'shield_weak') payload = { shield: shieldCfg.weak, maxShield: shieldCfg.maxShield };

    state.pickups.push({
      id: state.nextPickupId++,
      kind,
      gx: cell.gx,
      gz: cell.gz,
      x: wp.x,
      y: wp.y,
      z: wp.z,
      floorIndex: 0,
      payload,
      collected: false,
      isDrop: false,
    });
  }

  return getState();
}

export function spawnDrop(spec = {}) {
  const cs = WORLD_METRICS.cellSize;
  const x = spec.x ?? 0;
  const y = spec.y ?? 0;
  const z = spec.z ?? 0;
  const pickup = {
    id: state.nextPickupId++,
    kind: spec.kind || 'ammo_mg',
    gx: Math.floor(x / cs),
    gz: Math.floor(z / cs),
    x,
    y,
    z,
    floorIndex: spec.floorIndex ?? 0,
    payload: spec.payload ? { ...spec.payload } : {},
    collected: false,
    isDrop: true,
  };
  state.pickups.push(pickup);
  return { ...pickup };
}

export function getAvailablePickups(floorIndex = null) {
  return state.pickups.filter(
    (p) => !p.collected && (floorIndex === null || p.floorIndex === floorIndex),
  );
}

export function consumePickupByBot(pickupId) {
  const p = state.pickups.find((it) => it.id === pickupId && !it.collected);
  if (!p) return null;
  p.collected = true;
  return { ...p, payload: { ...p.payload } };
}

export function setPhase(nextPhase) {
  state.phase = nextPhase;
}

export function computeCountdownDuration(playerX, playerZ) {
  const cs = WORLD_METRICS.cellSize;
  const ex = state.exit;
  const distCells = ex ? Math.hypot(ex.gx - playerX / cs, ex.gz - playerZ / cs) : 20;
  const base = getBalanceValue('CORE_LOOP_CONFIG.countdownBaseSeconds', CORE_LOOP_CONFIG.countdownBaseSeconds);
  const perCell = getBalanceValue('CORE_LOOP_CONFIG.countdownSecPerCell', CORE_LOOP_CONFIG.countdownSecPerCell);
  const minS = getBalanceValue('CORE_LOOP_CONFIG.countdownMinSeconds', CORE_LOOP_CONFIG.countdownMinSeconds);
  const maxS = getBalanceValue('CORE_LOOP_CONFIG.countdownMaxSeconds', CORE_LOOP_CONFIG.countdownMaxSeconds);
  return clamp(Math.round((base + distCells * perCell) * 10) / 10, minS, maxS);
}

export function activateExitAndCountdown(playerX = 0, playerZ = 0) {
  if (state.exit) state.exit.active = true;
  state.countdownActive = true;
  state.countdownDuration = computeCountdownDuration(playerX, playerZ);
  state.countdownRemaining = state.countdownDuration;
  return state.countdownDuration;
}

export function getCompassTarget(playerState) {
  if (!playerState) return null;
  let target = null;
  let kind = 'core';

  if (state.exit?.active) {
    target = state.exit;
    kind = 'exit';
  } else {
    let bestDistSq = Infinity;
    for (const c of state.cores) {
      if (c.collected) continue;
      const dSq = (c.x - playerState.x) ** 2 + (c.z - playerState.z) ** 2 + (c.y - playerState.y) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        target = c;
      }
    }
  }

  if (!target) return null;

  const dx = target.x - playerState.x;
  const dz = target.z - playerState.z;
  const dist = Math.hypot(dx, dz);
  const yaw = playerState.yaw ?? 0;
  const fwdX = -Math.sin(yaw);
  const fwdZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const relAngle = normalizeAngle(Math.atan2(dx * rightX + dz * rightZ, dx * fwdX + dz * fwdZ));

  const targetFloor = target.floorIndex ?? 0;
  const playerFloor = playerState.floorIndex ?? 0;
  let verticalDir = 'same';
  if (targetFloor > playerFloor) verticalDir = 'up';
  else if (targetFloor < playerFloor) verticalDir = 'down';

  return {
    kind,
    id: target.id ?? 0,
    x: target.x,
    y: target.y,
    z: target.z,
    floorIndex: targetFloor,
    dist,
    relAngle,
    verticalDir,
  };
}

export function update(dt, ctx = {}) {
  const events = buildEmptyEvents();
  if (ctx.paused || state.phase !== 'playing') return events;

  const clampedDt = Math.min(Math.max(dt || 0, 0), 0.05);
  if (clampedDt === 0) return events;

  const speedScale = getGlobalSpeedScale();
  const effectiveDt = clampedDt * speedScale;
  state.elapsedTime += effectiveDt;

  // Update ammo dispensers recharge
  for (const d of state.dispensers) {
    if (!d.ready) {
      d.cooldown = Math.max(0, d.cooldown - effectiveDt);
      if (d.cooldown <= 0) {
        d.ready = true;
      }
    }
  }

  // Countdown tick
  if (state.countdownActive) {
    state.countdownRemaining = Math.max(0, state.countdownRemaining - effectiveDt);
    if (state.countdownRemaining <= 0) {
      state.phase = 'exploded';
      events.mazeExploded = true;
      events.notices.push('Zeit abgelaufen — das Labyrinth ist explodiert!');
      return events;
    }
  }

  const p = ctx.playerState;
  if (!p) return events;

  // 1. Reactor Core collection
  const coreRadius = getBalanceValue('CORE_LOOP_CONFIG.corePickupRadius', CORE_LOOP_CONFIG.corePickupRadius);
  const coreXp = getBalanceValue('CORE_LOOP_CONFIG.coreXpReward', CORE_LOOP_CONFIG.coreXpReward);
  for (const c of state.cores) {
    if (c.collected || c.floorIndex !== p.floorIndex) continue;
    const dist = Math.hypot(c.x - p.x, c.z - p.z);
    if (dist <= coreRadius) {
      c.collected = true;
      state.coresCollected += 1;
      events.coresCollected.push({ ...c, index: state.coresCollected, total: state.totalCores });
      if (typeof ctx.onAddXp === 'function') ctx.onAddXp(coreXp);

      if (state.coresCollected >= state.totalCores && !state.countdownActive) {
        const dur = activateExitAndCountdown(p.x, p.z);
        events.countdownStarted = true;
        events.notices.push(`Alle Kerne gesammelt! Ausgang aktiv — ${Math.round(dur)}s bis zur Explosion!`);
      } else {
        events.notices.push(`Reaktorkern ${state.coresCollected}/${state.totalCores} gesichert!`);
      }
    }
  }

  // 2. Pickups (medkits, ammo, shield)
  const pickupRadius = getBalanceValue('CORE_LOOP_CONFIG.pickupRadius', CORE_LOOP_CONFIG.pickupRadius);
  for (const item of state.pickups) {
    if (item.collected || item.floorIndex !== p.floorIndex) continue;
    const dist = Math.hypot(item.x - p.x, item.z - p.z);
    if (dist > pickupRadius) continue;

    let consumed = false;
    if (item.kind.startsWith('medkit_')) {
      if (typeof ctx.onHeal === 'function' && (p.hp ?? 100) < (p.maxHp ?? 100)) {
        const healed = ctx.onHeal(item.payload.heal ?? 20);
        if (healed > 0) {
          consumed = true;
          state.stats.medkitsCollected += 1;
          events.notices.push(`Medikit +${Math.round(healed)} HP`);
        }
      }
    } else if (item.kind.startsWith('ammo_')) {
      if (typeof ctx.onRefillAmmo === 'function') {
        const added = ctx.onRefillAmmo(item.payload.ammo || {});
        if (added !== false) {
          consumed = true;
          state.stats.ammoCollected += 1;
          events.notices.push(`Munition aufgenommen (${item.payload.weaponId?.toUpperCase() || 'PACK'})`);
        }
      }
    } else if (item.kind === 'shield_weak') {
      if (typeof ctx.onAddShield === 'function') {
        const added = ctx.onAddShield(item.payload.shield ?? 35, item.payload.maxShield ?? 50);
        if (added > 0) {
          consumed = true;
          state.stats.shieldsCollected += 1;
          events.notices.push(`Schild +${Math.round(added)}`);
        }
      }
    }

    if (consumed) {
      item.collected = true;
      state.stats.pickupsCollected += 1;
      events.pickupsCollected.push({ ...item });
    }
  }

  // 3. Ammo Dispenser refill
  const dispInterval = getBalanceValue('CORE_LOOP_CONFIG.dispenserInterval', CORE_LOOP_CONFIG.dispenserInterval);
  for (const d of state.dispensers) {
    if (!d.ready || d.floorIndex !== p.floorIndex) continue;
    const dist = Math.hypot(d.x - p.x, d.z - p.z);
    if (dist <= pickupRadius + 0.25) {
      d.ready = false;
      d.cooldown = dispInterval;
      state.stats.dispensersUsed += 1;
      const refill = { pistol: 10, mg: 24, laser: 18 };
      if (typeof ctx.onRefillAmmo === 'function') ctx.onRefillAmmo(refill);
      events.dispensersUsed.push({ id: d.id, refill });
      events.notices.push('Munitions-Dispenser genutzt! (+Notvorrat)');
    }
  }

  // 4. Exit Portal victory check
  if (state.exit?.active && state.exit.floorIndex === p.floorIndex) {
    const exitRadius = getBalanceValue('CORE_LOOP_CONFIG.exitRadius', CORE_LOOP_CONFIG.exitRadius);
    const dist = Math.hypot(state.exit.x - p.x, state.exit.z - p.z);
    if (dist <= exitRadius) {
      state.phase = 'victory';
      const bonusPerSec = getBalanceValue('CORE_LOOP_CONFIG.escapeBonusPerSec', CORE_LOOP_CONFIG.escapeBonusPerSec);
      const escapeBonus = Math.round(state.countdownRemaining * bonusPerSec);
      state.escapeBonus = escapeBonus;
      if (typeof ctx.onAddXp === 'function') ctx.onAddXp(escapeBonus, escapeBonus);
      events.levelVictory = {
        escapeBonus,
        timeRemaining: state.countdownRemaining,
        elapsedTime: state.elapsedTime,
      };
      return events;
    }
  }

  // 5. Acoustic Item-Tracker proximity ping
  const trackerCells = getBalanceValue('AUDIO_CONFIG.trackerRangeCells', AUDIO_CONFIG.trackerRangeCells);
  const maxRange = trackerCells * WORLD_METRICS.cellSize;
  let nearestDist = Infinity;
  for (const c of state.cores) {
    if (c.collected || c.floorIndex !== p.floorIndex) continue;
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (d < nearestDist) nearestDist = d;
  }
  for (const item of state.pickups) {
    if (item.collected || item.floorIndex !== p.floorIndex) continue;
    const d = Math.hypot(item.x - p.x, item.z - p.z);
    if (d < nearestDist) nearestDist = d;
  }

  if (nearestDist <= maxRange) {
    const intensity = clamp(1 - nearestDist / maxRange, 0.08, 1);
    state.trackerIntensity = intensity;
    const interval = 0.22 + 0.95 * (nearestDist / maxRange);
    state.trackerTimer -= clampedDt;
    if (state.trackerTimer <= 0) {
      state.trackerTimer = interval;
      events.trackerPing = { intensity, dist: nearestDist };
    }
  } else {
    state.trackerIntensity = 0;
    state.trackerTimer = Math.min(state.trackerTimer, 0.15);
  }

  return events;
}

export function getState() {
  return {
    phase: state.phase,
    cores: state.cores.map((c) => ({ ...c })),
    coresCollected: state.coresCollected,
    totalCores: state.totalCores,
    exit: state.exit ? { ...state.exit } : null,
    pickups: state.pickups.map((p) => ({ ...p, payload: { ...p.payload } })),
    dispensers: state.dispensers.map((d) => ({ ...d })),
    countdownActive: state.countdownActive,
    countdownDuration: state.countdownDuration,
    countdownRemaining: state.countdownRemaining,
    elapsedTime: state.elapsedTime,
    trackerIntensity: state.trackerIntensity,
    escapeBonus: state.escapeBonus,
    stats: { ...state.stats },
  };
}

// Module lifecycle contract
export function exportState() {
  return {
    ...getState(),
    nextPickupId: state.nextPickupId,
    trackerTimer: state.trackerTimer,
  };
}

export function importState(saved) {
  if (!saved || typeof saved !== 'object') return getState();
  state = {
    ...createDefaultState(),
    ...saved,
    cores: Array.isArray(saved.cores) ? saved.cores.map((c) => ({ ...c })) : [],
    pickups: Array.isArray(saved.pickups)
      ? saved.pickups.map((p) => ({ ...p, payload: { ...(p.payload || {}) } }))
      : [],
    dispensers: Array.isArray(saved.dispensers) ? saved.dispensers.map((d) => ({ ...d })) : [],
    exit: saved.exit ? { ...saved.exit } : null,
    stats: { ...createDefaultState().stats, ...(saved.stats || {}) },
  };
  return getState();
}
