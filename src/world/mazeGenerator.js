/**
 * MazeOverdrive — Deterministic Procedural Maze Generator
 * Pure JS (no Three.js / DOM dependencies) so Node tests run directly.
 * Generates 3D-ready multi-floor data structures (P1 builds 1 floor, 50x50).
 */

import {
  TILE,
  WORLD_METRICS,
  WORLDS,
  MAZE_GEN_CONFIG,
  CORE_PLACEMENT,
  FLOOR_COLORS,
  UNBREAKABLE_HP_SENTINEL,
  getBalanceValue,
  getLevelSize,
  getFloorCount,
  getWallMaxHp,
  gridToWorldCenter,
  isFullWallTile,
} from '../config/balanceConfig.js';

let currentLevel = null;

/** FNV-1a 32-bit string hash */
export function hashSeed(seedInput) {
  const str = String(seedInput ?? 'W01-L001');
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic PRNG returning [0, 1) */
export function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatCampaignSeed(worldId = 1, level = 1) {
  const w = String(Math.max(1, Math.min(10, Math.floor(worldId)))).padStart(2, '0');
  const l = String(Math.max(1, Math.min(100, Math.floor(level)))).padStart(3, '0');
  return `W${w}-L${l}`;
}

export function parseCampaignSeed(seedStr) {
  const match = String(seedStr ?? '').trim().match(/^W(\d{1,2})-L(\d{1,3})$/i);
  if (!match) return null;
  const worldId = Math.max(1, Math.min(10, Number(match[1])));
  const level = Math.max(1, Math.min(100, Number(match[2])));
  return { worldId, level };
}

export function createRandomSeed() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '#';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function idxOf(w, gx, gz) {
  return gz * w + gx;
}

function inBounds(w, h, gx, gz) {
  return gx >= 0 && gz >= 0 && gx < w && gz < h;
}

function distSq(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function pickWeightedWall(rng) {
  const weights = getBalanceValue('MAZE_GEN_CONFIG.wallWeights', MAZE_GEN_CONFIG.wallWeights);
  const c = weights.concrete ?? 0.24;
  const b = weights.brick ?? 0.46;
  const s = weights.soft ?? 0.22;
  const ba = weights.basalt ?? 0.08;
  const total = c + b + s + ba;
  const r = rng() * total;
  if (r < c) return TILE.CONCRETE;
  if (r < c + b) return TILE.BRICK;
  if (r < c + b + s) return TILE.SOFT;
  return TILE.BASALT;
}

function carveRect(cells, w, h, x0, z0, x1, z1, tile = TILE.EMPTY, trackSet = null, bounds = null) {
  const bMinX = bounds ? bounds.minX + 1 : 1;
  const bMaxX = bounds ? bounds.maxX - 1 : w - 2;
  const bMinZ = bounds ? bounds.minZ + 1 : 1;
  const bMaxZ = bounds ? bounds.maxZ - 1 : h - 2;
  const minX = Math.max(bMinX, Math.min(bMaxX, x0));
  const maxX = Math.max(bMinX, Math.min(bMaxX, x1));
  const minZ = Math.max(bMinZ, Math.min(bMaxZ, z0));
  const maxZ = Math.max(bMinZ, Math.min(bMaxZ, z1));
  for (let gz = minZ; gz <= maxZ; gz++) {
    for (let gx = minX; gx <= maxX; gx++) {
      const i = idxOf(w, gx, gz);
      cells[i] = tile;
      if (trackSet) trackSet.add(i);
    }
  }
}

function carveWideCorridor(cells, w, h, ax, az, bx, bz, laneWidth, rng, wideSet, bounds = null) {
  const halfLow = Math.floor((laneWidth - 1) / 2);
  const halfHigh = laneWidth - 1 - halfLow;
  const horizFirst = rng() < 0.5;

  const carveH = (z, xStart, xEnd) => {
    const minX = Math.min(xStart, xEnd);
    const maxX = Math.max(xStart, xEnd);
    carveRect(cells, w, h, minX - halfLow, z - halfLow, maxX + halfHigh, z + halfHigh, TILE.EMPTY, wideSet, bounds);
  };
  const carveV = (x, zStart, zEnd) => {
    const minZ = Math.min(zStart, zEnd);
    const maxZ = Math.max(zStart, zEnd);
    carveRect(cells, w, h, x - halfLow, minZ - halfLow, x + halfHigh, maxZ + halfHigh, TILE.EMPTY, wideSet, bounds);
  };

  if (horizFirst) {
    carveH(az, ax, bx);
    carveV(bx, az, bz);
  } else {
    carveV(ax, az, bz);
    carveH(bz, ax, bx);
  }
}

function buildHallEdges(halls, rng) {
  const n = halls.length;
  if (n < 2) return [];

  const edges = [];
  const inTree = new Uint8Array(n);
  inTree[0] = 1;
  const usedPairs = new Set();

  // Prim's MST
  for (let step = 1; step < n; step++) {
    let bestA = -1;
    let bestB = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (!inTree[i]) continue;
      for (let j = 0; j < n; j++) {
        if (inTree[j]) continue;
        const d = distSq(halls[i].cx, halls[i].cz, halls[j].cx, halls[j].cz);
        if (d < bestD) {
          bestD = d;
          bestA = i;
          bestB = j;
        }
      }
    }
    if (bestA >= 0 && bestB >= 0) {
      inTree[bestB] = 1;
      edges.push([bestA, bestB]);
      const key = bestA < bestB ? `${bestA}:${bestB}` : `${bestB}:${bestA}`;
      usedPairs.add(key);
    }
  }

  // Add extra loop edges (nearest unused pairs)
  const candidates = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const key = `${i}:${j}`;
      if (usedPairs.has(key)) continue;
      candidates.push({
        a: i,
        b: j,
        d: distSq(halls[i].cx, halls[i].cz, halls[j].cx, halls[j].cz),
      });
    }
  }
  candidates.sort((u, v) => u.d - v.d);

  const extraRatio = getBalanceValue('MAZE_GEN_CONFIG.extraLoopRatio', MAZE_GEN_CONFIG.extraLoopRatio);
  const extraCount = Math.max(1, Math.round(edges.length * extraRatio));
  const poolLimit = Math.min(candidates.length, Math.max(extraCount * 2, 6));
  const pool = candidates.slice(0, poolLimit);
  for (let k = pool.length - 1; k > 0; k--) {
    const r = Math.floor(rng() * (k + 1));
    [pool[k], pool[r]] = [pool[r], pool[k]];
  }
  for (let i = 0; i < Math.min(extraCount, pool.length); i++) {
    edges.push([pool[i].a, pool[i].b]);
  }
  return edges;
}

function carveNarrowMazes(cells, w, h, rng, narrowSet, bounds = null) {
  const minX = bounds ? bounds.minX : 0;
  const maxX = bounds ? bounds.maxX : w - 1;
  const minZ = bounds ? bounds.minZ : 0;
  const maxZ = bounds ? bounds.maxZ : h - 1;
  const dirs = [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ];

  // Candidate odd cells that are completely surrounded by walls (solid interior pockets)
  const isSolidPocket = (gx, gz) => {
    if (gx <= minX + 1 || gz <= minZ + 1 || gx >= maxX - 1 || gz >= maxZ - 1) return false;
    if (cells[idxOf(w, gx, gz)] === TILE.EMPTY) return false;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (cells[idxOf(w, gx + dx, gz + dz)] === TILE.EMPTY) return false;
      }
    }
    return true;
  };

  for (let sz = minZ + 1; sz < maxZ; sz += 2) {
    for (let sx = minX + 1; sx < maxX; sx += 2) {
      if (!isSolidPocket(sx, sz)) continue;
      const stack = [[sx, sz]];
      const startIdx = idxOf(w, sx, sz);
      cells[startIdx] = TILE.EMPTY;
      narrowSet.add(startIdx);

      while (stack.length > 0) {
        const [cx, cz] = stack[stack.length - 1];
        const nexts = [];
        for (const [dx, dz] of dirs) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx <= minX || nz <= minZ || nx >= maxX || nz >= maxZ) continue;
          if (cells[idxOf(w, nx, nz)] === TILE.EMPTY) continue;
          // Ensure target isn't immediately merging into unrelated open halls without leaving walls
          let emptyNeighbors = 0;
          if (cells[idxOf(w, nx + 1, nz)] === TILE.EMPTY) emptyNeighbors++;
          if (cells[idxOf(w, nx - 1, nz)] === TILE.EMPTY) emptyNeighbors++;
          if (cells[idxOf(w, nx, nz + 1)] === TILE.EMPTY) emptyNeighbors++;
          if (cells[idxOf(w, nx, nz - 1)] === TILE.EMPTY) emptyNeighbors++;
          if (emptyNeighbors === 0) {
            nexts.push([nx, nz, cx + dx / 2, cz + dz / 2]);
          }
        }
        if (nexts.length === 0) {
          stack.pop();
          continue;
        }
        const [nx, nz, mx, mz] = nexts[Math.floor(rng() * nexts.length)];
        const mIdx = idxOf(w, mx, mz);
        const nIdx = idxOf(w, nx, nz);
        cells[mIdx] = TILE.EMPTY;
        cells[nIdx] = TILE.EMPTY;
        narrowSet.add(mIdx);
        narrowSet.add(nIdx);
        stack.push([nx, nz]);
      }
    }
  }

  // Braid dead-ends & punch doorways so narrow passages integrate with halls/main corridors
  const braidRatio = getBalanceValue('MAZE_GEN_CONFIG.deadEndBraidRatio', MAZE_GEN_CONFIG.deadEndBraidRatio);
  const ortho = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let gz = minZ + 2; gz < maxZ - 1; gz++) {
    for (let gx = minX + 2; gx < maxX - 1; gx++) {
      const i = idxOf(w, gx, gz);
      if (cells[i] !== TILE.EMPTY || !narrowSet.has(i)) continue;
      let openCount = 0;
      const wallCandidates = [];
      for (const [dx, dz] of ortho) {
        const nx = gx + dx;
        const nz = gz + dz;
        const beyondX = nx + dx;
        const beyondZ = nz + dz;
        if (cells[idxOf(w, nx, nz)] === TILE.EMPTY) {
          openCount++;
        } else if (
          beyondX > minX &&
          beyondZ > minZ &&
          beyondX < maxX &&
          beyondZ < maxZ &&
          cells[idxOf(w, beyondX, beyondZ)] === TILE.EMPTY
        ) {
          wallCandidates.push([nx, nz]);
        }
      }
      if (openCount <= 1 && wallCandidates.length > 0 && rng() < braidRatio + 0.35) {
        const [wx, wz] = wallCandidates[Math.floor(rng() * wallCandidates.length)];
        const wi = idxOf(w, wx, wz);
        cells[wi] = TILE.EMPTY;
        narrowSet.add(wi);
      }
    }
  }
}

/** Check if placing a blocking obstacle at (gx, gz) keeps all 4-neighbor open tiles connected locally */
function canPlacePropSafely(cells, w, h, gx, gz) {
  if (!inBounds(w, h, gx, gz)) return false;
  if (cells[idxOf(w, gx, gz)] !== TILE.EMPTY) return false;
  // Require at least 2 adjacent walkable neighbors and don't pinch a 1-wide corridor
  const n = cells[idxOf(w, gx, gz - 1)] === TILE.EMPTY;
  const s = cells[idxOf(w, gx, gz + 1)] === TILE.EMPTY;
  const e = cells[idxOf(w, gx + 1, gz)] === TILE.EMPTY;
  const we = cells[idxOf(w, gx - 1, gz)] === TILE.EMPTY;
  const ne = cells[idxOf(w, gx + 1, gz - 1)] === TILE.EMPTY;
  const nw = cells[idxOf(w, gx - 1, gz - 1)] === TILE.EMPTY;
  const se = cells[idxOf(w, gx + 1, gz + 1)] === TILE.EMPTY;
  const sw = cells[idxOf(w, gx - 1, gz + 1)] === TILE.EMPTY;
  // Avoid cutting straight horizontal or vertical 1-cell doorways
  if ((n && s && !e && !we) || (e && we && !n && !s)) return false;
  // Keep 8-ring open around pillars/props or ensure adjacent pairs bridge across diagonals
  if ((n && e && !ne) || (n && we && !nw) || (s && e && !se) || (s && we && !sw)) return false;
  return (n ? 1 : 0) + (s ? 1 : 0) + (e ? 1 : 0) + (we ? 1 : 0) >= 2;
}

function decorateHalls(cells, w, h, halls, rng, protectedWallSet) {
  const halfCoverChance = getBalanceValue('MAZE_GEN_CONFIG.halfCoverChance', MAZE_GEN_CONFIG.halfCoverChance);
  const crateChance = getBalanceValue('MAZE_GEN_CONFIG.crateChance', MAZE_GEN_CONFIG.crateChance);
  const placedProps = new Set();

  for (const hall of halls) {
    const hw = hall.x1 - hall.x0 + 1;
    const hh = hall.z1 - hall.z0 + 1;

    // Symmetrical concrete pillars for halls >= 6x6 (inset by 2 cells so perimeter lane stays clear)
    if (hw >= 6 && hh >= 6) {
      const px0 = hall.x0 + 2;
      const px1 = hall.x1 - 2;
      const pz0 = hall.z0 + 2;
      const pz1 = hall.z1 - 2;
      const pillarCoords = [];
      if (px1 - px0 >= 2 && pz1 - pz0 >= 2) {
        pillarCoords.push([px0, pz0], [px1, pz0], [px0, pz1], [px1, pz1]);
      } else {
        pillarCoords.push([Math.floor((hall.x0 + hall.x1) / 2), Math.floor((hall.z0 + hall.z1) / 2)]);
      }
      for (const [px, pz] of pillarCoords) {
        if (canPlacePropSafely(cells, w, h, px, pz)) {
          const i = idxOf(w, px, pz);
          cells[i] = TILE.CONCRETE;
          protectedWallSet.add(i);
        }
      }
    }

    // Half-height tactical cover strips (2–3 contiguous blocks)
    if (rng() < halfCoverChance) {
      const strips = hw >= 8 || hh >= 8 ? 2 : 1;
      for (let s = 0; s < strips; s++) {
        const horiz = rng() < 0.5;
        const len = randInt(rng, 2, 3);
        const startX = randInt(rng, hall.x0 + 1, Math.max(hall.x0 + 1, hall.x1 - (horiz ? len : 1)));
        const startZ = randInt(rng, hall.z0 + 1, Math.max(hall.z0 + 1, hall.z1 - (horiz ? 1 : len)));
        // Don't drop cover right on top of the hall center spawn candidate
        for (let k = 0; k < len; k++) {
          const gx = startX + (horiz ? k : 0);
          const gz = startZ + (horiz ? 0 : k);
          if (Math.abs(gx - hall.cx) <= 0 && Math.abs(gz - hall.cz) <= 0) continue;
          if (canPlacePropSafely(cells, w, h, gx, gz)) {
            const i = idxOf(w, gx, gz);
            cells[i] = TILE.HALF;
            placedProps.add(i);
          }
        }
      }
    }

    // Occasional crates in hall corners (strictly keeping doorways clear)
    if (rng() < crateChance) {
      const corners = [
        [hall.x0, hall.z0],
        [hall.x1, hall.z0],
        [hall.x0, hall.z1],
        [hall.x1, hall.z1],
      ];
      for (const [cx, cz] of corners) {
        if (rng() > 0.45) continue;
        // Verify corner doesn't block a doorway directly outside the hall
        const adjOutside =
          (cx === hall.x0 && cells[idxOf(w, cx - 1, cz)] === TILE.EMPTY) ||
          (cx === hall.x1 && cells[idxOf(w, cx + 1, cz)] === TILE.EMPTY) ||
          (cz === hall.z0 && cells[idxOf(w, cx, cz - 1)] === TILE.EMPTY) ||
          (cz === hall.z1 && cells[idxOf(w, cx, cz + 1)] === TILE.EMPTY);
        if (!adjOutside && canPlacePropSafely(cells, w, h, cx, cz)) {
          const i = idxOf(w, cx, cz);
          cells[i] = TILE.CRATE;
          placedProps.add(i);
        }
      }
    }
  }

  // Guarantee at least a few half-walls exist even on small/unlucky seeds
  if (halls.length > 0) {
    let halfCount = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === TILE.HALF) halfCount++;
    }
    if (halfCount < 4) {
      for (const hall of halls) {
        const gx = Math.min(hall.x1 - 1, hall.x0 + 1);
        const gz = hall.cz;
        if (gx !== hall.cx && canPlacePropSafely(cells, w, h, gx, gz)) {
          cells[idxOf(w, gx, gz)] = TILE.HALF;
          halfCount++;
          if (gx + 1 !== hall.cx && gx + 1 <= hall.x1 - 1 && canPlacePropSafely(cells, w, h, gx + 1, gz)) {
            cells[idxOf(w, gx + 1, gz)] = TILE.HALF;
            halfCount++;
          }
          if (halfCount >= 4) break;
        }
      }
    }
  }

  return placedProps;
}

function carveVaultAlcoves(cells, w, h, halls, rng, protectedWallSet, vaultTargetOverride, bounds = null) {
  const minX = bounds ? bounds.minX : 0;
  const maxX = bounds ? bounds.maxX : w - 1;
  const minZ = bounds ? bounds.minZ : 0;
  const maxZ = bounds ? bounds.maxZ : h - 1;
  const configured = getBalanceValue('MAZE_GEN_CONFIG.vaultCount', MAZE_GEN_CONFIG.vaultCount);
  const vaultTarget = vaultTargetOverride !== undefined ? vaultTargetOverride : configured;
  const vaults = [];
  const shuffled = [...halls].sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0));

  for (const hall of shuffled) {
    if (vaults.length >= vaultTarget) break;
    const hw = hall.x1 - hall.x0 + 1;
    const hh = hall.z1 - hall.z0 + 1;
    if (hw < 4 || hh < 4) continue;

    // Pick a side outside the hall where a 3x3 interior alcove fits
    const candidates = [
      { ox: hall.cx - 1, oz: hall.z0 - 4, dx: 0, dz: 1, doorX: hall.cx, doorZ: hall.z0 - 1 },
      { ox: hall.cx - 1, oz: hall.z1 + 2, dx: 0, dz: -1, doorX: hall.cx, doorZ: hall.z1 + 1 },
      { ox: hall.x0 - 4, oz: hall.cz - 1, dx: 1, dz: 0, doorX: hall.x0 - 1, doorZ: hall.cz },
      { ox: hall.x1 + 2, oz: hall.cz - 1, dx: -1, dz: 0, doorX: hall.x1 + 1, doorZ: hall.cz },
    ];

    for (const c of candidates) {
      if (c.ox < minX + 2 || c.oz < minZ + 2 || c.ox + 2 > maxX - 2 || c.oz + 2 > maxZ - 2) continue;
      // Ensure footprint is currently solid wall
      let solid = true;
      for (let gz = c.oz - 1; gz <= c.oz + 3 && solid; gz++) {
        for (let gx = c.ox - 1; gx <= c.ox + 3; gx++) {
          if (gx >= hall.x0 && gx <= hall.x1 && gz >= hall.z0 && gz <= hall.z1) continue;
          if (gx === c.doorX && gz === c.doorZ) continue;
          if (cells[idxOf(w, gx, gz)] === TILE.EMPTY) {
            solid = false;
            break;
          }
        }
      }
      if (!solid) continue;

      // Frame outer ring with basalt/concrete (accent basalt on vault backs)
      for (let gz = c.oz - 1; gz <= c.oz + 3; gz++) {
        for (let gx = c.ox - 1; gx <= c.ox + 3; gx++) {
          if (gx >= c.ox && gx <= c.ox + 2 && gz >= c.oz && gz <= c.oz + 2) continue;
          const i = idxOf(w, gx, gz);
          if (gx === c.doorX && gz === c.doorZ) continue;
          cells[i] = rng() < 0.55 ? TILE.BASALT : TILE.CONCRETE;
          protectedWallSet.add(i);
        }
      }
      carveRect(cells, w, h, c.ox, c.oz, c.ox + 2, c.oz + 2, TILE.EMPTY, null, bounds);
      cells[idxOf(w, c.doorX, c.doorZ)] = TILE.EMPTY;

      // Keep doorway clear; drop a small half-cover inside rear corner if space
      const cx = c.ox + 1;
      const cz = c.oz + 1;
      vaults.push({
        x0: c.ox,
        z0: c.oz,
        x1: c.ox + 2,
        z1: c.oz + 2,
        cx,
        cz,
        doorX: c.doorX,
        doorZ: c.doorZ,
      });
      break;
    }
  }
  return vaults;
}

function paintWallClusters(cells, w, h, rng, protectedWallSet, clusterScale = 1.0, bounds = null) {
  const minX = bounds ? bounds.minX : 0;
  const maxX = bounds ? bounds.maxX : w - 1;
  const minZ = bounds ? bounds.minZ : 0;
  const maxZ = bounds ? bounds.maxZ : h - 1;
  const range = getBalanceValue('MAZE_GEN_CONFIG.clusterCountRange', MAZE_GEN_CONFIG.clusterCountRange);
  const rawCount = randInt(rng, range[0], range[1]);
  const count = Math.max(8, Math.round(rawCount * clusterScale));
  const seeds = [];
  for (let i = 0; i < count; i++) {
    seeds.push({
      x: minX + rng() * (maxX - minX + 1),
      z: minZ + rng() * (maxZ - minZ + 1),
      tile: pickWeightedWall(rng),
    });
  }

  // Ensure every core P1 wall material appears at least once
  const guaranteed = [TILE.CONCRETE, TILE.BRICK, TILE.SOFT, TILE.BASALT];
  for (let i = 0; i < guaranteed.length && i < seeds.length; i++) {
    seeds[i].tile = guaranteed[i];
  }

  for (let gz = 0; gz < h; gz++) {
    for (let gx = 0; gx < w; gx++) {
      const i = idxOf(w, gx, gz);
      if (gx <= minX || gx >= maxX || gz <= minZ || gz >= maxZ) {
        cells[i] = TILE.CONCRETE;
        continue;
      }
      const t = cells[i];
      if (t === TILE.EMPTY || t === TILE.HALF || t === TILE.CRATE) continue;
      if (protectedWallSet.has(i)) continue;

      let bestTile = TILE.BRICK;
      let bestDist = Infinity;
      for (const s of seeds) {
        const d = (gx - s.x) * (gx - s.x) + (gz - s.z) * (gz - s.z);
        if (d < bestDist) {
          bestDist = d;
          bestTile = s.tile;
        }
      }
      cells[i] = bestTile;
    }
  }
}

function chooseSpawn(cells, w, h, halls) {
  const midX = w / 2;
  const midZ = h / 2;
  const sorted = [...halls].sort((a, b) => distSq(a.cx, a.cz, midX, midZ) - distSq(b.cx, b.cz, midX, midZ));

  let spawnGx = Math.floor(midX);
  let spawnGz = Math.floor(midZ);

  const isCleanSpawn = (gx, gz) => {
    if (gx <= 1 || gz <= 1 || gx >= w - 2 || gz >= h - 2) return false;
    if (cells[idxOf(w, gx, gz)] !== TILE.EMPTY) return false;
    // Prefer open floor around player so camera starts comfortably
    let clearAdj = 0;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (cells[idxOf(w, gx + dx, gz + dz)] === TILE.EMPTY) clearAdj++;
    }
    return clearAdj >= 3;
  };

  let found = false;
  for (const hall of sorted) {
    if (isCleanSpawn(hall.cx, hall.cz)) {
      spawnGx = hall.cx;
      spawnGz = hall.cz;
      found = true;
      break;
    }
    for (let gz = hall.z0; gz <= hall.z1 && !found; gz++) {
      for (let gx = hall.x0; gx <= hall.x1 && !found; gx++) {
        if (isCleanSpawn(gx, gz)) {
          spawnGx = gx;
          spawnGz = gz;
          found = true;
        }
      }
    }
    if (found) break;
  }

  if (!found) {
    for (let gz = 2; gz < h - 2 && !found; gz++) {
      for (let gx = 2; gx < w - 2 && !found; gx++) {
        if (cells[idxOf(w, gx, gz)] === TILE.EMPTY) {
          spawnGx = gx;
          spawnGz = gz;
          found = true;
        }
      }
    }
  }

  // Pick initial yaw along longest clear cardinal sightline (Three.js: forward = (-sin(yaw), -cos(yaw)))
  const lookDirs = [
    { dx: 0, dz: -1, yaw: 0 },
    { dx: 1, dz: 0, yaw: -Math.PI / 2 },
    { dx: 0, dz: 1, yaw: Math.PI },
    { dx: -1, dz: 0, yaw: Math.PI / 2 },
  ];
  let bestYaw = 0;
  let bestLen = -1;
  for (const d of lookDirs) {
    let steps = 0;
    let cx = spawnGx + d.dx;
    let cz = spawnGz + d.dz;
    while (inBounds(w, h, cx, cz) && !isFullWallTile(cells[idxOf(w, cx, cz)])) {
      steps++;
      cx += d.dx;
      cz += d.dz;
    }
    if (steps > bestLen) {
      bestLen = steps;
      bestYaw = d.yaw;
    }
  }

  return { gx: spawnGx, gz: spawnGz, yaw: bestYaw };
}

/** BFS flood-fill from spawn; connects any unreachable EMPTY pockets with 1-wide corridors */
function ensureFullConnectivity(cells, w, h, spawnGx, spawnGz, bounds = null) {
  const minX = bounds ? bounds.minX : 0;
  const maxX = bounds ? bounds.maxX : w - 1;
  const minZ = bounds ? bounds.minZ : 0;
  const maxZ = bounds ? bounds.maxZ : h - 1;
  const size = w * h;
  const visited = new Uint8Array(size);
  const queue = new Int32Array(size);

  const bfs = () => {
    visited.fill(0);
    let head = 0;
    let tail = 0;
    const sIdx = idxOf(w, spawnGx, spawnGz);
    if (cells[sIdx] !== TILE.EMPTY) cells[sIdx] = TILE.EMPTY;
    visited[sIdx] = 1;
    queue[tail++] = sIdx;

    while (head < tail) {
      const cur = queue[head++];
      const gx = cur % w;
      const gz = (cur - gx) / w;
      if (gx > minX && !visited[cur - 1] && cells[cur - 1] === TILE.EMPTY) {
        visited[cur - 1] = 1;
        queue[tail++] = cur - 1;
      }
      if (gx < maxX && !visited[cur + 1] && cells[cur + 1] === TILE.EMPTY) {
        visited[cur + 1] = 1;
        queue[tail++] = cur + 1;
      }
      if (gz > minZ && !visited[cur - w] && cells[cur - w] === TILE.EMPTY) {
        visited[cur - w] = 1;
        queue[tail++] = cur - w;
      }
      if (gz < maxZ && !visited[cur + w] && cells[cur + w] === TILE.EMPTY) {
        visited[cur + w] = 1;
        queue[tail++] = cur + w;
      }
    }
    return tail;
  };

  for (let pass = 0; pass < 96; pass++) {
    bfs();
    // Locate first unreachable EMPTY cell inside bounds
    let targetX = -1;
    let targetZ = -1;
    for (let gz = minZ + 1; gz < maxZ && targetX < 0; gz++) {
      for (let gx = minX + 1; gx < maxX; gx++) {
        const i = idxOf(w, gx, gz);
        if (cells[i] === TILE.EMPTY && !visited[i]) {
          targetX = gx;
          targetZ = gz;
          break;
        }
      }
    }
    if (targetX < 0) break;

    // Find closest reachable EMPTY cell
    let bestX = spawnGx;
    let bestZ = spawnGz;
    let bestD = Infinity;
    for (let gz = minZ + 1; gz < maxZ; gz++) {
      for (let gx = minX + 1; gx < maxX; gx++) {
        if (!visited[idxOf(w, gx, gz)]) continue;
        const d = distSq(gx, gz, targetX, targetZ);
        if (d < bestD) {
          bestD = d;
          bestX = gx;
          bestZ = gz;
        }
      }
    }

    // Carve 1-wide L-connector
    let x = targetX;
    let z = targetZ;
    while (x !== bestX) {
      cells[idxOf(w, x, z)] = TILE.EMPTY;
      x += x < bestX ? 1 : -1;
    }
    while (z !== bestZ) {
      cells[idxOf(w, x, z)] = TILE.EMPTY;
      z += z < bestZ ? 1 : -1;
    }
    cells[idxOf(w, bestX, bestZ)] = TILE.EMPTY;
  }

  return bfs();
}

function selectCandidateCoreSpawns(cells, w, h, spawnGx, spawnGz, count, floorIndex = 0, blockedSet = null, bounds = null, edgeBudget = null) {
  if (count <= 0) return [];
  const cfg = getBalanceValue('CORE_PLACEMENT', CORE_PLACEMENT) || CORE_PLACEMENT;
  const minX = bounds ? bounds.minX + 1 : 2;
  const maxX = bounds ? bounds.maxX - 1 : w - 2;
  const minZ = bounds ? bounds.minZ + 1 : 2;
  const maxZ = bounds ? bounds.maxZ - 1 : h - 2;
  const [zx, zz] = cfg.zoneGrid || [2, 2];
  const margin = cfg.edgeMargin ?? 3;
  const spanX = Math.max(1, maxX - minX + 1);
  const spanZ = Math.max(1, maxZ - minZ + 1);
  const minDistSqThresholds = w <= 25 ? [16, 9, 1, 0] : [36, 16, 4, 0];
  let open = [];
  for (const minDistSq of minDistSqThresholds) {
    open = [];
    for (let gz = minZ; gz <= maxZ; gz++) {
      for (let gx = minX; gx <= maxX; gx++) {
        const idx = idxOf(w, gx, gz);
        if (cells[idx] !== TILE.EMPTY) continue;
        if (blockedSet && blockedSet.has(idx)) continue;
        if (floorIndex === 0 && distSq(gx, gz, spawnGx, spawnGz) < minDistSq) continue;
        const zone = Math.min(zx - 1, Math.floor(((gx - minX) / spanX) * zx)) +
          zx * Math.min(zz - 1, Math.floor(((gz - minZ) / spanZ) * zz));
        const edge = gx - minX < margin || maxX - gx < margin || gz - minZ < margin || maxZ - gz < margin;
        open.push({ gx, gz, zone, edge });
      }
    }
    if (open.length >= count) break;
  }
  if (open.length === 0) return [];

  const budget = edgeBudget || { left: cfg.maxEdgeCores ?? 2 };
  const zoneCount = new Map();
  const chosen = [];
  const minCoreDistSq = (cfg.minCoreDist ?? 6) ** 2;

  // Seeded-free deterministic selection: iterate rounds, prefer least-used zones; inside a zone the cell
  // farthest from already chosen cores / spawn wins (no corner clustering thanks to edge budget).
  const pickFrom = (strict) => {
    let best = null;
    let bestScore = -Infinity;
    for (const p of open) {
      if (chosen.some((c) => c.gx === p.gx && c.gz === p.gz)) continue;
      if (p.edge && budget.left <= 0) continue;
      const zc = zoneCount.get(p.zone) || 0;
      if (strict && zc >= (cfg.maxPerZone ?? 2)) continue;
      let minD = distSq(p.gx, p.gz, spawnGx, spawnGz);
      for (const c of chosen) minD = Math.min(minD, distSq(p.gx, p.gz, c.gx, c.gz));
      if (strict && chosen.some((c) => distSq(p.gx, p.gz, c.gx, c.gz) < minCoreDistSq)) continue;
      // Prefer emptier zones, then distance; penalize edge cells
      const score = -zc * 100000 + Math.min(minD, 900) - (p.edge ? 400 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  };
  while (chosen.length < count) {
    const best = pickFrom(true) || pickFrom(false);
    if (!best) break;
    chosen.push({ gx: best.gx, gz: best.gz, floorIndex });
    zoneCount.set(best.zone, (zoneCount.get(best.zone) || 0) + 1);
    if (best.edge) budget.left -= 1;
  }
  return chosen;
}

function selectExitSpawn(cells, w, h, spawnGx, spawnGz, coreSpawns = [], floorIndex = 0, blockedSet = null, bounds = null) {
  const occupied = new Set(blockedSet ? Array.from(blockedSet) : []);
  if (floorIndex === 0) occupied.add(idxOf(w, spawnGx, spawnGz));
  for (const c of coreSpawns) {
    if ((c.floorIndex ?? 0) === floorIndex) {
      occupied.add(idxOf(w, c.gx, c.gz));
    }
  }

  const minX = bounds ? bounds.minX + 1 : 1;
  const maxX = bounds ? bounds.maxX - 1 : w - 2;
  const minZ = bounds ? bounds.minZ + 1 : 1;
  const maxZ = bounds ? bounds.maxZ - 1 : h - 2;

  let bestOpen = null;
  let bestOpenScore = -1;
  let bestFallback = null;
  let bestFallbackScore = -1;

  for (let gz = minZ; gz <= maxZ; gz++) {
    for (let gx = minX; gx <= maxX; gx++) {
      const i = idxOf(w, gx, gz);
      if (cells[i] !== TILE.EMPTY || occupied.has(i)) continue;
      const d = distSq(gx, gz, spawnGx, spawnGz);
      let adjEmpty = 0;
      if (gx > 0 && cells[i - 1] === TILE.EMPTY) adjEmpty++;
      if (gx < w - 1 && cells[i + 1] === TILE.EMPTY) adjEmpty++;
      if (gz > 0 && cells[i - w] === TILE.EMPTY) adjEmpty++;
      if (gz < h - 1 && cells[i + w] === TILE.EMPTY) adjEmpty++;

      if (adjEmpty >= 2 && d > bestOpenScore) {
        bestOpenScore = d;
        bestOpen = { gx, gz };
      }
      if (d > bestFallbackScore) {
        bestFallbackScore = d;
        bestFallback = { gx, gz };
      }
    }
  }

  const pick = bestOpen || bestFallback || { gx: spawnGx, gz: spawnGz };
  const world = gridToWorldCenter(pick.gx, pick.gz, floorIndex);
  return {
    gx: pick.gx,
    gz: pick.gz,
    floorIndex,
    x: world.x,
    y: world.y,
    z: world.z,
  };
}

function populateHpArrays(cells) {
  const hp = new Uint16Array(cells.length);
  const maxHp = new Uint16Array(cells.length);
  for (let i = 0; i < cells.length; i++) {
    const t = cells[i];
    const m = getWallMaxHp(t);
    hp[i] = m;
    maxHp[i] = m;
  }
  return { hp, maxHp };
}

function computeFloorActiveBounds(w, h, floorIdx, prevBounds, rng) {
  if (floorIdx === 0 || w <= 20 || h <= 20) {
    return { minX: 0, minZ: 0, maxX: w - 1, maxZ: h - 1 };
  }
  const minRatio = floorIdx === 1 ? 0.82 : 0.72;
  const maxRatio = floorIdx === 1 ? 0.96 : 0.9;
  const minDim = floorIdx === 1 ? 16 : 14;
  const activeW = Math.min(w, Math.max(minDim, Math.round(w * (minRatio + rng() * (maxRatio - minRatio)))));
  const activeH = Math.min(h, Math.max(minDim, Math.round(h * (minRatio + rng() * (maxRatio - minRatio)))));

  const slackX = w - activeW;
  const slackZ = h - activeH;
  const maxOffX = Math.max(0, slackX);
  const maxOffZ = Math.max(0, slackZ);

  // Pick offset inside [0..maxOff] guaranteeing at least 10x10 overlap with prevBounds
  let minX = Math.floor(rng() * (maxOffX + 1));
  let minZ = Math.floor(rng() * (maxOffZ + 1));
  if (prevBounds) {
    const reqOverlap = Math.min(10, activeW - 2, activeH - 2, prevBounds.maxX - prevBounds.minX - 1, prevBounds.maxZ - prevBounds.minZ - 1);
    const ox = Math.min(prevBounds.maxX, minX + activeW - 1) - Math.max(prevBounds.minX, minX) + 1;
    const oz = Math.min(prevBounds.maxZ, minZ + activeH - 1) - Math.max(prevBounds.minZ, minZ) + 1;
    if (ox < reqOverlap || oz < reqOverlap) {
      minX = Math.floor(slackX * 0.5);
      minZ = Math.floor(slackZ * 0.5);
    }
  }
  return {
    minX,
    minZ,
    maxX: minX + activeW - 1,
    maxZ: minZ + activeH - 1,
  };
}

function generateFloorLayout(w, h, floorIdx, activeBounds, rng, size, linearScale) {
  const activeW = activeBounds.maxX - activeBounds.minX + 1;
  const activeH = activeBounds.maxZ - activeBounds.minZ + 1;
  const activeScale = Math.min(activeW, activeH) / 50;
  const cells = new Uint8Array(w * h);
  cells.fill(TILE.CONCRETE);

  // Carve interior wall base inside activeBounds
  for (let gz = activeBounds.minZ + 1; gz <= activeBounds.maxZ - 1; gz++) {
    for (let gx = activeBounds.minX + 1; gx <= activeBounds.maxX - 1; gx++) {
      cells[idxOf(w, gx, gz)] = TILE.BRICK;
    }
  }

  // Carve non-overlapping halls scaled cleanly to active floor size
  const hallRange = getBalanceValue('MAZE_GEN_CONFIG.hallCountRange', MAZE_GEN_CONFIG.hallCountRange);
  const hallMin = Math.min(
    getBalanceValue('MAZE_GEN_CONFIG.hallMinSize', MAZE_GEN_CONFIG.hallMinSize),
    Math.max(4, Math.floor(Math.min(activeW, activeH) * 0.2)),
  );
  const rawHallMax = getBalanceValue('MAZE_GEN_CONFIG.hallMaxSize', MAZE_GEN_CONFIG.hallMaxSize);
  const hallMax = Math.max(hallMin, Math.min(rawHallMax, Math.floor(Math.min(activeW, activeH) * 0.28)));
  const minHalls = Math.max(3, Math.round(hallRange[0] * activeScale));
  const maxHalls = Math.max(minHalls + 1, Math.round(hallRange[1] * activeScale));
  const targetHalls = randInt(rng, minHalls, maxHalls);
  const halls = [];
  const wideSet = new Set();
  const narrowSet = new Set();
  const protectedWallSet = new Set();

  const maxAttempts = targetHalls * 55;
  for (let attempt = 0; attempt < maxAttempts && halls.length < targetHalls; attempt++) {
    const hw = randInt(rng, hallMin, hallMax);
    const hh = randInt(rng, hallMin, hallMax);
    const loX = activeBounds.minX + 2;
    const hiX = activeBounds.maxX - hw - 2;
    const loZ = activeBounds.minZ + 2;
    const hiZ = activeBounds.maxZ - hh - 2;
    if (hiX < loX || hiZ < loZ) continue;
    const x0 = randInt(rng, loX, hiX);
    const z0 = randInt(rng, loZ, hiZ);
    const x1 = x0 + hw - 1;
    const z1 = z0 + hh - 1;

    let overlaps = false;
    for (const other of halls) {
      if (x0 <= other.x1 + 2 && x1 >= other.x0 - 2 && z0 <= other.z1 + 2 && z1 >= other.z0 - 2) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    carveRect(cells, w, h, x0, z0, x1, z1, TILE.EMPTY, wideSet, activeBounds);
    halls.push({
      id: halls.length,
      floorIndex: floorIdx,
      x0,
      z0,
      x1,
      z1,
      w: hw,
      h: hh,
      cx: Math.floor((x0 + x1) / 2),
      cz: Math.floor((z0 + z1) / 2),
    });
  }

  // Fallback central hall if grid were very small
  if (halls.length === 0) {
    const cx = Math.floor((activeBounds.minX + activeBounds.maxX) / 2);
    const cz = Math.floor((activeBounds.minZ + activeBounds.maxZ) / 2);
    carveRect(cells, w, h, cx - 2, cz - 2, cx + 2, cz + 2, TILE.EMPTY, wideSet, activeBounds);
    halls.push({
      id: 0,
      floorIndex: floorIdx,
      x0: cx - 2,
      z0: cz - 2,
      x1: cx + 2,
      z1: cz + 2,
      w: 5,
      h: 5,
      cx,
      cz,
    });
  }

  // Connect halls with 2-3 wide main lanes (MST + loops)
  const laneRange = getBalanceValue('MAZE_GEN_CONFIG.mainLaneWidthRange', MAZE_GEN_CONFIG.mainLaneWidthRange);
  const edges = buildHallEdges(halls, rng);
  for (const [a, b] of edges) {
    const laneWidth = randInt(rng, laneRange[0], laneRange[1]);
    carveWideCorridor(cells, w, h, halls[a].cx, halls[a].cz, halls[b].cx, halls[b].cz, laneWidth, rng, wideSet, activeBounds);
  }

  // Fill remaining interior wall regions with 1-wide stealth corridors
  carveNarrowMazes(cells, w, h, rng, narrowSet, activeBounds);

  // Carve vault alcoves with basalt/concrete frames and open entry
  const configuredVaults = getBalanceValue('MAZE_GEN_CONFIG.vaultCount', MAZE_GEN_CONFIG.vaultCount);
  const vaultTarget = Math.min(activeW, activeH) < 25 ? 1 : configuredVaults;
  const vaultAlcoves = carveVaultAlcoves(cells, w, h, halls, rng, protectedWallSet, vaultTarget, activeBounds);

  // Decorate halls with pillars, half-walls, and crates
  decorateHalls(cells, w, h, halls, rng, protectedWallSet);

  // Guarantee at least 4 half-cover cells on compact maps
  let halfCount = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === TILE.HALF) halfCount++;
  }
  if (halfCount < 4) {
    for (const hall of halls) {
      for (let gz = hall.z0 + 1; gz <= hall.z1 - 1 && halfCount < 4; gz++) {
        for (let gx = hall.x0 + 1; gx <= hall.x1 - 1 && halfCount < 4; gx++) {
          const i = idxOf(w, gx, gz);
          if (cells[i] !== TILE.EMPTY) continue;
          if (gx === hall.cx && gz === hall.cz) continue;
          cells[i] = TILE.HALF;
          halfCount++;
        }
      }
    }
  }

  // Paint wall materials in coherent clusters & restore concrete perimeter/outer padding
  paintWallClusters(cells, w, h, rng, protectedWallSet, Math.max(activeScale, linearScale * 0.6), activeBounds);

  return {
    cells,
    halls,
    wideSet,
    narrowSet,
    vaultAlcoves,
    activeW,
    activeH,
    activeBounds,
  };
}

function insideBounds(bounds, gx, gz, margin = 0) {
  return (
    gx >= bounds.minX + margin &&
    gx <= bounds.maxX - margin &&
    gz >= bounds.minZ + margin &&
    gz <= bounds.maxZ - margin
  );
}

function isFarEnoughFromList(gx, gz, list, minDistSq) {
  for (const pt of list) {
    if (distSq(gx, gz, pt.gx, pt.gz) < minDistSq) return false;
  }
  return true;
}

/**
 * Generate a deterministic level dataset (1-3 floors).
 * Starts at 20x20 for W01-L001 and grows in +5 steps per level up to each world's maxSize.
 */
export function generateLevel({
  worldId,
  level,
  difficulty = 'medium',
  seed,
  floors: floorsOverride,
  customMap = null,
} = {}) {
  if (customMap && Array.isArray(customMap.floors) && customMap.floors.length > 0) {
    currentLevel = importLevelData(customMap);
    return currentLevel;
  }

  const parsed = seed ? parseCampaignSeed(seed) : null;
  const resolvedWorldId = worldId ?? parsed?.worldId ?? 1;
  const resolvedLevel = level ?? parsed?.level ?? 1;
  const resolvedSeed = seed && String(seed).trim().length > 0
    ? String(seed).trim()
    : formatCampaignSeed(resolvedWorldId, resolvedLevel);
  const seedHash = hashSeed(resolvedSeed);
  const rng = mulberry32(seedHash);

  const floorCount = typeof floorsOverride === 'number'
    ? Math.max(1, Math.min(3, Math.floor(floorsOverride)))
    : getFloorCount(resolvedWorldId, resolvedLevel);

  const size = getLevelSize(resolvedWorldId, resolvedLevel);
  const w = size;
  const h = size;
  const linearScale = size / 50;
  const fh = WORLD_METRICS.floorHeight;

  const layouts = [];
  let prevBounds = null;
  for (let f = 0; f < floorCount; f++) {
    const activeBounds = computeFloorActiveBounds(w, h, f, prevBounds, rng);
    const layout = generateFloorLayout(w, h, f, activeBounds, rng, size, linearScale);
    layouts.push(layout);
    prevBounds = activeBounds;
  }

  // Pick player spawn on floor 0
  const spawnGrid = chooseSpawn(layouts[0].cells, w, h, layouts[0].halls);

  const usedByFloor = Array.from({ length: floorCount }, () => new Set());
  const linkPointsByFloor = Array.from({ length: floorCount }, () => []);
  // Reserve spawn + 1-cell neighborhood on floor 0
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const sgx = spawnGrid.gx + dx;
      const sgz = spawnGrid.gz + dz;
      if (inBounds(w, h, sgx, sgz)) {
        usedByFloor[0].add(idxOf(w, sgx, sgz));
      }
    }
  }
  linkPointsByFloor[0].push({ gx: spawnGrid.gx, gz: spawnGrid.gz });

  const ladders = [];
  const holes = [];
  const switchStairs = [];
  let nextLadderId = 1;
  let nextHoleId = 1;
  let nextSwitchId = 1;

  const laddersPerTr = Math.max(1, getBalanceValue('MAZE_GEN_CONFIG.laddersPerTransition', MAZE_GEN_CONFIG.laddersPerTransition ?? 2));
  const switchesPerTr = Math.max(0, getBalanceValue('MAZE_GEN_CONFIG.switchesPerTransition', MAZE_GEN_CONFIG.switchesPerTransition ?? 1));
  const baseHolesPerTr = Math.max(0, getBalanceValue('MAZE_GEN_CONFIG.holesPerTransition', MAZE_GEN_CONFIG.holesPerTransition ?? 1));
  const holesPerTr = size >= 35 ? Math.max(baseHolesPerTr, 2) : baseHolesPerTr;

  const cardinalDirs = [
    { dx: 1, dz: 0 },
    { dx: -1, dz: 0 },
    { dx: 0, dz: 1 },
    { dx: 0, dz: -1 },
  ];

  // Place vertical links for each adjacent floor transition f <-> f + 1
  for (let f = 0; f < floorCount - 1; f++) {
    const low = layouts[f];
    const high = layouts[f + 1];
    const overlap = {
      minX: Math.max(low.activeBounds.minX, high.activeBounds.minX) + 2,
      maxX: Math.min(low.activeBounds.maxX, high.activeBounds.maxX) - 2,
      minZ: Math.max(low.activeBounds.minZ, high.activeBounds.minZ) + 2,
      maxZ: Math.min(low.activeBounds.maxZ, high.activeBounds.maxZ) - 2,
    };
    const safeOverlap = overlap.minX <= overlap.maxX && overlap.minZ <= overlap.maxZ
      ? overlap
      : {
          minX: Math.max(low.activeBounds.minX, high.activeBounds.minX) + 1,
          maxX: Math.min(low.activeBounds.maxX, high.activeBounds.maxX) - 1,
          minZ: Math.max(low.activeBounds.minZ, high.activeBounds.minZ) + 1,
          maxZ: Math.min(low.activeBounds.maxZ, high.activeBounds.maxZ) - 1,
        };

    // 1. Ladders
    for (let li = 0; li < laddersPerTr; li++) {
      let placed = false;
      for (const minDist of [5, 3, 2, 1]) {
        const minDSq = minDist * minDist;
        const candidates = [];
        for (let gz = safeOverlap.minZ; gz <= safeOverlap.maxZ; gz++) {
          for (let gx = safeOverlap.minX; gx <= safeOverlap.maxX; gx++) {
            const idx = idxOf(w, gx, gz);
            if (usedByFloor[f].has(idx) || usedByFloor[f + 1].has(idx)) continue;
            if (!isFarEnoughFromList(gx, gz, linkPointsByFloor[f], minDSq)) continue;
            if (!isFarEnoughFromList(gx, gz, linkPointsByFloor[f + 1], minDSq)) continue;
            const emptyBoth = low.cells[idx] === TILE.EMPTY && high.cells[idx] === TILE.EMPTY;
            candidates.push({ gx, gz, score: emptyBoth ? 2 : (low.cells[idx] === TILE.EMPTY || high.cells[idx] === TILE.EMPTY ? 1 : 0) });
          }
        }
        if (candidates.length === 0) continue;
        // Prefer cells already open on both floors, shuffled deterministically
        const bestScore = Math.max(...candidates.map((c) => c.score));
        const pool = candidates.filter((c) => c.score === bestScore);
        const pick = pool[Math.floor(rng() * pool.length)];

        // Choose attachDir preferring a wall behind the ladder and clear exit opposite
        let chosenDir = cardinalDirs[0];
        let bestDirScore = -999;
        for (const d of cardinalDirs) {
          const ex = pick.gx - d.dx;
          const ez = pick.gz - d.dz;
          const bx = pick.gx + d.dx;
          const bz = pick.gz + d.dz;
          if (!insideBounds(low.activeBounds, ex, ez, 1) || !insideBounds(high.activeBounds, ex, ez, 1)) continue;
          const eIdx = idxOf(w, ex, ez);
          if (usedByFloor[f].has(eIdx) || usedByFloor[f + 1].has(eIdx)) continue;
          let sc = 0;
          if (low.cells[eIdx] === TILE.EMPTY) sc += 2;
          if (high.cells[eIdx] === TILE.EMPTY) sc += 2;
          if (inBounds(w, h, bx, bz) && isFullWallTile(low.cells[idxOf(w, bx, bz)])) sc += 1;
          if (sc > bestDirScore) {
            bestDirScore = sc;
            chosenDir = d;
          }
        }

        const lIdx = idxOf(w, pick.gx, pick.gz);
        const ex = pick.gx - chosenDir.dx;
        const ez = pick.gz - chosenDir.dz;
        const eIdx = idxOf(w, ex, ez);
        low.cells[lIdx] = TILE.EMPTY;
        high.cells[lIdx] = TILE.EMPTY;
        low.cells[eIdx] = TILE.EMPTY;
        high.cells[eIdx] = TILE.EMPTY;
        usedByFloor[f].add(lIdx);
        usedByFloor[f + 1].add(lIdx);
        usedByFloor[f].add(eIdx);
        usedByFloor[f + 1].add(eIdx);
        linkPointsByFloor[f].push({ gx: pick.gx, gz: pick.gz });
        linkPointsByFloor[f + 1].push({ gx: pick.gx, gz: pick.gz });

        const wp = gridToWorldCenter(pick.gx, pick.gz, f);
        ladders.push({
          id: nextLadderId++,
          fromFloor: f,
          toFloor: f + 1,
          gx: pick.gx,
          gz: pick.gz,
          attachDir: { dx: chosenDir.dx, dz: chosenDir.dz },
          x: wp.x,
          z: wp.z,
          bottomY: f * fh,
          topY: (f + 1) * fh,
        });
        placed = true;
        break;
      }
      if (!placed) break;
    }

    // 2. Switch-Stairs (4-cell run c0,c1,c2,c3 + bottom & top pedestals)
    for (let si = 0; si < switchesPerTr; si++) {
      let placed = false;
      for (const minDist of [4, 2, 1]) {
        const minDSq = minDist * minDist;
        const candidates = [];
        for (let gz = safeOverlap.minZ; gz <= safeOverlap.maxZ; gz++) {
          for (let gx = safeOverlap.minX; gx <= safeOverlap.maxX; gx++) {
            for (const d of cardinalDirs) {
              const c0 = { gx, gz };
              const c1 = { gx: gx + d.dx, gz: gz + d.dz };
              const c2 = { gx: gx + d.dx * 2, gz: gz + d.dz * 2 };
              const c3 = { gx: gx + d.dx * 3, gz: gz + d.dz * 3 };
              if (!insideBounds(safeOverlap, c3.gx, c3.gz, 0)) continue;
              const run = [c0, c1, c2, c3];
              let blocked = false;
              for (const cell of run) {
                const idx = idxOf(w, cell.gx, cell.gz);
                if (usedByFloor[f].has(idx) || usedByFloor[f + 1].has(idx)) {
                  blocked = true;
                  break;
                }
                if (!isFarEnoughFromList(cell.gx, cell.gz, linkPointsByFloor[f], minDSq)) {
                  blocked = true;
                  break;
                }
              }
              if (blocked) continue;

              // Find adjacent pedestal cells (perpendicular or end)
              const perpDirs = [
                { dx: -d.dz, dz: d.dx },
                { dx: d.dz, dz: -d.dx },
              ];
              const botOptions = [
                ...perpDirs.map((p) => ({ gx: c0.gx + p.dx, gz: c0.gz + p.dz })),
                { gx: c0.gx - d.dx, gz: c0.gz - d.dz },
              ];
              const topOptions = [
                ...perpDirs.map((p) => ({ gx: c3.gx + p.dx, gz: c3.gz + p.dz })),
                { gx: c3.gx + d.dx, gz: c3.gz + d.dz },
              ];
              const pBot = botOptions.find(
                (p) => insideBounds(low.activeBounds, p.gx, p.gz, 1) && !usedByFloor[f].has(idxOf(w, p.gx, p.gz)),
              );
              const pTop = topOptions.find(
                (p) => insideBounds(high.activeBounds, p.gx, p.gz, 1) && !usedByFloor[f + 1].has(idxOf(w, p.gx, p.gz)),
              );
              if (!pBot || !pTop) continue;
              const emptyScore =
                (low.cells[idxOf(w, c0.gx, c0.gz)] === TILE.EMPTY ? 1 : 0) +
                (low.cells[idxOf(w, c1.gx, c1.gz)] === TILE.EMPTY ? 1 : 0) +
                (high.cells[idxOf(w, c3.gx, c3.gz)] === TILE.EMPTY ? 1 : 0);
              candidates.push({ run, dir: d, pBot, pTop, emptyScore });
            }
          }
        }
        if (candidates.length === 0) continue;
        const bestScore = Math.max(...candidates.map((c) => c.emptyScore));
        const pool = candidates.filter((c) => c.emptyScore === bestScore);
        const pick = pool[Math.floor(rng() * pool.length)];
        const [c0, c1, c2, c3] = pick.run;

        for (const cell of [c0, c1, c2, c3, pick.pBot]) {
          const idx = idxOf(w, cell.gx, cell.gz);
          low.cells[idx] = TILE.EMPTY;
          usedByFloor[f].add(idx);
        }
        for (const cell of [c1, c2, c3, pick.pTop]) {
          const idx = idxOf(w, cell.gx, cell.gz);
          high.cells[idx] = TILE.EMPTY;
          usedByFloor[f + 1].add(idx);
        }
        usedByFloor[f + 1].add(idxOf(w, c0.gx, c0.gz));
        linkPointsByFloor[f].push({ gx: c1.gx, gz: c1.gz });
        linkPointsByFloor[f + 1].push({ gx: c2.gx, gz: c2.gz });

        const botWp = gridToWorldCenter(pick.pBot.gx, pick.pBot.gz, f);
        const topWp = gridToWorldCenter(pick.pTop.gx, pick.pTop.gz, f + 1);
        switchStairs.push({
          id: nextSwitchId++,
          fromFloor: f,
          toFloor: f + 1,
          dir: { dx: pick.dir.dx, dz: pick.dir.dz },
          cells: [c0, c1, c2],
          landingCell: c3,
          pedestal: { gx: pick.pBot.gx, gz: pick.pBot.gz, floorIndex: f, x: botWp.x, y: f * fh, z: botWp.z },
          topPedestal: { gx: pick.pTop.gx, gz: pick.pTop.gz, floorIndex: f + 1, x: topWp.x, y: (f + 1) * fh, z: topWp.z },
          active: false,
          animProgress: 0,
          bottomY: f * fh,
          topY: (f + 1) * fh,
        });
        placed = true;
        break;
      }
      if (!placed) break;
    }

    // 3. Fall Holes (one-way drop from f+1 -> f)
    for (let hi = 0; hi < holesPerTr; hi++) {
      let placed = false;
      for (const minDist of [4, 2, 1]) {
        const minDSq = minDist * minDist;
        const candidates = [];
        for (let gz = safeOverlap.minZ; gz <= safeOverlap.maxZ; gz++) {
          for (let gx = safeOverlap.minX; gx <= safeOverlap.maxX; gx++) {
            const idx = idxOf(w, gx, gz);
            if (usedByFloor[f].has(idx) || usedByFloor[f + 1].has(idx)) continue;
            if (!isFarEnoughFromList(gx, gz, linkPointsByFloor[f], minDSq)) continue;
            if (!isFarEnoughFromList(gx, gz, linkPointsByFloor[f + 1], minDSq)) continue;
            const emptyBoth = low.cells[idx] === TILE.EMPTY && high.cells[idx] === TILE.EMPTY;
            candidates.push({ gx, gz, score: emptyBoth ? 2 : (low.cells[idx] === TILE.EMPTY || high.cells[idx] === TILE.EMPTY ? 1 : 0) });
          }
        }
        if (candidates.length === 0) continue;
        const bestScore = Math.max(...candidates.map((c) => c.score));
        const pool = candidates.filter((c) => c.score === bestScore);
        const pick = pool[Math.floor(rng() * pool.length)];
        const hIdx = idxOf(w, pick.gx, pick.gz);
        low.cells[hIdx] = TILE.EMPTY;
        high.cells[hIdx] = TILE.EMPTY;
        usedByFloor[f].add(hIdx);
        usedByFloor[f + 1].add(hIdx);
        linkPointsByFloor[f].push({ gx: pick.gx, gz: pick.gz });
        linkPointsByFloor[f + 1].push({ gx: pick.gx, gz: pick.gz });

        const wp = gridToWorldCenter(pick.gx, pick.gz, f);
        holes.push({
          id: nextHoleId++,
          fromFloor: f + 1,
          toFloor: f,
          gx: pick.gx,
          gz: pick.gz,
          x: wp.x,
          z: wp.z,
          topY: (f + 1) * fh,
          bottomY: f * fh,
        });
        placed = true;
        break;
      }
      if (!placed) break;
    }
  }

  // Ensure 100% BFS connectivity on every floor & rebuild HP arrays afterwards
  const floors = [];
  for (let f = 0; f < floorCount; f++) {
    const lay = layouts[f];
    const anchor = f === 0
      ? { gx: spawnGrid.gx, gz: spawnGrid.gz }
      : (ladders.find((l) => l.toFloor === f) || { gx: Math.floor((lay.activeBounds.minX + lay.activeBounds.maxX) / 2), gz: Math.floor((lay.activeBounds.minZ + lay.activeBounds.maxZ) / 2) });
    const totalWalkableCount = ensureFullConnectivity(lay.cells, w, h, anchor.gx, anchor.gz, lay.activeBounds);

    // Ensure at least 4 HALF cover cells remain on floor 0 without overwriting reserved link cells
    if (f === 0) {
      let halfCount = 0;
      for (let i = 0; i < lay.cells.length; i++) {
        if (lay.cells[i] === TILE.HALF) halfCount++;
      }
      if (halfCount < 4) {
        for (const hall of lay.halls) {
          for (let gz = hall.z0 + 1; gz <= hall.z1 - 1 && halfCount < 4; gz++) {
            for (let gx = hall.x0 + 1; gx <= hall.x1 - 1 && halfCount < 4; gx++) {
              const i = idxOf(w, gx, gz);
              if (lay.cells[i] !== TILE.EMPTY || usedByFloor[0].has(i)) continue;
              if (gx === hall.cx && gz === hall.cz) continue;
              lay.cells[i] = TILE.HALF;
              halfCount++;
            }
          }
        }
      }
    }

    const { hp, maxHp } = populateHpArrays(lay.cells);
    floors.push({
      index: f,
      label: FLOOR_COLORS[f]?.label ?? `E${f + 1}`,
      w,
      h,
      ox: lay.activeBounds.minX,
      oy: lay.activeBounds.minZ,
      activeW: lay.activeW,
      activeH: lay.activeH,
      activeBounds: { ...lay.activeBounds },
      cells: lay.cells,
      hp,
      maxHp,
      zones: new Uint8Array(w * h),
      explored: new Uint8Array(w * h),
      totalWalkableCount,
      exploredCount: 0,
    });
  }

  // Keep floor 0 corridor lists for compatibility
  const wideCorridorCells = [];
  for (const i of layouts[0].wideSet) {
    if (floors[0].cells[i] === TILE.EMPTY) wideCorridorCells.push(i);
  }
  const narrowCorridorCells = [];
  for (const i of layouts[0].narrowSet) {
    if (floors[0].cells[i] === TILE.EMPTY && !layouts[0].wideSet.has(i)) narrowCorridorCells.push(i);
  }

  // Distribute 8 reactor cores across floors
  const coreCount = getBalanceValue('MAZE_GEN_CONFIG.candidateCoreCount', MAZE_GEN_CONFIG.candidateCoreCount);
  const distribution = floorCount === 1
    ? [coreCount]
    : floorCount === 2
      ? [Math.ceil(coreCount / 2), Math.floor(coreCount / 2)]
      : [3, 3, Math.max(0, coreCount - 6)];

  const candidateCoreSpawns = [];
  const edgeBudget = { left: (getBalanceValue('CORE_PLACEMENT', CORE_PLACEMENT) || CORE_PLACEMENT).maxEdgeCores ?? 2 };
  for (let f = 0; f < floorCount; f++) {
    const fl = floors[f];
    const want = distribution[f] ?? 0;
    if (want <= 0) continue;
    const anchor = f === 0
      ? { gx: spawnGrid.gx, gz: spawnGrid.gz }
      : (ladders.find((l) => l.toFloor === f) || { gx: Math.floor((fl.activeBounds.minX + fl.activeBounds.maxX) / 2), gz: Math.floor((fl.activeBounds.minZ + fl.activeBounds.maxZ) / 2) });
    const picks = selectCandidateCoreSpawns(fl.cells, w, h, anchor.gx, anchor.gz, want, f, usedByFloor[f], fl.activeBounds, edgeBudget);
    for (const p of picks) {
      usedByFloor[f].add(idxOf(w, p.gx, p.gz));
      candidateCoreSpawns.push(p);
    }
  }
  // Fallback if an upper floor couldn't fit all allocated cores
  if (candidateCoreSpawns.length < coreCount) {
    const extra = selectCandidateCoreSpawns(
      floors[0].cells,
      w,
      h,
      spawnGrid.gx,
      spawnGrid.gz,
      coreCount - candidateCoreSpawns.length,
      0,
      usedByFloor[0],
      floors[0].activeBounds,
      edgeBudget,
    );
    for (const p of extra) {
      candidateCoreSpawns.push(p);
    }
  }

  const exitFloorIdx = floorCount - 1;
  const exitAnchor = exitFloorIdx === 0
    ? { gx: spawnGrid.gx, gz: spawnGrid.gz }
    : (ladders.find((l) => l.toFloor === exitFloorIdx) || { gx: Math.floor(w / 2), gz: Math.floor(h / 2) });
  const exit = selectExitSpawn(
    floors[exitFloorIdx].cells,
    w,
    h,
    exitAnchor.gx,
    exitAnchor.gz,
    candidateCoreSpawns,
    exitFloorIdx,
    usedByFloor[exitFloorIdx],
    floors[exitFloorIdx].activeBounds,
  );

  const spawnWorld = gridToWorldCenter(spawnGrid.gx, spawnGrid.gz, 0);
  const allRooms = layouts.flatMap((l) => l.halls);
  const allVaults = layouts.flatMap((l) => l.vaultAlcoves);

  currentLevel = {
    seed: resolvedSeed,
    seedHash,
    worldId: resolvedWorldId,
    level: resolvedLevel,
    difficulty,
    floorCount,
    floors,
    ladders,
    holes,
    switchStairs,
    spawn: {
      gx: spawnGrid.gx,
      gz: spawnGrid.gz,
      floorIndex: 0,
      x: spawnWorld.x,
      y: spawnWorld.y,
      z: spawnWorld.z,
      yaw: spawnGrid.yaw,
    },
    exit,
    rooms: allRooms,
    vaultAlcoves: allVaults,
    wideCorridorCells,
    narrowCorridorCells,
    candidateCoreSpawns,
  };

  return currentLevel;
}

export function getCurrentLevel() {
  return currentLevel;
}

export function getCell(floorIdx, gx, gz, levelData = currentLevel) {
  if (!levelData) return TILE.CONCRETE;
  const floor = levelData.floors[floorIdx];
  if (!floor || !inBounds(floor.w, floor.h, gx, gz)) return TILE.CONCRETE;
  return floor.cells[idxOf(floor.w, gx, gz)];
}

export function setCell(floorIdx, gx, gz, type, levelData = currentLevel) {
  if (!levelData) return null;
  const floor = levelData.floors[floorIdx];
  if (!floor || !inBounds(floor.w, floor.h, gx, gz)) return null;
  const i = idxOf(floor.w, gx, gz);
  const prev = floor.cells[i];
  floor.cells[i] = type;
  const m = getWallMaxHp(type);
  floor.hp[i] = m;
  floor.maxHp[i] = m;
  if (prev === TILE.EMPTY && type !== TILE.EMPTY) {
    floor.totalWalkableCount = Math.max(0, floor.totalWalkableCount - 1);
  } else if (prev !== TILE.EMPTY && type === TILE.EMPTY) {
    floor.totalWalkableCount += 1;
  }
  const chunkSize = WORLD_METRICS.chunkSize;
  return {
    floorIdx,
    cx: Math.floor(gx / chunkSize),
    cz: Math.floor(gz / chunkSize),
  };
}

export function isWalkable(floorIdx, gx, gz, levelData = currentLevel) {
  return getCell(floorIdx, gx, gz, levelData) === TILE.EMPTY;
}

export function getCellHp(floorIdx, gx, gz, levelData = currentLevel) {
  if (!levelData) return { tileType: TILE.CONCRETE, hp: UNBREAKABLE_HP_SENTINEL, maxHp: UNBREAKABLE_HP_SENTINEL, ratio: 1 };
  const floor = levelData.floors[floorIdx];
  if (!floor || !inBounds(floor.w, floor.h, gx, gz)) {
    return { tileType: TILE.CONCRETE, hp: UNBREAKABLE_HP_SENTINEL, maxHp: UNBREAKABLE_HP_SENTINEL, ratio: 1 };
  }
  const i = idxOf(floor.w, gx, gz);
  const tileType = floor.cells[i];
  const hp = floor.hp[i];
  const maxHp = floor.maxHp[i];
  const ratio = maxHp >= UNBREAKABLE_HP_SENTINEL || maxHp === 0 ? 1 : Math.max(0, Math.min(1, hp / maxHp));
  return { tileType, hp, maxHp, ratio };
}

/**
 * Apply damage to a grid cell. Respects indestructible steel-concrete/perimeter
 * and crate-only-by-Laserkeule rules.
 */
export function damageCell(floorIdx, gx, gz, amount, opts = {}, levelData = currentLevel) {
  if (!levelData) return { hit: false, damaged: false, destroyed: false };
  const floor = levelData.floors[floorIdx];
  if (!floor || !inBounds(floor.w, floor.h, gx, gz)) {
    return { hit: false, damaged: false, destroyed: false };
  }
  const i = idxOf(floor.w, gx, gz);
  const tileType = floor.cells[i];
  if (tileType === TILE.EMPTY) {
    return { hit: false, damaged: false, destroyed: false };
  }

  const hp = floor.hp[i];
  const maxHp = floor.maxHp[i];
  const isPerimeter = gx === 0 || gz === 0 || gx === floor.w - 1 || gz === floor.h - 1;
  if (isPerimeter || tileType === TILE.CONCRETE || maxHp >= UNBREAKABLE_HP_SENTINEL) {
    return {
      hit: true,
      damaged: false,
      destroyed: false,
      immuneReason: 'indestructible',
      tileType,
      hp,
      maxHp,
      ratio: 1,
      gx,
      gz,
      floorIdx,
    };
  }

  if (tileType === TILE.CRATE && !opts.breaksCrates) {
    return {
      hit: true,
      damaged: false,
      destroyed: false,
      immuneReason: 'club_only',
      tileType,
      hp,
      maxHp,
      ratio: maxHp > 0 ? hp / maxHp : 1,
      gx,
      gz,
      floorIdx,
    };
  }

  if (!amount || amount <= 0) {
    return {
      hit: true,
      damaged: false,
      destroyed: false,
      immuneReason: 'zero_damage',
      tileType,
      hp,
      maxHp,
      ratio: maxHp > 0 ? hp / maxHp : 1,
      gx,
      gz,
      floorIdx,
    };
  }

  const nextHp = Math.max(0, hp - amount);
  floor.hp[i] = nextHp;
  if (nextHp > 0) {
    return {
      hit: true,
      damaged: true,
      destroyed: false,
      tileType,
      hp: nextHp,
      maxHp,
      ratio: maxHp > 0 ? nextHp / maxHp : 0,
      gx,
      gz,
      floorIdx,
    };
  }

  const prevTileType = tileType;
  const dirtyChunk = setCell(floorIdx, gx, gz, TILE.EMPTY, levelData);
  return {
    hit: true,
    damaged: true,
    destroyed: true,
    prevTileType,
    tileType: TILE.EMPTY,
    hp: 0,
    maxHp,
    ratio: 0,
    gx,
    gz,
    floorIdx,
    dirtyChunk,
  };
}

/**
 * Single source of truth for active 6-tread switch-stair surface height.
 * Returns null if stair is inactive or (x, z) is outside stair footprint.
 */
export function getActiveStairSurfaceY(sw, x, z, radius = 0.42) {
  if (!sw || !sw.active || !Array.isArray(sw.cells) || sw.cells.length < 3 || !sw.dir) return null;
  const cs = WORLD_METRICS.cellSize;
  const originX = (sw.cells[0].gx + 0.5 - sw.dir.dx * 0.5) * cs;
  const originZ = (sw.cells[0].gz + 0.5 - sw.dir.dz * 0.5) * cs;
  const u = (x - originX) * sw.dir.dx + (z - originZ) * sw.dir.dz;
  const v = Math.abs((x - originX) * (-sw.dir.dz) + (z - originZ) * sw.dir.dx);
  if (u < -0.15 || u > 3 * cs + 0.15 || v > cs * 0.5 + radius * 0.25) return null;
  const stepIdx = Math.max(0, Math.min(5, Math.floor(Math.max(0, u) / (cs * 0.5))));
  return (sw.bottomY ?? sw.fromFloor * WORLD_METRICS.floorHeight) + ((stepIdx + 1) / 6) * WORLD_METRICS.floorHeight;
}

export function activateSwitchStair(id, levelData = currentLevel) {
  const list = levelData?.switchStairs;
  if (!Array.isArray(list)) return { activated: false, stair: null };
  const sw = list.find((s) => s.id === id);
  if (!sw) return { activated: false, stair: null };
  if (sw.active) return { activated: false, stair: sw };
  sw.active = true;
  if (typeof sw.animProgress !== 'number') sw.animProgress = 0;
  return { activated: true, stair: sw };
}

export function findNearbySwitchStair(x, z, floorIndex, maxRadius = 2.4, levelData = currentLevel) {
  const list = levelData?.switchStairs;
  if (!Array.isArray(list) || list.length === 0) return null;
  let best = null;
  let bestDist = maxRadius;
  for (const sw of list) {
    for (const ped of [sw.pedestal, sw.topPedestal]) {
      if (!ped || ped.floorIndex !== floorIndex) continue;
      const d = Math.hypot(ped.x - x, ped.z - z);
      if (d <= bestDist) {
        bestDist = d;
        best = { stair: sw, pedestal: ped, dist: d };
      }
    }
  }
  return best;
}

export function isHoleCell(floorIdx, gx, gz, levelData = currentLevel) {
  const list = levelData?.holes;
  if (!Array.isArray(list)) return false;
  return list.some((h) => h.fromFloor === floorIdx && h.gx === gx && h.gz === gz);
}

export function hasFloorOpening(floorIdx, gx, gz, levelData = currentLevel, includeInactiveStairs = false) {
  if (!levelData) return false;
  if (Array.isArray(levelData.ladders)) {
    for (const l of levelData.ladders) {
      if (l.toFloor === floorIdx && l.gx === gx && l.gz === gz) return true;
    }
  }
  if (Array.isArray(levelData.holes)) {
    for (const h of levelData.holes) {
      if (h.fromFloor === floorIdx && h.gx === gx && h.gz === gz) return true;
    }
  }
  if (Array.isArray(levelData.switchStairs)) {
    for (const sw of levelData.switchStairs) {
      if (sw.toFloor !== floorIdx) continue;
      if (!includeInactiveStairs && !sw.active) continue;
      const c1 = sw.cells?.[1];
      const c2 = sw.cells?.[2];
      if ((c1 && c1.gx === gx && c1.gz === gz) || (c2 && c2.gx === gx && c2.gz === gz)) {
        return true;
      }
    }
  }
  return false;
}

export function hasCeilingOpening(floorIdx, gx, gz, levelData = currentLevel, includeInactiveStairs = false) {
  if (!levelData) return false;
  if (Array.isArray(levelData.ladders)) {
    for (const l of levelData.ladders) {
      if (l.fromFloor === floorIdx && l.gx === gx && l.gz === gz) return true;
    }
  }
  if (Array.isArray(levelData.holes)) {
    for (const h of levelData.holes) {
      if (h.toFloor === floorIdx && h.gx === gx && h.gz === gz) return true;
    }
  }
  if (Array.isArray(levelData.switchStairs)) {
    for (const sw of levelData.switchStairs) {
      if (sw.fromFloor !== floorIdx) continue;
      if (!includeInactiveStairs && !sw.active) continue;
      const c1 = sw.cells?.[1];
      const c2 = sw.cells?.[2];
      if ((c1 && c1.gx === gx && c1.gz === gz) || (c2 && c2.gx === gx && c2.gz === gz)) {
        return true;
      }
    }
  }
  return false;
}

function serializeLevel(levelData) {
  if (!levelData) return null;
  return {
    seed: levelData.seed,
    seedHash: levelData.seedHash,
    worldId: levelData.worldId,
    level: levelData.level,
    difficulty: levelData.difficulty,
    floorCount: levelData.floorCount,
    spawn: { ...levelData.spawn },
    exit: levelData.exit ? { ...levelData.exit } : null,
    ladders: Array.isArray(levelData.ladders)
      ? levelData.ladders.map((l) => ({ ...l, attachDir: { ...l.attachDir } }))
      : [],
    holes: Array.isArray(levelData.holes) ? levelData.holes.map((h) => ({ ...h })) : [],
    switchStairs: Array.isArray(levelData.switchStairs)
      ? levelData.switchStairs.map((sw) => ({
          ...sw,
          dir: { ...sw.dir },
          cells: sw.cells.map((c) => ({ ...c })),
          landingCell: { ...sw.landingCell },
          pedestal: { ...sw.pedestal },
          topPedestal: { ...sw.topPedestal },
        }))
      : [],
    rooms: levelData.rooms.map((r) => ({ ...r })),
    vaultAlcoves: levelData.vaultAlcoves.map((v) => ({ ...v })),
    wideCorridorCells: [...levelData.wideCorridorCells],
    narrowCorridorCells: [...levelData.narrowCorridorCells],
    candidateCoreSpawns: levelData.candidateCoreSpawns.map((c) => ({ ...c })),
    floors: levelData.floors.map((f) => ({
      index: f.index,
      label: f.label,
      w: f.w,
      h: f.h,
      ox: f.ox,
      oy: f.oy,
      activeW: f.activeW ?? f.w,
      activeH: f.activeH ?? f.h,
      activeBounds: f.activeBounds ? { ...f.activeBounds } : { minX: 0, minZ: 0, maxX: f.w - 1, maxZ: f.h - 1 },
      cells: Array.from(f.cells),
      hp: Array.from(f.hp),
      maxHp: Array.from(f.maxHp),
      zones: Array.from(f.zones),
      explored: Array.from(f.explored),
      totalWalkableCount: f.totalWalkableCount,
      exploredCount: f.exploredCount,
    })),
  };
}

function importLevelData(state) {
  return {
    seed: state.seed,
    seedHash: state.seedHash ?? hashSeed(state.seed),
    worldId: state.worldId ?? 1,
    level: state.level ?? 1,
    difficulty: state.difficulty ?? 'medium',
    floorCount: state.floors.length,
    spawn: { ...state.spawn },
    exit: state.exit ? { ...state.exit } : null,
    ladders: Array.isArray(state.ladders)
      ? state.ladders.map((l) => ({ ...l, attachDir: { ...(l.attachDir || { dx: 1, dz: 0 }) } }))
      : [],
    holes: Array.isArray(state.holes) ? state.holes.map((h) => ({ ...h })) : [],
    switchStairs: Array.isArray(state.switchStairs)
      ? state.switchStairs.map((sw) => ({
          ...sw,
          dir: { ...(sw.dir || { dx: 1, dz: 0 }) },
          cells: Array.isArray(sw.cells) ? sw.cells.map((c) => ({ ...c })) : [],
          landingCell: sw.landingCell ? { ...sw.landingCell } : null,
          pedestal: sw.pedestal ? { ...sw.pedestal } : null,
          topPedestal: sw.topPedestal ? { ...sw.topPedestal } : null,
        }))
      : [],
    rooms: Array.isArray(state.rooms) ? state.rooms.map((r) => ({ ...r })) : [],
    vaultAlcoves: Array.isArray(state.vaultAlcoves) ? state.vaultAlcoves.map((v) => ({ ...v })) : [],
    wideCorridorCells: Array.isArray(state.wideCorridorCells) ? [...state.wideCorridorCells] : [],
    narrowCorridorCells: Array.isArray(state.narrowCorridorCells) ? [...state.narrowCorridorCells] : [],
    candidateCoreSpawns: Array.isArray(state.candidateCoreSpawns)
      ? state.candidateCoreSpawns.map((c) => ({ ...c }))
      : [],
    floors: state.floors.map((f, idx) => ({
      index: f.index ?? idx,
      label: f.label ?? (FLOOR_COLORS[idx] ? FLOOR_COLORS[idx].label : `E${idx + 1}`),
      w: f.w,
      h: f.h,
      ox: f.ox ?? 0,
      oy: f.oy ?? 0,
      activeW: f.activeW ?? f.w,
      activeH: f.activeH ?? f.h,
      activeBounds: f.activeBounds ? { ...f.activeBounds } : { minX: 0, minZ: 0, maxX: f.w - 1, maxZ: f.h - 1 },
      cells: Uint8Array.from(f.cells),
      hp: f.hp ? Uint16Array.from(f.hp) : populateHpArrays(Uint8Array.from(f.cells)).hp,
      maxHp: f.maxHp ? Uint16Array.from(f.maxHp) : populateHpArrays(Uint8Array.from(f.cells)).maxHp,
      zones: f.zones ? Uint8Array.from(f.zones) : new Uint8Array(f.w * f.h),
      explored: f.explored ? Uint8Array.from(f.explored) : new Uint8Array(f.w * f.h),
      totalWalkableCount: f.totalWalkableCount ?? 0,
      exploredCount: f.exploredCount ?? 0,
    })),
  };
}

// Module lifecycle contract
export function init(opts = {}) {
  return generateLevel(opts);
}

export function update(dt, _ctx) {
  const list = currentLevel?.switchStairs;
  if (!Array.isArray(list) || !dt || dt <= 0) return;
  for (const sw of list) {
    if (sw.active && (sw.animProgress ?? 0) < 1) {
      sw.animProgress = Math.min(1, (sw.animProgress ?? 0) + dt * 3.0);
    }
  }
}

export function exportState() {
  return serializeLevel(currentLevel);
}

export function importState(state) {
  if (!state || !Array.isArray(state.floors)) return null;
  currentLevel = importLevelData(state);
  return currentLevel;
}
