/**
 * MazeOverdrive — Fog-of-War Minimap & Full-Floor Overview Map
 * Uses Bresenham line-of-sight rays so walls block vision while half-walls/crates do not.
 * Floor badge E1..E3 matches FLOOR_COLORS exactly.
 */

import {
  TILE,
  WORLD_METRICS,
  FLOOR_COLORS,
  MINIMAP_CONFIG,
  PLAYER_CONFIG,
  isFullWallTile,
  getBalanceValue,
} from '../config/balanceConfig.js';

let levelRef = null;
let minimapCanvas = null;
let minimapCtx = null;
let overviewCanvas = null;
let overviewCtx = null;
let overviewModal = null;
let floorTabEl = null;
let overviewOpen = false;
let activeFloor = 0;

function markExplored(floor, gx, gz) {
  const idx = gz * floor.w + gx;
  if (floor.explored[idx] === 1) return;
  floor.explored[idx] = 1;
  if (floor.cells[idx] === TILE.EMPTY) {
    floor.exploredCount = (floor.exploredCount || 0) + 1;
  }
}

function castRay(floor, x0, z0, x1, z1) {
  let x = x0;
  let z = z0;
  const dx = Math.abs(x1 - x0);
  const dz = Math.abs(z1 - z0);
  const sx = x0 < x1 ? 1 : -1;
  const sz = z0 < z1 ? 1 : -1;
  let err = dx - dz;

  while (true) {
    if (x < 0 || z < 0 || x >= floor.w || z >= floor.h) break;
    markExplored(floor, x, z);
    const tile = floor.cells[z * floor.w + x];
    // Stop AFTER marking full wall visible; half-walls & crates stay transparent to FoW
    if (!(x === x0 && z === z0) && isFullWallTile(tile)) break;
    if (x === x1 && z === z1) break;
    const e2 = err * 2;
    if (e2 > -dz) {
      err -= dz;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      z += sz;
    }
  }
}

export function revealFogOfWar(levelData, playerX, playerZ, floorIndex = 0) {
  const floor = levelData?.floors?.[floorIndex];
  if (!floor) return;

  const cs = WORLD_METRICS.cellSize;
  const pgx = Math.max(0, Math.min(floor.w - 1, Math.floor(playerX / cs)));
  const pgz = Math.max(0, Math.min(floor.h - 1, Math.floor(playerZ / cs)));
  const radius = getBalanceValue('MINIMAP_CONFIG.fowRadiusCells', MINIMAP_CONFIG.fowRadiusCells);
  const rSq = radius * radius;

  markExplored(floor, pgx, pgz);

  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dz * dz > rSq) continue;
      // Cast rays toward every cell in radius so corridors around corners stay accurately clipped
      const tx = pgx + dx;
      const tz = pgz + dz;
      if (tx < 0 || tz < 0 || tx >= floor.w || tz >= floor.h) continue;
      castRay(floor, pgx, pgz, tx, tz);
    }
  }
}

function getTileColor(tile, floorPalette) {
  if (tile === TILE.EMPTY) return floorPalette.minimapFloorHex || floorPalette.floorHex;
  return MINIMAP_CONFIG.wallColors[tile] || '#6b7280';
}

function drawPlayerMarker(ctx, px, py, yaw, size, fovDeg, cellPx) {
  // Three.js forward: (-sin(yaw), -cos(yaw)); canvas X = world X, canvas Y = world Z
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const angle = Math.atan2(fz, fx);
  const halfFov = ((fovDeg * Math.PI) / 180) * 0.5;
  const coneLen = Math.max(12, cellPx * 5.2);

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);

  // Subtle FOV cone
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, coneLen, -halfFov, halfFov);
  ctx.closePath();
  ctx.fillStyle = MINIMAP_CONFIG.fovColor;
  ctx.fill();

  // Crisp directional arrow
  ctx.beginPath();
  ctx.moveTo(size * 1.15, 0);
  ctx.lineTo(-size * 0.85, -size * 0.72);
  ctx.lineTo(-size * 0.4, 0);
  ctx.lineTo(-size * 0.85, size * 0.72);
  ctx.closePath();
  ctx.fillStyle = MINIMAP_CONFIG.playerColor;
  ctx.fill();
  ctx.strokeStyle = '#07131a';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.restore();
}

import {
  AUDIO_CONFIG,
  BOT_STATS,
} from '../config/balanceConfig.js';

function drawRadarEntities(ctx, toCanvas, clampRadius, centerPx, floor, floorIdx, playerState, botsState, itemsState, cellPx) {
  const cs = WORLD_METRICS.cellSize;
  const now = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
  const isExploredCell = (gx, gz) =>
    gx >= 0 && gz >= 0 && gx < floor.w && gz < floor.h && floor.explored[gz * floor.w + gx] === 1;

  // 1. Nearby item blips (neutral pale dot within trackerRangeCells until explored)
  const trackerRange = getBalanceValue('AUDIO_CONFIG.trackerRangeCells', AUDIO_CONFIG.trackerRangeCells) * cs;
  for (const item of itemsState?.pickups || []) {
    if (item.collected || item.floorIndex !== floorIdx) continue;
    const dist = Math.hypot(item.x - playerState.x, item.z - playerState.z);
    const explored = isExploredCell(item.gx, item.gz);
    if (!explored && dist > trackerRange) continue;
    const pt = toCanvas(item.x / cs, item.z / cs);
    if (!pt) continue;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(2, cellPx * 0.28), 0, Math.PI * 2);
    if (!explored) {
      ctx.fillStyle = 'rgba(220, 236, 255, 0.52)';
    } else if (item.kind.startsWith('medkit_')) {
      ctx.fillStyle = '#ff6b78';
    } else if (item.kind === 'shield_weak') {
      ctx.fillStyle = '#5bb5ff';
    } else {
      ctx.fillStyle = '#f2b84b';
    }
    ctx.fill();
  }

  // 2. Discovered Ammo Dispensers
  for (const d of itemsState?.dispensers || []) {
    if (d.floorIndex !== floorIdx || !isExploredCell(d.gx, d.gz)) continue;
    const pt = toCanvas(d.x / cs, d.z / cs);
    if (!pt) continue;
    ctx.fillStyle = d.ready ? '#42d985' : '#64748b';
    ctx.fillRect(pt.x - 3, pt.y - 3, 6, 6);
  }

  // 3. Reactor Cores (faint search ring when unexplored on overview, crisp cyan diamond when explored)
  for (const core of itemsState?.cores || []) {
    if (core.collected || core.floorIndex !== floorIdx) continue;
    const explored = isExploredCell(core.gx, core.gz);
    const pt = toCanvas(core.x / cs, core.z / cs, true);
    if (!pt) continue;
    if (clampRadius > 0 && !explored) continue; // Only show search rings on full overview
    if (!explored) {
      ctx.strokeStyle = 'rgba(82, 229, 255, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(10, cellPx * 2.2), 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const r = Math.max(3.5, cellPx * 0.52);
      ctx.fillStyle = '#36f5ff';
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y - r);
      ctx.lineTo(pt.x + r, pt.y);
      ctx.lineTo(pt.x, pt.y + r);
      ctx.lineTo(pt.x - r, pt.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // 4. Discovered Bot Spawner Terminals (violet factory diamond while alive)
  for (const sp of botsState?.spawners || []) {
    if (!sp.alive || sp.floorIndex !== floorIdx || !isExploredCell(sp.gx, sp.gz)) continue;
    const pt = toCanvas(sp.x / cs, sp.z / cs);
    if (!pt) continue;
    const s = Math.max(4, cellPx * 0.65);
    ctx.fillStyle = sp.exhausted ? '#64748b' : '#c05cff';
    ctx.fillRect(pt.x - s * 0.5, pt.y - s * 0.5, s, s);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(pt.x - s * 0.5, pt.y - s * 0.5, s, s);
  }

  // 5. Acoustic Bot Pings (visible even inside unexplored FoW without revealing walls!)
  for (const ping of botsState?.pings || []) {
    if (ping.floorIndex !== floorIdx) continue;
    const pt = toCanvas(ping.x / cs, ping.z / cs);
    if (!pt) continue;
    const tNorm = Math.min(1, ping.age / Math.max(0.1, ping.duration || 0.9));
    const r = Math.max(3, cellPx * (0.45 + tNorm * 1.45));
    const alpha = (1 - tNorm) * (ping.kind === 'shot' ? 0.95 : 0.72);
    ctx.strokeStyle = ping.kind === 'shot'
      ? `rgba(255, 77, 90, ${alpha.toFixed(2)})`
      : `rgba(255, 178, 56, ${alpha.toFixed(2)})`;
    ctx.lineWidth = ping.kind === 'shot' ? 1.8 : 1.3;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 6. Solid Bot dots when in explored area or line of sight
  for (const bot of botsState?.bots || []) {
    if (!bot.alive || bot.floorIndex !== floorIdx) continue;
    const bgx = Math.floor(bot.x / cs);
    const bgz = Math.floor(bot.z / cs);
    if (!bot.hasLineOfSight && !isExploredCell(bgx, bgz)) continue;
    const pt = toCanvas(bot.x / cs, bot.z / cs);
    if (!pt) continue;
    const r = Math.max(2.6, cellPx * (bot.type === 'elite' ? 0.5 : 0.36));
    ctx.fillStyle = BOT_STATS[bot.type]?.color || '#ff4d5a';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // 7. Exit Portal beacon (clamped to rim of corner minimap once active!)
  const ex = itemsState?.exit;
  if (ex && ex.floorIndex === floorIdx && (ex.active || isExploredCell(ex.gx, ex.gz))) {
    const rawPt = toCanvas(ex.x / cs, ex.z / cs, true);
    if (rawPt) {
      let exX = rawPt.x;
      let exY = rawPt.y;
      if (clampRadius > 0 && ex.active) {
        const dx = exX - centerPx;
        const dy = exY - centerPx;
        const d = Math.hypot(dx, dy);
        if (d > clampRadius) {
          exX = centerPx + (dx / d) * clampRadius;
          exY = centerPx + (dy / d) * clampRadius;
        }
      }
      const pulse = ex.active ? 1 + Math.sin(now * 7) * 0.25 : 1;
      const r = Math.max(4, cellPx * 0.65) * pulse;
      ctx.strokeStyle = ex.active ? '#4aff9d' : '#6ee7b7';
      ctx.fillStyle = ex.active ? 'rgba(74, 255, 157, 0.38)' : 'rgba(110, 231, 183, 0.16)';
      ctx.lineWidth = ex.active ? 2 : 1.2;
      ctx.beginPath();
      ctx.arc(exX, exY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

function renderCornerMinimap(playerState, botsState, itemsState) {
  if (!minimapCtx || !minimapCanvas || !levelRef) return;
  const floorIdx = playerState.floorIndex ?? 0;
  const floor = levelRef.floors[floorIdx];
  if (!floor) return;

  const size = minimapCanvas.width;
  const viewRadius = getBalanceValue('MINIMAP_CONFIG.viewRadiusCells', MINIMAP_CONFIG.viewRadiusCells);
  const spanCells = viewRadius * 2 + 1;
  const cellPx = size / spanCells;
  const cs = WORLD_METRICS.cellSize;
  const pGridX = playerState.x / cs;
  const pGridZ = playerState.z / cs;
  const palette = FLOOR_COLORS[Math.min(floorIdx, FLOOR_COLORS.length - 1)];

  minimapCtx.fillStyle = MINIMAP_CONFIG.unexploredHex;
  minimapCtx.fillRect(0, 0, size, size);

  const startGx = Math.max(0, Math.floor(pGridX - viewRadius - 1));
  const endGx = Math.min(floor.w - 1, Math.ceil(pGridX + viewRadius + 1));
  const startGz = Math.max(0, Math.floor(pGridZ - viewRadius - 1));
  const endGz = Math.min(floor.h - 1, Math.ceil(pGridZ + viewRadius + 1));

  const centerPx = size * 0.5;

  for (let gz = startGz; gz <= endGz; gz++) {
    for (let gx = startGx; gx <= endGx; gx++) {
      const idx = gz * floor.w + gx;
      if (!floor.explored[idx]) continue;
      const sx = centerPx + (gx - pGridX) * cellPx;
      const sy = centerPx + (gz - pGridZ) * cellPx;
      const tile = floor.cells[idx];
      minimapCtx.fillStyle = getTileColor(tile, palette);
      minimapCtx.fillRect(sx, sy, Math.ceil(cellPx + 0.25), Math.ceil(cellPx + 0.25));

      if (tile === TILE.HALF) {
        minimapCtx.fillStyle = 'rgba(20, 22, 26, 0.45)';
        minimapCtx.fillRect(sx + cellPx * 0.2, sy + cellPx * 0.35, cellPx * 0.6, cellPx * 0.3);
      }
    }
  }

  // Spawn marker if explored
  if (levelRef.spawn && floorIdx === levelRef.spawn.floorIndex) {
    const sIdx = levelRef.spawn.gz * floor.w + levelRef.spawn.gx;
    if (floor.explored[sIdx]) {
      const sx = centerPx + (levelRef.spawn.gx + 0.5 - pGridX) * cellPx;
      const sy = centerPx + (levelRef.spawn.gz + 0.5 - pGridZ) * cellPx;
      minimapCtx.strokeStyle = MINIMAP_CONFIG.spawnColor;
      minimapCtx.lineWidth = 1.6;
      minimapCtx.beginPath();
      minimapCtx.arc(sx, sy, Math.max(3, cellPx * 0.55), 0, Math.PI * 2);
      minimapCtx.stroke();
    }
  }

  const toCorner = (gx, gz, allowOut = false) => {
    const x = centerPx + (gx - pGridX) * cellPx;
    const y = centerPx + (gz - pGridZ) * cellPx;
    if (!allowOut && (x < -10 || y < -10 || x > size + 10 || y > size + 10)) return null;
    return { x, y };
  };
  drawRadarEntities(minimapCtx, toCorner, size * 0.44, centerPx, floor, floorIdx, playerState, botsState, itemsState, cellPx);

  const fov = getBalanceValue('PLAYER_CONFIG.fov', PLAYER_CONFIG.fov);
  drawPlayerMarker(minimapCtx, centerPx, centerPx, playerState.yaw, Math.max(5.5, cellPx * 0.9), fov, cellPx);

  // Subtle compass north indicator
  minimapCtx.fillStyle = 'rgba(200, 224, 245, 0.8)';
  minimapCtx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  minimapCtx.textAlign = 'center';
  minimapCtx.fillText('N', centerPx, 11);
}

function renderOverviewMap(playerState, botsState, itemsState) {
  if (!overviewCtx || !overviewCanvas || !levelRef) return;
  const floorIdx = playerState.floorIndex ?? 0;
  const floor = levelRef.floors[floorIdx];
  if (!floor) return;

  const maxScale = MINIMAP_CONFIG.overviewScaleMax;
  const cellPx = Math.max(4, Math.min(maxScale, Math.floor(460 / Math.max(floor.w, floor.h))));
  const targetW = floor.w * cellPx;
  const targetH = floor.h * cellPx;
  if (overviewCanvas.width !== targetW || overviewCanvas.height !== targetH) {
    overviewCanvas.width = targetW;
    overviewCanvas.height = targetH;
  }

  const palette = FLOOR_COLORS[Math.min(floorIdx, FLOOR_COLORS.length - 1)];
  overviewCtx.fillStyle = MINIMAP_CONFIG.unexploredHex;
  overviewCtx.fillRect(0, 0, targetW, targetH);

  // Faint outer boundary frame for spatial context
  overviewCtx.strokeStyle = palette.accentHex;
  overviewCtx.lineWidth = 1;
  overviewCtx.strokeRect(0.5, 0.5, targetW - 1, targetH - 1);

  for (let gz = 0; gz < floor.h; gz++) {
    for (let gx = 0; gx < floor.w; gx++) {
      const idx = gz * floor.w + gx;
      if (!floor.explored[idx]) continue;
      overviewCtx.fillStyle = getTileColor(floor.cells[idx], palette);
      overviewCtx.fillRect(gx * cellPx, gz * cellPx, cellPx, cellPx);
    }
  }

  // Spawn marker
  if (levelRef.spawn && floorIdx === levelRef.spawn.floorIndex) {
    const sx = (levelRef.spawn.gx + 0.5) * cellPx;
    const sy = (levelRef.spawn.gz + 0.5) * cellPx;
    overviewCtx.strokeStyle = MINIMAP_CONFIG.spawnColor;
    overviewCtx.lineWidth = 2;
    overviewCtx.beginPath();
    overviewCtx.arc(sx, sy, Math.max(4, cellPx * 0.7), 0, Math.PI * 2);
    overviewCtx.stroke();
  }

  const toOverview = (gx, gz) => ({ x: gx * cellPx, y: gz * cellPx });
  drawRadarEntities(overviewCtx, toOverview, 0, 0, floor, floorIdx, playerState, botsState, itemsState, cellPx);

  const cs = WORLD_METRICS.cellSize;
  const px = (playerState.x / cs) * cellPx;
  const py = (playerState.z / cs) * cellPx;
  const fov = getBalanceValue('PLAYER_CONFIG.fov', PLAYER_CONFIG.fov);
  drawPlayerMarker(overviewCtx, px, py, playerState.yaw, Math.max(6, cellPx * 1.1), fov, cellPx);
}

function syncFloorTab(floorIdx) {
  if (!floorTabEl) return;
  const palette = FLOOR_COLORS[Math.min(floorIdx, FLOOR_COLORS.length - 1)];
  floorTabEl.textContent = palette.label;
  floorTabEl.style.backgroundColor = palette.floorHex;
  floorTabEl.style.borderColor = palette.accentHex;
  floorTabEl.title = `Etage ${floorIdx + 1}: ${palette.name}`;
}

export function init(elements = {}, levelData = null) {
  minimapCanvas = elements.minimapCanvas || null;
  overviewCanvas = elements.overviewCanvas || null;
  overviewModal = elements.overviewModal || null;
  floorTabEl = elements.floorTabEl || null;

  if (minimapCanvas) {
    const sz = MINIMAP_CONFIG.sizePx;
    minimapCanvas.width = sz;
    minimapCanvas.height = sz;
    minimapCtx = minimapCanvas.getContext('2d');
  }
  if (overviewCanvas) {
    overviewCtx = overviewCanvas.getContext('2d');
  }

  levelRef = levelData;
  activeFloor = levelData?.spawn?.floorIndex ?? 0;
  syncFloorTab(activeFloor);
  toggleOverview(false);
}

export function setLevel(levelData) {
  levelRef = levelData;
  activeFloor = levelData?.spawn?.floorIndex ?? 0;
  syncFloorTab(activeFloor);
}

export function toggleOverview(force) {
  overviewOpen = typeof force === 'boolean' ? force : !overviewOpen;
  if (overviewModal) {
    overviewModal.classList.toggle('is-open', overviewOpen);
    overviewModal.setAttribute('aria-hidden', String(!overviewOpen));
  }
  return overviewOpen;
}

export function isOverviewOpen() {
  return overviewOpen;
}

export function getExploredRatio(floorIdx = activeFloor) {
  const floor = levelRef?.floors?.[floorIdx];
  if (!floor || !floor.totalWalkableCount) return 0;
  return Math.min(1, (floor.exploredCount || 0) / floor.totalWalkableCount);
}

export function update(_dt, ctx = {}) {
  const playerState = ctx.playerState;
  if (!levelRef || !playerState) return;
  activeFloor = playerState.floorIndex ?? 0;
  syncFloorTab(activeFloor);
  revealFogOfWar(levelRef, playerState.x, playerState.z, activeFloor);
  renderCornerMinimap(playerState, ctx.botsState, ctx.itemsState);
  if (overviewOpen) {
    renderOverviewMap(playerState, ctx.botsState, ctx.itemsState);
  }
}

// Module lifecycle contract
export function exportState() {
  return {
    overviewOpen,
    activeFloor,
    explored: levelRef
      ? levelRef.floors.map((f) => ({
          index: f.index,
          exploredCount: f.exploredCount || 0,
          bits: Array.from(f.explored),
        }))
      : [],
  };
}

export function importState(state) {
  if (!state || typeof state !== 'object') return;
  if (typeof state.activeFloor === 'number') activeFloor = state.activeFloor;
  if (levelRef && Array.isArray(state.explored)) {
    for (const savedFloor of state.explored) {
      const f = levelRef.floors[savedFloor.index];
      if (!f || !Array.isArray(savedFloor.bits)) continue;
      f.explored = Uint8Array.from(savedFloor.bits);
      f.exploredCount = savedFloor.exploredCount ?? 0;
    }
  }
  if (typeof state.overviewOpen === 'boolean') {
    toggleOverview(state.overviewOpen);
  }
}
