/**
 * MazeOverdrive — Pure JS Weapons, 3D Voxel Raycast, Wall Destruction & 3x Ricochet Engine
 * Zero DOM/Three.js imports so Node unit tests verify raycasts, ricochets, and destruction directly.
 */

import {
  TILE,
  TILE_NAMES,
  WORLD_METRICS,
  FULL_WALL_TILES,
  WEAPONS_CONFIG,
  VERTICAL_CONFIG,
  UNBREAKABLE_HP_SENTINEL,
  getBalanceValue,
} from '../config/balanceConfig.js';
import {
  WEAPONS,
  getWeaponById,
  getWeaponBySlot,
  getUnlockedWeapons,
  getWeaponStat,
} from '../config/weaponsRegistry.js';
import { damageCell, getCellHp, activateSwitchStair } from '../world/mazeGenerator.js';

let levelRef = null;
let rngFn = Math.random;

let state = createDefaultState();

function createDefaultState() {
  return {
    activeSlot: 2,
    activeWeaponId: 'pistol',
    unlockedIds: ['club', 'pistol', 'mg', 'laser'],
    ammo: {
      club: Infinity,
      pistol: getWeaponStat('pistol', 'startAmmo') ?? 48,
      mg: getWeaponStat('mg', 'startAmmo') ?? 150,
      laser: getWeaponStat('laser', 'startAmmo') ?? 150,
      railgun: getWeaponStat('railgun', 'startAmmo') ?? 8,
    },
    cooldown: 0,
    firing: false,
    infAmmo: false,
    semiQueued: false,
    laserTickTimer: 0,
    laserBeam: null,
    meleeAnim: 0,
    recoil: 0,
    muzzleFlash: 0,
    projectiles: [],
    nextProjId: 1,
    targetInfo: null,
    ricochetPreview: null,
    stats: {
      shots: 0,
      hits: 0,
      blocksDestroyed: 0,
      cratesBroken: 0,
      ricochets: 0,
      selfHits: 0,
    },
  };
}

function normalizeVec(v) {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-10) return { x: 0, y: 0, z: -1 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function reflectVec(d, n) {
  const dot = d.x * n.x + d.y * n.y + d.z * n.z;
  return normalizeVec({
    x: d.x - 2 * dot * n.x,
    y: d.y - 2 * dot * n.y,
    z: d.z - 2 * dot * n.z,
  });
}

function getCellBox(tileType, gx, gz, floorY) {
  const cs = WORLD_METRICS.cellSize;
  if (tileType === TILE.EMPTY) return null;
  if (FULL_WALL_TILES.has(tileType)) {
    return {
      minX: gx * cs,
      maxX: (gx + 1) * cs,
      minY: floorY,
      maxY: floorY + WORLD_METRICS.wallHeight,
      minZ: gz * cs,
      maxZ: (gz + 1) * cs,
    };
  }
  if (tileType === TILE.HALF) {
    return {
      minX: gx * cs,
      maxX: (gx + 1) * cs,
      minY: floorY,
      maxY: floorY + WORLD_METRICS.halfWallHeight,
      minZ: gz * cs,
      maxZ: (gz + 1) * cs,
    };
  }
  if (tileType === TILE.CRATE) {
    const cr = WORLD_METRICS.crateSize;
    const pad = (cs - cr) * 0.5;
    return {
      minX: gx * cs + pad,
      maxX: (gx + 1) * cs - pad,
      minY: floorY,
      maxY: floorY + cr,
      minZ: gz * cs + pad,
      maxZ: (gz + 1) * cs - pad,
    };
  }
  return null;
}

function intersectRayAABB(origin, dir, box, maxT) {
  let tMin = -Infinity;
  let tMax = Infinity;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  // X slab
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < box.minX || origin.x > box.maxX) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (box.minX - origin.x) * inv;
    let t2 = (box.maxX - origin.x) * inv;
    let sign = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = sign;
      ny = 0;
      nz = 0;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < box.minY || origin.y > box.maxY) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (box.minY - origin.y) * inv;
    let t2 = (box.maxY - origin.y) * inv;
    let sign = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = 0;
      ny = sign;
      nz = 0;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < box.minZ || origin.z > box.maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (box.minZ - origin.z) * inv;
    let t2 = (box.maxZ - origin.z) * inv;
    let sign = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nx = 0;
      ny = 0;
      nz = sign;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin < 1e-5 || tMin > maxT) return null;
  return {
    t: tMin,
    point: {
      x: origin.x + dir.x * tMin,
      y: origin.y + dir.y * tMin,
      z: origin.z + dir.z * tMin,
    },
    normal: { x: nx, y: ny, z: nz },
  };
}

/**
 * Exact 2D DDA + 3D AABB slab raycast against solid walls, half-walls, crates, floor, and ceiling.
 */
export function castVoxelRay(levelData, origin, dirInput, maxDist = 80, floorIndex = 0) {
  const dir = normalizeVec(dirInput);
  const floor = levelData?.floors?.[floorIndex];
  const endFallback = {
    x: origin.x + dir.x * maxDist,
    y: origin.y + dir.y * maxDist,
    z: origin.z + dir.z * maxDist,
  };
  if (!floor) {
    return { hit: false, t: maxDist, point: endFallback };
  }

  const cs = WORLD_METRICS.cellSize;
  const floorY = floorIndex * WORLD_METRICS.floorHeight;
  const ceilY = floorY + WORLD_METRICS.wallHeight;

  let best = null;

  // Floor & ceiling planes
  if (dir.y < -1e-7) {
    const tFloor = (floorY - origin.y) / dir.y;
    if (tFloor >= 1e-5 && tFloor <= maxDist) {
      best = {
        hit: true,
        t: tFloor,
        point: {
          x: origin.x + dir.x * tFloor,
          y: floorY,
          z: origin.z + dir.z * tFloor,
        },
        normal: { x: 0, y: 1, z: 0 },
        kind: 'floor',
        floorIndex,
        tileType: TILE.EMPTY,
      };
    }
  } else if (dir.y > 1e-7) {
    const tCeil = (ceilY - origin.y) / dir.y;
    if (tCeil >= 1e-5 && tCeil <= maxDist) {
      best = {
        hit: true,
        t: tCeil,
        point: {
          x: origin.x + dir.x * tCeil,
          y: ceilY,
          z: origin.z + dir.z * tCeil,
        },
        normal: { x: 0, y: -1, z: 0 },
        kind: 'ceiling',
        floorIndex,
        tileType: TILE.EMPTY,
      };
    }
  }

  let gx = Math.floor(origin.x / cs);
  let gz = Math.floor(origin.z / cs);

  const stepX = dir.x > 1e-8 ? 1 : dir.x < -1e-8 ? -1 : 0;
  const stepZ = dir.z > 1e-8 ? 1 : dir.z < -1e-8 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? cs / Math.abs(dir.x) : Infinity;
  const tDeltaZ = stepZ !== 0 ? cs / Math.abs(dir.z) : Infinity;

  let tMaxX = Infinity;
  if (stepX > 0) tMaxX = ((gx + 1) * cs - origin.x) / dir.x;
  else if (stepX < 0) tMaxX = (gx * cs - origin.x) / dir.x;

  let tMaxZ = Infinity;
  if (stepZ > 0) tMaxZ = ((gz + 1) * cs - origin.z) / dir.z;
  else if (stepZ < 0) tMaxZ = (gz * cs - origin.z) / dir.z;

  const maxSteps = Math.ceil((maxDist / cs) * 2.5) + 4;
  for (let step = 0; step < maxSteps; step++) {
    const limitT = best ? best.t : maxDist;
    if (gx >= 0 && gz >= 0 && gx < floor.w && gz < floor.h) {
      const tileType = floor.cells[gz * floor.w + gx];
      if (tileType !== TILE.EMPTY) {
        const box = getCellBox(tileType, gx, gz, floorY);
        if (box) {
          const hit = intersectRayAABB(origin, dir, box, limitT);
          if (hit && hit.t < (best ? best.t : Infinity)) {
            best = {
              hit: true,
              t: hit.t,
              point: hit.point,
              normal: hit.normal,
              kind: 'cell',
              gx,
              gz,
              floorIndex,
              tileType,
            };
          }
        }
      }
    }

    const nextBoundary = Math.min(tMaxX, tMaxZ);
    const curLimit = best ? best.t : maxDist;
    if (nextBoundary > curLimit) break;

    if (tMaxX < tMaxZ) {
      gx += stepX;
      tMaxX += tDeltaX;
    } else {
      gz += stepZ;
      tMaxZ += tDeltaZ;
    }

    if (gx < -1 || gz < -1 || gx > floor.w || gz > floor.h) break;
  }

  return best || { hit: false, t: maxDist, point: endFallback };
}

/**
 * Segment vs upright vertical cylinder intersection (used for bounce #1+ player self-hit & P3 bots).
 */
export function intersectSegmentCylinder(a, b, cyl) {
  if (!cyl) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const ox = a.x - cyl.x;
  const oz = a.z - cyl.z;
  const r = cyl.radius ?? 0.42;
  const minY = cyl.y ?? 0;
  const maxY = minY + (cyl.height ?? 1.75);

  const A = dx * dx + dz * dz;
  if (A < 1e-10) {
    if (ox * ox + oz * oz <= r * r) {
      const yOk = (a.y >= minY && a.y <= maxY) || (b.y >= minY && b.y <= maxY);
      if (yOk) return { t: 0, point: { ...a } };
    }
    return null;
  }

  const B = 2 * (ox * dx + oz * dz);
  const C = ox * ox + oz * oz - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-B - sqrtDisc) / (2 * A);
  const t2 = (-B + sqrtDisc) / (2 * A);

  for (const t of [t1, t2]) {
    if (t < 0 || t > 1) continue;
    const py = a.y + dy * t;
    if (py >= minY && py <= maxY) {
      return {
        t,
        point: {
          x: a.x + dx * t,
          y: py,
          z: a.z + dz * t,
        },
      };
    }
  }
  return null;
}

/**
 * Compute concrete reflection chain (up to maxBounces reflections, only on TILE.CONCRETE).
 */
export function computeRicochetPath(
  levelData,
  origin,
  dirInput,
  maxBounces = 3,
  maxDist = 42,
  floorIndex = 0,
  playerCyl = null,
) {
  const eps = getBalanceValue('WEAPONS_CONFIG.ricochetEpsilon', WEAPONS_CONFIG.ricochetEpsilon);
  let curOrigin = { x: origin.x, y: origin.y, z: origin.z };
  let curDir = normalizeVec(dirInput);
  let remainingDist = maxDist;

  const segments = [];
  const bouncePoints = [];
  let hitConcreteFirst = false;
  let selfHitRisk = false;

  for (let bounce = 0; bounce <= maxBounces; bounce++) {
    if (remainingDist <= 0.05) break;
    const hit = castVoxelRay(levelData, curOrigin, curDir, remainingDist, floorIndex);

    if (bounce === 0) {
      hitConcreteFirst = Boolean(hit.hit && hit.kind === 'cell' && hit.tileType === TILE.CONCRETE);
      if (!hitConcreteFirst) {
        segments.push({ start: curOrigin, end: hit.point, normal: hit.normal || null, bounceIndex: 0, hit });
        break;
      }
    }

    if (bounce >= 1 && playerCyl) {
      const selfHit = intersectSegmentCylinder(curOrigin, hit.point, playerCyl);
      if (selfHit) {
        selfHitRisk = true;
      }
    }

    segments.push({
      start: curOrigin,
      end: hit.point,
      normal: hit.normal || null,
      bounceIndex: bounce,
      hit,
    });

    if (!hit.hit || hit.kind !== 'cell' || hit.tileType !== TILE.CONCRETE || bounce >= maxBounces) {
      break;
    }

    bouncePoints.push({ ...hit.point });
    remainingDist -= hit.t;
    curDir = reflectVec(curDir, hit.normal);
    curOrigin = {
      x: hit.point.x + hit.normal.x * eps,
      y: hit.point.y + hit.normal.y * eps,
      z: hit.point.z + hit.normal.z * eps,
    };
  }

  return {
    active: hitConcreteFirst,
    hitConcreteFirst,
    selfHitRisk,
    segments,
    bouncePoints,
  };
}

function applySpread(dir, spread) {
  const n = normalizeVec(dir);
  if (!spread || spread <= 0) return n;
  // Build stable orthonormal basis around direction
  const up = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const rx = n.y * up.z - n.z * up.y;
  const ry = n.z * up.x - n.x * up.z;
  const rz = n.x * up.y - n.y * up.x;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  const right = { x: rx / rLen, y: ry / rLen, z: rz / rLen };
  const orthoUp = {
    x: right.y * n.z - right.z * n.y,
    y: right.z * n.x - right.x * n.z,
    z: right.x * n.y - right.y * n.x,
  };

  const sx = (rngFn() - 0.5) * 2 * spread;
  const sy = (rngFn() - 0.5) * 2 * spread;
  return normalizeVec({
    x: n.x + right.x * sx + orthoUp.x * sy,
    y: n.y + right.y * sx + orthoUp.y * sy,
    z: n.z + right.z * sx + orthoUp.z * sy,
  });
}

function createEmptyEvents() {
  return {
    wallHits: [],
    wallDestroyed: [],
    concreteBounces: [],
    selfHits: [],
    crateBroken: [],
    botHits: [],
    spawnerHits: [],
    switchesActivated: [],
    shotsFired: [],
    notices: [],
    fired: false,
  };
}

function findSwitchPedestalHit(a, b, floorIndex, levelData) {
  const list = levelData?.switchStairs;
  if (!Array.isArray(list) || list.length === 0) return null;
  const r = getBalanceValue('VERTICAL_CONFIG.switchPedestalRadius', VERTICAL_CONFIG.switchPedestalRadius ?? 0.45);
  const h = getBalanceValue('VERTICAL_CONFIG.switchPedestalHeight', VERTICAL_CONFIG.switchPedestalHeight ?? 1.25);
  let best = null;
  let bestT = Infinity;
  for (const sw of list) {
    for (const ped of [sw.pedestal, sw.topPedestal]) {
      if (!ped || ped.floorIndex !== floorIndex) continue;
      const res = intersectSegmentCylinder(a, b, {
        x: ped.x,
        y: ped.y,
        z: ped.z,
        radius: Math.max(0.45, r),
        height: Math.max(1.25, h),
      });
      if (res && res.t < bestT) {
        bestT = res.t;
        best = { kind: 'switch', id: sw.id, stair: sw, pedestal: ped, t: res.t, point: res.point };
      }
    }
  }
  return best;
}

function applySwitchPedestalHit(swHit, ctx, events) {
  const sw = swHit.stair;
  if (!sw) return null;
  if (sw.active) return { activated: false, stair: sw };
  const res = typeof ctx.onSwitchActivate === 'function'
    ? ctx.onSwitchActivate(sw.id)
    : activateSwitchStair(sw.id, ctx.levelData || levelRef);
  if (res?.activated) {
    events.switchesActivated.push({
      id: sw.id,
      fromFloor: sw.fromFloor,
      toFloor: sw.toFloor,
      point: swHit.point,
    });
    events.notices.push(`Schalter-Podest aktiviert! Treppe (E${sw.fromFloor + 1}→E${sw.toFloor + 1}) eingerastet!`);
  }
  return res;
}

function findClosestEntityHit(a, b, floorIndex, bots = [], spawners = []) {
  let best = null;
  let bestT = Infinity;

  const checkList = (list, kind) => {
    if (!Array.isArray(list)) return;
    for (const ent of list) {
      if (!ent || ent.alive === false) continue;
      if ((ent.floorIndex ?? 0) !== floorIndex) continue;
      const res = intersectSegmentCylinder(a, b, ent);
      if (res && res.t < bestT) {
        bestT = res.t;
        best = { kind, id: ent.id, t: res.t, point: res.point, entity: ent };
      }
    }
  };

  checkList(bots, 'bot');
  checkList(spawners, 'spawner');
  return best;
}

function applyEntityHit(entHit, dmg, weaponDef, hitDir, ctx, events, isMelee = false) {
  state.stats.hits += 1;
  if (entHit.kind === 'bot') {
    const knockbackForce = isMelee ? (getWeaponStat(weaponDef.id, 'knockback') ?? weaponDef.knockback ?? 9.0) : 1.4;
    const result = typeof ctx.onBotHit === 'function'
      ? ctx.onBotHit(entHit.id, dmg, {
          hitY: entHit.point.y,
          point: entHit.point,
          weaponId: weaponDef.id,
          knockbackDir: hitDir,
          knockbackForce,
        })
      : { hit: true, killed: false, dmgApplied: dmg };
    events.botHits.push({
      id: entHit.id,
      weaponId: weaponDef.id,
      point: entHit.point,
      color: weaponDef.tracerColor,
      dmg: result?.dmgApplied ?? dmg,
      killed: Boolean(result?.killed),
      headshot: Boolean(result?.headshot),
      botType: result?.botType || entHit.entity.botType,
    });
    return result;
  }

  const result = typeof ctx.onSpawnerHit === 'function'
    ? ctx.onSpawnerHit(entHit.id, dmg, { point: entHit.point, weaponId: weaponDef.id })
    : { hit: true, destroyed: false };
  events.spawnerHits.push({
    id: entHit.id,
    weaponId: weaponDef.id,
    point: entHit.point,
    color: weaponDef.tracerColor,
    dmg,
    destroyed: Boolean(result?.destroyed),
  });
  return result;
}

function makePlayerCyl(playerState) {
  if (!playerState) return null;
  return {
    x: playerState.x,
    y: playerState.y,
    z: playerState.z,
    radius: getBalanceValue('PLAYER_CONFIG.radius', 0.42),
    height: playerState.currentHeight ?? 1.75,
  };
}

function handleCellDamageResult(res, hit, weaponDef, events) {
  if (!res.hit) return;
  if (res.damaged) {
    state.stats.hits += 1;
    events.wallHits.push({
      floorIdx: res.floorIdx,
      gx: res.gx,
      gz: res.gz,
      tileType: res.destroyed ? res.prevTileType : res.tileType,
      hp: res.hp,
      maxHp: res.maxHp,
      ratio: res.ratio,
      point: hit.point,
      normal: hit.normal,
      color: weaponDef.tracerColor,
    });
  } else {
    events.wallHits.push({
      floorIdx: res.floorIdx,
      gx: res.gx,
      gz: res.gz,
      tileType: res.tileType,
      hp: res.hp,
      maxHp: res.maxHp,
      ratio: res.ratio,
      point: hit.point,
      normal: hit.normal,
      color: weaponDef.tracerColor,
      immuneReason: res.immuneReason,
    });
    if (res.immuneReason === 'club_only') {
      events.notices.push('Kiste: Nur mit Laserkeule [1] aufschlagbar');
    }
  }

  if (res.destroyed) {
    state.stats.blocksDestroyed += 1;
    events.wallDestroyed.push({
      floorIdx: res.floorIdx,
      gx: res.gx,
      gz: res.gz,
      prevTileType: res.prevTileType,
      dirtyChunk: res.dirtyChunk,
      point: hit.point,
    });
    if (res.prevTileType === TILE.CRATE) {
      state.stats.cratesBroken += 1;
      const refill = getBalanceValue('WEAPONS_CONFIG.crateAmmoRefill', WEAPONS_CONFIG.crateAmmoRefill);
      refillAmmo(refill);
      events.crateBroken.push({ point: hit.point, refill: { ...refill } });
      events.notices.push('Vorrats-Kiste aufgebrochen! (+Munition)');
    }
  }
}

function executeShot(weaponDef, ctx, events) {
  const levelData = ctx.levelData || levelRef;
  const aimRay = ctx.aimRay;
  if (!levelData || !aimRay) return false;

  const floorIndex = ctx.playerState?.floorIndex ?? 0;
  const fireRate = getWeaponStat(weaponDef.id, 'fireRate') ?? weaponDef.fireRate;
  const ammoCost = getWeaponStat(weaponDef.id, 'ammoCost') ?? weaponDef.ammoCost;

  if (weaponDef.kind === 'melee') {
    state.cooldown = 1 / Math.max(0.1, fireRate);
    state.meleeAnim = 1.0;
    state.stats.shots += 1;
    events.fired = true;
    events.shotsFired.push({ weaponId: weaponDef.id, point: aimRay.origin });

    const range = getWeaponStat(weaponDef.id, 'range') ?? WEAPONS_CONFIG.meleeRange;
    const hit = castVoxelRay(levelData, aimRay.origin, aimRay.dir, range, floorIndex);
    const entHit = findClosestEntityHit(aimRay.origin, hit.point, floorIndex, ctx.bots, ctx.spawners);
    const swHit = findSwitchPedestalHit(aimRay.origin, hit.point, floorIndex, levelData);
    if (swHit && (!entHit || swHit.t < entHit.t)) {
      applySwitchPedestalHit(swHit, { ...ctx, levelData }, events);
      return true;
    }
    if (entHit) {
      const dmg = getWeaponStat(weaponDef.id, 'dmg') ?? weaponDef.dmg;
      applyEntityHit(entHit, dmg, weaponDef, aimRay.dir, ctx, events, true);
      return true;
    }

    if (hit.hit && hit.kind === 'cell') {
      const dmg = hit.tileType === TILE.CRATE
        ? (getWeaponStat(weaponDef.id, 'crateDmg') ?? 30)
        : (getWeaponStat(weaponDef.id, 'wallDmg') ?? 0);
      const res = damageCell(floorIndex, hit.gx, hit.gz, dmg, { breaksCrates: true }, levelData);
      handleCellDamageResult(res, hit, weaponDef, events);
    }
    return true;
  }

  if (weaponDef.kind === 'projectile') {
    const curAmmo = state.ammo[weaponDef.id] ?? 0;
    if (!state.infAmmo && curAmmo < ammoCost) {
      events.notices.push(`${weaponDef.name}: Keine Munition!`);
      return false;
    }
    if (!state.infAmmo) {
      state.ammo[weaponDef.id] = Math.max(0, curAmmo - ammoCost);
    }
    state.cooldown = 1 / Math.max(0.1, fireRate);
    state.recoil = 1.0;
    state.muzzleFlash = getBalanceValue('WEAPONS_CONFIG.muzzleFlashDuration', WEAPONS_CONFIG.muzzleFlashDuration);
    state.stats.shots += 1;
    events.fired = true;
    events.shotsFired.push({ weaponId: weaponDef.id, point: aimRay.origin });

    const maxProj = getBalanceValue('WEAPONS_CONFIG.maxActiveProjectiles', WEAPONS_CONFIG.maxActiveProjectiles);
    if (state.projectiles.length >= maxProj) {
      state.projectiles.shift();
    }

    const spread = getWeaponStat(weaponDef.id, 'spread') ?? 0;
    const dir = applySpread(aimRay.dir, spread);
    const speed = getWeaponStat(weaponDef.id, 'projectileSpeed') ?? 68;
    const startPos = {
      x: aimRay.origin.x + dir.x * 0.15,
      y: aimRay.origin.y + dir.y * 0.15,
      z: aimRay.origin.z + dir.z * 0.15,
    };

    state.projectiles.push({
      id: state.nextProjId++,
      weaponId: weaponDef.id,
      floorIndex,
      pos: { ...startPos },
      prevPos: { ...startPos },
      dir,
      speed,
      dmg: getWeaponStat(weaponDef.id, 'dmg') ?? weaponDef.dmg,
      wallDmg: getWeaponStat(weaponDef.id, 'wallDmg') ?? weaponDef.wallDmg,
      bouncesRemaining: getWeaponStat(weaponDef.id, 'bounces') ?? weaponDef.bounces,
      bounceCount: 0,
      life: 0,
      maxLife: 2.2,
      color: weaponDef.tracerColor,
    });
    return true;
  }

  return false;
}

function updateTargetAndPreview(levelData, aimRay, playerState, bots = [], spawners = []) {
  const activeDef = getWeaponById(state.activeWeaponId);
  if (!levelData || !aimRay || !activeDef) {
    state.targetInfo = null;
    state.ricochetPreview = null;
    return;
  }
  const floorIndex = playerState?.floorIndex ?? 0;
  const maxDist = getBalanceValue('WEAPONS_CONFIG.previewMaxDist', WEAPONS_CONFIG.previewMaxDist);
  const hit = castVoxelRay(levelData, aimRay.origin, aimRay.dir, maxDist, floorIndex);
  const entHit = findClosestEntityHit(aimRay.origin, hit.point, floorIndex, bots, spawners);
  const swHit = findSwitchPedestalHit(aimRay.origin, hit.point, floorIndex, levelData);

  if (swHit && (!entHit || swHit.t < entHit.t)) {
    const dist = Math.hypot(
      swHit.point.x - aimRay.origin.x,
      swHit.point.y - aimRay.origin.y,
      swHit.point.z - aimRay.origin.z,
    );
    state.targetInfo = {
      kind: 'switch',
      id: swHit.id,
      active: Boolean(swHit.stair.active),
      fromFloor: swHit.stair.fromFloor,
      toFloor: swHit.stair.toFloor,
      dist,
      isConcrete: false,
      isCrate: false,
    };
    state.ricochetPreview = null;
    return;
  }

  if (entHit) {
    const dist = Math.hypot(
      entHit.point.x - aimRay.origin.x,
      entHit.point.y - aimRay.origin.y,
      entHit.point.z - aimRay.origin.z,
    );
    if (entHit.kind === 'bot') {
      const b = entHit.entity;
      const typeName = b.botType === 'elite' ? 'ELITE' : b.botType === 'hunter' ? 'HUNTER' : 'SCOUT';
      state.targetInfo = {
        kind: 'bot',
        id: b.id,
        botType: b.botType,
        weaponId: b.weaponId,
        label: typeName,
        hp: b.hp,
        maxHp: b.maxHp,
        shield: b.shield ?? 0,
        dist,
        isConcrete: false,
        isCrate: false,
      };
    } else {
      const s = entHit.entity;
      state.targetInfo = {
        kind: 'spawner',
        id: s.id,
        label: 'Bot-Zentrale',
        hp: s.hp,
        maxHp: s.maxHp,
        shield: 0,
        dist,
        isConcrete: false,
        isCrate: false,
      };
    }
    state.ricochetPreview = null;
    return;
  }

  if (hit.hit && hit.kind === 'cell') {
    const info = getCellHp(floorIndex, hit.gx, hit.gz, levelData);
    state.targetInfo = {
      kind: 'cell',
      gx: hit.gx,
      gz: hit.gz,
      tileType: info.tileType,
      tileName: TILE_NAMES[info.tileType] || 'unknown',
      hp: info.hp,
      maxHp: info.maxHp,
      ratio: info.ratio,
      dist: hit.t,
      isConcrete: info.tileType === TILE.CONCRETE || info.maxHp >= UNBREAKABLE_HP_SENTINEL,
      isCrate: info.tileType === TILE.CRATE,
    };
  } else {
    state.targetInfo = null;
  }

  const bounces = getWeaponStat(activeDef.id, 'bounces') ?? 0;
  if (bounces > 0 && state.targetInfo?.isConcrete) {
    state.ricochetPreview = computeRicochetPath(
      levelData,
      aimRay.origin,
      aimRay.dir,
      bounces,
      maxDist,
      floorIndex,
      makePlayerCyl(playerState),
    );
  } else {
    state.ricochetPreview = null;
  }
}

export function selectSlot(slot) {
  const def = getWeaponBySlot(slot);
  if (!def || !state.unlockedIds.includes(def.id)) return false;
  if (state.activeSlot !== def.slot) {
    state.activeSlot = def.slot;
    state.activeWeaponId = def.id;
    state.laserBeam = null;
    state.laserTickTimer = 0;
    state.recoil = 0;
    state.meleeAnim = 0;
  }
  return true;
}

export function selectWeapon(id) {
  const def = getWeaponById(id);
  if (!def) return false;
  return selectSlot(def.slot);
}

export function cycleWeapon(delta) {
  const unlockedSlots = WEAPONS.filter((w) => state.unlockedIds.includes(w.id))
    .map((w) => w.slot)
    .sort((a, b) => a - b);
  if (unlockedSlots.length === 0) return false;
  const idx = unlockedSlots.indexOf(state.activeSlot);
  const step = delta >= 0 ? 1 : -1;
  const nextIdx = (idx + step + unlockedSlots.length) % unlockedSlots.length;
  return selectSlot(unlockedSlots[nextIdx]);
}

export function setFiring(active) {
  const wasFiring = state.firing;
  state.firing = Boolean(active);
  if (state.firing && !wasFiring) {
    state.semiQueued = true;
  }
  if (!state.firing) {
    state.laserBeam = null;
  }
}

export function refillAmmo(refillMap = {}) {
  for (const [id, delta] of Object.entries(refillMap)) {
    const def = getWeaponById(id);
    if (!def || !Number.isFinite(def.maxAmmo)) continue;
    const cur = state.ammo[id] ?? 0;
    state.ammo[id] = Math.min(def.maxAmmo, cur + delta);
  }
}

export function setInfAmmo(enabled) {
  state.infAmmo = Boolean(enabled);
  return state.infAmmo;
}

export function isInfAmmo() {
  return Boolean(state.infAmmo);
}

export function setAmmo(weaponId, amount) {
  if (!weaponId) return 0;
  const clamped = Math.max(0, Number(amount) || 0);
  state.ammo[weaponId] = clamped;
  return clamped;
}

export function fireOnce(ctx = {}) {
  const events = createEmptyEvents();
  const def = getWeaponById(state.activeWeaponId);
  if (!def) return events;
  executeShot(def, ctx, events);
  return events;
}

export function init(levelData, opts = {}) {
  levelRef = levelData || null;
  rngFn = typeof opts.rng === 'function' ? opts.rng : Math.random;
  state = createDefaultState();

  const unlocked = getUnlockedWeapons(opts.playerLevel ?? 1, opts.includeP2Showcase ?? true);
  state.unlockedIds = unlocked.map((w) => w.id);
  if (opts.activeSlot && state.unlockedIds.includes(getWeaponBySlot(opts.activeSlot)?.id)) {
    selectSlot(opts.activeSlot);
  } else {
    selectSlot(2);
  }
  return getState();
}

export function update(dt, ctx = {}) {
  const events = createEmptyEvents();
  const levelData = ctx.levelData || levelRef;
  if (!levelData) return events;
  levelRef = levelData;

  const clampedDt = Math.min(Math.max(dt || 0, 0), 0.05);
  const worldTimeScale = ctx.worldTimeScale ?? 1.0;

  // Decay animations & cooldown
  state.cooldown = Math.max(0, state.cooldown - clampedDt);
  state.meleeAnim = Math.max(0, state.meleeAnim - clampedDt * 4.5);
  state.recoil = Math.max(0, state.recoil - clampedDt * 8.0);
  state.muzzleFlash = Math.max(0, state.muzzleFlash - clampedDt);

  const activeDef = getWeaponById(state.activeWeaponId);
  const canFire = !ctx.paused && clampedDt > 0 && activeDef;

  if (canFire && activeDef.kind === 'beam') {
    const ammoCostPerSec = getWeaponStat(activeDef.id, 'ammoCost') ?? activeDef.ammoCost;
    if (state.firing && (state.infAmmo || (state.ammo.laser ?? 0) > 0) && ctx.aimRay) {
      if (!state.infAmmo) {
        state.ammo.laser = Math.max(0, state.ammo.laser - ammoCostPerSec * clampedDt);
      }
      const range = getWeaponStat(activeDef.id, 'range') ?? 48;
      const floorIndex = ctx.playerState?.floorIndex ?? 0;
      const hit = castVoxelRay(levelData, ctx.aimRay.origin, ctx.aimRay.dir, range, floorIndex);
      const entHit = findClosestEntityHit(ctx.aimRay.origin, hit.point, floorIndex, ctx.bots, ctx.spawners);
      const swHit = findSwitchPedestalHit(ctx.aimRay.origin, hit.point, floorIndex, levelData);
      const beamHitsSwitch = Boolean(swHit && (!entHit || swHit.t < entHit.t));
      const beamEnd = beamHitsSwitch ? swHit.point : (entHit ? entHit.point : hit.point);

      state.laserBeam = {
        start: { ...ctx.aimRay.origin },
        end: { ...beamEnd },
        normal: (beamHitsSwitch || entHit) ? null : (hit.normal || null),
        color: activeDef.tracerColor,
        hit: Boolean(beamHitsSwitch || entHit || hit.hit),
      };
      state.recoil = 0.25;
      events.fired = true;

      const tickInterval = getBalanceValue('WEAPONS_CONFIG.laserTickInterval', WEAPONS_CONFIG.laserTickInterval);
      state.laserTickTimer += clampedDt;
      if (state.laserTickTimer >= tickInterval) {
        state.laserTickTimer -= tickInterval;
        state.stats.shots += 1;
        events.shotsFired.push({ weaponId: activeDef.id, point: ctx.aimRay.origin });
        if (beamHitsSwitch) {
          applySwitchPedestalHit(swHit, { ...ctx, levelData }, events);
        } else if (entHit) {
          const tickEntDmg = (getWeaponStat(activeDef.id, 'dmg') ?? activeDef.dmg) * tickInterval;
          applyEntityHit(entHit, tickEntDmg, activeDef, ctx.aimRay.dir, ctx, events, false);
        } else if (hit.hit && hit.kind === 'cell') {
          const tickDmg = (getWeaponStat(activeDef.id, 'wallDmg') ?? activeDef.wallDmg) * tickInterval;
          const res = damageCell(floorIndex, hit.gx, hit.gz, tickDmg, { breaksCrates: false }, levelData);
          handleCellDamageResult(res, hit, activeDef, events);
        }
      }
    } else {
      state.laserBeam = null;
      state.laserTickTimer = 0;
      if (state.firing && !state.infAmmo && (state.ammo.laser ?? 0) <= 0) {
        events.notices.push('Laser: Energie leer!');
        state.firing = false;
      }
    }
  } else if (canFire) {
    state.laserBeam = null;
    const shouldFire = activeDef.auto ? state.firing : state.semiQueued || state.firing;
    if (shouldFire && state.cooldown <= 0) {
      executeShot(activeDef, { ...ctx, levelData }, events);
      state.semiQueued = false;
    }
  } else {
    state.laserBeam = null;
  }

  // Advance active projectiles with sub-step concrete ricochet + switch + entity hit + self-hit check
  const eps = getBalanceValue('WEAPONS_CONFIG.ricochetEpsilon', WEAPONS_CONFIG.ricochetEpsilon);
  const playerCyl = makePlayerCyl(ctx.playerState);
  const surviving = [];

  for (const proj of state.projectiles) {
    proj.life += clampedDt * worldTimeScale;
    if (proj.life >= proj.maxLife) continue;

    proj.prevPos = { ...proj.pos };
    let remDist = proj.speed * clampedDt * worldTimeScale;
    let alive = true;

    for (let bounceIter = 0; bounceIter < 6 && remDist > 1e-4 && alive; bounceIter++) {
      const hit = castVoxelRay(levelData, proj.pos, proj.dir, remDist, proj.floorIndex);
      const segEnd = hit.point;

      // Check closest hit against bots/spawners/switch pedestals BEFORE wall end (works on bounce 0 AND ricochet bounces 1-3!)
      const entHit = findClosestEntityHit(proj.pos, segEnd, proj.floorIndex, ctx.bots, ctx.spawners);
      const swHit = findSwitchPedestalHit(proj.pos, segEnd, proj.floorIndex, levelData);
      const selfHit = proj.bounceCount >= 1 && playerCyl
        ? intersectSegmentCylinder(proj.pos, segEnd, playerCyl)
        : null;

      if (selfHit && (!entHit || selfHit.t <= entHit.t) && (!swHit || selfHit.t <= swHit.t)) {
        state.stats.selfHits += 1;
        events.selfHits.push({
          weaponId: proj.weaponId,
          dmg: proj.dmg,
          point: selfHit.point,
          bounceCount: proj.bounceCount,
        });
        if (typeof ctx.onPlayerHit === 'function') {
          ctx.onPlayerHit(proj.dmg, {
            source: 'ricochet',
            weaponId: proj.weaponId,
            point: selfHit.point,
          });
        }
        alive = false;
        break;
      }

      if (swHit && (!entHit || swHit.t <= entHit.t)) {
        applySwitchPedestalHit(swHit, { ...ctx, levelData }, events);
        events.wallHits.push({
          floorIdx: proj.floorIndex,
          tileType: TILE.EMPTY,
          point: swHit.point,
          normal: { x: 0, y: 1, z: 0 },
          color: proj.color,
        });
        alive = false;
        break;
      }

      if (entHit) {
        const wDef = getWeaponById(proj.weaponId) || { id: proj.weaponId, tracerColor: proj.color };
        applyEntityHit(entHit, proj.dmg, wDef, proj.dir, ctx, events, false);
        alive = false;
        break;
      }

      if (!hit.hit) {
        proj.pos = { ...segEnd };
        remDist = 0;
        break;
      }

      if (hit.kind === 'cell' && hit.tileType === TILE.CONCRETE && proj.bouncesRemaining > 0) {
        proj.bouncesRemaining -= 1;
        proj.bounceCount += 1;
        state.stats.ricochets += 1;
        events.concreteBounces.push({
          weaponId: proj.weaponId,
          point: hit.point,
          normal: hit.normal,
          bounceCount: proj.bounceCount,
          color: proj.color,
        });
        remDist -= hit.t;
        proj.dir = reflectVec(proj.dir, hit.normal);
        proj.pos = {
          x: hit.point.x + hit.normal.x * eps,
          y: hit.point.y + hit.normal.y * eps,
          z: hit.point.z + hit.normal.z * eps,
        };
        continue;
      }

      if (hit.kind === 'cell') {
        const wDef = getWeaponById(proj.weaponId) || { tracerColor: proj.color };
        const res = damageCell(proj.floorIndex, hit.gx, hit.gz, proj.wallDmg, { breaksCrates: false }, levelData);
        handleCellDamageResult(res, hit, wDef, events);
      } else {
        events.wallHits.push({
          floorIdx: proj.floorIndex,
          tileType: TILE.EMPTY,
          point: hit.point,
          normal: hit.normal,
          color: proj.color,
        });
      }
      alive = false;
    }

    if (alive) {
      surviving.push(proj);
    }
  }
  state.projectiles = surviving;

  updateTargetAndPreview(levelData, ctx.aimRay, ctx.playerState, ctx.bots, ctx.spawners);
  return events;
}

export function getState() {
  return {
    ...state,
    ammo: { ...state.ammo },
    unlockedIds: [...state.unlockedIds],
    stats: { ...state.stats },
    projectiles: state.projectiles.map((p) => ({
      ...p,
      pos: { ...p.pos },
      prevPos: { ...p.prevPos },
      dir: { ...p.dir },
    })),
    laserBeam: state.laserBeam ? { ...state.laserBeam } : null,
    targetInfo: state.targetInfo ? { ...state.targetInfo } : null,
    ricochetPreview: state.ricochetPreview
      ? {
          ...state.ricochetPreview,
          segments: state.ricochetPreview.segments.map((s) => ({
            ...s,
            start: { ...s.start },
            end: { ...s.end },
          })),
          bouncePoints: state.ricochetPreview.bouncePoints.map((b) => ({ ...b })),
        }
      : null,
  };
}

// Module lifecycle contract
export function exportState() {
  return {
    activeSlot: state.activeSlot,
    activeWeaponId: state.activeWeaponId,
    unlockedIds: [...state.unlockedIds],
    ammo: { ...state.ammo },
    stats: { ...state.stats },
  };
}

export function importState(saved) {
  if (!saved || typeof saved !== 'object') return getState();
  if (Array.isArray(saved.unlockedIds)) {
    state.unlockedIds = [...saved.unlockedIds];
  }
  if (saved.ammo && typeof saved.ammo === 'object') {
    state.ammo = { ...state.ammo, ...saved.ammo };
  }
  if (saved.stats && typeof saved.stats === 'object') {
    state.stats = { ...state.stats, ...saved.stats };
  }
  if (typeof saved.activeSlot === 'number') {
    selectSlot(saved.activeSlot);
  } else if (typeof saved.activeWeaponId === 'string') {
    selectWeapon(saved.activeWeaponId);
  }
  state.projectiles = [];
  state.laserBeam = null;
  return getState();
}
