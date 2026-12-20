/**
 * MazeOverdrive — Data-Driven Weapons Registry
 * Pure JS (no DOM/Three.js imports) reading live DEV_OVERRIDES from balanceConfig.js.
 */

import { DEV_OVERRIDES } from './balanceConfig.js';

export const WEAPONS = [
  {
    id: 'club',
    name: 'Laserkeule',
    shortName: 'Keule',
    slot: 1,
    kind: 'melee',
    auto: false,
    dmg: 26,
    wallDmg: 0,
    crateDmg: 30,
    breaksCrates: true,
    knockback: 9.0,
    fireRate: 2.2,
    range: 2.9,
    ammoCost: 0,
    startAmmo: Infinity,
    maxAmmo: Infinity,
    bounces: 0,
    piercing: 0,
    spread: 0,
    tracerColor: '#52e5ff',
    unlockLv: 1,
  },
  {
    id: 'pistol',
    name: 'Pistole',
    shortName: 'Pistole',
    slot: 2,
    kind: 'projectile',
    auto: false,
    dmg: 18,
    wallDmg: 0,
    breaksCrates: false,
    fireRate: 3.6,
    range: 80,
    ammoCost: 1,
    startAmmo: 48,
    maxAmmo: 64,
    bounces: 3,
    piercing: 0,
    spread: 0.005,
    projectileSpeed: 68,
    tracerColor: '#ffe047',
    unlockLv: 1,
  },
  {
    id: 'mg',
    name: 'Maschinengewehr',
    shortName: 'MG',
    slot: 3,
    kind: 'projectile',
    auto: true,
    dmg: 14,
    wallDmg: 11,
    breaksCrates: false,
    fireRate: 10.5,
    range: 80,
    ammoCost: 1,
    startAmmo: 150,
    maxAmmo: 220,
    bounces: 3,
    piercing: 0,
    spread: 0.022,
    projectileSpeed: 74,
    tracerColor: '#ff8a2b',
    unlockLv: 1,
  },
  {
    id: 'laser',
    name: 'Laser',
    shortName: 'Laser',
    slot: 4,
    kind: 'beam',
    auto: true,
    dmg: 45,
    wallDmg: 55,
    breaksCrates: false,
    fireRate: 12.5,
    range: 48,
    ammoCost: 10,
    startAmmo: 150,
    maxAmmo: 150,
    bounces: 0,
    piercing: 0,
    spread: 0,
    tracerColor: '#36f5ff',
    unlockLv: 3,
  },
  {
    id: 'railgun',
    name: 'Railgun',
    shortName: 'Railgun',
    slot: 5,
    kind: 'hitscan',
    auto: false,
    dmg: 95,
    wallDmg: 40,
    breaksCrates: false,
    pierceSoftWalls: true,
    fireRate: 0.65,
    range: 90,
    ammoCost: 1,
    startAmmo: 8,
    maxAmmo: 16,
    bounces: 0,
    piercing: 4,
    spread: 0,
    tracerColor: '#d966ff',
    unlockLv: 8,
  },
];

let customOverrides = {};

export function getWeapons() {
  return WEAPONS.map((w) => ({ ...w }));
}

export function getWeaponById(id) {
  return WEAPONS.find((w) => w.id === id) || null;
}

export function getWeaponBySlot(slot) {
  return WEAPONS.find((w) => w.slot === slot) || null;
}

/**
 * Returns unlocked weapons for a given player/level.
 * In P2 showcase mode, slots 1..4 (incl. Laser) are immediately playable while Railgun stays locked until Lv 8.
 */
export function getUnlockedWeapons(level = 1, includeP2Showcase = true) {
  return WEAPONS.filter((w) => {
    if (includeP2Showcase && w.slot <= 4) return true;
    return w.unlockLv <= level;
  });
}

/**
 * Read a weapon property with live DEV_OVERRIDES["WEAPONS.<id>.<key>"] precedence.
 */
export function getWeaponStat(weaponId, key) {
  const overridePath = `WEAPONS.${weaponId}.${key}`;
  if (Object.prototype.hasOwnProperty.call(DEV_OVERRIDES, overridePath)) {
    return DEV_OVERRIDES[overridePath];
  }
  if (Object.prototype.hasOwnProperty.call(customOverrides, overridePath)) {
    return customOverrides[overridePath];
  }
  const def = getWeaponById(weaponId);
  return def ? def[key] : undefined;
}

// Module lifecycle contract
export function init(overrides = null) {
  customOverrides = overrides && typeof overrides === 'object' ? { ...overrides } : {};
  return getWeapons();
}

export function update(_dt, _ctx) {
  // Data-driven registry has no per-frame mutations
}

export function exportState() {
  return {
    customOverrides: { ...customOverrides },
  };
}

export function importState(state) {
  if (!state || typeof state !== 'object') return;
  if (state.customOverrides && typeof state.customOverrides === 'object') {
    customOverrides = { ...state.customOverrides };
  }
}
