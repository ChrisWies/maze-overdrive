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
  FLOOR_COLORS,
  UNBREAKABLE_HP_SENTINEL,
  getBalanceValue,
  getLevelSize,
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

function carveRect(cells, w, h, x0, z0, x1, z1, tile = TILE.EMPTY, trackSet = null) {
  const minX = Math.max(1, Math.min(w - 2, x0));
  const maxX = Math.max(1, Math.min(w - 2, x1));
  const minZ = Math.max(1, Math.min(h - 2, z0));
  const maxZ = Math.max(1, Math.min(h - 2, z1));
  for (let gz = minZ; gz <= maxZ; gz++) {
    for (let gx = minX; gx <= maxX; gx++) {
      const i = idxOf(w, gx, gz);
      cells[i] = tile;
      if (trackSet) trackSet.add(i);
    }
  }
}

function carveWideCorridor(cells, w, h, ax, az, bx, bz, laneWidth, rng, wideSet) {
  const halfLow = Math.floor((laneWidth - 1) / 2);
  const halfHigh = laneWidth - 1 - halfLow;
  const horizFirst = rng() < 0.5;

  const carveH = (z, xStart, xEnd) => {
    const minX = Math.min(xStart, xEnd);
    const maxX = Math.max(xStart, xEnd);
    carveRect(cells, w, h, minX - halfLow, z - halfLow, maxX + halfHigh, z + halfHigh, TILE.EMPTY, wideSet);
  };
  const carveV = (x, zStart, zEnd) => {
    const minZ = Math.min(zStart, zEnd);
    const maxZ = Math.max(zStart, zEnd);
    carveRect(cells, w, h, x - halfLow, minZ - halfLow, x + halfHigh, maxZ + halfHigh, TILE.EMPTY, wideSet);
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

function carveNarrowMazes(cells, w, h, rng, narrowSet) {
  const dirs = [
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ];

  // Candidate odd cells that are completely surrounded by walls (solid interior pockets)
  const isSolidPocket = (gx, gz) => {
    if (gx <= 1 || gz <= 1 || gx >= w - 2 || gz >= h - 2) return false;
    if (cells[idxOf(w, gx, gz)] === TILE.EMPTY) return false;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (cells[idxOf(w, gx + dx, gz + dz)] === TILE.EMPTY) return false;
      }
    }
    return true;
  };

  for (let sz = 1; sz < h - 1; sz += 2) {
    for (let sx = 1; sx < w - 1; sx += 2) {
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
          if (nx <= 0 || nz <= 0 || nx >= w - 1 || nz >= h - 1) continue;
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

  for (let gz = 2; gz < h - 2; gz++) {
    for (let gx = 2; gx < w - 2; gx++) {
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
          beyondX > 0 &&
          beyondZ > 0 &&
          beyondX < w - 1 &&
          beyondZ < h - 1 &&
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

function carveVaultAlcoves(cells, w, h, halls, rng, protectedWallSet, vaultTargetOverride) {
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
      if (c.ox < 2 || c.oz < 2 || c.ox + 2 > w - 3 || c.oz + 2 > h - 3) continue;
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
      carveRect(cells, w, h, c.ox, c.oz, c.ox + 2, c.oz + 2, TILE.EMPTY);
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

function paintWallClusters(cells, w, h, rng, protectedWallSet, clusterScale = 1.0) {
  const range = getBalanceValue('MAZE_GEN_CONFIG.clusterCountRange', MAZE_GEN_CONFIG.clusterCountRange);
  const rawCount = randInt(rng, range[0], range[1]);
  const count = Math.max(8, Math.round(rawCount * clusterScale));
  const seeds = [];
  for (let i = 0; i < count; i++) {
    seeds.push({
      x: rng() * w,
      z: rng() * h,
      tile: pickWeightedWall(rng),
    });
  }

  // Ensure every core P1 wall material appears at least once
  const guaranteed = [TILE.CONCRETE, TILE.BRICK, TILE.SOFT, TILE.BASALT];
  for (let i = 0; i < guaranteed.length && i < seeds.length; i++) {
    seeds[i].tile = guaranteed[i];
  }

  for (let gz = 1; gz < h - 1; gz++) {
    for (let gx = 1; gx < w - 1; gx++) {
      const i = idxOf(w, gx, gz);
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

  // Enforce indestructible steel-concrete perimeter
  for (let gx = 0; gx < w; gx++) {
    cells[idxOf(w, gx, 0)] = TILE.CONCRETE;
    cells[idxOf(w, gx, h - 1)] = TILE.CONCRETE;
  }
  for (let gz = 0; gz < h; gz++) {
    cells[idxOf(w, 0, gz)] = TILE.CONCRETE;
    cells[idxOf(w, w - 1, gz)] = TILE.CONCRETE;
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
function ensureFullConnectivity(cells, w, h, spawnGx, spawnGz) {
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
      if (gx > 0 && !visited[cur - 1] && cells[cur - 1] === TILE.EMPTY) {
        visited[cur - 1] = 1;
        queue[tail++] = cur - 1;
      }
      if (gx < w - 1 && !visited[cur + 1] && cells[cur + 1] === TILE.EMPTY) {
        visited[cur + 1] = 1;
        queue[tail++] = cur + 1;
      }
      if (gz > 0 && !visited[cur - w] && cells[cur - w] === TILE.EMPTY) {
        visited[cur - w] = 1;
        queue[tail++] = cur - w;
      }
      if (gz < h - 1 && !visited[cur + w] && cells[cur + w] === TILE.EMPTY) {
        visited[cur + w] = 1;
        queue[tail++] = cur + w;
      }
    }
    return tail;
  };

  for (let pass = 0; pass < 64; pass++) {
    bfs();
    // Locate first unreachable EMPTY cell
    let targetX = -1;
    let targetZ = -1;
    for (let gz = 1; gz < h - 1 && targetX < 0; gz++) {
      for (let gx = 1; gx < w - 1; gx++) {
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
    for (let gz = 1; gz < h - 1; gz++) {
      for (let gx = 1; gx < w - 1; gx++) {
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

function selectCandidateCoreSpawns(cells, w, h, spawnGx, spawnGz, count) {
  const minDistSqThresholds = w <= 25 ? [16, 9, 1] : [36, 16, 4];
  let open = [];
  for (const minDistSq of minDistSqThresholds) {
    open = [];
    for (let gz = 2; gz < h - 2; gz++) {
      for (let gx = 2; gx < w - 2; gx++) {
        if (cells[idxOf(w, gx, gz)] !== TILE.EMPTY) continue;
        if (distSq(gx, gz, spawnGx, spawnGz) < minDistSq) continue;
        open.push({ gx, gz });
      }
    }
    if (open.length >= count) break;
  }
  if (open.length === 0) return [];

  const chosen = [];
  // Greedy farthest-point sampling starting from farthest cell from spawn
  let first = open[0];
  let maxD = -1;
  for (const p of open) {
    const d = distSq(p.gx, p.gz, spawnGx, spawnGz);
    if (d > maxD) {
      maxD = d;
      first = p;
    }
  }
  chosen.push(first);

  while (chosen.length < count) {
    let best = null;
    let bestMinDist = -1;
    for (const p of open) {
      if (chosen.some((c) => c.gx === p.gx && c.gz === p.gz)) continue;
      let minD = distSq(p.gx, p.gz, spawnGx, spawnGz);
      for (const c of chosen) {
        const d = distSq(p.gx, p.gz, c.gx, c.gz);
        if (d < minD) minD = d;
      }
      if (minD > bestMinDist) {
        bestMinDist = minD;
        best = p;
      }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen;
}

function selectExitSpawn(cells, w, h, spawnGx, spawnGz, coreSpawns = []) {
  const occupied = new Set([idxOf(w, spawnGx, spawnGz)]);
  for (const c of coreSpawns) {
    occupied.add(idxOf(w, c.gx, c.gz));
  }

  let bestOpen = null;
  let bestOpenScore = -1;
  let bestFallback = null;
  let bestFallbackScore = -1;

  for (let gz = 1; gz < h - 1; gz++) {
    for (let gx = 1; gx < w - 1; gx++) {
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
  const world = gridToWorldCenter(pick.gx, pick.gz, 0);
  return {
    gx: pick.gx,
    gz: pick.gz,
    floorIndex: 0,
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

/**
 * Generate a deterministic level dataset.
 * Starts at 20x20 for W01-L001 and grows in +5 steps per level up to each world's maxSize.
 */
export function generateLevel({
  worldId,
  level,
  difficulty = 'medium',
  seed,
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

  const size = getLevelSize(resolvedWorldId, resolvedLevel);
  const w = size;
  const h = size;
  const linearScale = size / 50;
  const cells = new Uint8Array(w * h);
  cells.fill(TILE.BRICK);

  // Outer perimeter concrete
  for (let gx = 0; gx < w; gx++) {
    cells[idxOf(w, gx, 0)] = TILE.CONCRETE;
    cells[idxOf(w, gx, h - 1)] = TILE.CONCRETE;
  }
  for (let gz = 0; gz < h; gz++) {
    cells[idxOf(w, 0, gz)] = TILE.CONCRETE;
    cells[idxOf(w, w - 1, gz)] = TILE.CONCRETE;
  }

  // Carve non-overlapping halls scaled cleanly to map size
  const hallRange = getBalanceValue('MAZE_GEN_CONFIG.hallCountRange', MAZE_GEN_CONFIG.hallCountRange);
  const hallMin = Math.min(getBalanceValue('MAZE_GEN_CONFIG.hallMinSize', MAZE_GEN_CONFIG.hallMinSize), Math.max(4, Math.floor(size * 0.2)));
  const rawHallMax = getBalanceValue('MAZE_GEN_CONFIG.hallMaxSize', MAZE_GEN_CONFIG.hallMaxSize);
  const hallMax = Math.max(hallMin, Math.min(rawHallMax, Math.floor(size * 0.28)));
  const minHalls = Math.max(3, Math.round(hallRange[0] * linearScale));
  const maxHalls = Math.max(minHalls + 1, Math.round(hallRange[1] * linearScale));
  const targetHalls = randInt(rng, minHalls, maxHalls);
  const halls = [];
  const wideSet = new Set();
  const narrowSet = new Set();
  const protectedWallSet = new Set();

  const maxAttempts = targetHalls * 55;
  for (let attempt = 0; attempt < maxAttempts && halls.length < targetHalls; attempt++) {
    const hw = randInt(rng, hallMin, hallMax);
    const hh = randInt(rng, hallMin, hallMax);
    if (w - hw - 3 < 2 || h - hh - 3 < 2) continue;
    const x0 = randInt(rng, 2, w - hw - 3);
    const z0 = randInt(rng, 2, h - hh - 3);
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

    carveRect(cells, w, h, x0, z0, x1, z1, TILE.EMPTY, wideSet);
    halls.push({
      id: halls.length,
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
    const cx = Math.floor(w / 2);
    const cz = Math.floor(h / 2);
    carveRect(cells, w, h, cx - 2, cz - 2, cx + 2, cz + 2, TILE.EMPTY, wideSet);
    halls.push({ id: 0, x0: cx - 2, z0: cz - 2, x1: cx + 2, z1: cz + 2, w: 5, h: 5, cx, cz });
  }

  // Connect halls with 2-3 wide main lanes (MST + loops)
  const laneRange = getBalanceValue('MAZE_GEN_CONFIG.mainLaneWidthRange', MAZE_GEN_CONFIG.mainLaneWidthRange);
  const edges = buildHallEdges(halls, rng);
  for (const [a, b] of edges) {
    const laneWidth = randInt(rng, laneRange[0], laneRange[1]);
    carveWideCorridor(cells, w, h, halls[a].cx, halls[a].cz, halls[b].cx, halls[b].cz, laneWidth, rng, wideSet);
  }

  // Fill remaining interior wall regions with 1-wide stealth corridors
  carveNarrowMazes(cells, w, h, rng, narrowSet);

  // Carve vault alcoves with basalt/concrete frames and open entry
  const configuredVaults = getBalanceValue('MAZE_GEN_CONFIG.vaultCount', MAZE_GEN_CONFIG.vaultCount);
  const vaultTarget = size < 25 ? 1 : configuredVaults;
  const vaultAlcoves = carveVaultAlcoves(cells, w, h, halls, rng, protectedWallSet, vaultTarget);

  // Decorate halls with pillars, half-walls, and crates
  decorateHalls(cells, w, h, halls, rng, protectedWallSet);

  // Guarantee at least 4 half-cover cells on compact 20x20 maps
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

  // Paint wall materials in coherent clusters & restore concrete perimeter/pillars
  paintWallClusters(cells, w, h, rng, protectedWallSet, linearScale);

  // Pick spawn and guarantee 100% connectivity for all EMPTY cells
  const spawnGrid = chooseSpawn(cells, w, h, halls);
  const totalWalkableCount = ensureFullConnectivity(cells, w, h, spawnGrid.gx, spawnGrid.gz);

  // Ensure every cell in wideSet / narrowSet is still valid EMPTY if counted
  const wideCorridorCells = [];
  for (const i of wideSet) {
    if (cells[i] === TILE.EMPTY) wideCorridorCells.push(i);
  }
  const narrowCorridorCells = [];
  for (const i of narrowSet) {
    if (cells[i] === TILE.EMPTY && !wideSet.has(i)) narrowCorridorCells.push(i);
  }

  const { hp, maxHp } = populateHpArrays(cells);
  const zones = new Uint8Array(w * h);
  const explored = new Uint8Array(w * h);

  const floorObj = {
    index: 0,
    label: FLOOR_COLORS[0].label,
    w,
    h,
    ox: 0,
    oy: 0,
    cells,
    hp,
    maxHp,
    zones,
    explored,
    totalWalkableCount,
    exploredCount: 0,
  };

  const spawnWorld = gridToWorldCenter(spawnGrid.gx, spawnGrid.gz, 0);
  const coreCount = getBalanceValue('MAZE_GEN_CONFIG.candidateCoreCount', MAZE_GEN_CONFIG.candidateCoreCount);
  const candidateCoreSpawns = selectCandidateCoreSpawns(cells, w, h, spawnGrid.gx, spawnGrid.gz, coreCount);
  const exit = selectExitSpawn(cells, w, h, spawnGrid.gx, spawnGrid.gz, candidateCoreSpawns);

  currentLevel = {
    seed: resolvedSeed,
    seedHash,
    worldId: resolvedWorldId,
    level: resolvedLevel,
    difficulty,
    floorCount: 1,
    floors: [floorObj],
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
    rooms: halls,
    vaultAlcoves,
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

export function update(_dt, _ctx) {
  // Static geometry in P1; P4/P5 may update dynamic zones/timers here
}

export function exportState() {
  return serializeLevel(currentLevel);
}

export function importState(state) {
  if (!state || !Array.isArray(state.floors)) return null;
  currentLevel = importLevelData(state);
  return currentLevel;
}
