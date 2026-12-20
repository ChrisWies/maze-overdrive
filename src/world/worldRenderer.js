/**
 * MazeOverdrive — Chunked Three.js World Renderer
 * Uses 16x16 chunks per floor with InstancedMesh per wall material,
 * procedural CanvasTextures, and integrated-GPU-friendly Lambert shading (no shadows).
 */

import * as THREE from 'three';
import {
  TILE,
  TILE_NAMES,
  WORLD_METRICS,
  FLOOR_COLORS,
  WORLDS,
  PLAYER_CONFIG,
  RENDER_CONFIG,
  UNBREAKABLE_HP_SENTINEL,
  getBalanceValue,
} from '../config/balanceConfig.js';

let container = null;
let scene = null;
let camera = null;
let renderer = null;
let playerLight = null;
let levelRef = null;
let activeWorldPreset = WORLDS[1];
let currentVisualMode = 'normal';
let targetFov = PLAYER_CONFIG.fov;
let currentFov = PLAYER_CONFIG.fov;
let targetFogColor = new THREE.Color(WORLDS[1].fogColor);
let baseFogDensity = RENDER_CONFIG.fogDensity;

// Shared resources (never disposed on chunk rebuild)
let sharedGeometries = null;
let sharedMaterials = null;
let sharedTextures = [];

// chunks[floorIdx] = Map<chunkKey, ChunkEntry>
let floorsChunks = [];
const dirtyChunks = new Set();

const renderStats = {
  drawCalls: 0,
  triangles: 0,
  visibleChunks: 0,
  totalChunks: 0,
  activeFloor: 0,
};

const tempMatrix = new THREE.Matrix4();
const tempColor = new THREE.Color();

function chunkKey(cx, cz) {
  return `${cx},${cz}`;
}

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function toTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  sharedTextures.push(tex);
  return tex;
}

function addNoise(ctx, size, rng, strength = 14, tint = null) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * strength * 2;
    d[i] = Math.max(0, Math.min(255, d[i] + n + (tint ? tint[0] : 0)));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n + (tint ? tint[1] : 0)));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n + (tint ? tint[2] : 0)));
  }
  ctx.putImageData(img, 0, 0);
}

function createProceduralTextures() {
  const size = RENDER_CONFIG.textureSize;
  const textures = {};

  // 1. Concrete: riveted steel-concrete panels
  {
    const rng = makeRng(101);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#7c8794';
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, rng, 14);
    ctx.strokeStyle = 'rgba(28, 34, 42, 0.65)';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.stroke();
    ctx.fillStyle = '#38414b';
    const rivets = [
      [10, 10], [size - 10, 10], [10, size - 10], [size - 10, size - 10],
      [size / 2 - 8, 10], [size / 2 + 8, 10], [size / 2 - 8, size - 10], [size / 2 + 8, size - 10],
      [10, size / 2 - 8], [10, size / 2 + 8], [size - 10, size / 2 - 8], [size - 10, size / 2 + 8],
    ];
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(4, 4, size - 8, 4);
    textures.concrete = toTexture(c);
  }

  // 2. Soft / Sandstone: porous warm sandstone blocks
  {
    const rng = makeRng(202);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c2a278';
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, rng, 20);
    ctx.strokeStyle = 'rgba(92, 68, 40, 0.35)';
    ctx.lineWidth = 2;
    for (let y = 0; y < size; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      const offset = (y / 32) % 2 === 0 ? 0 : 32;
      for (let x = offset; x < size; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 32);
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(130, 96, 56, 0.25)';
    for (let i = 0; i < 40; i++) {
      ctx.fillRect(rng() * size, rng() * size, 3 + rng() * 5, 2 + rng() * 3);
    }
    textures.soft = toTexture(c);
  }

  // 3. Brick: red masonry with dark mortar
  {
    const rng = makeRng(303);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3b2b27';
    ctx.fillRect(0, 0, size, size);
    const bh = 16;
    const bw = 32;
    for (let row = 0; row < size / bh; row++) {
      const y = row * bh;
      const offset = row % 2 === 0 ? 0 : bw / 2;
      for (let col = -1; col <= size / bw; col++) {
        const x = col * bw + offset;
        const shade = Math.floor((rng() - 0.5) * 32);
        const r = Math.max(80, Math.min(200, 152 + shade));
        const g = Math.max(40, Math.min(110, 66 + Math.floor(shade * 0.5)));
        const b = Math.max(32, Math.min(90, 50 + Math.floor(shade * 0.4)));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x + 2, y + 2, bw - 3, bh - 3);
      }
    }
    addNoise(ctx, size, rng, 10);
    textures.brick = toTexture(c);
  }

  // 4. Basalt: dark armored plated blocks
  {
    const rng = makeRng(404);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2d313b';
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, rng, 12);
    ctx.strokeStyle = '#12151b';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, size - 6, size - 6);
    ctx.strokeStyle = '#454c5c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, 10);
    ctx.lineTo(size - 10, size - 10);
    ctx.moveTo(size - 10, 10);
    ctx.lineTo(10, size - 10);
    ctx.stroke();
    ctx.fillStyle = '#1d2028';
    ctx.fillRect(20, 20, size - 40, size - 40);
    ctx.strokeStyle = '#536075';
    ctx.strokeRect(20, 20, size - 40, size - 40);
    textures.basalt = toTexture(c);
  }

  // 5. Magnet: steel block with cyan electromagnetic coils
  {
    const rng = makeRng(505);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#334657';
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, rng, 10);
    ctx.strokeStyle = '#42d4f5';
    ctx.lineWidth = 6;
    for (let y = 20; y < size; y += 30) {
      ctx.beginPath();
      ctx.moveTo(10, y);
      ctx.lineTo(size - 10, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#17222c';
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, size - 6, size - 6);
    textures.magnet = toTexture(c);
  }

  // 6. Half cover: tactical steel barrier with yellow/black hazard stripe
  {
    const rng = makeRng(606);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#4f5963';
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, rng, 11);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 10, size, 26);
    ctx.clip();
    ctx.fillStyle = '#e0aa2b';
    ctx.fillRect(0, 10, size, 26);
    ctx.fillStyle = '#202429';
    for (let x = -32; x < size + 32; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 36);
      ctx.lineTo(x + 12, 36);
      ctx.lineTo(x + 26, 10);
      ctx.lineTo(x + 14, 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = '#262b30';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    textures.half = toTexture(c);
  }

  // 7. Supply Crate: wooden/industrial braced crate
  {
    const rng = makeRng(707);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#996a38';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(56, 36, 16, 0.35)';
    ctx.lineWidth = 2;
    for (let y = 16; y < size; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    addNoise(ctx, size, rng, 14);
    ctx.strokeStyle = '#5c3c1b';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, size - 10, size - 10);
    ctx.beginPath();
    ctx.moveTo(10, 10);
    ctx.lineTo(size - 10, size - 10);
    ctx.moveTo(size - 10, 10);
    ctx.lineTo(10, size - 10);
    ctx.stroke();
    ctx.strokeStyle = '#d8a84e';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, size - 24, size - 24);
    textures.crate = toTexture(c);
  }

  // 8. Floor: subtle industrial tile grid (tinted per floor via material color)
  {
    const rng = makeRng(808);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c8ced4';
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, rng, 10);
    ctx.strokeStyle = 'rgba(30, 36, 44, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 8, size - 16, size - 16);
    ctx.strokeStyle = 'rgba(25, 32, 40, 0.2)';
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.stroke();
    textures.floor = toTexture(c);
  }

  // 9. Ceiling: dark technical panel grid
  {
    const rng = makeRng(909);
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#9aa3ad';
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, rng, 8);
    ctx.strokeStyle = 'rgba(18, 22, 28, 0.55)';
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, size - 6, size - 6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(26, 56, size - 52, 16);
    textures.ceiling = toTexture(c);
  }

  return textures;
}

function initSharedAssets() {
  if (sharedGeometries && sharedMaterials) return;
  const cs = WORLD_METRICS.cellSize;
  const wh = WORLD_METRICS.wallHeight;
  const hh = WORLD_METRICS.halfWallHeight;
  const cr = WORLD_METRICS.crateSize;

  sharedGeometries = {
    fullWall: new THREE.BoxGeometry(cs, wh, cs),
    halfWall: new THREE.BoxGeometry(cs, hh, cs),
    crate: new THREE.BoxGeometry(cr, cr, cr),
  };

  const tex = createProceduralTextures();
  // Use white base color on wall materials so InstancedMesh instanceColor drives damage darkening
  sharedMaterials = {
    [TILE.CONCRETE]: new THREE.MeshLambertMaterial({ map: tex.concrete, color: 0xffffff }),
    [TILE.SOFT]: new THREE.MeshLambertMaterial({ map: tex.soft, color: 0xffffff }),
    [TILE.BRICK]: new THREE.MeshLambertMaterial({ map: tex.brick, color: 0xffffff }),
    [TILE.BASALT]: new THREE.MeshLambertMaterial({ map: tex.basalt, color: 0xffffff }),
    [TILE.MAGNET]: new THREE.MeshLambertMaterial({ map: tex.magnet, color: 0xffffff }),
    [TILE.HALF]: new THREE.MeshLambertMaterial({ map: tex.half, color: 0xffffff }),
    [TILE.CRATE]: new THREE.MeshLambertMaterial({ map: tex.crate, color: 0xffffff }),
    floors: FLOOR_COLORS.map(
      (fc) => new THREE.MeshLambertMaterial({ map: tex.floor, color: new THREE.Color(fc.floorHex) }),
    ),
    ceilings: FLOOR_COLORS.map(
      (fc) => new THREE.MeshLambertMaterial({ map: tex.ceiling, color: new THREE.Color(fc.ceilingHex) }),
    ),
  };
}

function createTiledPlaneGeometry(cellsW, cellsD, faceUp) {
  const cs = WORLD_METRICS.cellSize;
  const geom = new THREE.PlaneGeometry(cellsW * cs, cellsD * cs, 1, 1);
  if (faceUp) {
    geom.rotateX(-Math.PI / 2);
  } else {
    geom.rotateX(Math.PI / 2);
  }
  const uv = geom.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * cellsW, uv.getY(i) * cellsD);
  }
  uv.needsUpdate = true;
  return geom;
}

function disposeChunkEntry(entry) {
  if (!entry || !entry.group) return;
  if (scene) scene.remove(entry.group);
  for (const mesh of entry.meshes) {
    mesh.dispose();
  }
  for (const plane of entry.planes) {
    plane.geometry.dispose();
  }
  entry.meshes = [];
  entry.planes = [];
}

function clearAllChunks() {
  for (const floorMap of floorsChunks) {
    for (const entry of floorMap.values()) {
      disposeChunkEntry(entry);
    }
    floorMap.clear();
  }
  floorsChunks = [];
  dirtyChunks.clear();
  renderStats.totalChunks = 0;
  renderStats.visibleChunks = 0;
}

function getDamageColor(hp, maxHp, outColor) {
  if (!maxHp || maxHp >= UNBREAKABLE_HP_SENTINEL || hp >= maxHp) {
    return outColor.setRGB(1, 1, 1);
  }
  const ratio = Math.max(0, Math.min(1, hp / maxHp));
  const floorVal = getBalanceValue('RENDER_CONFIG.damageDarkenFloor', RENDER_CONFIG.damageDarkenFloor);
  const s = floorVal + (1 - floorVal) * ratio;
  return outColor.setRGB(s, s * (0.9 + 0.1 * ratio), s * (0.85 + 0.15 * ratio));
}

export function rebuildChunk(floorIdx, cx, cz) {
  if (!scene || !levelRef) return;
  const floor = levelRef.floors[floorIdx];
  if (!floor) return;

  if (!floorsChunks[floorIdx]) {
    floorsChunks[floorIdx] = new Map();
  }
  const floorMap = floorsChunks[floorIdx];
  const key = chunkKey(cx, cz);
  const existing = floorMap.get(key);
  if (existing) {
    disposeChunkEntry(existing);
  }

  const chunkSize = WORLD_METRICS.chunkSize;
  const cs = WORLD_METRICS.cellSize;
  const wh = WORLD_METRICS.wallHeight;
  const hh = WORLD_METRICS.halfWallHeight;
  const cr = WORLD_METRICS.crateSize;
  const floorY = floorIdx * WORLD_METRICS.floorHeight;

  const x0 = cx * chunkSize;
  const z0 = cz * chunkSize;
  const x1 = Math.min(floor.w, x0 + chunkSize);
  const z1 = Math.min(floor.h, z0 + chunkSize);
  const cellsW = x1 - x0;
  const cellsD = z1 - z0;
  if (cellsW <= 0 || cellsD <= 0) return;

  const group = new THREE.Group();
  const buckets = new Map();
  const instanceIndexByCell = new Map();

  for (let gz = z0; gz < z1; gz++) {
    for (let gx = x0; gx < x1; gx++) {
      const idx = gz * floor.w + gx;
      const t = floor.cells[idx];
      if (t === TILE.EMPTY) continue;
      let list = buckets.get(t);
      if (!list) {
        list = [];
        buckets.set(t, list);
      }
      list.push({ gx, gz, idx });
    }
  }

  const meshes = [];
  const meshByType = new Map();
  for (const [tileType, items] of buckets.entries()) {
    const mat = sharedMaterials[tileType];
    if (!mat) continue;
    let geom = sharedGeometries.fullWall;
    let yCenter = floorY + wh * 0.5;
    if (tileType === TILE.HALF) {
      geom = sharedGeometries.halfWall;
      yCenter = floorY + hh * 0.5;
    } else if (tileType === TILE.CRATE) {
      geom = sharedGeometries.crate;
      yCenter = floorY + cr * 0.5;
    }

    const mesh = new THREE.InstancedMesh(geom, mat, items.length);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData = { floorIdx, cx, cz, tileType };

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      tempMatrix.makeTranslation((it.gx + 0.5) * cs, yCenter, (it.gz + 0.5) * cs);
      mesh.setMatrixAt(i, tempMatrix);
      getDamageColor(floor.hp[it.idx], floor.maxHp[it.idx], tempColor);
      mesh.setColorAt(i, tempColor);
      instanceIndexByCell.set(it.idx, { tileType, instanceId: i });
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // Required so Three.js frustum culling uses true chunk bounds instead of origin
    mesh.computeBoundingSphere();

    group.add(mesh);
    meshes.push(mesh);
    meshByType.set(tileType, mesh);
  }

  // Floor & ceiling planes for this chunk
  const floorColorIdx = Math.min(floorIdx, sharedMaterials.floors.length - 1);
  const floorGeom = createTiledPlaneGeometry(cellsW, cellsD, true);
  const floorMesh = new THREE.Mesh(floorGeom, sharedMaterials.floors[floorColorIdx]);
  floorMesh.position.set((x0 + cellsW * 0.5) * cs, floorY, (z0 + cellsD * 0.5) * cs);

  const ceilGeom = createTiledPlaneGeometry(cellsW, cellsD, false);
  const ceilMesh = new THREE.Mesh(ceilGeom, sharedMaterials.ceilings[floorColorIdx]);
  ceilMesh.position.set((x0 + cellsW * 0.5) * cs, floorY + wh, (z0 + cellsD * 0.5) * cs);

  group.add(floorMesh, ceilMesh);
  scene.add(group);

  const minX = x0 * cs;
  const maxX = x1 * cs;
  const minZ = z0 * cs;
  const maxZ = z1 * cs;

  floorMap.set(key, {
    floorIdx,
    cx,
    cz,
    minX,
    maxX,
    minZ,
    maxZ,
    group,
    meshes,
    meshByType,
    instanceIndexByCell,
    planes: [floorMesh, ceilMesh],
  });
}

export function rebuildLevel(levelData) {
  levelRef = levelData;
  if (!scene) return;
  clearAllChunks();

  activeWorldPreset = WORLDS[levelData.worldId] || WORLDS[1];
  baseFogDensity = activeWorldPreset.fogDensity ?? RENDER_CONFIG.fogDensity;
  targetFogColor.set(activeWorldPreset.fogColor);
  scene.background = new THREE.Color(activeWorldPreset.skyColor);
  scene.fog = new THREE.FogExp2(activeWorldPreset.fogColor, baseFogDensity);

  const chunkSize = WORLD_METRICS.chunkSize;
  let totalChunks = 0;

  for (let f = 0; f < levelData.floors.length; f++) {
    const floor = levelData.floors[f];
    floorsChunks[f] = new Map();
    const chunksX = Math.ceil(floor.w / chunkSize);
    const chunksZ = Math.ceil(floor.h / chunkSize);
    for (let cz = 0; cz < chunksZ; cz++) {
      for (let cx = 0; cx < chunksX; cx++) {
        rebuildChunk(f, cx, cz);
        totalChunks++;
      }
    }
  }
  renderStats.totalChunks = totalChunks;
}

export function markChunkDirty(floorIdx, cx, cz) {
  dirtyChunks.add(`${floorIdx}:${cx},${cz}`);
}

export function updateCellDamage(floorIdx, gx, gz) {
  if (!levelRef) return;
  const floor = levelRef.floors[floorIdx];
  if (!floor) return;
  const cs = WORLD_METRICS.chunkSize;
  const cx = Math.floor(gx / cs);
  const cz = Math.floor(gz / cs);
  const floorMap = floorsChunks[floorIdx];
  const entry = floorMap?.get(chunkKey(cx, cz));
  if (!entry) return;

  const cellIdx = gz * floor.w + gx;
  const info = entry.instanceIndexByCell.get(cellIdx);
  if (!info) return;
  const mesh = entry.meshByType.get(info.tileType);
  if (!mesh) return;

  getDamageColor(floor.hp[cellIdx], floor.maxHp[cellIdx], tempColor);
  mesh.setColorAt(info.instanceId, tempColor);
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

export function setVisualMode(mode = 'normal') {
  currentVisualMode = mode;
  const shift = RENDER_CONFIG.visualShifts[mode] || RENDER_CONFIG.visualShifts.normal;
  const baseFov = getBalanceValue('PLAYER_CONFIG.fov', PLAYER_CONFIG.fov);
  targetFov = baseFov + (shift.fovDelta || 0);
  targetFogColor.set(shift.fogColor || activeWorldPreset.fogColor);
}

function handleResize() {
  if (!container || !renderer || !camera) return;
  const w = Math.max(1, container.clientWidth);
  const h = Math.max(1, container.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}

function updateChunkVisibility(playerX, playerZ, activeFloor) {
  const cullDist = getBalanceValue('RENDER_CONFIG.chunkCullDistance', RENDER_CONFIG.chunkCullDistance);
  const cullDistSq = cullDist * cullDist;
  let visible = 0;

  for (let f = 0; f < floorsChunks.length; f++) {
    const isVisibleFloor = Math.abs(f - activeFloor) <= 0;
    for (const entry of floorsChunks[f].values()) {
      if (!isVisibleFloor) {
        entry.group.visible = false;
        continue;
      }
      // Closest point on chunk AABB to player XZ so nearby chunks never pop prematurely
      const clampedX = Math.max(entry.minX, Math.min(entry.maxX, playerX));
      const clampedZ = Math.max(entry.minZ, Math.min(entry.maxZ, playerZ));
      const dx = playerX - clampedX;
      const dz = playerZ - clampedZ;
      const inRange = dx * dx + dz * dz <= cullDistSq;
      entry.group.visible = inRange;
      if (inRange) visible++;
    }
  }
  renderStats.visibleChunks = visible;
  renderStats.activeFloor = activeFloor;
}

export function init(containerEl, levelData) {
  container = containerEl;
  initSharedAssets();

  if (!scene) {
    scene = new THREE.Scene();
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera = new THREE.PerspectiveCamera(
      getBalanceValue('PLAYER_CONFIG.fov', PLAYER_CONFIG.fov),
      w / h,
      RENDER_CONFIG.cameraNear,
      RENDER_CONFIG.cameraFar,
    );
    camera.rotation.order = 'YXZ';

    renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, RENDER_CONFIG.maxPixelRatio));
    renderer.setSize(w, h, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = false;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lightweight lighting rig tuned for integrated GPUs + clear wall face contrast
    const hemi = new THREE.HemisphereLight(
      RENDER_CONFIG.hemiSkyColor,
      RENDER_CONFIG.hemiGroundColor,
      activeWorldPreset.ambientIntensity,
    );
    const dir1 = new THREE.DirectionalLight(RENDER_CONFIG.dirLight1Color, RENDER_CONFIG.dirLight1Intensity);
    dir1.position.set(1, 1.5, 0.7);
    const dir2 = new THREE.DirectionalLight(RENDER_CONFIG.dirLight2Color, RENDER_CONFIG.dirLight2Intensity);
    dir2.position.set(-1, 0.9, -0.8);

    playerLight = new THREE.PointLight(
      RENDER_CONFIG.playerLightColor,
      RENDER_CONFIG.playerLightIntensity,
      RENDER_CONFIG.playerLightRange,
      1.3,
    );
    scene.add(hemi, dir1, dir2, playerLight);

    window.addEventListener('resize', handleResize);
  }

  if (levelData) {
    rebuildLevel(levelData);
  }

  return { scene, camera, renderer };
}

export function update(dt, ctx = {}) {
  if (!renderer || !scene || !camera) return;

  // Flush queued dirty chunk rebuilds
  if (dirtyChunks.size > 0) {
    const keys = Array.from(dirtyChunks);
    dirtyChunks.clear();
    for (const item of keys) {
      const [fStr, rest] = item.split(':');
      const [cxStr, czStr] = rest.split(',');
      rebuildChunk(Number(fStr), Number(cxStr), Number(czStr));
    }
  }

  // Smooth FOV / fog color transition for time-shift visual hook
  const lerpAlpha = Math.min(1, Math.max(0.01, (dt || 0.016) * 8));
  if (Math.abs(currentFov - targetFov) > 0.05) {
    currentFov += (targetFov - currentFov) * lerpAlpha;
    camera.fov = currentFov;
    camera.updateProjectionMatrix();
  }
  if (scene.fog) {
    scene.fog.color.lerp(targetFogColor, lerpAlpha);
  }

  const playerState = ctx.playerState;
  if (playerState) {
    const eyeY = playerState.y + (playerState.eyeHeight ?? PLAYER_CONFIG.standEyeHeight);
    playerLight.position.set(playerState.x, eyeY + 0.15, playerState.z);
    updateChunkVisibility(playerState.x, playerState.z, playerState.floorIndex ?? 0);
  }

  renderer.render(scene, camera);
  renderStats.drawCalls = renderer.info.render.calls;
  renderStats.triangles = renderer.info.render.triangles;
}

export function getCamera() {
  return camera;
}

export function getDomElement() {
  return renderer ? renderer.domElement : null;
}

export function getRenderStats() {
  return { ...renderStats };
}

export function getTileName(tileType) {
  return TILE_NAMES[tileType] || 'unknown';
}

export function exportState() {
  return {
    visualMode: currentVisualMode,
    activeFloor: renderStats.activeFloor,
  };
}

export function importState(state) {
  if (!state || typeof state !== 'object') return;
  if (typeof state.visualMode === 'string') {
    setVisualMode(state.visualMode);
  }
}

export function dispose() {
  window.removeEventListener('resize', handleResize);
  clearAllChunks();
  if (sharedGeometries) {
    Object.values(sharedGeometries).forEach((g) => g.dispose());
    sharedGeometries = null;
  }
  if (sharedMaterials) {
    for (const [k, v] of Object.entries(sharedMaterials)) {
      if (Array.isArray(v)) v.forEach((m) => m.dispose());
      else if (v && typeof v.dispose === 'function') v.dispose();
    }
    sharedMaterials = null;
  }
  for (const t of sharedTextures) {
    t.dispose();
  }
  sharedTextures = [];
  if (renderer) {
    renderer.dispose();
    renderer = null;
  }
  scene = null;
  camera = null;
  playerLight = null;
}
