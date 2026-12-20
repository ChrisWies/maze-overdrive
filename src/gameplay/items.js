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

let compassCacheKey = null;
let compassCacheResult = null;

export function invalidateCompassCache() {
  compassCacheKey = null;
  compassCacheResult = null;
}

function markLinkCellsOccupied(levelData, usedByFloor) {
  const floors = levelData?.floors || [];
  const mark = (fIdx, gx, gz) => {
    const fl = floors[fIdx];
    if (!fl || !usedByFloor[fIdx]) return;
    if (gx >= 0 && gz >= 0 && gx < fl.w && gz < fl.h) {
      markOccupied(usedByFloor[fIdx], fl.w, gx, gz);
    }
  };

  for (const l of levelData?.ladders || []) {
    mark(l.fromFloor, l.gx, l.gz);
    mark(l.toFloor, l.gx, l.gz);
    if (l.attachDir) {
      mark(l.fromFloor, l.gx - l.attachDir.dx, l.gz - l.attachDir.dz);
      mark(l.toFloor, l.gx - l.attachDir.dx, l.gz - l.attachDir.dz);
    }
  }
  for (const h of levelData?.holes || []) {
    mark(h.fromFloor, h.gx, h.gz);
    mark(h.toFloor, h.gx, h.gz);
  }
  for (const sw of levelData?.switchStairs || []) {
    for (const c of sw.cells || []) {
      mark(sw.fromFloor, c.gx, c.gz);
      mark(sw.toFloor, c.gx, c.gz);
    }
    if (sw.landingCell) {
      mark(sw.fromFloor, sw.landingCell.gx, sw.landingCell.gz);
      mark(sw.toFloor, sw.landingCell.gx, sw.landingCell.gz);
    }
    if (sw.pedestal) mark(sw.pedestal.floorIndex, sw.pedestal.gx, sw.pedestal.gz);
    if (sw.topPedestal) mark(sw.topPedestal.floorIndex, sw.topPedestal.gx, sw.topPedestal.gz);
  }
}

export function init(levelData, opts = {}) {
  levelRef = levelData || null;
  state = createDefaultState();
  invalidateCompassCache();
  if (!levelData || !levelData.floors?.[0]) return getState();

  const floors = levelData.floors;
  const floorCount = floors.length;
  const seedInt = (levelData.seedHash ?? hashSeed(levelData.seed || 'W01-L001')) ^ 0x17e45;
  rngFn = typeof opts.rng === 'function' ? opts.rng : mulberry32(seedInt >>> 0);

  const usedByFloor = floors.map(() => new Set());
  const spawn = levelData.spawn || { gx: 1, gz: 1, floorIndex: 0 };
  markOccupied(usedByFloor[spawn.floorIndex ?? 0], floors[spawn.floorIndex ?? 0].w, spawn.gx, spawn.gz);
  markLinkCellsOccupied(levelData, usedByFloor);

  // 1. Place Reactor Cores (honoring each core's floorIndex)
  const targetCoreCount = getBalanceValue('CORE_LOOP_CONFIG.coreCount', CORE_LOOP_CONFIG.coreCount);
  const coreCandidates = Array.isArray(levelData.candidateCoreSpawns) ? levelData.candidateCoreSpawns : [];
  for (let i = 0; i < coreCandidates.length && state.cores.length < targetCoreCount; i++) {
    const c = coreCandidates[i];
    const fi = Math.max(0, Math.min(floorCount - 1, c.floorIndex ?? 0));
    const fl = floors[fi];
    if (!fl || isCellOccupied(usedByFloor[fi], fl.w, c.gx, c.gz)) continue;
    markOccupied(usedByFloor[fi], fl.w, c.gx, c.gz);
    const wp = gridToWorldCenter(c.gx, c.gz, fi);
    state.cores.push({
      id: state.cores.length + 1,
      gx: c.gx,
      gz: c.gz,
      x: wp.x,
      y: wp.y,
      z: wp.z,
      floorIndex: fi,
      collected: false,
    });
  }
  state.totalCores = state.cores.length;

  // 2. Place Exit Portal
  if (levelData.exit) {
    const ex = levelData.exit;
    const efi = Math.max(0, Math.min(floorCount - 1, ex.floorIndex ?? 0));
    const efl = floors[efi];
    markOccupied(usedByFloor[efi], efl.w, ex.gx, ex.gz);
    const wp = gridToWorldCenter(ex.gx, ex.gz, efi);
    state.exit = {
      gx: ex.gx,
      gz: ex.gz,
      x: ex.x ?? wp.x,
      y: ex.y ?? wp.y,
      z: ex.z ?? wp.z,
      floorIndex: efi,
      active: false,
    };
  } else {
    const floor = floors[0];
    const open = collectOpenCandidates(floor, spawn, 4, usedByFloor[0]);
    const pick = open[open.length - 1] || { gx: spawn.gx, gz: spawn.gz };
    const wp = gridToWorldCenter(pick.gx, pick.gz, 0);
    markOccupied(usedByFloor[0], floor.w, pick.gx, pick.gz);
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

  // 3. Place Ammo Dispensers (floor 0, plus top floor when floorCount >= 2)
  const dispenserFloors = floorCount >= 2 ? [0, floorCount - 1] : [0];
  let nextDispId = 1;
  for (const dfi of dispenserFloors) {
    const fl = floors[dfi];
    const hallSpots = [];
    if (Array.isArray(levelData.rooms)) {
      for (const r of levelData.rooms) {
        if ((r.floorIndex ?? 0) !== dfi) continue;
        if (fl.cells[r.cz * fl.w + r.cx] !== TILE.EMPTY) continue;
        if (isCellOccupied(usedByFloor[dfi], fl.w, r.cx, r.cz)) continue;
        const dSq = (r.cx - spawn.gx) ** 2 + (r.cz - spawn.gz) ** 2;
        if (dfi > 0 || dSq >= 16) hallSpots.push({ gx: r.cx, gz: r.cz, dSq });
      }
    }
    hallSpots.sort((a, b) => b.dSq - a.dSq);
    const pool = hallSpots.length > 0 ? hallSpots : collectOpenCandidates(fl, spawn, dfi > 0 ? 1 : 9, usedByFloor[dfi]);
    if (pool.length > 0) {
      const dSpot = pool[0];
      markOccupied(usedByFloor[dfi], fl.w, dSpot.gx, dSpot.gz);
      const wp = gridToWorldCenter(dSpot.gx, dSpot.gz, dfi);
      state.dispensers.push({
        id: nextDispId++,
        gx: dSpot.gx,
        gz: dSpot.gz,
        x: wp.x,
        y: wp.y,
        z: wp.z,
        floorIndex: dfi,
        cooldown: 0,
        ready: true,
      });
    }
  }

  // 4. Scatter Medkits, Ammo Packs, and Weak Shields proportionally across all floors
  const diffPreset = DIFFICULTY[levelData.difficulty] || DIFFICULTY.medium;
  const f0 = floors[0];
  const sizeScale = Math.max(1, (f0.w * f0.h) / 400); // 1.0 at 20x20
  const floorMult = 1 + (floorCount - 1) * 0.55;
  const medkitCount = Math.max(3, Math.round(3.5 * Math.sqrt(sizeScale) * floorMult));
  const ammoCount = Math.max(5, Math.round(6 * Math.sqrt(sizeScale) * diffPreset.ammoBuffer * floorMult));
  const shieldCount = Math.max(2, Math.round(2 * Math.sqrt(sizeScale) * floorMult));

  const medkitKinds = ['medkit_small', 'medkit_medium', 'medkit_small', 'medkit_large'];
  const ammoKinds = ['ammo_mg', 'ammo_pistol', 'ammo_laser', 'ammo_mg'];
  const queue = [];
  for (let i = 0; i < medkitCount; i++) queue.push(medkitKinds[i % medkitKinds.length]);
  for (let i = 0; i < ammoCount; i++) queue.push(ammoKinds[i % ammoKinds.length]);
  for (let i = 0; i < shieldCount; i++) queue.push('shield_weak');

  const openByFloor = floors.map((fl, fi) => {
    let list = collectOpenCandidates(fl, spawn, fi === 0 ? 16 : 0, usedByFloor[fi]);
    if (list.length < 4 && fi === 0) {
      list = collectOpenCandidates(fl, spawn, 4, usedByFloor[fi]);
    }
    shuffleInPlace(list, rngFn);
    return list;
  });
  const cursors = floors.map(() => 0);

  const medkitCfg = getBalanceValue('CORE_LOOP_CONFIG.medkitHeal', CORE_LOOP_CONFIG.medkitHeal);
  const ammoCfg = getBalanceValue('CORE_LOOP_CONFIG.ammoPickup', CORE_LOOP_CONFIG.ammoPickup);
  const shieldCfg = getBalanceValue('CORE_LOOP_CONFIG.shieldPickup', CORE_LOOP_CONFIG.shieldPickup);

  for (let qIdx = 0; qIdx < queue.length; qIdx++) {
    const kind = queue[qIdx];
    let targetFi = qIdx % floorCount;
    if (cursors[targetFi] >= openByFloor[targetFi].length) {
      targetFi = openByFloor.findIndex((arr, i) => cursors[i] < arr.length);
      if (targetFi < 0) break;
    }
    const fl = floors[targetFi];
    const cell = openByFloor[targetFi][cursors[targetFi]++];
    markOccupied(usedByFloor[targetFi], fl.w, cell.gx, cell.gz);
    const wp = gridToWorldCenter(cell.gx, cell.gz, targetFi);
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
      floorIndex: targetFi,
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

export function computeCountdownDuration(playerX, playerZ, playerFloor = 0) {
  const cs = WORLD_METRICS.cellSize;
  const ex = state.exit;
  const distCells = ex ? Math.hypot(ex.gx - playerX / cs, ex.gz - playerZ / cs) : 20;
  const floorDiff = ex ? Math.abs((ex.floorIndex ?? 0) - (playerFloor ?? 0)) : 0;
  const base = getBalanceValue('CORE_LOOP_CONFIG.countdownBaseSeconds', CORE_LOOP_CONFIG.countdownBaseSeconds);
  const perCell = getBalanceValue('CORE_LOOP_CONFIG.countdownSecPerCell', CORE_LOOP_CONFIG.countdownSecPerCell);
  const minS = getBalanceValue('CORE_LOOP_CONFIG.countdownMinSeconds', CORE_LOOP_CONFIG.countdownMinSeconds);
  const maxS = getBalanceValue('CORE_LOOP_CONFIG.countdownMaxSeconds', CORE_LOOP_CONFIG.countdownMaxSeconds);
  return clamp(Math.round((base + distCells * perCell + floorDiff * 10) * 10) / 10, minS, maxS);
}

export function activateExitAndCountdown(playerX = 0, playerZ = 0, playerFloor = 0) {
  if (state.exit) state.exit.active = true;
  state.countdownActive = true;
  state.countdownDuration = computeCountdownDuration(playerX, playerZ, playerFloor);
  state.countdownRemaining = state.countdownDuration;
  invalidateCompassCache();
  return state.countdownDuration;
}

function buildSwitchMask(levelData) {
  let mask = 0;
  const list = levelData?.switchStairs;
  if (!Array.isArray(list)) return 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i].active) mask |= (1 << i);
  }
  return mask;
}

function run3dCompassBfs(levelData, startF, startGx, startGz, exitOnly) {
  const floors = levelData?.floors;
  if (!Array.isArray(floors) || floors.length === 0) return null;
  const floorCount = floors.length;
  const w = floors[0].w;
  const h = floors[0].h;
  const slice = w * h;
  const total = floorCount * slice;

  const toIdx = (f, gx, gz) => f * slice + gz * w + gx;
  const visited = new Uint8Array(total);
  const parent = new Int32Array(total);
  parent.fill(-1);
  const edgeKind = new Array(total).fill(null);

  // Build hole lookup so walking over holes doesn't accidentally count as flat floor traversal
  const holeSet = new Set();
  const holeDown = new Map();
  for (const hole of levelData.holes || []) {
    const idx = toIdx(hole.fromFloor, hole.gx, hole.gz);
    holeSet.add(idx);
    if (!holeDown.has(idx)) holeDown.set(idx, []);
    holeDown.get(idx).push({ to: toIdx(hole.toFloor, hole.gx, hole.gz), kind: 'hole', dir: 'down', gx: hole.gx, gz: hole.gz, fromFloor: hole.fromFloor, toFloor: hole.toFloor });
  }

  // Build vertical adjacency lists
  const verticalAdj = new Map();
  const pushEdge = (fromIdx, edge) => {
    let arr = verticalAdj.get(fromIdx);
    if (!arr) {
      arr = [];
      verticalAdj.set(fromIdx, arr);
    }
    arr.push(edge);
  };

  for (const l of levelData.ladders || []) {
    const a = toIdx(l.fromFloor, l.gx, l.gz);
    const b = toIdx(l.toFloor, l.gx, l.gz);
    pushEdge(a, { to: b, kind: 'ladder', dir: 'up', gx: l.gx, gz: l.gz, fromFloor: l.fromFloor, toFloor: l.toFloor });
    pushEdge(b, { to: a, kind: 'ladder', dir: 'down', gx: l.gx, gz: l.gz, fromFloor: l.toFloor, toFloor: l.fromFloor });
  }
  for (const [fromIdx, list] of holeDown.entries()) {
    for (const e of list) pushEdge(fromIdx, e);
  }
  for (const sw of levelData.switchStairs || []) {
    if (!sw.active || !sw.cells?.[0] || !sw.landingCell) continue;
    const c0 = sw.cells[0];
    const c3 = sw.landingCell;
    const a = toIdx(sw.fromFloor, c0.gx, c0.gz);
    const b = toIdx(sw.toFloor, c3.gx, c3.gz);
    pushEdge(a, { to: b, kind: 'stairs', dir: 'up', gx: c0.gx, gz: c0.gz, fromFloor: sw.fromFloor, toFloor: sw.toFloor });
    pushEdge(b, { to: a, kind: 'stairs', dir: 'down', gx: c3.gx, gz: c3.gz, fromFloor: sw.toFloor, toFloor: sw.fromFloor });
  }

  // Build goal index lookup
  const goalMap = new Map();
  if (exitOnly && state.exit) {
    goalMap.set(toIdx(state.exit.floorIndex ?? 0, state.exit.gx, state.exit.gz), { kind: 'exit', target: state.exit });
  } else {
    for (const c of state.cores) {
      if (c.collected) continue;
      goalMap.set(toIdx(c.floorIndex ?? 0, c.gx, c.gz), { kind: 'core', target: c });
    }
  }
  if (goalMap.size === 0) return null;

  const sF = clamp(startF, 0, floorCount - 1);
  const sX = clamp(startGx, 0, w - 1);
  const sZ = clamp(startGz, 0, h - 1);
  const startIdx = toIdx(sF, sX, sZ);

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  let foundIdx = -1;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (head < tail) {
    const cur = queue[head++];
    if (goalMap.has(cur)) {
      foundIdx = cur;
      break;
    }

    const f = Math.floor(cur / slice);
    const rem = cur - f * slice;
    const gz = Math.floor(rem / w);
    const gx = rem - gz * w;
    const fl = floors[f];

    // 1. Cardinal floor edges (do not route flat across a fall-hole pit; only exit downward via verticalAdj)
    if (cur === startIdx || !holeSet.has(cur)) {
      for (const [dx, dz] of dirs) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const nIdx = cur + dx + dz * w;
        if (visited[nIdx]) continue;
        const tile = fl.cells[nz * w + nx];
        if (tile !== TILE.EMPTY && tile !== TILE.HALF) continue;
        visited[nIdx] = 1;
        parent[nIdx] = cur;
        queue[tail++] = nIdx;
      }
    }

    // 2. Vertical edges (ladders, holes, active switch-stairs)
    const vEdges = verticalAdj.get(cur);
    if (vEdges) {
      for (const e of vEdges) {
        if (visited[e.to]) continue;
        visited[e.to] = 1;
        parent[e.to] = cur;
        edgeKind[e.to] = e;
        queue[tail++] = e.to;
      }
    }
  }

  if (foundIdx < 0) return null;
  const goalInfo = goalMap.get(foundIdx);

  // Reconstruct path from start -> goal
  const path = [];
  let trace = foundIdx;
  while (trace !== -1) {
    const f = Math.floor(trace / slice);
    const rem = trace - f * slice;
    const gz = Math.floor(rem / w);
    const gx = rem - gz * w;
    path.push({ f, gx, gz, idx: trace, via: edgeKind[trace] });
    trace = parent[trace];
  }
  path.reverse();
  return { ...goalInfo, path };
}

export function getCompassTarget(playerState, levelData = levelRef) {
  if (!playerState) return null;
  const cs = WORLD_METRICS.cellSize;
  const playerFloor = playerState.floorIndex ?? 0;
  const pgx = Math.floor((playerState.x ?? 0) / cs);
  const pgz = Math.floor((playerState.z ?? 0) / cs);

  const yaw = playerState.yaw ?? 0;
  const fwdX = -Math.sin(yaw);
  const fwdZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const angleTo = (tx, tz) => {
    const dx = tx - playerState.x;
    const dz = tz - playerState.z;
    return normalizeAngle(Math.atan2(dx * rightX + dz * rightZ, dx * fwdX + dz * fwdZ));
  };

  const exitOnly = Boolean(state.exit?.active);
  const switchMask = buildSwitchMask(levelData);
  const cacheKey = `${playerFloor}:${pgx},${pgz}:${state.coresCollected}:${exitOnly ? 1 : 0}:${switchMask}:${state.totalCores}`;

  let bfsRes = null;
  if (levelData && cacheKey === compassCacheKey) {
    bfsRes = compassCacheResult;
  } else if (levelData?.floors?.[0]) {
    bfsRes = run3dCompassBfs(levelData, playerFloor, pgx, pgz, exitOnly);
    compassCacheKey = cacheKey;
    compassCacheResult = bfsRes;
  }

  if (bfsRes && bfsRes.target && bfsRes.path.length > 0) {
    const target = bfsRes.target;
    const path = bfsRes.path;
    const targetFloor = target.floorIndex ?? 0;
    const straightDist = Math.hypot(target.x - playerState.x, target.z - playerState.z);
    const pathDistMeters = Math.max(straightDist * (path.length === 1 ? 1 : 0), (path.length - 1) * cs);

    // Choose lookahead waypoint up to 3 nodes ahead on playerFloor, and find first floor transition along full path
    let wpNode = path[0];
    let wpLocked = false;
    let nextTransition = null;
    for (let i = 1; i < path.length; i++) {
      const node = path[i];
      if (node.f !== playerFloor) {
        nextTransition = node.via || {
          kind: 'ladder',
          dir: node.f > playerFloor ? 'up' : 'down',
          gx: path[i - 1].gx,
          gz: path[i - 1].gz,
          fromFloor: playerFloor,
          toFloor: node.f,
        };
        break;
      }
      if (!wpLocked) {
        wpNode = node;
        if (i >= 3) wpLocked = true;
      }
    }

    const sameCellTarget = path.length === 1 || (wpNode.gx === target.gx && wpNode.gz === target.gz && wpNode.f === targetFloor);
    const wpWorld = sameCellTarget
      ? { x: target.x, z: target.z }
      : { x: (wpNode.gx + 0.5) * cs, z: (wpNode.gz + 0.5) * cs };

    let verticalDir = 'same';
    if (nextTransition) verticalDir = nextTransition.dir;
    else if (targetFloor > playerFloor) verticalDir = 'up';
    else if (targetFloor < playerFloor) verticalDir = 'down';

    return {
      kind: bfsRes.kind,
      id: target.id ?? 0,
      x: target.x,
      y: target.y,
      z: target.z,
      floorIndex: targetFloor,
      dist: pathDistMeters > 0 ? pathDistMeters : straightDist,
      pathDist: pathDistMeters,
      straightDist,
      relAngle: angleTo(wpWorld.x, wpWorld.z),
      verticalDir,
      isPathGuided: true,
      waypoint: wpWorld,
      nextTransition,
      pathCells: path.filter((n) => n.f === playerFloor).slice(0, 24).map((n) => ({ gx: n.gx, gz: n.gz, f: n.f })),
    };
  }

  // Fallback Euclidean direction (e.g. if synthetic test has no walkable path)
  let target = null;
  let kind = 'core';
  if (exitOnly) {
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

  const dist = Math.hypot(target.x - playerState.x, target.z - playerState.z);
  const targetFloor = target.floorIndex ?? 0;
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
    pathDist: dist,
    straightDist: dist,
    relAngle: angleTo(target.x, target.z),
    verticalDir,
    isPathGuided: false,
    waypoint: { x: target.x, z: target.z },
    nextTransition: null,
    pathCells: [],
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
      invalidateCompassCache();
      events.coresCollected.push({ ...c, index: state.coresCollected, total: state.totalCores });
      if (typeof ctx.onAddXp === 'function') ctx.onAddXp(coreXp);

      if (state.coresCollected >= state.totalCores && !state.countdownActive) {
        const dur = activateExitAndCountdown(p.x, p.z, p.floorIndex ?? 0);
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
  invalidateCompassCache();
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
