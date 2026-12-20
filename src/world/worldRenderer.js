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
  WEAPONS_CONFIG,
  UNBREAKABLE_HP_SENTINEL,
  getBalanceValue,
} from '../config/balanceConfig.js';
import { hasFloorOpening, hasCeilingOpening } from './mazeGenerator.js';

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

// P2 FX resources
const crackOverlays = new Map(); // "floorIdx:gx,gz" -> THREE.Mesh
let particleMesh = null;
let particles = [];
let particleCursor = 0;
let tracerMesh = null;
let laserBeamMesh = null;
let laserImpactMesh = null;
let ricochetLine = null;
let ricochetMarkers = null;
let viewmodelRoot = null;
let viewmodelGroups = {};
let muzzleFlashMesh = null;
let fxTime = 0;

// P3 ultra-batched entity pools (5 draw calls total for ALL bots, spawners, cores, pickups, exit & warn lasers)
let entitySolidPool = null;
let entityGlowPool = null;
let entityShieldPool = null;
let entityGemPool = null;
let entityRingPool = null;
let solidCursor = 0;
let glowCursor = 0;
let shieldCursor = 0;
let gemCursor = 0;
let ringCursor = 0;
let botSparkTimer = 0;

const renderStats = {
  drawCalls: 0,
  triangles: 0,
  visibleChunks: 0,
  totalChunks: 0,
  activeFloor: 0,
};

const tempMatrix = new THREE.Matrix4();
const tempColor = new THREE.Color();
const tempVecA = new THREE.Vector3();
const tempVecB = new THREE.Vector3();
const tempVecC = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const tempScale = new THREE.Vector3();
const upAxis = new THREE.Vector3(0, 1, 0);
const zAxis = new THREE.Vector3(0, 0, 1);

const DEBRIS_COLORS = {
  [TILE.CONCRETE]: 0x8b99a8,
  [TILE.SOFT]: 0xc9ab80,
  [TILE.BRICK]: 0xb45a46,
  [TILE.BASALT]: 0x3f4654,
  [TILE.MAGNET]: 0x3f96b3,
  [TILE.HALF]: 0xd9a441,
  [TILE.CRATE]: 0x9c6e3b,
};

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

function createCrackTexture(stage) {
  const size = RENDER_CONFIG.textureSize;
  const rng = makeRng(1200 + stage * 97);
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const branches = stage === 1 ? 3 : stage === 2 ? 6 : 10;
  ctx.strokeStyle = stage === 3 ? 'rgba(10, 10, 12, 0.92)' : 'rgba(14, 14, 18, 0.78)';
  ctx.lineWidth = stage === 1 ? 2.2 : stage === 2 ? 3.2 : 4.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const cx = size * 0.5 + (rng() - 0.5) * 18;
  const cy = size * 0.5 + (rng() - 0.5) * 18;
  for (let b = 0; b < branches; b++) {
    let x = cx;
    let y = cy;
    let angle = (b / branches) * Math.PI * 2 + (rng() - 0.5) * 0.65;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segs = 3 + stage;
    for (let s = 0; s < segs; s++) {
      const len = (size * 0.12) + rng() * (size * 0.14);
      angle += (rng() - 0.5) * 0.95;
      x += Math.cos(angle) * len;
      y += Math.sin(angle) * len;
      ctx.lineTo(x, y);
      if (stage >= 2 && rng() < 0.45) {
        const subA = angle + (rng() < 0.5 ? -0.75 : 0.75);
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(subA) * 14, y + Math.sin(subA) * 14);
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedTextures.push(tex);
  return tex;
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
    crackFull: new THREE.BoxGeometry(cs + 0.03, wh + 0.01, cs + 0.03),
    crackHalf: new THREE.BoxGeometry(cs + 0.03, hh + 0.01, cs + 0.03),
    crackCrate: new THREE.BoxGeometry(cr + 0.03, cr + 0.03, cr + 0.03),
  };

  const tex = createProceduralTextures();
  const crackTex = [createCrackTexture(1), createCrackTexture(2), createCrackTexture(3)];
  // Use white base color on wall materials so InstancedMesh instanceColor drives damage darkening
  sharedMaterials = {
    [TILE.CONCRETE]: new THREE.MeshLambertMaterial({ map: tex.concrete, color: 0xffffff }),
    [TILE.SOFT]: new THREE.MeshLambertMaterial({ map: tex.soft, color: 0xffffff }),
    [TILE.BRICK]: new THREE.MeshLambertMaterial({ map: tex.brick, color: 0xffffff }),
    [TILE.BASALT]: new THREE.MeshLambertMaterial({ map: tex.basalt, color: 0xffffff }),
    [TILE.MAGNET]: new THREE.MeshLambertMaterial({ map: tex.magnet, color: 0xffffff }),
    [TILE.HALF]: new THREE.MeshLambertMaterial({ map: tex.half, color: 0xffffff }),
    [TILE.CRATE]: new THREE.MeshLambertMaterial({ map: tex.crate, color: 0xffffff }),
    cracks: crackTex.map(
      (t) =>
        new THREE.MeshBasicMaterial({
          map: t,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        }),
    ),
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

function createCutoutPlaneGeometry(x0, z0, x1, z1, isExcluded, faceUp) {
  const cs = WORLD_METRICS.cellSize;
  const positions = [];
  const normals = [];
  const uvs = [];
  const ny = faceUp ? 1 : -1;

  for (let gz = z0; gz < z1; gz++) {
    for (let gx = x0; gx < x1; gx++) {
      if (isExcluded(gx, gz)) continue;
      const ax = gx * cs;
      const bx = (gx + 1) * cs;
      const az = gz * cs;
      const bz = (gz + 1) * cs;

      if (faceUp) {
        // CCW facing +Y
        positions.push(
          ax, 0, az,
          ax, 0, bz,
          bx, 0, bz,
          ax, 0, az,
          bx, 0, bz,
          bx, 0, az,
        );
        uvs.push(
          0, 0,
          0, 1,
          1, 1,
          0, 0,
          1, 1,
          1, 0,
        );
      } else {
        // CCW facing -Y
        positions.push(
          ax, 0, az,
          bx, 0, bz,
          ax, 0, bz,
          ax, 0, az,
          bx, 0, az,
          bx, 0, bz,
        );
        uvs.push(
          0, 0,
          1, 1,
          0, 1,
          0, 0,
          1, 0,
          1, 1,
        );
      }
      for (let i = 0; i < 6; i++) {
        normals.push(0, ny, 0);
      }
    }
  }

  if (positions.length === 0) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeBoundingSphere();
  return geom;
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
  const bounds = floor.activeBounds || { minX: 0, minZ: 0, maxX: floor.w - 1, maxZ: floor.h - 1 };

  const x0 = cx * chunkSize;
  const z0 = cz * chunkSize;
  const x1 = Math.min(floor.w, x0 + chunkSize);
  const z1 = Math.min(floor.h, z0 + chunkSize);
  const cellsW = x1 - x0;
  const cellsD = z1 - z0;
  if (cellsW <= 0 || cellsD <= 0) return;

  const isOutsideActive = (gx, gz) =>
    gx < bounds.minX || gx > bounds.maxX || gz < bounds.minZ || gz > bounds.maxZ;
  const isFloorExcluded = (gx, gz) =>
    isOutsideActive(gx, gz) || hasFloorOpening(floorIdx, gx, gz, levelRef, true);
  const isCeilExcluded = (gx, gz) =>
    isOutsideActive(gx, gz) || hasCeilingOpening(floorIdx, gx, gz, levelRef, true);

  let anyFloorExcluded = false;
  let anyCeilExcluded = false;
  for (let gz = z0; gz < z1 && (!anyFloorExcluded || !anyCeilExcluded); gz++) {
    for (let gx = x0; gx < x1; gx++) {
      if (!anyFloorExcluded && isFloorExcluded(gx, gz)) anyFloorExcluded = true;
      if (!anyCeilExcluded && isCeilExcluded(gx, gz)) anyCeilExcluded = true;
      if (anyFloorExcluded && anyCeilExcluded) break;
    }
  }

  const group = new THREE.Group();
  const buckets = new Map();
  const instanceIndexByCell = new Map();

  for (let gz = z0; gz < z1; gz++) {
    for (let gx = x0; gx < x1; gx++) {
      if (isOutsideActive(gx, gz)) continue;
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

  // Floor & ceiling planes (single merged cutout mesh per chunk when shafts/inactive area exist)
  const floorColorIdx = Math.min(floorIdx, sharedMaterials.floors.length - 1);
  const planes = [];
  if (!anyFloorExcluded) {
    const floorGeom = createTiledPlaneGeometry(cellsW, cellsD, true);
    const floorMesh = new THREE.Mesh(floorGeom, sharedMaterials.floors[floorColorIdx]);
    floorMesh.position.set((x0 + cellsW * 0.5) * cs, floorY, (z0 + cellsD * 0.5) * cs);
    group.add(floorMesh);
    planes.push(floorMesh);
  } else {
    const floorGeom = createCutoutPlaneGeometry(x0, z0, x1, z1, isFloorExcluded, true);
    if (floorGeom) {
      const floorMesh = new THREE.Mesh(floorGeom, sharedMaterials.floors[floorColorIdx]);
      floorMesh.position.set(0, floorY, 0);
      group.add(floorMesh);
      planes.push(floorMesh);
    }
  }

  if (!anyCeilExcluded) {
    const ceilGeom = createTiledPlaneGeometry(cellsW, cellsD, false);
    const ceilMesh = new THREE.Mesh(ceilGeom, sharedMaterials.ceilings[floorColorIdx]);
    ceilMesh.position.set((x0 + cellsW * 0.5) * cs, floorY + wh, (z0 + cellsD * 0.5) * cs);
    group.add(ceilMesh);
    planes.push(ceilMesh);
  } else {
    const ceilGeom = createCutoutPlaneGeometry(x0, z0, x1, z1, isCeilExcluded, false);
    if (ceilGeom) {
      const ceilMesh = new THREE.Mesh(ceilGeom, sharedMaterials.ceilings[floorColorIdx]);
      ceilMesh.position.set(0, floorY + wh, 0);
      group.add(ceilMesh);
      planes.push(ceilMesh);
    }
  }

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
    planes,
  });
}

function cellCrackKey(floorIdx, gx, gz) {
  return `${floorIdx}:${gx},${gz}`;
}

export function removeCellCrack(floorIdx, gx, gz) {
  const key = cellCrackKey(floorIdx, gx, gz);
  const mesh = crackOverlays.get(key);
  if (mesh) {
    if (scene) scene.remove(mesh);
    crackOverlays.delete(key);
  }
}

function clearCracks() {
  for (const mesh of crackOverlays.values()) {
    if (scene) scene.remove(mesh);
  }
  crackOverlays.clear();
}

function updateCellCrackOverlay(floorIdx, gx, gz, tileType, hp, maxHp) {
  if (!scene || !sharedGeometries || !sharedMaterials?.cracks) return;
  if (!maxHp || maxHp >= UNBREAKABLE_HP_SENTINEL || hp <= 0 || hp >= maxHp) {
    removeCellCrack(floorIdx, gx, gz);
    return;
  }
  const ratio = hp / maxHp;
  if (ratio > 0.85) {
    removeCellCrack(floorIdx, gx, gz);
    return;
  }
  const stage = ratio <= 0.33 ? 2 : ratio <= 0.62 ? 1 : 0;
  const mat = sharedMaterials.cracks[stage];
  const key = cellCrackKey(floorIdx, gx, gz);
  let overlay = crackOverlays.get(key);
  if (!overlay) {
    const cs = WORLD_METRICS.cellSize;
    const floorY = floorIdx * WORLD_METRICS.floorHeight;
    let geom = sharedGeometries.crackFull;
    let yCenter = floorY + WORLD_METRICS.wallHeight * 0.5;
    if (tileType === TILE.HALF) {
      geom = sharedGeometries.crackHalf;
      yCenter = floorY + WORLD_METRICS.halfWallHeight * 0.5;
    } else if (tileType === TILE.CRATE) {
      geom = sharedGeometries.crackCrate;
      yCenter = floorY + WORLD_METRICS.crateSize * 0.5;
    }
    overlay = new THREE.Mesh(geom, mat);
    overlay.position.set((gx + 0.5) * cs, yCenter, (gz + 0.5) * cs);
    overlay.renderOrder = 2;
    scene.add(overlay);
    crackOverlays.set(key, overlay);
  } else {
    overlay.material = mat;
  }
}

function initViewmodel() {
  viewmodelRoot = new THREE.Group();
  viewmodelRoot.position.set(0.32, -0.28, -0.52);

  const metalDark = new THREE.MeshLambertMaterial({ color: 0x2a313a });
  const metalMid = new THREE.MeshLambertMaterial({ color: 0x5c6876 });
  const metalLight = new THREE.MeshLambertMaterial({ color: 0x8ea0b3 });
  const wood = new THREE.MeshLambertMaterial({ color: 0x6b4726 });
  const cyanGlow = new THREE.MeshBasicMaterial({ color: 0x45f2ff });
  const amberGlow = new THREE.MeshBasicMaterial({ color: 0xffb338 });

  const box = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  };

  // 1. Laserkeule (melee club)
  const club = new THREE.Group();
  club.add(box(0.065, 0.065, 0.28, wood, 0, -0.02, 0.06));
  club.add(box(0.095, 0.095, 0.14, metalMid, 0, 0.01, -0.11));
  club.add(box(0.11, 0.11, 0.24, cyanGlow, 0, 0.04, -0.28));
  club.rotation.set(0.22, -0.18, 0.1);
  club.visible = false;

  // 2. Pistole
  const pistol = new THREE.Group();
  pistol.add(box(0.065, 0.15, 0.085, metalDark, 0, -0.07, 0.08));
  pistol.add(box(0.07, 0.075, 0.28, metalLight, 0, 0.02, -0.04));
  pistol.add(box(0.04, 0.03, 0.08, amberGlow, 0, 0.06, -0.1));
  pistol.visible = false;

  // 3. Maschinengewehr
  const mg = new THREE.Group();
  mg.add(box(0.085, 0.16, 0.1, metalDark, 0, -0.08, 0.08));
  mg.add(box(0.095, 0.095, 0.44, metalMid, 0, 0.01, -0.09));
  mg.add(box(0.045, 0.045, 0.22, metalDark, 0, 0.02, -0.38));
  mg.add(box(0.06, 0.14, 0.06, amberGlow, 0, -0.09, -0.12));
  mg.visible = false;

  // 4. Laser
  const laser = new THREE.Group();
  laser.add(box(0.11, 0.11, 0.42, metalDark, 0, 0.0, -0.08));
  laser.add(box(0.06, 0.06, 0.34, cyanGlow, 0, 0.03, -0.16));
  laser.add(box(0.13, 0.04, 0.08, metalLight, 0, 0.01, -0.32));
  laser.add(box(0.07, 0.12, 0.08, metalMid, 0, -0.09, 0.07));
  laser.visible = false;

  muzzleFlashMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.08, 0),
    new THREE.MeshBasicMaterial({ color: 0xffe875 }),
  );
  muzzleFlashMesh.position.set(0, 0.025, -0.45);
  muzzleFlashMesh.visible = false;

  viewmodelGroups = { club, pistol, mg, laser };
  viewmodelRoot.add(club, pistol, mg, laser, muzzleFlashMesh);
  camera.add(viewmodelRoot);
}

function initFxSystems() {
  // Ensure camera is in scene graph so camera-parented weapon viewmodel renders
  scene.add(camera);

  // Pooled particles (single draw call!)
  const poolSize = getBalanceValue('WEAPONS_CONFIG.debrisPoolSize', WEAPONS_CONFIG.debrisPoolSize);
  const pGeom = new THREE.BoxGeometry(0.12, 0.12, 0.12);
  const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  particleMesh = new THREE.InstancedMesh(pGeom, pMat, poolSize);
  particleMesh.frustumCulled = false;
  particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  particles = new Array(poolSize);
  tempScale.set(0, 0, 0);
  tempMatrix.makeScale(0, 0, 0);
  tempColor.setRGB(1, 1, 1);
  for (let i = 0; i < poolSize; i++) {
    particles[i] = { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size: 1, rx: 0, ry: 0 };
    particleMesh.setMatrixAt(i, tempMatrix);
    particleMesh.setColorAt(i, tempColor);
  }
  particleMesh.instanceMatrix.needsUpdate = true;
  if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;
  scene.add(particleMesh);

  // Pooled glowing tracer bolts (single draw call!)
  const maxTracers = getBalanceValue('WEAPONS_CONFIG.maxActiveProjectiles', WEAPONS_CONFIG.maxActiveProjectiles);
  const tGeom = new THREE.BoxGeometry(0.055, 0.055, 1.0);
  const tMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  tracerMesh = new THREE.InstancedMesh(tGeom, tMat, maxTracers);
  tracerMesh.frustumCulled = false;
  tracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < maxTracers; i++) {
    tracerMesh.setMatrixAt(i, tempMatrix);
    tracerMesh.setColorAt(i, tempColor);
  }
  tracerMesh.instanceMatrix.needsUpdate = true;
  if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true;
  scene.add(tracerMesh);

  // Continuous cyan laser beam + impact glow sphere
  const lGeom = new THREE.CylinderGeometry(0.032, 0.032, 1.0, 6);
  const lMat = new THREE.MeshBasicMaterial({ color: 0x36f5ff, transparent: true, opacity: 0.9 });
  laserBeamMesh = new THREE.Mesh(lGeom, lMat);
  laserBeamMesh.visible = false;
  laserBeamMesh.frustumCulled = false;
  scene.add(laserBeamMesh);

  laserImpactMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x99fbff }),
  );
  laserImpactMesh.visible = false;
  scene.add(laserImpactMesh);

  // Dashed ricochet preview line + bounce point markers
  const maxVerts = 12;
  const rGeom = new THREE.BufferGeometry();
  rGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3));
  rGeom.setDrawRange(0, 0);
  const rMat = new THREE.LineDashedMaterial({
    color: 0x6be8ff,
    dashSize: 0.45,
    gapSize: 0.28,
    transparent: true,
    opacity: 0.88,
  });
  ricochetLine = new THREE.Line(rGeom, rMat);
  ricochetLine.visible = false;
  ricochetLine.frustumCulled = false;
  scene.add(ricochetLine);

  const mGeom = new THREE.OctahedronGeometry(0.1, 0);
  const mMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
  ricochetMarkers = new THREE.InstancedMesh(mGeom, mMat, 6);
  ricochetMarkers.visible = false;
  ricochetMarkers.frustumCulled = false;
  scene.add(ricochetMarkers);

  initViewmodel();
  initEntityPools();
}

function makePoolMesh(geom, mat, maxCount) {
  const mesh = new THREE.InstancedMesh(geom, mat, maxCount);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  tempMatrix.makeScale(0, 0, 0);
  tempColor.setRGB(1, 1, 1);
  for (let i = 0; i < maxCount; i++) {
    mesh.setMatrixAt(i, tempMatrix);
    mesh.setColorAt(i, tempColor);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

function initEntityPools() {
  entitySolidPool = makePoolMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    460,
  );
  entityGlowPool = makePoolMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    320,
  );
  entityShieldPool = makePoolMesh(
    new THREE.SphereGeometry(1, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0x36f5ff, transparent: true, opacity: 0.24, wireframe: true }),
    24,
  );
  entityGemPool = makePoolMesh(
    new THREE.OctahedronGeometry(0.42, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    40,
  );
  entityRingPool = makePoolMesh(
    new THREE.TorusGeometry(0.68, 0.055, 6, 16),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    32,
  );
}

const tempEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const entityPos = new THREE.Vector3();
const entityScale = new THREE.Vector3();
const entityQuat = new THREE.Quaternion();

function pushSolidBox(x, y, z, sx, sy, sz, yaw, colorHex) {
  if (!entitySolidPool || solidCursor >= 460) return;
  entityPos.set(x, y, z);
  entityScale.set(sx, sy, sz);
  tempEuler.set(0, yaw, 0);
  entityQuat.setFromEuler(tempEuler);
  tempMatrix.compose(entityPos, entityQuat, entityScale);
  entitySolidPool.setMatrixAt(solidCursor, tempMatrix);
  tempColor.set(colorHex);
  entitySolidPool.setColorAt(solidCursor, tempColor);
  solidCursor++;
}

function pushGlowBox(x, y, z, sx, sy, sz, yaw, colorHex) {
  if (!entityGlowPool || glowCursor >= 320) return;
  entityPos.set(x, y, z);
  entityScale.set(sx, sy, sz);
  tempEuler.set(0, yaw, 0);
  entityQuat.setFromEuler(tempEuler);
  tempMatrix.compose(entityPos, entityQuat, entityScale);
  entityGlowPool.setMatrixAt(glowCursor, tempMatrix);
  tempColor.set(colorHex);
  entityGlowPool.setColorAt(glowCursor, tempColor);
  glowCursor++;
}

function pushGlowBeam(start, end, thickness, colorHex) {
  if (!entityGlowPool || glowCursor >= 320) return;
  tempVecA.set(start.x, start.y, start.z);
  tempVecB.set(end.x, end.y, end.z);
  tempVecC.subVectors(tempVecB, tempVecA);
  const len = tempVecC.length();
  if (len < 0.05) return;
  entityPos.copy(tempVecA).addScaledVector(tempVecC, 0.5);
  entityScale.set(thickness, thickness, len);
  entityQuat.setFromUnitVectors(zAxis, tempVecC.normalize());
  tempMatrix.compose(entityPos, entityQuat, entityScale);
  entityGlowPool.setMatrixAt(glowCursor, tempMatrix);
  tempColor.set(colorHex);
  entityGlowPool.setColorAt(glowCursor, tempColor);
  glowCursor++;
}

function pushShieldSphere(x, y, z, rx, ry, rz, colorHex = '#36f5ff') {
  if (!entityShieldPool || shieldCursor >= 24) return;
  entityPos.set(x, y, z);
  entityScale.set(rx, ry, rz);
  entityQuat.identity();
  tempMatrix.compose(entityPos, entityQuat, entityScale);
  entityShieldPool.setMatrixAt(shieldCursor, tempMatrix);
  tempColor.set(colorHex);
  entityShieldPool.setColorAt(shieldCursor, tempColor);
  shieldCursor++;
}

function pushGem(x, y, z, s, rotY, colorHex) {
  if (!entityGemPool || gemCursor >= 40) return;
  entityPos.set(x, y, z);
  entityScale.set(s, s, s);
  tempEuler.set(0.25, rotY, 0.1);
  entityQuat.setFromEuler(tempEuler);
  tempMatrix.compose(entityPos, entityQuat, entityScale);
  entityGemPool.setMatrixAt(gemCursor, tempMatrix);
  tempColor.set(colorHex);
  entityGemPool.setColorAt(gemCursor, tempColor);
  gemCursor++;
}

function pushRing(x, y, z, s, rotX, rotY, colorHex) {
  if (!entityRingPool || ringCursor >= 32) return;
  entityPos.set(x, y, z);
  entityScale.set(s, s, s);
  tempEuler.set(rotX, rotY, 0);
  entityQuat.setFromEuler(tempEuler);
  tempMatrix.compose(entityPos, entityQuat, entityScale);
  entityRingPool.setMatrixAt(ringCursor, tempMatrix);
  tempColor.set(colorHex);
  entityRingPool.setColorAt(ringCursor, tempColor);
  ringCursor++;
}

function commitPool(mesh, count) {
  if (!mesh) return;
  mesh.count = count;
  if (count > 0) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}

function updateEntities(dt, playerState, botsState, itemsState) {
  if (!entitySolidPool) return;
  const activeFloor = playerState?.floorIndex ?? 0;
  const t = performance.now() * 0.001;
  solidCursor = 0;
  glowCursor = 0;
  shieldCursor = 0;
  gemCursor = 0;
  ringCursor = 0;
  botSparkTimer += dt;
  const emitLowHpSparks = botSparkTimer >= 0.14;
  if (emitLowHpSparks) botSparkTimer = 0;

  const isNearFloor = (fi) => Math.abs((fi ?? 0) - activeFloor) <= 1;

  // 1. Bots (3-5 distinct blocks + weapon barrel + eye/visor + elite core/shield + warn laser)
  for (const bot of botsState?.bots || []) {
    if (!bot.alive || !isNearFloor(bot.floorIndex)) continue;
    const yaw = bot.yaw ?? 0;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const bob = Math.sin(bot.walkPhase || 0) * 0.06;
    const flash = bot.hitFlash > 0;

    if (bot.type === 'scout') {
      const bodyCol = flash ? '#ffffff' : '#6ec94b';
      const darkCol = flash ? '#ffffff' : '#2d4b22';
      pushSolidBox(bot.x + rightX * 0.12, bot.y + 0.25 + bob, bot.z + rightZ * 0.12, 0.16, 0.5, 0.18, yaw, darkCol);
      pushSolidBox(bot.x - rightX * 0.12, bot.y + 0.25 - bob, bot.z - rightZ * 0.12, 0.16, 0.5, 0.18, yaw, darkCol);
      pushSolidBox(bot.x, bot.y + 0.78, bot.z, 0.48, 0.56, 0.34, yaw, bodyCol);
      pushSolidBox(bot.x, bot.y + 1.28, bot.z, 0.34, 0.34, 0.32, yaw, flash ? '#ffffff' : '#a8e858');
      pushGlowBox(bot.x + fwdX * 0.18, bot.y + 1.28, bot.z + fwdZ * 0.18, 0.12, 0.1, 0.06, yaw, '#ff5959');
      // Short pistol arm
      pushSolidBox(bot.x + rightX * 0.31 + fwdX * 0.22, bot.y + 0.85, bot.z + rightZ * 0.31 + fwdZ * 0.22, 0.1, 0.1, 0.36, yaw, '#778899');
    } else if (bot.type === 'hunter') {
      const bodyCol = flash ? '#ffffff' : '#e88b35';
      const darkCol = flash ? '#ffffff' : '#573618';
      pushSolidBox(bot.x + rightX * 0.16, bot.y + 0.32 + bob, bot.z + rightZ * 0.16, 0.2, 0.64, 0.22, yaw, darkCol);
      pushSolidBox(bot.x - rightX * 0.16, bot.y + 0.32 - bob, bot.z - rightZ * 0.16, 0.2, 0.64, 0.22, yaw, darkCol);
      pushSolidBox(bot.x, bot.y + 0.98, bot.z, 0.66, 0.68, 0.44, yaw, bodyCol);
      pushSolidBox(bot.x, bot.y + 1.56, bot.z, 0.46, 0.36, 0.4, yaw, darkCol);
      // 2 Visor eyes
      pushGlowBox(bot.x + fwdX * 0.21 + rightX * 0.11, bot.y + 1.58, bot.z + fwdZ * 0.21 + rightZ * 0.11, 0.1, 0.08, 0.06, yaw, '#ffcf33');
      pushGlowBox(bot.x + fwdX * 0.21 - rightX * 0.11, bot.y + 1.58, bot.z + fwdZ * 0.21 - rightZ * 0.11, 0.1, 0.08, 0.06, yaw, '#ffcf33');
      // Long MG barrel + muzzle ring
      pushSolidBox(bot.x + rightX * 0.42 + fwdX * 0.32, bot.y + 1.0, bot.z + rightZ * 0.42 + fwdZ * 0.32, 0.14, 0.16, 0.72, yaw, '#3e4652');
      pushGlowBox(bot.x + rightX * 0.42 + fwdX * 0.68, bot.y + 1.0, bot.z + rightZ * 0.42 + fwdZ * 0.68, 0.16, 0.16, 0.08, yaw, '#ff9933');
    } else {
      const bodyCol = flash ? '#ffffff' : '#c94366';
      const darkCol = flash ? '#ffffff' : '#3d1930';
      pushSolidBox(bot.x + rightX * 0.22, bot.y + 0.38 + bob, bot.z + rightZ * 0.22, 0.26, 0.76, 0.28, yaw, darkCol);
      pushSolidBox(bot.x - rightX * 0.22, bot.y + 0.38 - bob, bot.z - rightZ * 0.22, 0.26, 0.76, 0.28, yaw, darkCol);
      pushSolidBox(bot.x, bot.y + 1.18, bot.z, 0.88, 0.86, 0.56, yaw, bodyCol);
      // Heavy shoulder plates
      pushSolidBox(bot.x + rightX * 0.56, bot.y + 1.5, bot.z + rightZ * 0.56, 0.28, 0.38, 0.52, yaw, darkCol);
      pushSolidBox(bot.x - rightX * 0.56, bot.y + 1.5, bot.z - rightZ * 0.56, 0.28, 0.38, 0.52, yaw, darkCol);
      pushSolidBox(bot.x, bot.y + 1.88, bot.z, 0.54, 0.42, 0.44, yaw, darkCol);
      // Glowing chest core + visor + cyan laser crystal
      pushGlowBox(bot.x + fwdX * 0.3, bot.y + 1.24, bot.z + fwdZ * 0.3, 0.24, 0.24, 0.08, yaw, '#ff3366');
      pushGlowBox(bot.x + fwdX * 0.24, bot.y + 1.9, bot.z + fwdZ * 0.24, 0.32, 0.09, 0.06, yaw, '#ff5983');
      pushSolidBox(bot.x + rightX * 0.56 + fwdX * 0.38, bot.y + 1.18, bot.z + rightZ * 0.56 + fwdZ * 0.38, 0.18, 0.2, 0.78, yaw, '#2f3a4a');
      pushGlowBox(bot.x + rightX * 0.56 + fwdX * 0.78, bot.y + 1.18, bot.z + rightZ * 0.56 + fwdZ * 0.78, 0.18, 0.18, 0.2, yaw, '#36f5ff');
    }

    if (bot.shield > 0) {
      pushShieldSphere(bot.x, bot.y + bot.height * 0.5, bot.z, bot.radius * 1.38, bot.height * 0.58, bot.radius * 1.38, '#36f5ff');
    }
    if (bot.warnLaser) {
      pushGlowBeam(bot.warnLaser.start, bot.warnLaser.end, 0.025, '#ff263d');
    }
    if (bot.sparking && emitLowHpSparks) {
      spawnSparks({ x: bot.x, y: bot.y + bot.height * 0.65, z: bot.z }, { x: 0, y: 1, z: 0 }, '#ffaa33', 2);
    }
  }

  // 2. Bot Spawner Terminals
  for (const sp of botsState?.spawners || []) {
    if (!sp.alive || !isNearFloor(sp.floorIndex)) continue;
    const flash = sp.hitFlash > 0;
    const lightHex = sp.exhausted ? '#5b6472' : (Math.sin(t * 5) > 0 ? '#c05cff' : '#8038cc');
    pushSolidBox(sp.x, sp.y + 0.3, sp.z, 1.32, 0.6, 1.32, 0, flash ? '#ffffff' : '#323846');
    pushSolidBox(sp.x, sp.y + 1.25, sp.z, 0.84, 1.3, 0.84, 0, flash ? '#ffffff' : '#242936');
    pushGlowBox(sp.x, sp.y + 2.02, sp.z, 0.52, 0.24, 0.52, t, lightHex);
    pushRing(sp.x, sp.y + 1.35 + Math.sin(t * 3) * 0.08, sp.z, 1.05, Math.PI * 0.5, t * 1.2, lightHex);
  }

  // 3. 8 Reactor Cores
  for (const core of itemsState?.cores || []) {
    if (core.collected || !isNearFloor(core.floorIndex)) continue;
    const cy = core.y + 1.05 + Math.sin(t * 3.0 + core.id) * 0.16;
    pushGem(core.x, cy, core.z, 0.92, t * 1.8 + core.id, '#36f5ff');
    pushRing(core.x, cy, core.z, 0.82, Math.PI * 0.38, t * 2.2 + core.id, '#ffe066');
  }

  // 4. Pickups (Medkits, Ammo Packs, Weak Shield)
  for (const item of itemsState?.pickups || []) {
    if (item.collected || !isNearFloor(item.floorIndex)) continue;
    const bob = Math.sin(t * 2.8 + item.id) * 0.08;
    const py = item.y + 0.55 + bob;
    if (item.kind.startsWith('medkit_')) {
      const s = item.kind === 'medkit_large' ? 0.62 : item.kind === 'medkit_medium' ? 0.5 : 0.4;
      pushSolidBox(item.x, py, item.z, s * 1.1, s * 0.72, s * 0.95, t * 0.7, '#eef3f8');
      pushGlowBox(item.x, py + s * 0.37, item.z, s * 0.6, 0.04, s * 0.18, t * 0.7, '#e62e3d');
      pushGlowBox(item.x, py + s * 0.37, item.z, s * 0.18, 0.04, s * 0.6, t * 0.7, '#e62e3d');
    } else if (item.kind.startsWith('ammo_')) {
      const col = item.kind === 'ammo_laser' ? '#36f5ff' : item.kind === 'ammo_pistol' ? '#ffe047' : '#ff9436';
      pushSolidBox(item.x, py - 0.05, item.z, 0.58, 0.36, 0.44, t * 0.5, '#3b4a3d');
      pushGlowBox(item.x, py + 0.14, item.z, 0.44, 0.08, 0.14, t * 0.5, col);
    } else if (item.kind === 'shield_weak') {
      pushGem(item.x, py + 0.15, item.z, 0.7, t * 2.0, '#4da6ff');
    }
  }

  // 5. Ammo Dispensers
  for (const d of itemsState?.dispensers || []) {
    if (!isNearFloor(d.floorIndex)) continue;
    pushSolidBox(d.x, d.y + 0.85, d.z, 0.9, 1.7, 0.52, 0, '#2c3d4f');
    pushGlowBox(d.x, d.y + 1.25, d.z, 0.55, 0.48, 0.58, 0, d.ready ? '#42d985' : '#4a5568');
  }

  // 6. Exit Portal
  const ex = itemsState?.exit;
  if (ex && isNearFloor(ex.floorIndex)) {
    const active = Boolean(ex.active);
    const frameCol = active ? '#2ea86f' : '#3a4654';
    const glowCol = active ? '#4aff9d' : '#516173';
    pushSolidBox(ex.x - 0.82, ex.y + 1.35, ex.z, 0.28, 2.7, 0.28, 0, frameCol);
    pushSolidBox(ex.x + 0.82, ex.y + 1.35, ex.z, 0.28, 2.7, 0.28, 0, frameCol);
    pushSolidBox(ex.x, ex.y + 2.65, ex.z, 1.92, 0.3, 0.34, 0, frameCol);
    pushRing(ex.x, ex.y + 1.35, ex.z, active ? 1.15 : 0.9, 0, t * (active ? 2.4 : 0.35), glowCol);
    if (active) {
      pushRing(ex.x, ex.y + 1.35, ex.z, 0.82, t * 2.0, t * 1.3, '#c4ffe0');
      pushGlowBox(ex.x, ex.y + 1.35, ex.z, 1.25, 2.2, 0.08, 0, '#30e888');
    }
  }

  // 7. Ladders (shaft collar + rails + 10 gold rungs)
  const cs = WORLD_METRICS.cellSize;
  const touchesActive = (a, b) => Math.abs(a - activeFloor) <= 1 || Math.abs(b - activeFloor) <= 1;
  for (const ladder of levelRef?.ladders || []) {
    if (!touchesActive(ladder.fromFloor, ladder.toFloor)) continue;
    const bY = ladder.bottomY ?? ladder.fromFloor * WORLD_METRICS.floorHeight;
    const tY = ladder.topY ?? ladder.toFloor * WORLD_METRICS.floorHeight;
    const collarY = bY + WORLD_METRICS.wallHeight + 0.21;
    const accent = FLOOR_COLORS[Math.min(ladder.toFloor, FLOOR_COLORS.length - 1)]?.accentHex || '#7fa4c4';
    // 4 shaft collar strips between ceiling and upper floor slab
    pushSolidBox(ladder.x, collarY, ladder.z - cs * 0.5, cs, 0.42, 0.08, 0, accent);
    pushSolidBox(ladder.x, collarY, ladder.z + cs * 0.5, cs, 0.42, 0.08, 0, accent);
    pushSolidBox(ladder.x - cs * 0.5, collarY, ladder.z, 0.08, 0.42, cs, 0, accent);
    pushSolidBox(ladder.x + cs * 0.5, collarY, ladder.z, 0.08, 0.42, cs, 0, accent);
    // Glowing rim strips on upper floor
    pushGlowBox(ladder.x, tY + 0.025, ladder.z - cs * 0.48, cs, 0.04, 0.06, 0, '#ffd147');
    pushGlowBox(ladder.x, tY + 0.025, ladder.z + cs * 0.48, cs, 0.04, 0.06, 0, '#ffd147');
    pushGlowBox(ladder.x - cs * 0.48, tY + 0.025, ladder.z, 0.06, 0.04, cs, 0, '#ffd147');
    pushGlowBox(ladder.x + cs * 0.48, tY + 0.025, ladder.z, 0.06, 0.04, cs, 0, '#ffd147');

    const adx = ladder.attachDir?.dx ?? 1;
    const adz = ladder.attachDir?.dz ?? 0;
    const px = -adz;
    const pz = adx;
    const railYaw = Math.atan2(adx, adz);
    const ox = ladder.x + adx * 0.78;
    const oz = ladder.z + adz * 0.78;
    const railH = 3.95;
    const railCy = bY + railH * 0.5;
    // 2 vertical steel side rails extending above topY as grab rails
    pushSolidBox(ox + px * 0.31, railCy, oz + pz * 0.31, 0.09, railH, 0.09, railYaw, '#94a3b8');
    pushSolidBox(ox - px * 0.31, railCy, oz - pz * 0.31, 0.09, railH, 0.09, railYaw, '#94a3b8');
    // 10 yellow-gold rungs
    for (let r = 0; r < 10; r++) {
      const ry = bY + 0.28 + (r / 9) * (tY + 0.06 - (bY + 0.28));
      pushGlowBox(ox, ry, oz, 0.68, 0.07, 0.07, railYaw, '#ffd147');
    }
  }

  // 8. Fall Holes (dark slab liner + bright hazard warning rim)
  for (const hole of levelRef?.holes || []) {
    if (!touchesActive(hole.fromFloor, hole.toFloor)) continue;
    const bY = hole.bottomY ?? hole.toFloor * WORLD_METRICS.floorHeight;
    const tY = hole.topY ?? hole.fromFloor * WORLD_METRICS.floorHeight;
    const linerY = bY + WORLD_METRICS.wallHeight + 0.2;
    pushSolidBox(hole.x, linerY, hole.z - cs * 0.5, cs, 0.4, 0.08, 0, '#1e1b18');
    pushSolidBox(hole.x, linerY, hole.z + cs * 0.5, cs, 0.4, 0.08, 0, '#1e1b18');
    pushSolidBox(hole.x - cs * 0.5, linerY, hole.z, 0.08, 0.4, cs, 0, '#1e1b18');
    pushSolidBox(hole.x + cs * 0.5, linerY, hole.z, 0.08, 0.4, cs, 0, '#1e1b18');
    const warnCol = Math.sin(t * 4.5 + hole.id) > 0 ? '#ff6a2b' : '#cc3d18';
    pushGlowBox(hole.x, tY + 0.025, hole.z - cs * 0.47, cs, 0.04, 0.09, 0, warnCol);
    pushGlowBox(hole.x, tY + 0.025, hole.z + cs * 0.47, cs, 0.04, 0.09, 0, warnCol);
    pushGlowBox(hole.x - cs * 0.47, tY + 0.025, hole.z, 0.09, 0.04, cs, 0, warnCol);
    pushGlowBox(hole.x + cs * 0.47, tY + 0.025, hole.z, 0.09, 0.04, cs, 0, warnCol);
  }

  // 9. Switch-Stairs & Pedestals
  for (const sw of levelRef?.switchStairs || []) {
    if (!touchesActive(sw.fromFloor, sw.toFloor)) continue;
    const isOn = Boolean(sw.active);
    const btnCol = isOn ? '#38f29c' : (Math.sin(t * 4 + sw.id) > 0 ? '#ffaa2b' : '#d97706');
    for (const ped of [sw.pedestal, sw.topPedestal]) {
      if (!ped) continue;
      pushSolidBox(ped.x, ped.y + 0.12, ped.z, 0.72, 0.24, 0.72, 0, '#334155');
      pushSolidBox(ped.x, ped.y + 0.62, ped.z, 0.36, 0.88, 0.36, 0, '#475569');
      pushGlowBox(ped.x, ped.y + 1.15, ped.z, 0.32, 0.2, 0.32, t * 0.8, btnCol);
      pushGlowBox(ped.x, ped.y + 0.62, ped.z + 0.2, 0.08, 0.72, 0.06, 0, btnCol);
    }

    const bY = sw.bottomY ?? sw.fromFloor * WORLD_METRICS.floorHeight;
    const tY = sw.topY ?? sw.toFloor * WORLD_METRICS.floorHeight;
    const dx = sw.dir?.dx ?? 1;
    const dz = sw.dir?.dz ?? 0;
    const treadYaw = Math.atan2(dx, dz);

    if (!isOn) {
      // Closed metallic hatch slabs sealing the opening on cells[1] and cells[2]
      for (const cell of [sw.cells?.[1], sw.cells?.[2]]) {
        if (!cell) continue;
        const hx = (cell.gx + 0.5) * cs;
        const hz = (cell.gz + 0.5) * cs;
        pushSolidBox(hx, bY + WORLD_METRICS.wallHeight + 0.2, hz, 1.96, 0.38, 1.96, 0, '#3b4252');
        pushGlowBox(hx, tY + 0.025, hz, 1.5, 0.03, 0.12, treadYaw, '#ffaa2b');
        pushGlowBox(hx, bY + WORLD_METRICS.wallHeight - 0.025, hz, 1.5, 0.03, 0.12, treadYaw, '#ffaa2b');
      }
    } else {
      // 6 solid stepped treads rising smoothly from bY to tY
      const anim = Math.max(0.08, Math.min(1, sw.animProgress ?? 1));
      const fh = WORLD_METRICS.floorHeight;
      const originX = (sw.cells[0].gx + 0.5 - dx * 0.5) * cs;
      const originZ = (sw.cells[0].gz + 0.5 - dz * 0.5) * cs;
      for (let i = 0; i < 6; i++) {
        const u = (i + 0.5) * (cs * 0.5);
        const stepTop = ((i + 1) / 6) * fh * anim;
        const tx = originX + dx * u;
        const tz = originZ + dz * u;
        pushSolidBox(tx, bY + stepTop * 0.5, tz, cs * 0.94, Math.max(0.08, stepTop), cs * 0.49, treadYaw, '#55677d');
        pushGlowBox(tx - dx * (cs * 0.21), bY + stepTop + 0.015, tz - dz * (cs * 0.21), cs * 0.92, 0.04, 0.08, treadYaw, '#38f29c');
      }
    }
  }

  commitPool(entitySolidPool, solidCursor);
  commitPool(entityGlowPool, glowCursor);
  commitPool(entityShieldPool, shieldCursor);
  commitPool(entityGemPool, gemCursor);
  commitPool(entityRingPool, ringCursor);
}

export function spawnDebris(point, tileType, count = 8, explode = false) {
  if (!particleMesh || !point) return;
  const baseHex = DEBRIS_COLORS[tileType] ?? 0xaaaaaa;
  const floorY = Math.floor(point.y / WORLD_METRICS.floorHeight) * WORLD_METRICS.floorHeight;

  for (let i = 0; i < count; i++) {
    const slot = particleCursor;
    const p = particles[slot];
    particleCursor = (particleCursor + 1) % particles.length;
    const speed = explode ? 2.4 + Math.random() * 5.2 : 1.5 + Math.random() * 3.0;
    const theta = Math.random() * Math.PI * 2;
    p.active = true;
    p.x = point.x + (Math.random() - 0.5) * (explode ? 1.1 : 0.25);
    p.y = Math.max(floorY + 0.08, point.y + (Math.random() - 0.5) * (explode ? 1.4 : 0.25));
    p.z = point.z + (Math.random() - 0.5) * (explode ? 1.1 : 0.25);
    p.vx = Math.cos(theta) * speed;
    p.vy = (explode ? 2.0 : 1.4) + Math.random() * (explode ? 4.2 : 2.6);
    p.vz = Math.sin(theta) * speed;
    p.life = 0;
    p.maxLife = explode ? 0.65 + Math.random() * 0.45 : 0.35 + Math.random() * 0.25;
    p.size = explode ? 0.9 + Math.random() * 1.1 : 0.45 + Math.random() * 0.5;
    p.floorY = floorY;
    p.rx = Math.random() * Math.PI;
    p.ry = Math.random() * Math.PI;

    tempColor.setHex(baseHex).multiplyScalar(0.75 + Math.random() * 0.4);
    particleMesh.setColorAt(slot, tempColor);
  }
  if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;
}

export function spawnSparks(point, normal, colorHex = '#ffe047', count = 6) {
  if (!particleMesh || !point) return;
  const nx = normal ? normal.x : 0;
  const ny = normal ? normal.y : 1;
  const nz = normal ? normal.z : 0;
  const floorY = Math.floor(point.y / WORLD_METRICS.floorHeight) * WORLD_METRICS.floorHeight;

  for (let i = 0; i < count; i++) {
    const slot = particleCursor;
    const p = particles[slot];
    particleCursor = (particleCursor + 1) % particles.length;
    p.active = true;
    p.x = point.x + nx * 0.05;
    p.y = Math.max(floorY + 0.04, point.y + ny * 0.05);
    p.z = point.z + nz * 0.05;
    p.vx = nx * (2.2 + Math.random() * 2.5) + (Math.random() - 0.5) * 4.5;
    p.vy = ny * (1.8 + Math.random() * 2.5) + Math.random() * 3.0;
    p.vz = nz * (2.2 + Math.random() * 2.5) + (Math.random() - 0.5) * 4.5;
    p.life = 0;
    p.maxLife = 0.16 + Math.random() * 0.18;
    p.size = 0.3 + Math.random() * 0.35;
    p.floorY = floorY;
    p.rx = 0;
    p.ry = 0;

    tempColor.set(colorHex || '#ffe047');
    particleMesh.setColorAt(slot, tempColor);
  }
  if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;
}

export function applyWeaponEvents(events) {
  if (!events) return;
  for (const h of events.wallHits || []) {
    if (h.tileType !== TILE.EMPTY && h.gx !== undefined && h.gz !== undefined) {
      if (!h.immuneReason) {
        updateCellDamage(h.floorIdx ?? 0, h.gx, h.gz);
        spawnDebris(h.point, h.tileType, 4, false);
      } else {
        spawnSparks(h.point, h.normal, h.color || '#ffe047', 4);
      }
    } else if (h.point) {
      spawnSparks(h.point, h.normal, h.color || '#ffe047', 4);
    }
  }
  for (const bh of events.botHits || []) {
    spawnSparks(bh.point, { x: 0, y: 1, z: 0 }, bh.headshot ? '#ffeb3b' : (bh.color || '#ff6644'), bh.killed ? 14 : 6);
    if (bh.killed) {
      spawnDebris(bh.point, TILE.BASALT, 14, true);
    }
  }
  for (const sh of events.spawnerHits || []) {
    spawnSparks(sh.point, { x: 0, y: 1, z: 0 }, '#c05cff', sh.destroyed ? 18 : 6);
    if (sh.destroyed) {
      spawnDebris(sh.point, TILE.CONCRETE, 18, true);
    }
  }
  for (const b of events.concreteBounces || []) {
    spawnSparks(b.point, b.normal, b.color || '#ffe047', 7);
  }
  for (const d of events.wallDestroyed || []) {
    removeCellCrack(d.floorIdx ?? 0, d.gx, d.gz);
    if (d.dirtyChunk) {
      markChunkDirty(d.dirtyChunk.floorIdx, d.dirtyChunk.cx, d.dirtyChunk.cz);
    }
    spawnDebris(d.point, d.prevTileType, 18, true);
  }
}

function updateParticles(dt) {
  if (!particleMesh) return;
  const grav = getBalanceValue('WEAPONS_CONFIG.particleGravity', WEAPONS_CONFIG.particleGravity);
  let anyChanged = false;

  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    if (!p.active) continue;
    anyChanged = true;
    p.life += dt;
    if (p.life >= p.maxLife) {
      p.active = false;
      tempMatrix.makeScale(0, 0, 0);
      particleMesh.setMatrixAt(i, tempMatrix);
      continue;
    }
    p.vy -= grav * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.y < p.floorY + 0.06) {
      p.y = p.floorY + 0.06;
      p.vy *= -0.35;
      p.vx *= 0.72;
      p.vz *= 0.72;
    }
    p.rx += dt * 4;
    p.ry += dt * 5;
    const s = p.size * (1 - p.life / p.maxLife);
    tempVecA.set(p.x, p.y, p.z);
    tempScale.set(s, s, s);
    tempQuat.setFromEuler(new THREE.Euler(p.rx, p.ry, 0));
    tempMatrix.compose(tempVecA, tempQuat, tempScale);
    particleMesh.setMatrixAt(i, tempMatrix);
  }
  if (anyChanged) {
    particleMesh.instanceMatrix.needsUpdate = true;
  }
}

function updateTracers(weaponsState, botsState) {
  if (!tracerMesh) return;
  const playerList = weaponsState?.projectiles || [];
  const botList = botsState?.projectiles || [];
  const combined = playerList.length + botList.length > 0 ? [...playerList, ...botList] : [];
  const cap = tracerMesh.count;

  for (let i = 0; i < cap; i++) {
    if (i < combined.length) {
      const p = combined[i];
      tempVecA.set(p.prevPos.x, p.prevPos.y, p.prevPos.z);
      tempVecB.set(p.pos.x, p.pos.y, p.pos.z);
      const len = Math.max(0.55, Math.min(2.2, tempVecA.distanceTo(tempVecB) * 1.4));
      tempVecC.set(p.dir.x, p.dir.y, p.dir.z).normalize();
      tempVecA.copy(tempVecB).addScaledVector(tempVecC, -len * 0.5);
      tempQuat.setFromUnitVectors(zAxis, tempVecC);
      tempScale.set(1, 1, len);
      tempMatrix.compose(tempVecA, tempQuat, tempScale);
      tracerMesh.setMatrixAt(i, tempMatrix);
      tempColor.set(p.color || '#ffe047');
      tracerMesh.setColorAt(i, tempColor);
    } else {
      tempMatrix.makeScale(0, 0, 0);
      tracerMesh.setMatrixAt(i, tempMatrix);
    }
  }
  tracerMesh.instanceMatrix.needsUpdate = true;
  if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true;
}

function updateLaserAndPreview(weaponsState) {
  const beam = weaponsState?.laserBeam;
  if (laserBeamMesh && laserImpactMesh) {
    if (beam) {
      tempVecA.set(beam.start.x, beam.start.y - 0.08, beam.start.z);
      tempVecB.set(beam.end.x, beam.end.y, beam.end.z);
      tempVecC.subVectors(tempVecB, tempVecA);
      const len = tempVecC.length();
      if (len > 0.05) {
        laserBeamMesh.visible = true;
        laserBeamMesh.position.copy(tempVecA).addScaledVector(tempVecC, 0.5);
        laserBeamMesh.scale.set(1, len, 1);
        laserBeamMesh.quaternion.setFromUnitVectors(upAxis, tempVecC.normalize());
        laserImpactMesh.visible = Boolean(beam.hit);
        laserImpactMesh.position.copy(tempVecB);
      } else {
        laserBeamMesh.visible = false;
        laserImpactMesh.visible = false;
      }
    } else {
      laserBeamMesh.visible = false;
      laserImpactMesh.visible = false;
    }
  }

  const preview = weaponsState?.ricochetPreview;
  if (ricochetLine && ricochetMarkers) {
    if (preview && preview.active && preview.segments.length > 0) {
      const posAttr = ricochetLine.geometry.attributes.position;
      const arr = posAttr.array;
      let vIdx = 0;

      // Draw bounce reflection segments (skip segment 0 if directly down camera ray so view stays crisp)
      const startSeg = preview.segments.length > 1 ? 1 : 0;
      for (let s = startSeg; s < preview.segments.length && vIdx + 1 < posAttr.count; s++) {
        const seg = preview.segments[s];
        if (s === startSeg) {
          arr[vIdx * 3] = seg.start.x;
          arr[vIdx * 3 + 1] = seg.start.y;
          arr[vIdx * 3 + 2] = seg.start.z;
          vIdx++;
        }
        arr[vIdx * 3] = seg.end.x;
        arr[vIdx * 3 + 1] = seg.end.y;
        arr[vIdx * 3 + 2] = seg.end.z;
        vIdx++;
      }

      if (vIdx >= 2) {
        posAttr.needsUpdate = true;
        ricochetLine.geometry.setDrawRange(0, vIdx);
        // Critical: recompute line distances so LineDashedMaterial draws crisp dashes!
        ricochetLine.computeLineDistances();
        ricochetLine.material.color.setHex(preview.selfHitRisk ? 0xff4d5a : 0x6be8ff);
        ricochetLine.visible = true;
      } else {
        ricochetLine.visible = false;
      }

      const bps = preview.bouncePoints || [];
      if (bps.length > 0) {
        for (let i = 0; i < ricochetMarkers.count; i++) {
          if (i < bps.length) {
            tempMatrix.makeTranslation(bps[i].x, bps[i].y, bps[i].z);
          } else {
            tempMatrix.makeScale(0, 0, 0);
          }
          ricochetMarkers.setMatrixAt(i, tempMatrix);
        }
        ricochetMarkers.material.color.setHex(preview.selfHitRisk ? 0xff4d5a : 0xffe066);
        ricochetMarkers.instanceMatrix.needsUpdate = true;
        ricochetMarkers.visible = true;
      } else {
        ricochetMarkers.visible = false;
      }
    } else {
      ricochetLine.visible = false;
      ricochetMarkers.visible = false;
    }
  }
}

function updateViewmodel(dt, playerState, weaponsState) {
  if (!viewmodelRoot || !weaponsState) return;
  const activeId = weaponsState.activeWeaponId || 'pistol';
  for (const [id, group] of Object.entries(viewmodelGroups)) {
    group.visible = id === activeId;
  }

  const moving = playerState && Math.hypot(playerState.vx || 0, playerState.vz || 0) > 0.25 && playerState.grounded;
  if (moving) fxTime += dt * 9;
  const bobX = moving ? Math.cos(fxTime * 0.5) * 0.015 : 0;
  const bobY = moving ? Math.abs(Math.sin(fxTime * 0.5)) * 0.016 : 0;
  const recoil = weaponsState.recoil || 0;
  const melee = weaponsState.meleeAnim || 0;

  viewmodelRoot.position.set(
    0.32 + bobX - (activeId === 'club' ? Math.sin(melee * Math.PI) * 0.28 : 0),
    -0.28 - bobY + (activeId === 'club' ? Math.sin(melee * Math.PI) * 0.1 : 0),
    -0.52 + recoil * 0.085 - (activeId === 'club' ? Math.sin(melee * Math.PI) * 0.16 : 0),
  );
  viewmodelRoot.rotation.set(
    recoil * 0.14 - (activeId === 'club' ? Math.sin(melee * Math.PI) * 0.85 : 0),
    activeId === 'club' ? Math.sin(melee * Math.PI) * 0.7 : 0,
    activeId === 'club' ? Math.sin(melee * Math.PI) * 0.5 : 0,
  );

  if (muzzleFlashMesh) {
    const showFlash = (weaponsState.muzzleFlash || 0) > 0 && activeId !== 'club' && activeId !== 'laser';
    muzzleFlashMesh.visible = showFlash;
    if (showFlash) {
      muzzleFlashMesh.rotation.z += dt * 30;
      const s = 0.8 + Math.random() * 0.6;
      muzzleFlashMesh.scale.set(s, s, s);
      muzzleFlashMesh.position.z = activeId === 'mg' ? -0.56 : -0.35;
    }
  }
}

export function rebuildLevel(levelData) {
  levelRef = levelData;
  if (!scene) return;
  clearCracks();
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
  updateCellCrackOverlay(floorIdx, gx, gz, info.tileType, floor.hp[cellIdx], floor.maxHp[cellIdx]);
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
  const adjCullDistSq = 24 * 24;
  let visible = 0;

  for (let f = 0; f < floorsChunks.length; f++) {
    const floorDiff = Math.abs(f - activeFloor);
    if (floorDiff > 1) {
      for (const entry of floorsChunks[f].values()) {
        entry.group.visible = false;
      }
      continue;
    }
    const maxDistSq = floorDiff === 0 ? cullDistSq : adjCullDistSq;
    for (const entry of floorsChunks[f].values()) {
      // Closest point on chunk AABB to player XZ so nearby chunks never pop prematurely
      const clampedX = Math.max(entry.minX, Math.min(entry.maxX, playerX));
      const clampedZ = Math.max(entry.minZ, Math.min(entry.maxZ, playerZ));
      const dx = playerX - clampedX;
      const dz = playerZ - clampedZ;
      const inRange = dx * dx + dz * dz <= maxDistSq;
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
    initFxSystems();

    window.addEventListener('resize', handleResize);
  }

  if (levelData) {
    rebuildLevel(levelData);
  }

  return { scene, camera, renderer };
}

export function update(dt, ctx = {}) {
  if (!renderer || !scene || !camera) return;

  const clampedDt = Math.min(Math.max(dt || 0.016, 0), 0.05);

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
  const lerpAlpha = Math.min(1, Math.max(0.01, clampedDt * 8));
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

  if (ctx.weaponEvents) {
    applyWeaponEvents(ctx.weaponEvents);
  }
  updateEntities(clampedDt, playerState, ctx.botsState, ctx.itemsState);
  updateParticles(clampedDt);
  updateTracers(ctx.weaponsState, ctx.botsState);
  updateLaserAndPreview(ctx.weaponsState);
  updateViewmodel(clampedDt, playerState, ctx.weaponsState);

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
  clearCracks();
  clearAllChunks();
  for (const pool of [entitySolidPool, entityGlowPool, entityShieldPool, entityGemPool, entityRingPool]) {
    if (pool) {
      pool.geometry.dispose();
      pool.material.dispose();
      pool.dispose();
    }
  }
  entitySolidPool = null;
  entityGlowPool = null;
  entityShieldPool = null;
  entityGemPool = null;
  entityRingPool = null;
  if (particleMesh) {
    particleMesh.geometry.dispose();
    particleMesh.material.dispose();
    particleMesh.dispose();
    particleMesh = null;
  }
  if (tracerMesh) {
    tracerMesh.geometry.dispose();
    tracerMesh.material.dispose();
    tracerMesh.dispose();
    tracerMesh = null;
  }
  if (laserBeamMesh) {
    laserBeamMesh.geometry.dispose();
    laserBeamMesh.material.dispose();
    laserBeamMesh = null;
  }
  if (laserImpactMesh) {
    laserImpactMesh.geometry.dispose();
    laserImpactMesh.material.dispose();
    laserImpactMesh = null;
  }
  if (ricochetLine) {
    ricochetLine.geometry.dispose();
    ricochetLine.material.dispose();
    ricochetLine = null;
  }
  if (ricochetMarkers) {
    ricochetMarkers.geometry.dispose();
    ricochetMarkers.material.dispose();
    ricochetMarkers.dispose();
    ricochetMarkers = null;
  }
  if (sharedGeometries) {
    Object.values(sharedGeometries).forEach((g) => g.dispose());
    sharedGeometries = null;
  }
  if (sharedMaterials) {
    for (const v of Object.values(sharedMaterials)) {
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
  viewmodelRoot = null;
  viewmodelGroups = {};
  muzzleFlashMesh = null;
}
