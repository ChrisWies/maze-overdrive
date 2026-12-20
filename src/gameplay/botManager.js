/**
 * MazeOverdrive — Pure JS Bot AI, Spawner Terminals, Anti-Stuck/Anti-Cluster & Bot Projectiles
 * Zero DOM/Three.js imports so Node unit tests verify AI, LOS, headshots, and spawners directly.
 */

import {
  TILE,
  WORLD_METRICS,
  DIFFICULTY,
  BOT_STATS,
  BOT_AI_CONFIG,
  SPAWNER_CONFIG,
  UNLOCK_SCHEDULE,
  PLAYER_CONFIG,
  FULL_WALL_TILES,
  getBalanceValue,
  getGlobalSpeedScale,
  gridToWorldCenter,
} from '../config/balanceConfig.js';
import { mulberry32, hashSeed, isHoleCell } from '../world/mazeGenerator.js';
import { castVoxelRay, intersectSegmentCylinder } from './weapons.js';

let levelRef = null;
let rngFn = mulberry32(1);
let state = createDefaultState();

function createDefaultState() {
  return {
    bots: [],
    spawners: [],
    projectiles: [],
    pings: [],
    nextBotId: 1,
    nextSpawnerId: 1,
    nextProjId: 1,
    stats: {
      killsTotal: 0,
      killsByType: { scout: 0, hunter: 0, elite: 0 },
      spawnersDestroyed: 0,
      headshots: 0,
    },
  };
}

function getLevelScaling(level = 1) {
  const sc = getBalanceValue('BOT_AI_CONFIG.levelScaling', BOT_AI_CONFIG.levelScaling);
  const steps = Math.max(0, Math.floor(Number(level) || 1) - 1);
  return {
    hpMult: Math.min(sc.hpCap, 1 + steps * sc.hpPerLevel),
    speedMult: Math.min(sc.speedCap, 1 + steps * sc.speedPerLevel),
    reactionMult: Math.max(sc.reactionMin, 1 - steps * sc.reactionDecayPerLevel),
    spreadMult: Math.max(sc.spreadMinFactor, 1 - steps * sc.spreadDecayPerLevel),
    xpMult: 1 + steps * sc.xpPerLevel,
  };
}

function isFeatureUnlocked(feature, level = 1) {
  for (const tier of UNLOCK_SCHEDULE) {
    if (level >= tier.minLevel && tier.unlocks.includes(feature)) return true;
  }
  return false;
}

function getCellAt(floor, gx, gz) {
  if (!floor || gx < 0 || gz < 0 || gx >= floor.w || gz >= floor.h) return TILE.CONCRETE;
  return floor.cells[gz * floor.w + gx];
}

function isPassableForBot(floor, gx, gz, levelData = levelRef) {
  const t = getCellAt(floor, gx, gz);
  if (t !== TILE.EMPTY && t !== TILE.HALF) return false;
  if (levelData && isHoleCell(floor.index ?? 0, gx, gz, levelData)) return false;
  return true;
}

function buildEmptyEvents() {
  return {
    botAlerts: [],
    botShots: [],
    botSteps: [],
    botDamaged: [],
    botKilled: [],
    spawnerSpawns: [],
    spawnerDestroyed: [],
    playerHits: [],
  };
}

function syncBotLiveParams(bot) {
  if (!bot) return;
  const hpMult = Math.max(0.1, Number(getBalanceValue('BOT_AI_CONFIG.botHpMult', 1.0)) || 1.0);
  const speedMult = Math.max(0.1, Number(getBalanceValue('BOT_AI_CONFIG.botSpeedMult', 1.0)) || 1.0);
  const dmgMult = Math.max(0.05, Number(getBalanceValue('BOT_AI_CONFIG.botDamageMult', 1.0)) || 1.0);
  const fireRateMult = Math.max(0.1, Number(getBalanceValue('BOT_AI_CONFIG.botFireRateMult', 1.0)) || 1.0);
  const burstPauseMult = Math.max(0.1, Number(getBalanceValue('BOT_AI_CONFIG.botBurstPauseMult', 1.0)) || 1.0);
  const projSpeedMult = Math.max(0.1, Number(getBalanceValue('BOT_AI_CONFIG.botProjectileSpeedMult', 1.0)) || 1.0);
  const aimDelayMult = Math.max(0.1, Number(getBalanceValue('BOT_AI_CONFIG.botAimDelayMult', 1.0)) || 1.0);
  const spreadMult = Math.max(0.05, Number(getBalanceValue('BOT_AI_CONFIG.botSpreadMult', 1.0)) || 1.0);

  const prevMaxHp = bot.maxHp || bot.baseMaxHp || 1;
  const nextMaxHp = Math.max(1, Math.round((bot.baseMaxHp || prevMaxHp) * hpMult));
  if (bot.alive && nextMaxHp !== prevMaxHp) {
    const ratio = Math.max(0, Math.min(1, bot.hp / prevMaxHp));
    bot.maxHp = nextMaxHp;
    bot.hp = Math.min(nextMaxHp, Math.max(1, Math.round(ratio * nextMaxHp)));
  } else {
    bot.maxHp = nextMaxHp;
  }

  bot.speed = (bot.baseSpeed ?? bot.speed) * speedMult;
  bot.dmg = Math.max(1, Math.round((bot.baseDmg ?? bot.dmg) * dmgMult));
  bot.fireRate = (bot.baseFireRate ?? bot.fireRate) * fireRateMult;
  bot.burstPause = Math.max(0.15, (bot.baseBurstPause ?? bot.burstPause) * burstPauseMult);
  bot.projectileSpeed = (bot.baseProjectileSpeed ?? bot.projectileSpeed) * projSpeedMult;
  bot.aimDelayMin = Math.max(0.1, (bot.baseAimDelayMin ?? bot.aimDelayMin) * aimDelayMult);
  bot.aimDelayMax = Math.max(bot.aimDelayMin, (bot.baseAimDelayMax ?? bot.aimDelayMax) * aimDelayMult);
  bot.spread = Math.max(0, (bot.baseSpread ?? bot.spread) * spreadMult);
}

export function syncAllBotsLiveParams() {
  for (const bot of state.bots) {
    if (bot.alive) syncBotLiveParams(bot);
  }
}

function makeBotEntity(type, x, y, z, floorIndex, level, difficulty, spawnerId = null) {
  const base = BOT_STATS[type] || BOT_STATS.scout;
  const diff = DIFFICULTY[difficulty] || DIFFICULTY.medium;
  const scale = getLevelScaling(level);
  const baseMaxHp = Math.max(1, Math.round(base.hp * diff.botHp * scale.hpMult));
  const baseSpeed = base.speed * scale.speedMult;
  const baseDmg = Math.max(1, Math.round(base.dmg * diff.botDmg));
  const baseFireRate = base.fireRate;
  const baseBurstPause = base.burstPause ?? 1.6;
  const baseProjectileSpeed = base.projectileSpeed;
  const baseSpread = base.spread * scale.spreadMult;
  const baseAimDelayMin = base.aimDelayMin * scale.reactionMult;
  const baseAimDelayMax = base.aimDelayMax * scale.reactionMult;

  const bot = {
    id: state.nextBotId++,
    type,
    rank: base.rank,
    color: base.color,
    weaponId: base.weaponId,
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: rngFn() * Math.PI * 2,
    floorIndex,
    radius: base.radius,
    height: base.height,
    baseMaxHp,
    baseSpeed,
    baseFireRate,
    baseBurstPause,
    baseDmg,
    baseProjectileSpeed,
    baseSpread,
    baseAimDelayMin,
    baseAimDelayMax,
    hp: baseMaxHp,
    maxHp: baseMaxHp,
    shield: base.shield || 0,
    maxShield: base.shield || 0,
    speed: baseSpeed,
    fireRate: baseFireRate,
    burstCount: base.burstCount ?? 1,
    burstPause: baseBurstPause,
    burstRemaining: base.burstCount ?? 1,
    dmg: baseDmg,
    projectileSpeed: baseProjectileSpeed,
    sightRange: base.sightRange,
    jumpForce: base.jumpForce,
    spread: baseSpread,
    aimDelayMin: baseAimDelayMin,
    aimDelayMax: baseAimDelayMax,
    hasWarnLaser: Boolean(base.hasWarnLaser),
    warnLaserTime: base.warnLaserTime ?? 0.65,
    warnLaser: null,
    ammo: base.ammoStart,
    maxAmmo: base.ammoMax,
    heldItem: null,
    xpReward: Math.round(base.xp * scale.xpMult),
    aiState: 'PATROL', // 'PATROL' | 'ALERT' | 'HUNT' | 'SEEK_ITEM' | 'COUNTDOWN_HUNT'
    hasLineOfSight: false,
    aimTimer: 0,
    fireCooldown: 0.25,
    repathTimer: 0,
    path: [],
    targetPos: null,
    targetPickupId: null,
    lastKnownPlayer: null,
    stuckTimer: 0,
    lastProgressX: x,
    lastProgressZ: z,
    stepTimer: base.stepInterval * rngFn(),
    stepInterval: base.stepInterval,
    grounded: true,
    hitFlash: 0,
    sparking: false,
    walkPhase: 0,
    spawnerId,
    alive: true,
  };
  syncBotLiveParams(bot);
  return bot;
}

function makeSpawnerEntity(gx, gz, floorIndex, difficulty, level) {
  const diff = DIFFICULTY[difficulty] || DIFFICULTY.medium;
  const maxHp = getBalanceValue('SPAWNER_CONFIG.hp', SPAWNER_CONFIG.hp);
  const wp = gridToWorldCenter(gx, gz, floorIndex);
  const activeCap =
    SPAWNER_CONFIG.activeCapByDifficulty[difficulty] ?? SPAWNER_CONFIG.activeCapByDifficulty.medium;
  const totalBase =
    SPAWNER_CONFIG.totalCapByDifficulty[difficulty] ?? SPAWNER_CONFIG.totalCapByDifficulty.medium;
  const totalCap = Math.max(2, Math.round(totalBase * (1 + Math.max(0, level - 1) * 0.08)));
  const interval = getBalanceValue('SPAWNER_CONFIG.spawnInterval', SPAWNER_CONFIG.spawnInterval);
  const xpReward = getBalanceValue('SPAWNER_CONFIG.xpReward', SPAWNER_CONFIG.xpReward);

  return {
    id: state.nextSpawnerId++,
    gx,
    gz,
    x: wp.x,
    y: wp.y,
    z: wp.z,
    floorIndex,
    radius: SPAWNER_CONFIG.radius,
    height: SPAWNER_CONFIG.height,
    hp: maxHp,
    maxHp,
    spawnInterval: interval,
    timer: interval * 0.55,
    activeCap: Math.max(1, Math.round(activeCap * Math.max(1, diff.spawnerCap >= 1 ? 1 : diff.spawnerCap))),
    totalCap,
    spawnedTotal: 0,
    exhausted: false,
    xpReward,
    hitFlash: 0,
    alive: true,
    static: true,
  };
}

function isVerticalLinkCell(levelData, floorIndex, gx, gz) {
  if (!levelData) return false;
  for (const l of levelData.ladders || []) {
    if ((l.fromFloor === floorIndex || l.toFloor === floorIndex) && l.gx === gx && l.gz === gz) return true;
  }
  for (const h of levelData.holes || []) {
    if ((h.fromFloor === floorIndex || h.toFloor === floorIndex) && h.gx === gx && h.gz === gz) return true;
  }
  for (const sw of levelData.switchStairs || []) {
    if (sw.fromFloor === floorIndex || sw.toFloor === floorIndex) {
      for (const c of sw.cells || []) {
        if (c.gx === gx && c.gz === gz) return true;
      }
      if (sw.landingCell && sw.landingCell.gx === gx && sw.landingCell.gz === gz) return true;
    }
    if (sw.pedestal && sw.pedestal.floorIndex === floorIndex && sw.pedestal.gx === gx && sw.pedestal.gz === gz) return true;
    if (sw.topPedestal && sw.topPedestal.floorIndex === floorIndex && sw.topPedestal.gx === gx && sw.topPedestal.gz === gz) return true;
  }
  return false;
}

function pickOpenCell(floor, floorIndex, spawn, minDistCells, avoidCells, rng, levelData = null, botType = null) {
  const spawnAsPlayer = spawn && (spawn.floorIndex ?? 0) === floorIndex
    ? {
        x: spawn.x ?? (spawn.gx + 0.5) * WORLD_METRICS.cellSize,
        y: spawn.y ?? 0,
        z: spawn.z ?? (spawn.gz + 0.5) * WORLD_METRICS.cellSize,
        eyeHeight: PLAYER_CONFIG.standEyeHeight,
        floorIndex,
      }
    : null;
  const botHeight = (botType && BOT_STATS[botType]?.height) || 1.85;
  const botSight = (botType && BOT_STATS[botType]?.sightRange) || 28;
  const thresholds = floorIndex === 0 ? [minDistCells, 6, 4, 2, 0] : [minDistCells, 4, 2, 0];

  // Pass 1: enforce no direct LOS to player spawn (on floor 0); Pass 2: fallback if a map has none
  for (const requireNoLos of [true, false]) {
    for (const minD of thresholds) {
      const minDSq = minD * minD;
      const candidates = [];
      for (let gz = 1; gz < floor.h - 1; gz++) {
        for (let gx = 1; gx < floor.w - 1; gx++) {
          if (floor.cells[gz * floor.w + gx] !== TILE.EMPTY) continue;
          if (isVerticalLinkCell(levelData, floorIndex, gx, gz)) continue;
          if (floorIndex === 0) {
            const dSpawnSq = (gx - spawn.gx) ** 2 + (gz - spawn.gz) ** 2;
            if (dSpawnSq < minDSq) continue;
          }
          let tooClose = false;
          for (const a of avoidCells) {
            if (a.floorIndex !== undefined && a.floorIndex !== floorIndex) continue;
            if ((gx - a.gx) ** 2 + (gz - a.gz) ** 2 < 4) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;
          if (requireNoLos && levelData && botType && spawnAsPlayer) {
            const wp = gridToWorldCenter(gx, gz, floorIndex);
            const probe = {
              x: wp.x,
              y: wp.y,
              z: wp.z,
              height: botHeight,
              sightRange: botSight,
              floorIndex,
              alive: true,
            };
            if (hasBotLineOfSight(levelData, probe, spawnAsPlayer)) continue;
          }
          candidates.push({ gx, gz, floorIndex });
        }
      }
      if (candidates.length > 0) {
        return candidates[Math.floor(rng() * candidates.length)];
      }
    }
  }
  return { gx: Math.max(1, spawn.gx + 2), gz: spawn.gz, floorIndex };
}

export function init(levelData, opts = {}) {
  levelRef = levelData || null;
  state = createDefaultState();
  if (!levelData || !levelData.floors?.[0]) return getState();

  const floors = levelData.floors;
  const floorCount = floors.length;
  const floor0 = floors[0];
  const seedInt = (levelData.seedHash ?? hashSeed(levelData.seed || 'W01-L001')) ^ 0xb0751234;
  rngFn = typeof opts.rng === 'function' ? opts.rng : mulberry32(seedInt >>> 0);

  if (opts.customRoster) {
    state.bots = (opts.customRoster.bots || []).map((b) =>
      makeBotEntity(b.type || 'scout', b.x, b.y ?? 0, b.z, b.floorIndex ?? 0, levelData.level ?? 1, levelData.difficulty ?? 'medium'),
    );
    state.spawners = (opts.customRoster.spawners || []).map((s) =>
      makeSpawnerEntity(s.gx, s.gz, s.floorIndex ?? 0, levelData.difficulty ?? 'medium', levelData.level ?? 1),
    );
    return getState();
  }

  const level = levelData.level ?? 1;
  const difficulty = levelData.difficulty ?? 'medium';
  const strictUnlock = opts.strictUnlockSchedule === true;
  const spawn = levelData.spawn || { gx: 1, gz: 1, floorIndex: 0 };
  const baseMinDist = Math.max(6, Math.floor(floor0.w * 0.30));
  const farMinDist = Math.max(7, Math.floor(floor0.w * 0.38));

  // Build gentle deterministic roster scaling (L1: 3 Scouts + 1 Hunter, L2: +Spawner, L3+: +Elite)
  let scoutCount = 3 + Math.floor((level - 1) / 3);
  let hunterCount = level === 1 ? 1 : 2 + Math.floor((level - 2) / 2);
  let eliteCount = level < 3 ? 0 : 1 + Math.floor((level - 3) / 4);
  let spawnerCount = level < 2 ? 0 : Math.min(3, 1 + Math.floor((level - 2) / 4));

  if (strictUnlock) {
    if (!isFeatureUnlocked('hunter', level)) hunterCount = 0;
    if (!isFeatureUnlocked('elite', level)) eliteCount = 0;
    if (!isFeatureUnlocked('spawner', level)) spawnerCount = 0;
  }

  const placed = [];
  // Spawner terminals (distributed across floors when multi-floor; top floor first after floor 0)
  for (let i = 0; i < spawnerCount; i++) {
    const sFi = floorCount === 1 ? 0 : Math.min(floorCount - 1, (i + 1) % floorCount);
    const fl = floors[sFi];
    const c = pickOpenCell(fl, sFi, spawn, sFi === 0 ? farMinDist : 2, placed, rngFn, levelData, null);
    placed.push(c);
    state.spawners.push(makeSpawnerEntity(c.gx, c.gz, sFi, difficulty, level));
  }

  const botList = [];
  for (let i = 0; i < scoutCount; i++) botList.push('scout');
  for (let i = 0; i < hunterCount; i++) botList.push('hunter');
  for (let i = 0; i < eliteCount; i++) botList.push('elite');

  for (let i = 0; i < botList.length; i++) {
    const type = botList[i];
    // Guarantee floor 0 gets at least 2 bots; distribute rest across E1..E3
    let bFi = 0;
    if (floorCount >= 2) {
      if (i < 2) {
        bFi = 0;
      } else if (type === 'elite') {
        bFi = floorCount - 1;
      } else {
        bFi = i % floorCount;
      }
    }
    const fl = floors[bFi];
    const minDist = bFi === 0 ? (type === 'elite' ? farMinDist : baseMinDist) : 2;
    const c = pickOpenCell(fl, bFi, spawn, minDist, placed, rngFn, levelData, type);
    placed.push(c);
    const wp = gridToWorldCenter(c.gx, c.gz, bFi);
    state.bots.push(makeBotEntity(type, wp.x, wp.y, wp.z, bFi, level, difficulty));
  }

  return getState();
}

export function hasBotLineOfSight(levelData, bot, playerState) {
  if (!levelData || !bot || !bot.alive || !playerState) return false;
  if ((bot.floorIndex ?? 0) !== (playerState.floorIndex ?? 0)) return false;

  const origin = {
    x: bot.x,
    y: bot.y + bot.height * 0.82,
    z: bot.z,
  };
  const target = {
    x: playerState.x,
    y: playerState.y + (playerState.eyeHeight ?? PLAYER_CONFIG.standEyeHeight) * 0.9,
    z: playerState.z,
  };
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > (bot.sightRange ?? 24) || dist < 1e-4) return false;

  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
  const hit = castVoxelRay(levelData, origin, dir, dist, bot.floorIndex ?? 0);
  return !hit.hit || hit.t >= dist - 0.12;
}

function findGridPath(floor, startGx, startGz, goalGx, goalGz, maxNodes = 250) {
  if (!floor) return [];
  const w = floor.w;
  const h = floor.h;
  const sx = Math.max(0, Math.min(w - 1, startGx));
  const sz = Math.max(0, Math.min(h - 1, startGz));
  const gx = Math.max(0, Math.min(w - 1, goalGx));
  const gz = Math.max(0, Math.min(h - 1, goalGz));
  if (sx === gx && sz === gz) return [];

  const startIdx = sz * w + sx;
  const goalIdx = gz * w + gx;
  const visited = new Uint8Array(w * h);
  const parent = new Int32Array(w * h);
  parent.fill(-1);

  const queue = [startIdx];
  visited[startIdx] = 1;
  let head = 0;
  let closestIdx = startIdx;
  let closestDistSq = (sx - gx) ** 2 + (sz - gz) ** 2;

  while (head < queue.length && head < maxNodes) {
    const cur = queue[head++];
    if (cur === goalIdx) {
      closestIdx = cur;
      break;
    }
    const cx = cur % w;
    const cz = (cur - cx) / w;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const ni = nz * w + nx;
      if (visited[ni]) continue;
      if (!isPassableForBot(floor, nx, nz) && ni !== goalIdx) continue;
      visited[ni] = 1;
      parent[ni] = cur;
      queue.push(ni);
      const dSq = (nx - gx) ** 2 + (nz - gz) ** 2;
      if (dSq < closestDistSq) {
        closestDistSq = dSq;
        closestIdx = ni;
      }
    }
  }

  const path = [];
  let trace = closestIdx;
  while (trace !== -1 && trace !== startIdx) {
    const px = trace % w;
    const pz = (trace - px) / w;
    path.push(gridToWorldCenter(px, pz, floor.index ?? 0));
    trace = parent[trace];
  }
  path.reverse();
  return path;
}

function getCellBoxForBot(tileType, gx, gz, floorY) {
  const cs = WORLD_METRICS.cellSize;
  if (FULL_WALL_TILES.has(tileType)) {
    return {
      minX: gx * cs,
      maxX: (gx + 1) * cs,
      minZ: gz * cs,
      maxZ: (gz + 1) * cs,
      topY: floorY + WORLD_METRICS.wallHeight,
      isFullWall: true,
    };
  }
  if (tileType === TILE.HALF) {
    return {
      minX: gx * cs,
      maxX: (gx + 1) * cs,
      minZ: gz * cs,
      maxZ: (gz + 1) * cs,
      topY: floorY + WORLD_METRICS.halfWallHeight,
      isFullWall: false,
    };
  }
  if (tileType === TILE.CRATE) {
    const cr = WORLD_METRICS.crateSize;
    const pad = (cs - cr) * 0.5;
    return {
      minX: gx * cs + pad,
      maxX: (gx + 1) * cs - pad,
      minZ: gz * cs + pad,
      maxZ: (gz + 1) * cs - pad,
      topY: floorY + cr,
      isFullWall: false,
    };
  }
  return null;
}

function resolveBotWallCollisions(bot, floor, floorY) {
  const cs = WORLD_METRICS.cellSize;
  const radius = bot.radius;
  let hitHalfAhead = false;

  for (let pass = 0; pass < 2; pass++) {
    const cgx = Math.floor(bot.x / cs);
    const cgz = Math.floor(bot.z / cs);
    for (let gz = cgz - 1; gz <= cgz + 1; gz++) {
      for (let gx = cgx - 1; gx <= cgx + 1; gx++) {
        const tileType = getCellAt(floor, gx, gz);
        if (tileType === TILE.EMPTY) continue;
        const box = getCellBoxForBot(tileType, gx, gz, floorY);
        if (!box) continue;
        if (!box.isFullWall && bot.y >= box.topY - 0.15) continue;

        const closestX = Math.max(box.minX, Math.min(box.maxX, bot.x));
        const closestZ = Math.max(box.minZ, Math.min(box.maxZ, bot.z));
        const dx = bot.x - closestX;
        const dz = bot.z - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq >= radius * radius) continue;

        if (tileType === TILE.HALF) hitHalfAhead = true;

        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          bot.x += (dx / dist) * push;
          bot.z += (dz / dist) * push;
        } else {
          const left = bot.x - box.minX;
          const right = box.maxX - bot.x;
          const top = bot.z - box.minZ;
          const bottom = box.maxZ - bot.z;
          const m = Math.min(left, right, top, bottom);
          if (m === left) bot.x = box.minX - radius;
          else if (m === right) bot.x = box.maxX + radius;
          else if (m === top) bot.z = box.minZ - radius;
          else bot.z = box.maxZ + radius;
        }
      }
    }
  }

  // Simple 1-block hop over HALF walls when grounded
  if (hitHalfAhead && bot.grounded) {
    bot.vy = bot.jumpForce ?? 6.5;
    bot.grounded = false;
  }
}

function chooseRandomPatrolCell(floor, bot, rng) {
  const cs = WORLD_METRICS.cellSize;
  const bgx = Math.floor(bot.x / cs);
  const bgz = Math.floor(bot.z / cs);
  for (let i = 0; i < 12; i++) {
    const tx = bgx + Math.floor((rng() - 0.5) * 14);
    const tz = bgz + Math.floor((rng() - 0.5) * 14);
    if (tx > 0 && tz > 0 && tx < floor.w - 1 && tz < floor.h - 1 && floor.cells[tz * floor.w + tx] === TILE.EMPTY) {
      return { gx: tx, gz: tz };
    }
  }
  const open = [];
  for (let gz = 1; gz < floor.h - 1; gz++) {
    for (let gx = 1; gx < floor.w - 1; gx++) {
      if (floor.cells[gz * floor.w + gx] === TILE.EMPTY) open.push({ gx, gz });
    }
  }
  if (open.length === 0) return { gx: bgx, gz: bgz };
  return open[Math.floor(rng() * open.length)];
}

function findDesiredPickup(bot, pickups) {
  if (!Array.isArray(pickups) || pickups.length === 0) return null;
  const ammoThresh = getBalanceValue('BOT_AI_CONFIG.ammoPickupThreshold', BOT_AI_CONFIG.ammoPickupThreshold);
  const wantsAmmo = bot.ammo < bot.maxAmmo * ammoThresh;
  const wantsMed = bot.hp < bot.maxHp * 0.45;
  const wantsShield = !bot.heldItem && bot.shield <= 0;
  if (!wantsAmmo && !wantsMed && !wantsShield) return null;

  let best = null;
  let bestDistSq = 14 * 14;
  for (const p of pickups) {
    if (!p || p.collected || p.floorIndex !== bot.floorIndex) continue;
    const isAmmo = p.kind.startsWith('ammo_');
    const isMed = p.kind.startsWith('medkit_');
    const isShield = p.kind === 'shield_weak';
    if ((isAmmo && wantsAmmo) || (isMed && wantsMed) || (isShield && wantsShield)) {
      const dSq = (p.x - bot.x) ** 2 + (p.z - bot.z) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = p;
      }
    }
  }
  return best;
}

function addRadarPing(x, z, floorIndex, kind, botType) {
  state.pings.push({
    x,
    z,
    floorIndex,
    kind,
    botType,
    age: 0,
    duration: getBalanceValue('BOT_AI_CONFIG.soundPingDuration', BOT_AI_CONFIG.soundPingDuration),
  });
  if (state.pings.length > 32) {
    state.pings.shift();
  }
}

export function damageBot(botId, amount, meta = {}) {
  const bot = state.bots.find((b) => b.id === botId && b.alive);
  if (!bot) return { hit: false, killed: false, dmgApplied: 0, headshot: false };

  const hsRatio = getBalanceValue('BOT_AI_CONFIG.headshotHeightRatio', BOT_AI_CONFIG.headshotHeightRatio);
  const hsMult = getBalanceValue('BOT_AI_CONFIG.headshotMultiplier', BOT_AI_CONFIG.headshotMultiplier);
  const hitY = meta.hitY ?? bot.y + bot.height * 0.5;
  const headshot = hitY >= bot.y + bot.height * hsRatio;
  const totalDmg = Math.max(0, (Number(amount) || 0) * (headshot ? hsMult : 1));

  let rem = totalDmg;
  if (bot.shield > 0) {
    const absorbed = Math.min(bot.shield, rem);
    bot.shield -= absorbed;
    rem -= absorbed;
  }
  bot.hp = Math.max(0, bot.hp - rem);
  bot.hitFlash = 0.14;
  if (headshot) state.stats.headshots += 1;
  if (meta.attackerPos && Number.isFinite(meta.attackerPos.x) && Number.isFinite(meta.attackerPos.z)) {
    bot.lastKnownPlayer = { x: meta.attackerPos.x, z: meta.attackerPos.z };
  }

  // Knockback impulse (strong for Laserkeule in narrow corridors)
  if (meta.knockbackDir && (meta.knockbackForce ?? 0) > 0) {
    const kx = meta.knockbackDir.x || 0;
    const kz = meta.knockbackDir.z || 0;
    const len = Math.hypot(kx, kz) || 1;
    bot.vx += (kx / len) * meta.knockbackForce;
    bot.vz += (kz / len) * meta.knockbackForce;
  }

  const sparkRatio = getBalanceValue('BOT_AI_CONFIG.lowHpSparkRatio', BOT_AI_CONFIG.lowHpSparkRatio);
  bot.sparking = bot.hp > 0 && bot.hp / bot.maxHp < sparkRatio;

  if (bot.hp <= 0) {
    bot.alive = false;
    bot.warnLaser = null;
    state.stats.killsTotal += 1;
    state.stats.killsByType[bot.type] = (state.stats.killsByType[bot.type] || 0) + 1;

    const dropAmmo = rngFn() < getBalanceValue('BOT_AI_CONFIG.dropAmmoChance', BOT_AI_CONFIG.dropAmmoChance);
    const dropMedkit = rngFn() < getBalanceValue('BOT_AI_CONFIG.dropMedkitChance', BOT_AI_CONFIG.dropMedkitChance);
    return {
      hit: true,
      killed: true,
      headshot,
      dmgApplied: totalDmg,
      xp: bot.xpReward,
      botType: bot.type,
      point: { x: bot.x, y: bot.y + bot.height * 0.5, z: bot.z },
      floorIndex: bot.floorIndex,
      dropAmmo: dropAmmo ? { weaponId: bot.weaponId, amount: bot.type === 'elite' ? 25 : 14 } : null,
      dropMedkit: dropMedkit ? { heal: 20 } : null,
    };
  }

  return {
    hit: true,
    killed: false,
    headshot,
    dmgApplied: totalDmg,
    hp: bot.hp,
    shield: bot.shield,
    botType: bot.type,
    point: { x: bot.x, y: hitY, z: bot.z },
  };
}

export function damageSpawner(spawnerId, amount) {
  const sp = state.spawners.find((s) => s.id === spawnerId && s.alive);
  if (!sp) return { hit: false, destroyed: false };

  sp.hp = Math.max(0, sp.hp - Math.max(0, Number(amount) || 0));
  sp.hitFlash = 0.14;
  if (sp.hp <= 0) {
    sp.alive = false;
    state.stats.spawnersDestroyed += 1;
    const drop = getBalanceValue('SPAWNER_CONFIG.ammoDrop', SPAWNER_CONFIG.ammoDrop);
    return {
      hit: true,
      destroyed: true,
      xp: sp.xpReward,
      point: { x: sp.x, y: sp.y + 0.8, z: sp.z },
      floorIndex: sp.floorIndex,
      ammoDrop: { ...drop },
    };
  }
  return { hit: true, destroyed: false, hp: sp.hp, maxHp: sp.maxHp };
}

export function getHitTargets(floorIndex = null) {
  return state.bots
    .filter((b) => b.alive && (floorIndex === null || b.floorIndex === floorIndex))
    .map((b) => ({
      id: b.id,
      kind: 'bot',
      botType: b.type,
      weaponId: b.weaponId,
      x: b.x,
      y: b.y,
      z: b.z,
      floorIndex: b.floorIndex,
      radius: b.radius,
      height: b.height,
      hp: b.hp,
      maxHp: b.maxHp,
      shield: b.shield,
    }));
}

export function getSpawnerHitTargets(floorIndex = null) {
  return state.spawners
    .filter((s) => s.alive && (floorIndex === null || s.floorIndex === floorIndex))
    .map((s) => ({
      id: s.id,
      kind: 'spawner',
      x: s.x,
      y: s.y,
      z: s.z,
      floorIndex: s.floorIndex,
      radius: s.radius,
      height: s.height,
      hp: s.hp,
      maxHp: s.maxHp,
    }));
}

export function getCollidableEntities() {
  const list = [];
  for (const b of state.bots) {
    if (b.alive) list.push(b);
  }
  for (const s of state.spawners) {
    if (s.alive) list.push(s);
  }
  return list;
}

export function update(dt, ctx = {}) {
  const events = buildEmptyEvents();
  const levelData = ctx.levelData || levelRef;
  if (!levelData || ctx.paused) return events;
  levelRef = levelData;

  const clampedDt = Math.min(Math.max(dt || 0, 0), 0.05);
  if (clampedDt === 0) return events;

  syncAllBotsLiveParams();

  const worldTimeScale = ctx.worldTimeScale ?? 1.0;
  const globalSpeed = getGlobalSpeedScale();
  const simDt = clampedDt * worldTimeScale * globalSpeed;

  const p = ctx.playerState;
  const cs = WORLD_METRICS.cellSize;
  const countdownActive = Boolean(ctx.countdownActive);
  const sepRadius = getBalanceValue('BOT_AI_CONFIG.separationRadius', BOT_AI_CONFIG.separationRadius);
  const sepStrength = getBalanceValue('BOT_AI_CONFIG.separationStrength', BOT_AI_CONFIG.separationStrength);
  const stuckThreshold = getBalanceValue('BOT_AI_CONFIG.stuckThresholdTime', BOT_AI_CONFIG.stuckThresholdTime);
  const stuckMinDist = getBalanceValue('BOT_AI_CONFIG.stuckMinMoveDist', BOT_AI_CONFIG.stuckMinMoveDist);
  const repathInterval = getBalanceValue('BOT_AI_CONFIG.repathInterval', BOT_AI_CONFIG.repathInterval);
  const pingRadius = getBalanceValue('BOT_AI_CONFIG.soundPingRadiusCells', BOT_AI_CONFIG.soundPingRadiusCells) * cs;
  const gravity = getBalanceValue('PLAYER_CONFIG.gravity', PLAYER_CONFIG.gravity);

  // Decay acoustic pings
  const activePings = [];
  for (const ping of state.pings) {
    ping.age += clampedDt;
    if (ping.age < ping.duration) activePings.push(ping);
  }
  state.pings = activePings;

  // 1. Update Spawner Terminals
  for (const sp of state.spawners) {
    if (!sp.alive) continue;
    sp.hitFlash = Math.max(0, sp.hitFlash - clampedDt);
    if (sp.exhausted) continue;

    let activeFromSpawner = 0;
    for (const b of state.bots) {
      if (b.alive && b.spawnerId === sp.id) activeFromSpawner++;
    }
    if (activeFromSpawner < sp.activeCap && sp.spawnedTotal < sp.totalCap) {
      sp.timer -= simDt;
      if (sp.timer <= 0) {
        sp.timer = sp.spawnInterval;
        sp.spawnedTotal += 1;
        const offsetAngle = rngFn() * Math.PI * 2;
        const bx = sp.x + Math.cos(offsetAngle) * 1.3;
        const bz = sp.z + Math.sin(offsetAngle) * 1.3;
        const newBot = makeBotEntity(
          'scout',
          bx,
          sp.y,
          bz,
          sp.floorIndex,
          levelData.level ?? 1,
          levelData.difficulty ?? 'medium',
          sp.id,
        );
        const floor = levelData.floors[sp.floorIndex];
        if (floor) resolveBotWallCollisions(newBot, floor, sp.floorIndex * WORLD_METRICS.floorHeight);
        state.bots.push(newBot);
        events.spawnerSpawns.push({
          spawnerId: sp.id,
          botId: newBot.id,
          x: newBot.x,
          y: newBot.y,
          z: newBot.z,
          floorIndex: sp.floorIndex,
        });
        if (sp.spawnedTotal >= sp.totalCap) {
          sp.exhausted = true;
        }
      }
    }
  }

  // 2. Update Bots
  const aliveBots = state.bots.filter((b) => b.alive);
  for (const bot of aliveBots) {
    const floor = levelData.floors[bot.floorIndex];
    if (!floor) continue;
    const floorY = bot.floorIndex * WORLD_METRICS.floorHeight;

    bot.hitFlash = Math.max(0, bot.hitFlash - clampedDt);
    bot.fireCooldown = Math.max(0, bot.fireCooldown - simDt);

    // Line-of-sight & First-sight Aim Delay
    const hadLos = bot.hasLineOfSight;
    const hasLos = p && !p.dead ? hasBotLineOfSight(levelData, bot, p) : false;
    bot.hasLineOfSight = hasLos;

    if (hasLos) {
      bot.lastKnownPlayer = { x: p.x, z: p.z };
      if (!hadLos) {
        bot.aimTimer = bot.aimDelayMin + rngFn() * (bot.aimDelayMax - bot.aimDelayMin);
        bot.burstRemaining = bot.burstCount ?? 1;
        events.botAlerts.push({ botId: bot.id, type: bot.type, x: bot.x, y: bot.y, z: bot.z });
      } else {
        bot.aimTimer = Math.max(0, bot.aimTimer - simDt);
      }

      // Face player smoothly
      const targetYaw = Math.atan2(-(p.x - bot.x), -(p.z - bot.z));
      bot.yaw = targetYaw;

      // Warning laser during aim window for Hunter/Elite
      if (bot.hasWarnLaser && bot.aimTimer > 0 && bot.aimTimer <= bot.warnLaserTime) {
        bot.warnLaser = {
          start: { x: bot.x, y: bot.y + bot.height * 0.62, z: bot.z },
          end: { x: p.x, y: p.y + (p.eyeHeight ?? 1.58) * 0.85, z: p.z },
        };
      } else {
        bot.warnLaser = null;
      }

      // Shoot only once aimTimer reached 0; enforce burst pauses so player has clear dodge windows
      if (bot.aimTimer <= 0 && bot.fireCooldown <= 0 && bot.ammo > 0) {
        bot.ammo -= 1;
        bot.burstRemaining = (bot.burstRemaining ?? bot.burstCount ?? 1) - 1;
        if (bot.burstRemaining > 0) {
          bot.fireCooldown = 1 / Math.max(0.2, bot.fireRate);
        } else {
          bot.burstRemaining = bot.burstCount ?? 1;
          bot.fireCooldown = bot.burstPause ?? (1 / Math.max(0.2, bot.fireRate));
        }
        const startPos = {
          x: bot.x,
          y: bot.y + bot.height * 0.62,
          z: bot.z,
        };
        const tPos = {
          x: p.x,
          y: p.y + (p.eyeHeight ?? 1.58) * 0.82,
          z: p.z,
        };
        const dx = tPos.x - startPos.x;
        const dy = tPos.y - startPos.y;
        const dz = tPos.z - startPos.z;
        const dLen = Math.hypot(dx, dy, dz) || 1;
        const spreadX = (rngFn() - 0.5) * 2 * bot.spread;
        const spreadY = (rngFn() - 0.5) * 2 * bot.spread * 0.5;
        const dirLen = Math.hypot(dx / dLen + spreadX, dy / dLen + spreadY, dz / dLen) || 1;
        const dir = {
          x: (dx / dLen + spreadX) / dirLen,
          y: (dy / dLen + spreadY) / dirLen,
          z: (dz / dLen) / dirLen,
        };

        state.projectiles.push({
          id: state.nextProjId++,
          botId: bot.id,
          botType: bot.type,
          weaponId: bot.weaponId,
          floorIndex: bot.floorIndex,
          pos: { ...startPos },
          prevPos: { ...startPos },
          originX: bot.x,
          originZ: bot.z,
          dir,
          speed: bot.projectileSpeed,
          dmg: bot.dmg,
          life: 0,
          maxLife: 2.2,
          color: bot.type === 'elite' ? '#ff4d6d' : bot.type === 'hunter' ? '#ffa23a' : '#d6ff59',
        });
        events.botShots.push({
          botId: bot.id,
          type: bot.type,
          weaponId: bot.weaponId,
          x: bot.x,
          y: bot.y,
          z: bot.z,
        });
        addRadarPing(bot.x, bot.z, bot.floorIndex, 'shot', bot.type);
      }
    } else {
      bot.warnLaser = null;
      bot.aimTimer = Math.max(0, bot.aimTimer - simDt * 0.5);
    }

    // Choose AI state & target
    const desiredPickup = !countdownActive ? findDesiredPickup(bot, ctx.pickups) : null;
    const distToPlayer = p ? Math.hypot(p.x - bot.x, p.z - bot.z) : Infinity;

    if (countdownActive && p && !p.dead) {
      bot.aiState = 'COUNTDOWN_HUNT';
      bot.targetPickupId = null;
    } else if (desiredPickup && (!hasLos || bot.hp < bot.maxHp * 0.3)) {
      bot.aiState = 'SEEK_ITEM';
      bot.targetPickupId = desiredPickup.id;
    } else if (hasLos) {
      bot.aiState = bot.aimTimer > 0 ? 'ALERT' : 'HUNT';
      bot.targetPickupId = null;
    } else if (bot.type === 'elite' && bot.lastKnownPlayer) {
      bot.aiState = 'HUNT';
      bot.targetPickupId = null;
    } else if (bot.type === 'hunter' && bot.lastKnownPlayer) {
      bot.aiState = 'HUNT';
      bot.targetPickupId = null;
    } else if (bot.type === 'scout' && bot.lastKnownPlayer && distToPlayer < 12) {
      bot.aiState = 'HUNT';
      bot.targetPickupId = null;
    } else {
      bot.aiState = 'PATROL';
      bot.targetPickupId = null;
    }

    // Pickup consumption if bot walks onto targeted item
    if (desiredPickup && typeof ctx.onBotConsumePickup === 'function') {
      const pd = Math.hypot(desiredPickup.x - bot.x, desiredPickup.z - bot.z);
      if (pd < bot.radius + 0.85) {
        const claimed = ctx.onBotConsumePickup(desiredPickup.id);
        if (claimed) {
          if (claimed.kind.startsWith('ammo_')) {
            bot.ammo = Math.min(bot.maxAmmo, bot.ammo + 24);
          } else if (claimed.kind.startsWith('medkit_')) {
            bot.hp = Math.min(bot.maxHp, bot.hp + (claimed.payload?.heal ?? 25));
            bot.sparking = bot.hp / bot.maxHp < getBalanceValue('BOT_AI_CONFIG.lowHpSparkRatio', 0.3);
          } else if (claimed.kind === 'shield_weak') {
            bot.shield = Math.max(bot.shield, claimed.payload?.shield ?? 35);
            bot.heldItem = 'shield_weak';
          }
          bot.targetPickupId = null;
          bot.path = [];
        }
      }
    }

    // Throttled BFS Pathfinding
    bot.repathTimer -= simDt;
    if (bot.repathTimer <= 0 || bot.path.length === 0) {
      bot.repathTimer = repathInterval + rngFn() * 0.15;
      const bgx = Math.floor(bot.x / cs);
      const bgz = Math.floor(bot.z / cs);
      let goal = null;

      if (bot.aiState === 'COUNTDOWN_HUNT' && p) {
        goal = { gx: Math.floor(p.x / cs), gz: Math.floor(p.z / cs) };
      } else if (bot.aiState === 'SEEK_ITEM' && desiredPickup) {
        goal = { gx: Math.floor(desiredPickup.x / cs), gz: Math.floor(desiredPickup.z / cs) };
      } else if (bot.aiState === 'HUNT') {
        if (p && hasLos) {
          goal = { gx: Math.floor(p.x / cs), gz: Math.floor(p.z / cs) };
        } else if (bot.lastKnownPlayer) {
          goal = { gx: Math.floor(bot.lastKnownPlayer.x / cs), gz: Math.floor(bot.lastKnownPlayer.z / cs) };
          if (Math.hypot(bot.lastKnownPlayer.x - bot.x, bot.lastKnownPlayer.z - bot.z) < 1.5) {
            bot.lastKnownPlayer = null;
          }
        }
      } else if (bot.aiState === 'PATROL' && bot.path.length === 0) {
        goal = chooseRandomPatrolCell(floor, bot, rngFn);
      }

      if (goal) {
        bot.path = findGridPath(floor, bgx, bgz, goal.gx, goal.gz, 250);
      }
    }

    // Steering along path + separation + rank yield
    let desiredVx = 0;
    let desiredVz = 0;
    const speedBoost = countdownActive ? getBalanceValue('BOT_AI_CONFIG.countdownSpeedBoost', 1.22) : 1.0;
    const moveSpeed = bot.speed * speedBoost;

    if (bot.path.length > 0 && !(hasLos && distToPlayer < 5.5 && !countdownActive)) {
      const next = bot.path[0];
      const dx = next.x - bot.x;
      const dz = next.z - bot.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.45) {
        bot.path.shift();
      } else {
        desiredVx = (dx / d) * moveSpeed;
        desiredVz = (dz / d) * moveSpeed;
        if (!hasLos) {
          bot.yaw = Math.atan2(-dx, -dz);
        }
      }
    }

    // Separation force & Rank Yield (elite > hunter > scout)
    for (const other of aliveBots) {
      if (other.id === bot.id || other.floorIndex !== bot.floorIndex) continue;
      const dx = bot.x - other.x;
      const dz = bot.z - other.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-4) {
        const ang = (bot.id * 1.618) % (Math.PI * 2);
        desiredVx += Math.cos(ang) * sepStrength;
        desiredVz += Math.sin(ang) * sepStrength;
        continue;
      }
      if (dist < sepRadius) {
        const weight = (1 - dist / sepRadius) * sepStrength;
        desiredVx += (dx / dist) * weight;
        desiredVz += (dz / dist) * weight;
      }
      const contactDist = bot.radius + other.radius + 0.12;
      if (dist < contactDist) {
        const push = (contactDist - dist) * 0.5;
        const nx = dx / dist;
        const nz = dz / dist;
        if (bot.rank < other.rank) {
          // Lower rank yields laterally and clears its path to pick an alternate corridor
          bot.x += nx * push * 1.3;
          bot.z += nz * push * 1.3;
          desiredVx += -nz * moveSpeed * 0.8;
          desiredVz += nx * moveSpeed * 0.8;
          bot.path = [];
          bot.repathTimer = 0.08;
        } else {
          bot.x += nx * push * 0.5;
          bot.z += nz * push * 0.5;
        }
      }
    }

    // Integrate knockback decay + movement
    bot.vx += (desiredVx - bot.vx) * Math.min(1, simDt * 8.0);
    bot.vz += (desiredVz - bot.vz) * Math.min(1, simDt * 8.0);
    bot.x += bot.vx * simDt;
    bot.z += bot.vz * simDt;

    // Vertical gravity & ground/half-wall support
    bot.vy -= gravity * simDt;
    bot.y += bot.vy * simDt;
    let supportY = floorY;
    const cellUnder = getCellAt(floor, Math.floor(bot.x / cs), Math.floor(bot.z / cs));
    if (cellUnder === TILE.HALF && bot.y >= floorY + WORLD_METRICS.halfWallHeight - 0.18) {
      supportY = floorY + WORLD_METRICS.halfWallHeight;
    }
    if (bot.y <= supportY) {
      bot.y = supportY;
      bot.vy = 0;
      bot.grounded = true;
    } else {
      bot.grounded = false;
    }

    resolveBotWallCollisions(bot, floor, floorY);

    // Stuck-Timer recovery (0.8s without meaningful progress while intending to move)
    const movedSince = Math.hypot(bot.x - bot.lastProgressX, bot.z - bot.lastProgressZ);
    const wantsMove = Math.hypot(desiredVx, desiredVz) > 0.4;
    if (wantsMove) {
      if (movedSince >= stuckMinDist) {
        bot.lastProgressX = bot.x;
        bot.lastProgressZ = bot.z;
        bot.stuckTimer = 0;
      } else {
        bot.stuckTimer += simDt;
        if (bot.stuckTimer >= stuckThreshold) {
          bot.stuckTimer = 0;
          const randCell = chooseRandomPatrolCell(floor, bot, rngFn);
          bot.path = [gridToWorldCenter(randCell.gx, randCell.gz, bot.floorIndex)];
          bot.repathTimer = 0.25;
        }
      }
    }

    // Footstep sound & acoustic radar ping
    const actualSpeed = Math.hypot(bot.vx, bot.vz);
    if (bot.grounded && actualSpeed > 0.35) {
      bot.walkPhase += simDt * actualSpeed * 2.2;
      bot.stepTimer -= simDt;
      if (bot.stepTimer <= 0) {
        bot.stepTimer = bot.stepInterval;
        events.botSteps.push({ type: bot.type, x: bot.x, y: bot.y, z: bot.z });
        if (p && Math.hypot(bot.x - p.x, bot.z - p.z) <= pingRadius) {
          addRadarPing(bot.x, bot.z, bot.floorIndex, 'step', bot.type);
        }
      }
    }
  }

  // 3. Advance Bot Projectiles (frozen at worldTimeScale=0, still hit player if player walks into them!)
  const playerCyl = p
    ? {
        x: p.x,
        y: p.y,
        z: p.z,
        radius: getBalanceValue('PLAYER_CONFIG.radius', PLAYER_CONFIG.radius),
        height: p.currentHeight ?? 1.75,
      }
    : null;

  const survivingProj = [];
  for (const proj of state.projectiles) {
    if (simDt > 0) {
      proj.life += simDt;
      if (proj.life >= proj.maxLife) continue;
    }

    proj.prevPos = { ...proj.pos };
    const stepDist = proj.speed * simDt;
    const hitWall = stepDist > 1e-4
      ? castVoxelRay(levelData, proj.pos, proj.dir, stepDist, proj.floorIndex)
      : { hit: false, point: { ...proj.pos } };
    const segEnd = hitWall.point;

    // Player cylinder check runs even when stepDist === 0 (frozen time-stop bullets remain lethal!)
    if (playerCyl && p && !p.dead && p.floorIndex === proj.floorIndex) {
      const segA = stepDist > 1e-4 ? proj.pos : { x: proj.pos.x, y: proj.pos.y, z: proj.pos.z };
      const segB = stepDist > 1e-4 ? segEnd : { x: proj.pos.x + proj.dir.x * 0.25, y: proj.pos.y + proj.dir.y * 0.25, z: proj.pos.z + proj.dir.z * 0.25 };
      const pHit = intersectSegmentCylinder(segA, segB, playerCyl);
      if (pHit) {
        events.playerHits.push({
          dmg: proj.dmg,
          botType: proj.botType,
          weaponId: proj.weaponId,
          point: pHit.point,
        });
        if (typeof ctx.onPlayerHit === 'function') {
          ctx.onPlayerHit(proj.dmg, {
            source: 'bot',
            botType: proj.botType,
            weaponId: proj.weaponId,
            origin: { x: proj.originX, z: proj.originZ },
          });
        }
        continue;
      }
    }

    if (hitWall.hit) {
      continue;
    }

    proj.pos = { ...segEnd };
    survivingProj.push(proj);
  }
  state.projectiles = survivingProj;

  return events;
}

export function getState() {
  return {
    bots: state.bots.map((b) => ({
      ...b,
      warnLaser: b.warnLaser ? { start: { ...b.warnLaser.start }, end: { ...b.warnLaser.end } } : null,
      path: [],
    })),
    spawners: state.spawners.map((s) => ({ ...s })),
    projectiles: state.projectiles.map((p) => ({
      ...p,
      pos: { ...p.pos },
      prevPos: { ...p.prevPos },
      dir: { ...p.dir },
    })),
    pings: state.pings.map((p) => ({ ...p })),
    aliveCount: state.bots.filter((b) => b.alive).length,
    spawnersAliveCount: state.spawners.filter((s) => s.alive).length,
    stats: { ...state.stats, killsByType: { ...state.stats.killsByType } },
  };
}

// Module lifecycle contract
export function exportState() {
  return {
    bots: state.bots.map((b) => ({
      ...b,
      warnLaser: null,
      path: Array.isArray(b.path) ? b.path.map((pt) => ({ ...pt })) : [],
    })),
    spawners: state.spawners.map((s) => ({ ...s })),
    projectiles: state.projectiles.map((p) => ({
      ...p,
      pos: { ...p.pos },
      prevPos: { ...p.prevPos },
      dir: { ...p.dir },
    })),
    pings: state.pings.map((p) => ({ ...p })),
    nextBotId: state.nextBotId,
    nextSpawnerId: state.nextSpawnerId,
    nextProjId: state.nextProjId,
    stats: { ...state.stats, killsByType: { ...state.stats.killsByType } },
  };
}

export function importState(saved) {
  if (!saved || typeof saved !== 'object') return getState();
  state = {
    ...createDefaultState(),
    ...saved,
    bots: Array.isArray(saved.bots) ? saved.bots.map((b) => ({ ...b, path: Array.isArray(b.path) ? b.path : [] })) : [],
    spawners: Array.isArray(saved.spawners) ? saved.spawners.map((s) => ({ ...s })) : [],
    projectiles: Array.isArray(saved.projectiles) ? saved.projectiles.map((p) => ({ ...p })) : [],
    pings: Array.isArray(saved.pings) ? saved.pings.map((p) => ({ ...p })) : [],
    stats: {
      killsTotal: saved.stats?.killsTotal ?? 0,
      killsByType: { scout: 0, hunter: 0, elite: 0, ...(saved.stats?.killsByType || {}) },
      spawnersDestroyed: saved.stats?.spawnersDestroyed ?? 0,
      headshots: saved.stats?.headshots ?? 0,
    },
  };
  return getState();
}
