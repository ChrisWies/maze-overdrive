/**
 * MazeOverdrive — Central Balance & Configuration Module
 * Single source of truth for all metrics, presets, colors, HP, and runtime overrides.
 * Pure JS (no DOM/Three.js imports) so Node unit tests can import directly.
 */

export const TILE = Object.freeze({
  EMPTY: 0,
  CONCRETE: 1,
  SOFT: 2,
  BRICK: 3,
  BASALT: 4,
  MAGNET: 5,
  HALF: 6,
  CRATE: 7,
});

export const TILE_NAMES = Object.freeze({
  [TILE.EMPTY]: 'empty',
  [TILE.CONCRETE]: 'concrete',
  [TILE.SOFT]: 'soft',
  [TILE.BRICK]: 'brick',
  [TILE.BASALT]: 'basalt',
  [TILE.MAGNET]: 'magnet',
  [TILE.HALF]: 'half',
  [TILE.CRATE]: 'crate',
});

export const FULL_WALL_TILES = new Set([
  TILE.CONCRETE,
  TILE.SOFT,
  TILE.BRICK,
  TILE.BASALT,
  TILE.MAGNET,
]);

export const WORLD_METRICS = Object.freeze({
  cellSize: 2.0,
  wallHeight: 3.2,
  halfWallHeight: 1.2,
  crateSize: 1.2,
  floorHeight: 3.6,
  chunkSize: 16,
});

export const WALL_HP = {
  concrete: Infinity,
  soft: 25,
  brick: 60,
  basalt: 150,
  magnet: 80,
  half: 40,
  crate: 30,
};

export const UNBREAKABLE_HP_SENTINEL = 65535;

export const FLOOR_COLORS = [
  {
    index: 0,
    label: 'E1',
    name: 'Stahl-Blaugrau',
    floorHex: '#4f6272',
    accentHex: '#7fa4c4',
    ceilingHex: '#252d36',
    minimapFloorHex: '#3f505e',
  },
  {
    index: 1,
    label: 'E2',
    name: 'Sand-Bronze-Ocker',
    floorHex: '#8c6f47',
    accentHex: '#d1a86a',
    ceilingHex: '#362d20',
    minimapFloorHex: '#705837',
  },
  {
    index: 2,
    label: 'E3',
    name: 'Schiefer-Violett-Grau',
    floorHex: '#4b445c',
    accentHex: '#8d7cb5',
    ceilingHex: '#231f2e',
    minimapFloorHex: '#3c364b',
  },
];

export const WORLDS = {
  1: {
    id: 1,
    name: 'Trainings-Sektor',
    theme: 'steel',
    startSize: 20,
    maxSize: 65,
    startFloors: 1,
    maxFloors: 3,
    fogColor: '#1a232e',
    fogDensity: 0.028,
    skyColor: '#141b24',
    ambientIntensity: 0.68,
    trapDensity: 0.08,
    magnetDensity: 0.0,
    xpMultiplier: 1.0,
  },
  2: {
    id: 2,
    name: 'Industrie-Komplex Alpha',
    theme: 'industrial',
    startSize: 25,
    maxSize: 70,
    startFloors: 1,
    maxFloors: 3,
    fogColor: '#25201a',
    fogDensity: 0.03,
    skyColor: '#1b1712',
    ambientIntensity: 0.62,
    trapDensity: 0.18,
    magnetDensity: 0.04,
    xpMultiplier: 1.15,
  },
  3: {
    id: 3,
    name: 'Industrie-Komplex Beta',
    theme: 'industrial',
    startSize: 25,
    maxSize: 75,
    startFloors: 2,
    maxFloors: 3,
    fogColor: '#261f18',
    fogDensity: 0.031,
    skyColor: '#1c1610',
    ambientIntensity: 0.6,
    trapDensity: 0.24,
    magnetDensity: 0.07,
    xpMultiplier: 1.3,
  },
  4: {
    id: 4,
    name: 'Tiefbunker Nord',
    theme: 'bunker',
    startSize: 30,
    maxSize: 75,
    startFloors: 2,
    maxFloors: 3,
    fogColor: '#17211d',
    fogDensity: 0.032,
    skyColor: '#101815',
    ambientIntensity: 0.56,
    trapDensity: 0.3,
    magnetDensity: 0.1,
    xpMultiplier: 1.45,
  },
  5: {
    id: 5,
    name: 'Tiefbunker Kern',
    theme: 'bunker',
    startSize: 30,
    maxSize: 80,
    startFloors: 2,
    maxFloors: 3,
    fogColor: '#16201e',
    fogDensity: 0.033,
    skyColor: '#0e1614',
    ambientIntensity: 0.55,
    trapDensity: 0.34,
    magnetDensity: 0.13,
    xpMultiplier: 1.6,
  },
  6: {
    id: 6,
    name: 'Tiefbunker Sektor 6',
    theme: 'bunker',
    startSize: 35,
    maxSize: 80,
    startFloors: 3,
    maxFloors: 3,
    fogColor: '#1b1d24',
    fogDensity: 0.034,
    skyColor: '#111319',
    ambientIntensity: 0.54,
    trapDensity: 0.38,
    magnetDensity: 0.16,
    xpMultiplier: 1.8,
  },
  7: {
    id: 7,
    name: 'Overdrive-Zitadelle I',
    theme: 'citadel',
    startSize: 35,
    maxSize: 85,
    startFloors: 3,
    maxFloors: 3,
    fogColor: '#211824',
    fogDensity: 0.034,
    skyColor: '#150f18',
    ambientIntensity: 0.52,
    trapDensity: 0.44,
    magnetDensity: 0.2,
    xpMultiplier: 2.0,
  },
  8: {
    id: 8,
    name: 'Overdrive-Zitadelle II',
    theme: 'citadel',
    startSize: 40,
    maxSize: 85,
    startFloors: 3,
    maxFloors: 3,
    fogColor: '#241620',
    fogDensity: 0.035,
    skyColor: '#160d14',
    ambientIntensity: 0.5,
    trapDensity: 0.48,
    magnetDensity: 0.24,
    xpMultiplier: 2.25,
  },
  9: {
    id: 9,
    name: 'Overdrive-Zitadelle III',
    theme: 'citadel',
    startSize: 40,
    maxSize: 90,
    startFloors: 3,
    maxFloors: 3,
    fogColor: '#26141a',
    fogDensity: 0.036,
    skyColor: '#170b0f',
    ambientIntensity: 0.48,
    trapDensity: 0.52,
    magnetDensity: 0.28,
    xpMultiplier: 2.5,
  },
  10: {
    id: 10,
    name: 'Overdrive-Zitadelle Omega',
    theme: 'citadel',
    startSize: 45,
    maxSize: 90,
    startFloors: 3,
    maxFloors: 3,
    fogColor: '#2a1216',
    fogDensity: 0.036,
    skyColor: '#1a0a0d',
    ambientIntensity: 0.46,
    trapDensity: 0.58,
    magnetDensity: 0.34,
    xpMultiplier: 3.0,
  },
};

export const DIFFICULTY = {
  easy: {
    label: 'Leicht',
    botHp: 0.8,
    botDmg: 0.75,
    trapDensity: 0.7,
    spawnerCap: 0.75,
    ammoBuffer: 1.35,
  },
  medium: {
    label: 'Mittel',
    botHp: 1.0,
    botDmg: 1.0,
    trapDensity: 1.0,
    spawnerCap: 1.0,
    ammoBuffer: 1.0,
  },
  hard: {
    label: 'Schwer',
    botHp: 1.3,
    botDmg: 1.3,
    trapDensity: 1.35,
    spawnerCap: 1.3,
    ammoBuffer: 0.8,
  },
};

export const UNLOCK_SCHEDULE = [
  {
    minLevel: 1,
    maxLevel: 2,
    label: '1–2',
    unlocks: ['pistol', 'mg', 'club', 'floor1', 'scout', 'hunter', 'soft', 'brick', 'medkit', 'shieldWeak'],
  },
  {
    minLevel: 3,
    maxLevel: 4,
    label: '3–4',
    unlocks: ['laser', 'half', 'halls', 'backpack', 'boots', 'mud', 'arrow'],
  },
  {
    minLevel: 5,
    maxLevel: 7,
    label: '5–7',
    unlocks: ['elite', 'spawner', 'floor2', 'ladder', 'switchStairs', 'timingLaser', 'mine', 'shoulderLeft', 'shoulderRight'],
  },
  {
    minLevel: 8,
    maxLevel: 11,
    label: '8–11',
    unlocks: ['railgun', 'timeSlow', 'timeSpeedup', 'timeStop', 'shieldPhase3s', 'magnet', 'drones'],
  },
  {
    minLevel: 12,
    maxLevel: 999,
    label: '12+',
    unlocks: ['teleporter', 'floor3', 'hole', 'gate'],
  },
];

export const PLAYER_CONFIG = {
  radius: 0.42,
  standHeight: 1.75,
  standEyeHeight: 1.58,
  crouchHeight: 0.95,
  crouchEyeHeight: 0.80,
  walkSpeed: 7.4,
  crouchSpeed: 4.1,
  jumpVelocity: 8.4,
  gravity: 24.0,
  stepUpTolerance: 0.15,
  coyoteTime: 0.1,
  jumpBufferTime: 0.1,
  mouseSensitivity: 0.0022,
  turnKeySpeed: 2.2,
  eyeLerpSpeed: 14.0,
  headBobAmp: 0.045,
  headBobFreq: 10.5,
  fov: 75,
  maxHp: 100,
  globalSpeedScale: 1.0,
};

export const CORE_PLACEMENT = {
  zoneGrid: [2, 2], // quadrants per floor
  maxPerZone: 2,
  maxEdgeCores: 2, // cores allowed near the outer perimeter (all floors)
  edgeMargin: 3, // cells from activeBounds counted as "edge"
  minCoreDist: 6, // cells between cores on the same floor
};

export const MAZE_GEN_CONFIG = {
  defaultSize: 20,
  sizeStep: 5,
  levelsPerSizeStep: 1,
  maxSize: 90,
  hallCountRange: [10, 15],
  hallMinSize: 4,
  hallMaxSize: 10,
  mainLaneWidthRange: [2, 3],
  extraLoopRatio: 0.35,
  deadEndBraidRatio: 0.25,
  wallWeights: {
    concrete: 0.24,
    brick: 0.46,
    soft: 0.22,
    basalt: 0.08,
  },
  clusterCountRange: [18, 28],
  halfCoverChance: 0.65,
  crateChance: 0.35,
  vaultCount: 2,
  candidateCoreCount: 8,
  spawnClearRadius: 1,
  levelsPerFloorStep: 1,
  laddersPerTransition: 2,
  holesPerTransition: 1,
  switchesPerTransition: 1,
};

export const RENDER_CONFIG = {
  maxPixelRatio: 2,
  chunkCullDistance: 54,
  fogDensity: 0.028,
  playerLightRange: 15,
  playerLightIntensity: 1.15,
  playerLightColor: '#fff2dc',
  hemiSkyColor: '#d0e2f7',
  hemiGroundColor: '#3a342c',
  dirLight1Color: '#fff7ea',
  dirLight1Intensity: 0.85,
  dirLight2Color: '#8fb4e8',
  dirLight2Intensity: 0.52,
  textureSize: 128,
  cameraNear: 0.1,
  cameraFar: 120,
  damageDarkenFloor: 0.38,
  visualShifts: {
    normal: { fogColor: null, fovDelta: 0 },
    slow: { fogColor: '#132a4f', fovDelta: -4 },
    stop: { fogColor: '#0b183d', fovDelta: -6 },
    speedup: { fogColor: '#42151b', fovDelta: 14 },
  },
};

export const MINIMAP_CONFIG = {
  sizePx: 204,
  fowRadiusCells: 7,
  viewRadiusCells: 15,
  overviewScaleMax: 9,
  unexploredHex: '#090d14',
  wallColors: {
    [TILE.CONCRETE]: '#8b99a8',
    [TILE.SOFT]: '#c8a97e',
    [TILE.BRICK]: '#b45a46',
    [TILE.BASALT]: '#363b47',
    [TILE.MAGNET]: '#3f96b3',
    [TILE.HALF]: '#d9a441',
    [TILE.CRATE]: '#9c6e3b',
  },
  fovColor: 'rgba(127, 196, 255, 0.24)',
  playerColor: '#52e5ff',
  spawnColor: '#59d98c',
  ladderColor: '#ffd147',
  holeColor: '#ff6a2b',
  switchOffColor: '#ffaa2b',
  switchOnColor: '#38f29c',
  pathGuideColor: 'rgba(82, 229, 255, 0.72)',
};

export const BOT_STATS = {
  scout: {
    hp: 35,
    speed: 2.6,
    radius: 0.38,
    height: 1.5,
    rank: 1,
    aimDelayMin: 0.85,
    aimDelayMax: 1.15,
    spread: 0.18,
    xp: 25,
    color: '#6ec94b',
    weaponId: 'pistol',
    fireRate: 0.55,
    burstCount: 1,
    burstPause: 1.65,
    dmg: 5,
    projectileSpeed: 20,
    sightRange: 22,
    jumpForce: 6.5,
    ammoStart: 30,
    ammoMax: 40,
    shield: 0,
    hasWarnLaser: false,
    stepInterval: 0.44,
  },
  hunter: {
    hp: 75,
    speed: 2.9,
    radius: 0.44,
    height: 1.85,
    rank: 2,
    aimDelayMin: 0.8,
    aimDelayMax: 1.05,
    spread: 0.11,
    xp: 55,
    color: '#e88b35',
    weaponId: 'mg',
    fireRate: 4.0,
    burstCount: 3,
    burstPause: 1.85,
    dmg: 6,
    projectileSpeed: 24,
    sightRange: 28,
    jumpForce: 6.8,
    ammoStart: 60,
    ammoMax: 90,
    shield: 0,
    hasWarnLaser: true,
    warnLaserTime: 0.35,
    stepInterval: 0.5,
  },
  elite: {
    hp: 145,
    speed: 2.15,
    radius: 0.56,
    height: 2.25,
    rank: 3,
    aimDelayMin: 0.75,
    aimDelayMax: 0.95,
    spread: 0.06,
    xp: 120,
    color: '#c94366',
    weaponId: 'laser',
    fireRate: 0.5,
    burstCount: 1,
    burstPause: 2.0,
    dmg: 12,
    projectileSpeed: 28,
    sightRange: 34,
    jumpForce: 6.2,
    ammoStart: 80,
    ammoMax: 120,
    shield: 50,
    hasWarnLaser: true,
    warnLaserTime: 0.65,
    stepInterval: 0.68,
  },
};

export const BOT_AI_CONFIG = {
  botHpMult: 1.0,
  botSpeedMult: 1.0,
  botDamageMult: 1.0,
  botFireRateMult: 1.0,
  botBurstPauseMult: 1.0,
  botProjectileSpeedMult: 1.0,
  botAimDelayMult: 1.0,
  botSpreadMult: 1.0,
  stuckThresholdTime: 0.8,
  stuckMinMoveDist: 0.22,
  separationRadius: 1.55,
  separationStrength: 3.2,
  repathInterval: 0.35,
  lowHpSparkRatio: 0.3,
  headshotMultiplier: 1.5,
  headshotHeightRatio: 0.72,
  soundPingRadiusCells: 6,
  soundPingDuration: 0.9,
  maxHeldItems: 1,
  ammoPickupThreshold: 0.3,
  countdownSpeedBoost: 1.22,
  dropAmmoChance: 0.85,
  dropMedkitChance: 0.25,
  levelScaling: {
    hpPerLevel: 0.12,
    hpCap: 2.5,
    speedPerLevel: 0.05,
    speedCap: 1.35,
    reactionDecayPerLevel: 0.10,
    reactionMin: 0.25,
    spreadDecayPerLevel: 0.08,
    spreadMinFactor: 0.35,
    xpPerLevel: 0.10,
  },
};

export const SPAWNER_CONFIG = {
  hp: 120,
  radius: 0.72,
  height: 2.1,
  spawnInterval: 18.0,
  activeCapByDifficulty: {
    easy: 2,
    medium: 3,
    hard: 4,
  },
  totalCapByDifficulty: {
    easy: 4,
    medium: 6,
    hard: 9,
  },
  xpReward: 100,
  ammoDrop: {
    pistol: 12,
    mg: 28,
    laser: 20,
  },
  humRange: 18,
};

export const CORE_LOOP_CONFIG = {
  coreCount: 8,
  corePickupRadius: 1.35,
  pickupRadius: 1.25,
  exitRadius: 1.65,
  countdownBaseSeconds: 28,
  countdownSecPerCell: 1.15,
  countdownMinSeconds: 25,
  countdownMaxSeconds: 120,
  coreXpReward: 40,
  escapeBonusPerSec: 15,
  medkitHeal: {
    small: 20,
    medium: 45,
    large: 80,
  },
  ammoPickup: {
    pistol: 14,
    mg: 32,
    laser: 22,
  },
  shieldPickup: {
    weak: 35,
    maxShield: 50,
  },
  dispenserInterval: 70,
  maxLevelRetries: 3,
};

export const AUDIO_CONFIG = {
  masterVolume: 0.82,
  sfxVolume: 1.0,
  musicVolume: 0.24,
  reverbMix: 0.34,
  maxHearingDist: 34,
  heartbeatHpRatio: 0.25,
  trackerRangeCells: 6,
};

export const TIME_ITEMS = {
  slow: { duration: 6.0, worldTimeScale: 0.25, color: '#2b6cb0' },
  stop: { duration: 3.5, worldTimeScale: 0.0, color: '#1a365d' },
  speedup: { duration: 2.8, playerSpeedMultiplier: 2.1, worldTimeScale: 1.0, color: '#c53030' },
};

export const WEAPONS_CONFIG = {
  rayMaxDist: 80,
  previewMaxDist: 42,
  meleeRange: 2.9,
  ricochetEpsilon: 0.015,
  selfHitMinDist: 0.25,
  maxActiveProjectiles: 96,
  debrisPoolSize: 240,
  particleGravity: 18.0,
  laserTickInterval: 0.08,
  muzzleFlashDuration: 0.06,
  hitFlashDuration: 0.52,
  crateAmmoRefill: {
    pistol: 16,
    mg: 35,
    laser: 25,
  },
};

export const VERTICAL_CONFIG = {
  ladderClimbSpeed: 4.6,
  ladderInteractRadius: 1.05,
  ladderStepInterval: 0.45,
  ladderDismountCooldown: 0.28,
  holeTriggerRadius: 0.68,
  holeFallDamage: 14,
  switchInteractRadius: 2.4,
  switchPedestalRadius: 0.42,
  switchPedestalHeight: 1.2,
  stairSteps: 6,
  stairStepUpTolerance: 0.68,
};

export const DEV_OVERRIDES = {};

const CONFIG_ROOT = {
  WORLD_METRICS,
  WALL_HP,
  FLOOR_COLORS,
  WORLDS,
  DIFFICULTY,
  PLAYER_CONFIG,
  MAZE_GEN_CONFIG,
  RENDER_CONFIG,
  MINIMAP_CONFIG,
  BOT_STATS,
  BOT_AI_CONFIG,
  SPAWNER_CONFIG,
  CORE_LOOP_CONFIG,
  AUDIO_CONFIG,
  TIME_ITEMS,
  WEAPONS_CONFIG,
  VERTICAL_CONFIG,
  CORE_PLACEMENT,
};

/**
 * Resolve a live configuration value with DEV_OVERRIDES taking priority.
 * Supports dot paths such as "PLAYER_CONFIG.walkSpeed" or "WALL_HP.brick".
 */
export function getBalanceValue(path, fallback) {
  if (Object.prototype.hasOwnProperty.call(DEV_OVERRIDES, path)) {
    return DEV_OVERRIDES[path];
  }
  const parts = String(path).split('.');
  let cur = CONFIG_ROOT;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object' || !(part in cur)) {
      return fallback;
    }
    cur = cur[part];
  }
  return cur;
}

export function setDevOverride(path, value) {
  DEV_OVERRIDES[path] = value;
  return value;
}

export function deleteDevOverride(path) {
  delete DEV_OVERRIDES[path];
}

export function clearDevOverrides() {
  for (const key of Object.keys(DEV_OVERRIDES)) {
    delete DEV_OVERRIDES[key];
  }
}

export function getDevOverrides() {
  return { ...DEV_OVERRIDES };
}

export function getLevelSize(worldId = 1, level = 1) {
  const worldPreset = WORLDS[worldId] || WORLDS[1];
  const base = worldPreset?.startSize ?? getBalanceValue('MAZE_GEN_CONFIG.defaultSize', MAZE_GEN_CONFIG.defaultSize);
  const step = getBalanceValue('MAZE_GEN_CONFIG.sizeStep', MAZE_GEN_CONFIG.sizeStep);
  const perStep = Math.max(1, getBalanceValue('MAZE_GEN_CONFIG.levelsPerSizeStep', MAZE_GEN_CONFIG.levelsPerSizeStep));
  const globalMax = getBalanceValue('MAZE_GEN_CONFIG.maxSize', MAZE_GEN_CONFIG.maxSize);
  const cap = Math.min(globalMax, worldPreset?.maxSize ?? globalMax);
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  return Math.min(cap, base + Math.floor((lv - 1) / perStep) * step);
}

export function getFloorCount(worldId = 1, level = 1) {
  const worldPreset = WORLDS[worldId] || WORLDS[1];
  const startFloors = Math.max(1, worldPreset?.startFloors ?? 1);
  const maxFloors = Math.max(startFloors, Math.min(3, worldPreset?.maxFloors ?? 3));
  const perStep = Math.max(1, getBalanceValue('MAZE_GEN_CONFIG.levelsPerFloorStep', MAZE_GEN_CONFIG.levelsPerFloorStep ?? 1));
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  return Math.min(maxFloors, startFloors + Math.floor((lv - 1) / perStep));
}

export function getWallMaxHp(tileType) {
  const name = TILE_NAMES[tileType];
  if (!name || name === 'empty') return 0;
  const val = getBalanceValue(`WALL_HP.${name}`, WALL_HP[name]);
  if (!Number.isFinite(val)) return UNBREAKABLE_HP_SENTINEL;
  return Math.max(1, Math.round(val));
}

export function isFullWallTile(tileType) {
  return FULL_WALL_TILES.has(tileType);
}

export function gridToWorldCenter(gx, gz, floorIdx = 0) {
  return {
    x: (gx + 0.5) * WORLD_METRICS.cellSize,
    y: floorIdx * WORLD_METRICS.floorHeight,
    z: (gz + 0.5) * WORLD_METRICS.cellSize,
  };
}

export function worldToGrid(wx, wz) {
  return {
    gx: Math.floor(wx / WORLD_METRICS.cellSize),
    gz: Math.floor(wz / WORLD_METRICS.cellSize),
  };
}

export function getGlobalSpeedScale() {
  const raw = getBalanceValue('PLAYER_CONFIG.globalSpeedScale', PLAYER_CONFIG.globalSpeedScale);
  return Math.max(1.0, Number.isFinite(raw) ? raw : 1.0);
}

export function setGlobalSpeedScale(value) {
  PLAYER_CONFIG.globalSpeedScale = Math.max(1.0, Number.isFinite(value) ? value : 1.0);
  return PLAYER_CONFIG.globalSpeedScale;
}

// Module lifecycle contract
export function init(overrides = null) {
  if (overrides && typeof overrides === 'object') {
    for (const key of Object.keys(DEV_OVERRIDES)) {
      delete DEV_OVERRIDES[key];
    }
    Object.assign(DEV_OVERRIDES, overrides);
  }
  return { ...DEV_OVERRIDES };
}

export function update(_dt, _ctx) {
  // No per-frame mutations needed for static config module
}

export function exportState() {
  return {
    globalSpeedScale: getGlobalSpeedScale(),
    devOverrides: { ...DEV_OVERRIDES },
  };
}

export function importState(state) {
  if (!state || typeof state !== 'object') return;
  if (typeof state.globalSpeedScale === 'number') {
    setGlobalSpeedScale(state.globalSpeedScale);
  }
  if (state.devOverrides && typeof state.devOverrides === 'object') {
    init(state.devOverrides);
  }
}
