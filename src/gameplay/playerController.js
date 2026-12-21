/**
 * MazeOverdrive — FPS Player Controller & Collision Physics
 * Core physics are pure JS (no DOM/Three.js imports) so Node tests run directly.
 * Uses Three.js camera forward convention: (-sin(yaw), 0, -cos(yaw)).
 */

import {
  TILE,
  WORLD_METRICS,
  PLAYER_CONFIG,
  VERTICAL_CONFIG,
  FULL_WALL_TILES,
  getBalanceValue,
  getGlobalSpeedScale,
  setGlobalSpeedScale,
} from '../config/balanceConfig.js';
import { getActiveStairSurfaceY } from '../world/mazeGenerator.js';

const PITCH_LIMIT = Math.PI * 0.48;
const MAX_DT = 0.05;

let levelRef = null;
let state = createDefaultState();

// Input state (populated by bindDom or direct test injection)
const keys = new Set();
let pointerLocked = false;
let dragging = false;
let lastMouseX = 0;
let lastMouseY = 0;
let domEl = null;
let domCallbacks = null;
let boundAbort = null;
let interactConsumedKeyE = false;

function createDefaultState() {
  const standEye = getBalanceValue('PLAYER_CONFIG.standEyeHeight', PLAYER_CONFIG.standEyeHeight);
  const standH = getBalanceValue('PLAYER_CONFIG.standHeight', PLAYER_CONFIG.standHeight);
  const maxHp = getBalanceValue('PLAYER_CONFIG.maxHp', PLAYER_CONFIG.maxHp);
  return {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    floorIndex: 0,
    grounded: true,
    crouched: false,
    crouchToggle: false,
    eyeHeight: standEye,
    currentHeight: standH,
    bobPhase: 0,
    bobOffset: 0,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    hp: maxHp,
    maxHp,
    shield: 0,
    maxShield: 50,
    godMode: false,
    xp: 0,
    score: 0,
    dead: false,
    deathTilt: 0,
    screenShake: 0,
    lastHitTimer: 0,
    lastHitStrength: 1.0,
    lastHitSource: null,
    lastHitAngle: null,
    onLadder: false,
    activeLadderId: null,
    ladderCooldown: 0,
    ladderStepAcc: 0,
    fallingHole: null,
    pendingFall: null,
    stepDistAcc: 0,
    pendingStep: null,
    globalSpeedScale: getGlobalSpeedScale(),
  };
}

function getFloor(floorIdx) {
  return levelRef?.floors?.[floorIdx] ?? null;
}

function getCellAt(floor, gx, gz) {
  if (!floor || gx < 0 || gz < 0 || gx >= floor.w || gz >= floor.h) {
    return TILE.CONCRETE;
  }
  return floor.cells[gz * floor.w + gx];
}

function getCellBox(tileType, gx, gz, floorY) {
  const cs = WORLD_METRICS.cellSize;
  if (tileType === TILE.EMPTY) return null;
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

function resolveCircleVsBox(px, pz, radius, box) {
  const closestX = Math.max(box.minX, Math.min(box.maxX, px));
  const closestZ = Math.max(box.minZ, Math.min(box.maxZ, pz));
  const dx = px - closestX;
  const dz = pz - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) return null;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const nz = dz / dist;
    const push = radius - dist;
    return { x: px + nx * push, z: pz + nz * push, nx, nz };
  }

  // Center sits inside the box: eject along shallowest axis
  const left = px - box.minX;
  const right = box.maxX - px;
  const top = pz - box.minZ;
  const bottom = box.maxZ - pz;
  const minPen = Math.min(left, right, top, bottom);
  if (minPen === left) return { x: box.minX - radius, z: pz, nx: -1, nz: 0 };
  if (minPen === right) return { x: box.maxX + radius, z: pz, nx: 1, nz: 0 };
  if (minPen === top) return { x: px, z: box.minZ - radius, nx: 0, nz: -1 };
  return { x: px, z: box.maxZ + radius, nx: 0, nz: 1 };
}

/** P4.1a: hard clamp to the active floor bounds (radius-aware) + rescue to last valid position */
export function enforcePerimeter(floor, radius = PLAYER_CONFIG.radius) {
  const cs = WORLD_METRICS.cellSize;
  const b = floor?.activeBounds;
  if (!b) return false;
  // Outer ring cells (min/max) are perimeter walls: keep the circle fully inside the inner cells
  const minX = (b.minX + 1) * cs + radius;
  const maxX = b.maxX * cs - radius;
  const minZ = (b.minZ + 1) * cs + radius;
  const maxZ = b.maxZ * cs - radius;
  let clamped = false;
  if (!Number.isFinite(state.x) || !Number.isFinite(state.z)) {
    state.x = state.lastValidX ?? state.x;
    state.z = state.lastValidZ ?? state.z;
    return true;
  }
  if (state.x < minX) { state.x = minX; clamped = true; }
  else if (state.x > maxX) { state.x = maxX; clamped = true; }
  if (state.z < minZ) { state.z = minZ; clamped = true; }
  else if (state.z > maxZ) { state.z = maxZ; clamped = true; }
  // Rescue: if we ended up inside a full wall cell, return to last valid position
  const t = getCellAt(floor, Math.floor(state.x / cs), Math.floor(state.z / cs));
  if (t !== TILE.EMPTY) {
    const box = getCellBox(t, Math.floor(state.x / cs), Math.floor(state.z / cs), 0);
    if (box && box.isFullWall && state.lastValidX !== undefined) {
      state.x = state.lastValidX;
      state.z = state.lastValidZ;
      return true;
    }
  } else {
    state.lastValidX = state.x;
    state.lastValidZ = state.z;
  }
  return clamped;
}

function resolveHorizontalCollisions(floor, floorY, radius, stepUpTolerance) {
  const cs = WORLD_METRICS.cellSize;
  for (let pass = 0; pass < 2; pass++) {
    const cgx = Math.floor(state.x / cs);
    const cgz = Math.floor(state.z / cs);
    for (let gz = cgz - 1; gz <= cgz + 1; gz++) {
      for (let gx = cgx - 1; gx <= cgx + 1; gx++) {
        const tileType = getCellAt(floor, gx, gz);
        if (tileType === TILE.EMPTY) continue;
        const box = getCellBox(tileType, gx, gz, floorY);
        if (!box) continue;
        // Player clears half-walls & crates horizontally once feet are high enough
        if (!box.isFullWall && state.y >= box.topY - stepUpTolerance) continue;

        const res = resolveCircleVsBox(state.x, state.z, radius, box);
        if (!res) continue;
        state.x = res.x;
        state.z = res.z;

        // Remove velocity component pointing into wall normal for smooth wall sliding
        const vn = state.vx * res.nx + state.vz * res.nz;
        if (vn < 0) {
          state.vx -= vn * res.nx;
          state.vz -= vn * res.nz;
        }
      }
    }
  }
}

function computeSupportY(floor, floorY, radius, stepUpTolerance) {
  const cs = WORLD_METRICS.cellSize;
  const cgx = Math.floor(state.x / cs);
  const cgz = Math.floor(state.z / cs);
  let supportY = floorY;

  for (let gz = cgz - 1; gz <= cgz + 1; gz++) {
    for (let gx = cgx - 1; gx <= cgx + 1; gx++) {
      const tileType = getCellAt(floor, gx, gz);
      if (tileType !== TILE.HALF && tileType !== TILE.CRATE) continue;
      const box = getCellBox(tileType, gx, gz, floorY);
      if (!box) continue;
      const closestX = Math.max(box.minX, Math.min(box.maxX, state.x));
      const closestZ = Math.max(box.minZ, Math.min(box.maxZ, state.z));
      const dx = state.x - closestX;
      const dz = state.z - closestZ;
      if (dx * dx + dz * dz < radius * radius && box.topY <= state.y + stepUpTolerance) {
        if (box.topY > supportY) supportY = box.topY;
      }
    }
  }
  return supportY;
}

function canStandUp(floorY, standHeight) {
  return state.y + standHeight <= floorY + WORLD_METRICS.wallHeight + 1e-4;
}

function applyLookDelta(dx, dy) {
  const sens = getBalanceValue('PLAYER_CONFIG.mouseSensitivity', PLAYER_CONFIG.mouseSensitivity);
  state.yaw -= dx * sens;
  state.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, state.pitch - dy * sens));
}

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export function bindDom(element, callbacks = {}) {
  unbindDom();
  domEl = element;
  domCallbacks = callbacks;
  boundAbort = new AbortController();
  const { signal } = boundAbort;

  const onKeyDown = (e) => {
    if (isTypingTarget(e.target)) return;
    const code = e.code;

    if (code === 'Tab' || code === 'KeyM') {
      e.preventDefault();
      if (!e.repeat && domCallbacks?.onToggleOverview) domCallbacks.onToggleOverview();
      return;
    }

    if (code === 'Escape') {
      if (domCallbacks?.onEscape) domCallbacks.onEscape();
      return;
    }

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (code === 'KeyC' && !e.repeat && !e.ctrlKey && !e.altKey) {
      state.crouchToggle = !state.crouchToggle;
    }

    if (code === 'KeyE' && !e.repeat && !e.ctrlKey && !e.altKey && domCallbacks?.onInteract) {
      if (domCallbacks.onInteract()) {
        interactConsumedKeyE = true;
        return;
      }
    }

    if (code === 'Space' && !e.repeat) {
      state.jumpBufferTimer = getBalanceValue('PLAYER_CONFIG.jumpBufferTime', PLAYER_CONFIG.jumpBufferTime);
    }

    if (
      !e.repeat &&
      (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4') &&
      domCallbacks?.onSelectSlot
    ) {
      domCallbacks.onSelectSlot(Number(code.slice(5)));
    }

    keys.add(code);
  };

  const onKeyUp = (e) => {
    if (e.code === 'KeyE') interactConsumedKeyE = false;
    keys.delete(e.code);
  };

  const onBlur = () => {
    keys.clear();
    dragging = false;
    interactConsumedKeyE = false;
    if (domCallbacks?.onFireEnd) domCallbacks.onFireEnd();
  };

  const onMouseMove = (e) => {
    if (domCallbacks?.isPaused && domCallbacks.isPaused()) return;
    if (pointerLocked) {
      applyLookDelta(e.movementX || 0, e.movementY || 0);
    } else if (dragging) {
      applyLookDelta(e.clientX - lastMouseX, e.clientY - lastMouseY);
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    }
  };

  const onMouseDown = (e) => {
    if (domCallbacks?.isPaused && domCallbacks.isPaused()) return;
    if (e.button === 0) {
      if (domCallbacks?.onFireStart) domCallbacks.onFireStart();
    } else if (e.button === 2) {
      dragging = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    }
  };

  const onMouseUp = (e) => {
    if (e.button === 0) {
      if (domCallbacks?.onFireEnd) domCallbacks.onFireEnd();
    } else if (e.button === 2) {
      dragging = false;
    }
  };

  const onWheel = (e) => {
    if (isTypingTarget(e.target)) return;
    if (domCallbacks?.isPaused && domCallbacks.isPaused()) return;
    if (domCallbacks?.onCycleWeapon && e.deltaY !== 0) {
      domCallbacks.onCycleWeapon(Math.sign(e.deltaY));
    }
  };

  const onContextMenu = (e) => {
    e.preventDefault();
  };

  const onPointerLockChange = () => {
    pointerLocked = document.pointerLockElement === domEl;
    if (domCallbacks?.onPointerLockChange) domCallbacks.onPointerLockChange(pointerLocked);
  };

  window.addEventListener('keydown', onKeyDown, { signal });
  window.addEventListener('keyup', onKeyUp, { signal });
  window.addEventListener('blur', onBlur, { signal });
  window.addEventListener('mousemove', onMouseMove, { signal });
  window.addEventListener('wheel', onWheel, { signal, passive: true });
  if (domEl) {
    domEl.addEventListener('mousedown', onMouseDown, { signal });
    domEl.addEventListener('contextmenu', onContextMenu, { signal });
  }
  window.addEventListener('mouseup', onMouseUp, { signal });
  document.addEventListener('pointerlockchange', onPointerLockChange, { signal });
}

export function unbindDom() {
  if (boundAbort) {
    boundAbort.abort();
    boundAbort = null;
  }
  keys.clear();
  dragging = false;
  interactConsumedKeyE = false;
  pointerLocked = false;
  domEl = null;
  domCallbacks = null;
}

export function requestLock() {
  if (!domEl || typeof domEl.requestPointerLock !== 'function') return;
  try {
    const res = domEl.requestPointerLock();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {});
    }
  } catch {
    // Graceful fallback when pointer lock is unavailable (e.g. headless browser)
  }
}

export function exitLock() {
  if (typeof document !== 'undefined' && document.pointerLockElement && typeof document.exitPointerLock === 'function') {
    try {
      document.exitPointerLock();
    } catch {
      // Ignore
    }
  }
}

export function isPointerLocked() {
  return pointerLocked;
}

export function clearInputs() {
  keys.clear();
  dragging = false;
  interactConsumedKeyE = false;
}

export function setKeyState(code, down) {
  if (down) keys.add(code);
  else keys.delete(code);
}

export function triggerJump() {
  state.jumpBufferTimer = getBalanceValue('PLAYER_CONFIG.jumpBufferTime', PLAYER_CONFIG.jumpBufferTime);
}

export function init(levelData, opts = {}) {
  levelRef = levelData;
  state = createDefaultState();

  if (opts.globalSpeedScale !== undefined) {
    state.globalSpeedScale = setGlobalSpeedScale(opts.globalSpeedScale);
  }
  if (levelData?.spawn) {
    state.x = levelData.spawn.x;
    state.y = levelData.spawn.y ?? 0;
    state.z = levelData.spawn.z;
    state.yaw = levelData.spawn.yaw ?? 0;
    state.floorIndex = levelData.spawn.floorIndex ?? 0;
  }
  keys.clear();
  return getState();
}

function findActiveStairSurface(px, pz, py, radius, stepUpTolerance) {
  const list = levelRef?.switchStairs;
  if (!Array.isArray(list)) return null;
  let best = null;
  for (const sw of list) {
    if (!sw?.active) continue;
    const y = getActiveStairSurfaceY(sw, px, pz, radius);
    if (y === null) continue;
    const bY = sw.bottomY ?? sw.fromFloor * WORLD_METRICS.floorHeight;
    if (py < bY - 0.15) continue;
    if (y > py + stepUpTolerance) continue;
    if (!best || y > best.y) {
      best = { sw, y };
    }
  }
  return best;
}

function decayTimersAndDeath(clampedDt) {
  if (state.lastHitTimer > 0) {
    state.lastHitTimer = Math.max(0, state.lastHitTimer - clampedDt);
    if (state.lastHitTimer === 0) {
      state.lastHitSource = null;
      state.lastHitAngle = null;
    }
  }
  if (state.screenShake > 0) {
    state.screenShake = Math.max(0, state.screenShake - clampedDt * 2.2);
  }
  if (state.dead) {
    state.deathTilt += (0.52 - state.deathTilt) * Math.min(1, clampedDt * 6.0);
    state.eyeHeight += (0.45 - state.eyeHeight) * Math.min(1, clampedDt * 6.0);
  } else if (state.deathTilt !== 0) {
    state.deathTilt = 0;
  }
}

export function update(dt, ctx = {}) {
  if (!levelRef) return state;
  if (ctx.paused) return state;

  const clampedDt = Math.min(Math.max(dt || 0, 0), MAX_DT);
  if (clampedDt === 0) return state;

  state.globalSpeedScale = getGlobalSpeedScale();
  const effectiveDt = clampedDt * state.globalSpeedScale;
  const fh = WORLD_METRICS.floorHeight;
  const cs = WORLD_METRICS.cellSize;

  const radius = getBalanceValue('PLAYER_CONFIG.radius', PLAYER_CONFIG.radius);
  const standHeight = getBalanceValue('PLAYER_CONFIG.standHeight', PLAYER_CONFIG.standHeight);
  const crouchHeight = getBalanceValue('PLAYER_CONFIG.crouchHeight', PLAYER_CONFIG.crouchHeight);
  const standEye = getBalanceValue('PLAYER_CONFIG.standEyeHeight', PLAYER_CONFIG.standEyeHeight);
  const crouchEye = getBalanceValue('PLAYER_CONFIG.crouchEyeHeight', PLAYER_CONFIG.crouchEyeHeight);
  const walkSpeed = getBalanceValue('PLAYER_CONFIG.walkSpeed', PLAYER_CONFIG.walkSpeed);
  const crouchSpeed = getBalanceValue('PLAYER_CONFIG.crouchSpeed', PLAYER_CONFIG.crouchSpeed);
  const jumpVelocity = getBalanceValue('PLAYER_CONFIG.jumpVelocity', PLAYER_CONFIG.jumpVelocity);
  const gravity = getBalanceValue('PLAYER_CONFIG.gravity', PLAYER_CONFIG.gravity);
  const stepUpTolerance = getBalanceValue('PLAYER_CONFIG.stepUpTolerance', PLAYER_CONFIG.stepUpTolerance);
  const stairStepUpTolerance = getBalanceValue('VERTICAL_CONFIG.stairStepUpTolerance', VERTICAL_CONFIG.stairStepUpTolerance);
  const coyoteTime = getBalanceValue('PLAYER_CONFIG.coyoteTime', PLAYER_CONFIG.coyoteTime);
  const eyeLerpSpeed = getBalanceValue('PLAYER_CONFIG.eyeLerpSpeed', PLAYER_CONFIG.eyeLerpSpeed);
  const turnKeySpeed = getBalanceValue('PLAYER_CONFIG.turnKeySpeed', PLAYER_CONFIG.turnKeySpeed);
  const headBobAmp = getBalanceValue('PLAYER_CONFIG.headBobAmp', PLAYER_CONFIG.headBobAmp);
  const headBobFreq = getBalanceValue('PLAYER_CONFIG.headBobFreq', PLAYER_CONFIG.headBobFreq);
  const ladderClimbSpeed = getBalanceValue('VERTICAL_CONFIG.ladderClimbSpeed', VERTICAL_CONFIG.ladderClimbSpeed);
  const ladderInteractRadius = getBalanceValue('VERTICAL_CONFIG.ladderInteractRadius', VERTICAL_CONFIG.ladderInteractRadius);
  const ladderStepInterval = getBalanceValue('VERTICAL_CONFIG.ladderStepInterval', VERTICAL_CONFIG.ladderStepInterval);
  const ladderDismountCooldown = getBalanceValue('VERTICAL_CONFIG.ladderDismountCooldown', VERTICAL_CONFIG.ladderDismountCooldown);
  const holeTriggerRadius = getBalanceValue('VERTICAL_CONFIG.holeTriggerRadius', VERTICAL_CONFIG.holeTriggerRadius);

  const input = ctx.input || null;
  const pressed = (code) => (input ? Boolean(input[code]) : keys.has(code));

  if (state.ladderCooldown > 0) {
    state.ladderCooldown = Math.max(0, state.ladderCooldown - clampedDt);
  }

  // Optional Q/E smooth turn fallback (skip E if it consumed a switch interaction)
  const turnLeft = pressed('KeyQ');
  const turnRight = pressed('KeyE') && !interactConsumedKeyE;
  if (turnLeft && !turnRight) state.yaw += turnKeySpeed * clampedDt;
  if (turnRight && !turnLeft) state.yaw -= turnKeySpeed * clampedDt;

  // Ladder mount check
  const ladders = Array.isArray(levelRef.ladders) ? levelRef.ladders : [];
  const wantsUpKey = pressed('KeyW') || pressed('ArrowUp') || pressed('Space') || Boolean(input?.jump);
  const wantsDownKey =
    pressed('KeyS') || pressed('ArrowDown') || pressed('ControlLeft') || pressed('ControlRight') ||
    pressed('KeyC') || Boolean(input?.crouch);

  if (!state.onLadder && !state.fallingHole && state.ladderCooldown <= 0 && ladders.length > 0) {
    for (const ladder of ladders) {
      const dist = Math.hypot(ladder.x - state.x, ladder.z - state.z);
      if (state.floorIndex === ladder.fromFloor && dist <= ladderInteractRadius) {
        if (wantsUpKey && (dist <= 0.85 || pressed('KeyW') || pressed('ArrowUp'))) {
          state.onLadder = true;
          state.activeLadderId = ladder.id;
          state.grounded = false;
          state.vy = 0;
          state.vx = 0;
          state.vz = 0;
          state.ladderStepAcc = 0;
          break;
        }
      } else if (state.floorIndex === ladder.toFloor && dist <= 0.78) {
        if (dist <= 0.65 || wantsDownKey || (state.pitch < -0.35 && (pressed('KeyW') || pressed('ArrowUp')))) {
          state.onLadder = true;
          state.activeLadderId = ladder.id;
          state.grounded = false;
          state.vy = 0;
          state.vx = 0;
          state.vz = 0;
          state.ladderStepAcc = 0;
          break;
        }
      }
    }
  }

  // While climbing ladder: vertical movement, gentle shaft centering, safe top/bottom dismount
  if (state.onLadder) {
    const ladder = ladders.find((l) => l.id === state.activeLadderId);
    if (!ladder) {
      state.onLadder = false;
      state.activeLadderId = null;
    } else {
      let climbDir = 0;
      if (pressed('KeyW') || pressed('ArrowUp')) {
        climbDir += state.pitch < -0.45 ? -1 : 1;
      }
      if (pressed('Space') || input?.jump) climbDir += 1;
      if (wantsDownKey) climbDir -= 1;
      climbDir = Math.max(-1, Math.min(1, climbDir));

      const prevY = state.y;
      const bY = ladder.bottomY ?? ladder.fromFloor * fh;
      const tY = ladder.topY ?? ladder.toFloor * fh;
      state.y += climbDir * ladderClimbSpeed * effectiveDt;
      state.vx = 0;
      state.vy = climbDir * ladderClimbSpeed;
      state.vz = 0;

      const adx = ladder.attachDir?.dx ?? 1;
      const adz = ladder.attachDir?.dz ?? 0;
      const targetX = ladder.x - adx * 0.22;
      const targetZ = ladder.z - adz * 0.22;
      const pull = Math.min(1, clampedDt * 8.0);
      state.x += (targetX - state.x) * pull;
      state.z += (targetZ - state.z) * pull;

      state.floorIndex = state.y >= bY + fh * 0.55 ? ladder.toFloor : ladder.fromFloor;
      state.eyeHeight += (standEye - state.eyeHeight) * Math.min(1, eyeLerpSpeed * clampedDt);
      state.currentHeight = standHeight;
      state.bobOffset *= Math.max(0, 1 - 12 * clampedDt);

      state.ladderStepAcc += Math.abs(state.y - prevY);
      if (state.ladderStepAcc >= ladderStepInterval) {
        state.ladderStepAcc -= ladderStepInterval;
        state.pendingStep = { crouched: false, ladder: true, x: state.x, y: state.y, z: state.z };
      }

      if (state.y >= tY) {
        state.y = tY;
        state.floorIndex = ladder.toFloor;
        state.x = ladder.x - adx * 0.65;
        state.z = ladder.z - adz * 0.65;
        state.onLadder = false;
        state.activeLadderId = null;
        state.grounded = true;
        state.vy = 0;
        state.ladderCooldown = ladderDismountCooldown;
      } else if (state.y <= bY && (climbDir < 0 || pressed('KeyA') || pressed('KeyD'))) {
        state.y = bY;
        state.floorIndex = ladder.fromFloor;
        state.onLadder = false;
        state.activeLadderId = null;
        state.grounded = true;
        state.vy = 0;
        state.ladderCooldown = ladderDismountCooldown;
      }

      decayTimersAndDeath(clampedDt);
      return state;
    }
  }

  let floor = getFloor(state.floorIndex);
  let floorY = state.floorIndex * fh;

  if (input && input.jump) {
    state.jumpBufferTimer = getBalanceValue('PLAYER_CONFIG.jumpBufferTime', PLAYER_CONFIG.jumpBufferTime);
  }

  // Crouch (Ctrl hold OR C toggle); verify ceiling clearance before standing back up
  const holdCrouch = pressed('ControlLeft') || pressed('ControlRight');
  const wantsCrouch = input?.crouch !== undefined ? Boolean(input.crouch) : holdCrouch || state.crouchToggle;
  if (wantsCrouch) {
    state.crouched = true;
  } else if (canStandUp(floorY, standHeight)) {
    state.crouched = false;
  }

  state.currentHeight = state.crouched ? crouchHeight : standHeight;
  const targetEye = state.crouched ? crouchEye : standEye;
  state.eyeHeight += (targetEye - state.eyeHeight) * Math.min(1, eyeLerpSpeed * clampedDt);

  // Horizontal movement in Three.js yaw basis: forward = (-sin(yaw), -cos(yaw)), right = (cos(yaw), -sin(yaw))
  let moveF = 0;
  let moveR = 0;
  if (pressed('KeyW') || pressed('ArrowUp')) moveF += 1;
  if (pressed('KeyS') || pressed('ArrowDown')) moveF -= 1;
  if (pressed('KeyD') || pressed('ArrowRight')) moveR += 1;
  if (pressed('KeyA') || pressed('ArrowLeft')) moveR -= 1;

  const moveLen = Math.hypot(moveF, moveR);
  if (moveLen > 0) {
    moveF /= moveLen;
    moveR /= moveLen;
  }

  const speed = state.crouched ? crouchSpeed : walkSpeed;
  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  state.vx = (-sinY * moveF + cosY * moveR) * speed;
  state.vz = (-cosY * moveF - sinY * moveR) * speed;

  // Move horizontally in substeps (anti tunnelling) + resolve wall/half-wall/crate collisions
  const moveDx = state.vx * effectiveDt;
  const moveDz = state.vz * effectiveDt;
  const subSteps = Math.max(1, Math.min(8, Math.ceil(Math.hypot(moveDx, moveDz) / Math.max(0.05, radius * 0.5))));
  for (let si = 0; si < subSteps; si++) {
    state.x += moveDx / subSteps;
    state.z += moveDz / subSteps;

    if (state.fallingHole) {
      const h = state.fallingHole;
      const bY = h.bottomY ?? h.toFloor * fh;
      if (state.y > bY + WORLD_METRICS.wallHeight - state.currentHeight) {
        // Softly clamp XZ inside shaft opening while passing through slab
        const minX = h.gx * cs + radius;
        const maxX = (h.gx + 1) * cs - radius;
        const minZ = h.gz * cs + radius;
        const maxZ = (h.gz + 1) * cs - radius;
        state.x = Math.max(minX, Math.min(maxX, state.x));
        state.z = Math.max(minZ, Math.min(maxZ, state.z));
      } else {
        resolveHorizontalCollisions(floor, floorY, radius, stepUpTolerance);
      }
    } else {
      const preStair = findActiveStairSurface(state.x, state.z, state.y, radius, stairStepUpTolerance);
      resolveHorizontalCollisions(floor, floorY, radius, preStair ? stairStepUpTolerance : stepUpTolerance);
    }
    if (!state.fallingHole) enforcePerimeter(floor, radius);
  }

  // Check fall-hole trigger when grounded/low on upper floor
  if (!state.fallingHole && Array.isArray(levelRef.holes)) {
    for (const hole of levelRef.holes) {
      if (hole.fromFloor !== state.floorIndex) continue;
      const d = Math.hypot(hole.x - state.x, hole.z - state.z);
      if (d <= holeTriggerRadius && state.y <= floorY + 0.15) {
        state.fallingHole = hole;
        state.grounded = false;
        break;
      }
    }
  }

  // Jump buffering & coyote time
  if (state.grounded && !state.fallingHole) state.coyoteTimer = coyoteTime;
  else state.coyoteTimer = Math.max(0, state.coyoteTimer - clampedDt);

  state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - clampedDt);

  if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0 && !state.fallingHole) {
    state.vy = jumpVelocity;
    state.grounded = false;
    state.coyoteTimer = 0;
    state.jumpBufferTimer = 0;
  }

  // Vertical integration + stair/hole/half-wall support + ceiling clamp
  state.vy -= gravity * effectiveDt;
  state.y += state.vy * effectiveDt;

  const activeStair = !state.fallingHole
    ? findActiveStairSurface(state.x, state.z, state.y, radius, stairStepUpTolerance)
    : null;

  let ceilingY = floorY + WORLD_METRICS.wallHeight - state.currentHeight;
  if (state.fallingHole) {
    ceilingY = (state.fallingHole.topY ?? floorY) + WORLD_METRICS.wallHeight - state.currentHeight;
  } else if (activeStair) {
    const swTop = activeStair.sw.topY ?? activeStair.sw.toFloor * fh;
    ceilingY = swTop + WORLD_METRICS.wallHeight - state.currentHeight;
  }

  if (state.y > ceilingY) {
    state.y = ceilingY;
    if (state.vy > 0) state.vy = 0;
  }

  // Compute floor support height
  let supportY = floorY;
  if (state.fallingHole) {
    const hole = state.fallingHole;
    const bY = hole.bottomY ?? hole.toFloor * fh;
    const tY = hole.topY ?? hole.fromFloor * fh;
    supportY = bY;
    if (state.y < tY - 0.75) {
      state.floorIndex = hole.toFloor;
      floor = getFloor(state.floorIndex);
      floorY = state.floorIndex * fh;
    }
  } else {
    supportY = computeSupportY(floor, floorY, radius, stepUpTolerance);
    if (activeStair) {
      const sw = activeStair.sw;
      const bY = sw.bottomY ?? sw.fromFloor * fh;
      const tY = sw.topY ?? sw.toFloor * fh;
      supportY = activeStair.y >= tY - 0.05 ? tY : activeStair.y;
      const nextFloor = Math.max(state.y, activeStair.y) >= bY + fh * 0.55 ? sw.toFloor : sw.fromFloor;
      if (nextFloor !== state.floorIndex) {
        state.floorIndex = nextFloor;
        floor = getFloor(state.floorIndex);
        floorY = state.floorIndex * fh;
      }
    }
  }

  if (state.y <= supportY) {
    state.y = supportY;
    state.vy = 0;
    state.grounded = true;
    if (state.fallingHole) {
      const hole = state.fallingHole;
      state.floorIndex = hole.toFloor;
      state.pendingFall = {
        fromFloor: hole.fromFloor,
        toFloor: hole.toFloor,
        damage: getBalanceValue('VERTICAL_CONFIG.holeFallDamage', VERTICAL_CONFIG.holeFallDamage),
        x: state.x,
        y: state.y,
        z: state.z,
      };
      state.fallingHole = null;
    }
  } else {
    state.grounded = false;
  }

  // Head bob & footstep trigger
  const horizSpeed = Math.hypot(state.vx, state.vz);
  if (state.grounded && horizSpeed > 0.2) {
    state.bobPhase += headBobFreq * (horizSpeed / walkSpeed) * effectiveDt;
    const amp = state.crouched ? headBobAmp * 0.55 : headBobAmp;
    state.bobOffset = Math.sin(state.bobPhase) * amp;
    state.stepDistAcc += horizSpeed * effectiveDt;
    const stepStride = state.crouched ? 1.55 : 2.15;
    if (state.stepDistAcc >= stepStride) {
      state.stepDistAcc -= stepStride;
      state.pendingStep = { crouched: state.crouched, x: state.x, y: state.y, z: state.z };
    }
  } else {
    state.bobOffset *= Math.max(0, 1 - 12 * clampedDt);
  }

  decayTimersAndDeath(clampedDt);
  return state;
}

/** Cylinder separation for bots & static spawner terminals, re-clamping player to walls */
export function resolveEntityCollisions(entities = []) {
  if (!levelRef) return;
  const playerRadius = getBalanceValue('PLAYER_CONFIG.radius', PLAYER_CONFIG.radius);
  const stepUpTolerance = getBalanceValue('PLAYER_CONFIG.stepUpTolerance', PLAYER_CONFIG.stepUpTolerance);
  let moved = false;

  for (const ent of entities) {
    if (!ent || ent.alive === false || ent.floorIndex !== state.floorIndex) continue;
    const minDist = playerRadius + (ent.radius ?? 0.4);
    const dx = state.x - ent.x;
    const dz = state.z - ent.z;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist) continue;

    let nx = 1;
    let nz = 0;
    let dist = 0;
    if (distSq > 1e-8) {
      dist = Math.sqrt(distSq);
      nx = dx / dist;
      nz = dz / dist;
    }
    const overlap = minDist - dist;
    if (ent.static) {
      state.x += nx * overlap;
      state.z += nz * overlap;
    } else {
      state.x += nx * overlap * 0.55;
      state.z += nz * overlap * 0.55;
      ent.x -= nx * overlap * 0.45;
      ent.z -= nz * overlap * 0.45;
    }
    moved = true;
  }

  if (moved) {
    const floor = getFloor(state.floorIndex);
    const floorY = state.floorIndex * WORLD_METRICS.floorHeight;
    resolveHorizontalCollisions(floor, floorY, playerRadius, stepUpTolerance);
  }
}

export function applyDamage(amount, meta = {}) {
  if (state.godMode) {
    return { applied: 0, hp: state.hp, shield: state.shield, zeroHp: false, blocked: 'godMode' };
  }
  const dmg = Math.max(0, Number(amount) || 0);
  if (dmg <= 0) return { applied: 0, hp: state.hp, shield: state.shield, zeroHp: state.hp <= 0 };

  let rem = dmg;
  if (state.shield > 0) {
    const absorbed = Math.min(state.shield, rem);
    state.shield -= absorbed;
    rem -= absorbed;
  }
  state.hp = Math.max(0, state.hp - rem);
  state.lastHitTimer = getBalanceValue('WEAPONS_CONFIG.hitFlashDuration', 0.52);
  state.lastHitStrength = Math.min(1.0, 0.72 + dmg * 0.024);
  state.lastHitSource = meta.source || 'damage';

  if (meta.origin && Number.isFinite(meta.origin.x) && Number.isFinite(meta.origin.z)) {
    const tx = meta.origin.x - state.x;
    const tz = meta.origin.z - state.z;
    const fwdX = -Math.sin(state.yaw);
    const fwdZ = -Math.cos(state.yaw);
    const rightX = Math.cos(state.yaw);
    const rightZ = -Math.sin(state.yaw);
    const fDot = tx * fwdX + tz * fwdZ;
    const rDot = tx * rightX + tz * rightZ;
    state.lastHitAngle = Math.atan2(rDot, fDot);
  } else {
    state.lastHitAngle = null;
  }

  state.screenShake = Math.min(0.55, Math.max(state.screenShake, 0.14 + dmg * 0.018));
  if (state.hp <= 0) {
    state.dead = true;
  }
  return { applied: dmg, hp: state.hp, shield: state.shield, zeroHp: state.hp <= 0 };
}

export function setGodMode(enabled) {
  state.godMode = Boolean(enabled);
  return state.godMode;
}

export function isGodMode() {
  return Boolean(state.godMode);
}

export function heal(amount) {
  const a = Math.max(0, Number(amount) || 0);
  if (a <= 0 || state.hp >= state.maxHp) return 0;
  const before = state.hp;
  state.hp = Math.min(state.maxHp, state.hp + a);
  return state.hp - before;
}

export function addShield(amount, cap = 50) {
  const a = Math.max(0, Number(amount) || 0);
  const maxS = Math.max(state.maxShield || 50, cap || 50);
  state.maxShield = maxS;
  if (a <= 0 || state.shield >= maxS) return 0;
  const before = state.shield;
  state.shield = Math.min(maxS, state.shield + a);
  return state.shield - before;
}

export function addXp(amount, scoreBonus = null) {
  const base = Math.max(0, Number(amount) || 0);
  const scaled = Math.round(base * getGlobalSpeedScale());
  state.xp += scaled;
  state.score += scoreBonus !== null ? Math.round(scoreBonus * getGlobalSpeedScale()) : scaled;
  return scaled;
}

export function triggerScreenShake(intensity = 0.25) {
  state.screenShake = Math.min(0.6, Math.max(state.screenShake, Number(intensity) || 0));
}

export function setDead(isDead) {
  state.dead = Boolean(isDead);
  if (!state.dead) {
    state.deathTilt = 0;
  }
}

export function consumeStepEvent() {
  const ev = state.pendingStep;
  state.pendingStep = null;
  return ev;
}

export function consumeFallEvent() {
  const ev = state.pendingFall;
  state.pendingFall = null;
  return ev;
}

export function resetHp() {
  state.hp = state.maxHp;
  state.dead = false;
  state.deathTilt = 0;
  state.lastHitTimer = 0;
  state.lastHitStrength = 1.0;
  state.lastHitSource = null;
  state.lastHitAngle = null;
  state.screenShake = 0;
  return state.hp;
}

/** Exact Three.js YXZ camera aim ray matching syncCamera() */
export function getAimRay() {
  const cosPitch = Math.cos(state.pitch);
  return {
    origin: {
      x: state.x,
      y: state.y + state.eyeHeight + state.bobOffset,
      z: state.z,
    },
    dir: {
      x: -Math.sin(state.yaw) * cosPitch,
      y: Math.sin(state.pitch),
      z: -Math.cos(state.yaw) * cosPitch,
    },
  };
}

export function syncCamera(camera) {
  if (!camera) return;
  const sx = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 0.28 : 0;
  const sy = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 0.22 : 0;
  camera.position.set(state.x + sx, state.y + state.eyeHeight + state.bobOffset + sy, state.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(state.pitch, state.yaw, state.deathTilt || 0);
}

export function getState() {
  return { ...state };
}

export function getStanceLabel() {
  if (state.dead) return 'TOT';
  if (state.onLadder) return 'KLETTERT';
  if (!state.grounded) return 'SPRUNG';
  if (state.crouched) return 'GEDUCKT';
  return 'STEHEND';
}

// Module lifecycle contract
export function exportState() {
  return { ...state };
}

export function importState(saved) {
  if (!saved || typeof saved !== 'object') return getState();
  state = {
    ...createDefaultState(),
    ...saved,
  };
  if (typeof saved.globalSpeedScale === 'number') {
    state.globalSpeedScale = setGlobalSpeedScale(saved.globalSpeedScale);
  }
  return getState();
}
