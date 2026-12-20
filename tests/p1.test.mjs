import test from 'node:test';
import assert from 'node:assert/strict';

import * as balanceConfig from '../src/config/balanceConfig.js';
import * as mazeGenerator from '../src/world/mazeGenerator.js';
import * as playerController from '../src/gameplay/playerController.js';

function countReachableEmpty(floor, spawnGx, spawnGz) {
  const { w, h, cells } = floor;
  const visited = new Uint8Array(w * h);
  const queue = [];
  const start = spawnGz * w + spawnGx;
  if (cells[start] !== balanceConfig.TILE.EMPTY) return { totalEmpty: -1, reachable: 0 };

  visited[start] = 1;
  queue.push(start);
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const gx = cur % w;
    const gz = (cur - gx) / w;
    const neighbors = [
      gx > 0 ? cur - 1 : -1,
      gx < w - 1 ? cur + 1 : -1,
      gz > 0 ? cur - w : -1,
      gz < h - 1 ? cur + w : -1,
    ];
    for (const n of neighbors) {
      if (n >= 0 && !visited[n] && cells[n] === balanceConfig.TILE.EMPTY) {
        visited[n] = 1;
        queue.push(n);
      }
    }
  }

  let totalEmpty = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === balanceConfig.TILE.EMPTY) totalEmpty++;
  }
  return { totalEmpty, reachable: queue.length };
}

test('balanceConfig exposes 10 worlds, 3 floor palettes, wall HP, and live DEV_OVERRIDES', () => {
  assert.equal(Object.keys(balanceConfig.WORLDS).length, 10);
  assert.equal(balanceConfig.FLOOR_COLORS.length, 3);
  assert.equal(balanceConfig.FLOOR_COLORS[0].label, 'E1');
  assert.equal(balanceConfig.FLOOR_COLORS[1].label, 'E2');
  assert.equal(balanceConfig.FLOOR_COLORS[2].label, 'E3');
  assert.equal(balanceConfig.WALL_HP.brick, 60);
  assert.equal(balanceConfig.WALL_HP.soft, 25);
  assert.equal(balanceConfig.WALL_HP.basalt, 150);
  assert.equal(balanceConfig.WALL_HP.concrete, Infinity);

  // Live override + lifecycle round-trip
  balanceConfig.init({ 'WALL_HP.brick': 95 });
  assert.equal(balanceConfig.getBalanceValue('WALL_HP.brick'), 95);
  assert.equal(balanceConfig.getWallMaxHp(balanceConfig.TILE.BRICK), 95);
  balanceConfig.setGlobalSpeedScale(0.5); // clamped to >= 1.0
  assert.equal(balanceConfig.getGlobalSpeedScale(), 1.0);
  balanceConfig.setGlobalSpeedScale(1.8);
  const exported = balanceConfig.exportState();
  balanceConfig.init({});
  balanceConfig.setGlobalSpeedScale(1.0);
  balanceConfig.importState(exported);
  assert.equal(balanceConfig.getBalanceValue('WALL_HP.brick'), 95);
  assert.equal(balanceConfig.getGlobalSpeedScale(), 1.8);
  // Reset cleanly for subsequent tests
  balanceConfig.init({});
  balanceConfig.setGlobalSpeedScale(1.0);
});

test('mazeGenerator is deterministic for identical seeds and distinct across seeds', () => {
  const a = mazeGenerator.generateLevel({ worldId: 1, level: 1, seed: 'W01-L001' });
  const b = mazeGenerator.generateLevel({ worldId: 1, level: 1, seed: 'W01-L001' });
  const c = mazeGenerator.generateLevel({ worldId: 1, level: 1, seed: 'W01-L002' });
  const d = mazeGenerator.generateLevel({ worldId: 1, level: 1, seed: '#A7F29' });

  assert.deepEqual(a.floors[0].cells, b.floors[0].cells);
  assert.deepEqual(a.floors[0].hp, b.floors[0].hp);
  assert.deepEqual(a.spawn, b.spawn);

  assert.notDeepEqual(a.floors[0].cells, c.floors[0].cells);
  assert.notDeepEqual(a.floors[0].cells, d.floors[0].cells);
});

test('mazeGenerator builds valid 20x20 (+5/level) layout with perimeter, materials, halls, 8 cores, exit, and 100% BFS reachability (W01-L001..L020)', () => {
  const { TILE } = balanceConfig;
  for (let lv = 1; lv <= 20; lv++) {
    const seed = mazeGenerator.formatCampaignSeed(1, lv);
    const data = mazeGenerator.generateLevel({ worldId: 1, level: lv, seed });
    const floor = data.floors[0];
    const expectedSize = Math.min(65, 20 + (lv - 1) * 5);

    assert.equal(floor.w, expectedSize, `${seed}: width should be ${expectedSize}`);
    assert.equal(floor.h, expectedSize, `${seed}: height should be ${expectedSize}`);

    // 100% CONCRETE perimeter
    for (let x = 0; x < floor.w; x++) {
      assert.equal(floor.cells[x], TILE.CONCRETE, `${seed}: top border`);
      assert.equal(floor.cells[(floor.h - 1) * floor.w + x], TILE.CONCRETE, `${seed}: bottom border`);
    }
    for (let z = 0; z < floor.h; z++) {
      assert.equal(floor.cells[z * floor.w], TILE.CONCRETE, `${seed}: left border`);
      assert.equal(floor.cells[z * floor.w + (floor.w - 1)], TILE.CONCRETE, `${seed}: right border`);
    }

    // Required room count and material presence (scaled proportionally for 20x20+)
    assert.ok(data.rooms.length >= 2, `${seed}: expected multiple halls, got ${data.rooms.length}`);
    const counts = new Map();
    for (let i = 0; i < floor.cells.length; i++) {
      const t = floor.cells[i];
      counts.set(t, (counts.get(t) || 0) + 1);
    }
    assert.ok((counts.get(TILE.EMPTY) || 0) >= 80, `${seed}: enough walkable area`);
    assert.ok((counts.get(TILE.CONCRETE) || 0) >= 70, `${seed}: concrete present`);
    assert.ok((counts.get(TILE.BRICK) || 0) >= 1, `${seed}: brick present`);
    assert.ok((counts.get(TILE.SOFT) || 0) >= 1, `${seed}: soft present`);
    assert.ok((counts.get(TILE.BASALT) || 0) >= 1, `${seed}: basalt present`);
    assert.ok((counts.get(TILE.HALF) || 0) >= 4, `${seed}: half-cover present`);

    // 8 distinct core candidates + exit portal (on top floor in multi-floor levels)
    assert.equal(data.candidateCoreSpawns.length, 8, `${seed}: must provide 8 core spawns`);
    const exitFloor = data.floors[data.exit.floorIndex ?? 0];
    assert.ok(data.exit && exitFloor.cells[data.exit.gz * exitFloor.w + data.exit.gx] === TILE.EMPTY, `${seed}: exit must be on EMPTY tile`);

    // 100% BFS reachability from spawn
    const bfs = countReachableEmpty(floor, data.spawn.gx, data.spawn.gz);
    assert.equal(bfs.reachable, bfs.totalEmpty, `${seed}: all EMPTY cells must be reachable from spawn`);
    assert.equal(bfs.totalEmpty, floor.totalWalkableCount, `${seed}: totalWalkableCount matches actual EMPTY cells`);
  }
});

test('mazeGenerator exportState / importState round-trips faithfully', () => {
  const original = mazeGenerator.init({ worldId: 1, level: 3, seed: 'W01-L003' });
  const originalCells = Uint8Array.from(original.floors[0].cells);
  const originalHp = Uint16Array.from(original.floors[0].hp);
  const exported = mazeGenerator.exportState();

  // Mutate active level
  mazeGenerator.setCell(0, original.spawn.gx, original.spawn.gz, balanceConfig.TILE.BRICK);
  assert.equal(mazeGenerator.getCell(0, original.spawn.gx, original.spawn.gz), balanceConfig.TILE.BRICK);

  // Restore
  const restored = mazeGenerator.importState(exported);
  assert.equal(restored.seed, 'W01-L003');
  assert.equal(mazeGenerator.getCell(0, original.spawn.gx, original.spawn.gz), balanceConfig.TILE.EMPTY);
  assert.deepEqual(restored.floors[0].cells, originalCells);
  assert.deepEqual(restored.floors[0].hp, originalHp);
});

function makeTestArena(w = 9, h = 9) {
  const { TILE, gridToWorldCenter } = balanceConfig;
  const cells = new Uint8Array(w * h);
  cells.fill(TILE.EMPTY);
  for (let x = 0; x < w; x++) {
    cells[x] = TILE.CONCRETE;
    cells[(h - 1) * w + x] = TILE.CONCRETE;
  }
  for (let z = 0; z < h; z++) {
    cells[z * w] = TILE.CONCRETE;
    cells[z * w + (w - 1)] = TILE.CONCRETE;
  }
  // Full wall at (4, 2) and HALF cover wall at (4, 4)
  cells[2 * w + 4] = TILE.BRICK;
  cells[4 * w + 4] = TILE.HALF;

  const sp = gridToWorldCenter(2, 4, 0);
  return {
    seed: 'TEST',
    floorCount: 1,
    spawn: { gx: 2, gz: 4, floorIndex: 0, x: sp.x, y: 0, z: sp.z, yaw: -Math.PI / 2 }, // facing +X
    floors: [
      {
        index: 0,
        w,
        h,
        cells,
        hp: new Uint16Array(w * h),
        maxHp: new Uint16Array(w * h),
        zones: new Uint8Array(w * h),
        explored: new Uint8Array(w * h),
        totalWalkableCount: w * h,
        exploredCount: 0,
      },
    ],
  };
}

test('playerController crouch eyeHeight drops cleanly below HALF_WALL_HEIGHT', () => {
  const arena = makeTestArena();
  playerController.init(arena);
  const start = playerController.getState();
  assert.ok(start.eyeHeight > balanceConfig.WORLD_METRICS.halfWallHeight);

  for (let i = 0; i < 40; i++) {
    playerController.update(0.025, { input: { crouch: true } });
  }
  const crouched = playerController.getState();
  assert.equal(crouched.crouched, true);
  assert.ok(crouched.eyeHeight < balanceConfig.WORLD_METRICS.halfWallHeight);
  assert.ok(Math.abs(crouched.eyeHeight - balanceConfig.PLAYER_CONFIG.crouchEyeHeight) < 0.05);
});

test('playerController blocks full wall & grounded HALF wall horizontally, and jumps cleanly onto HALF wall', () => {
  const { WORLD_METRICS, PLAYER_CONFIG, gridToWorldCenter } = balanceConfig;
  const arena = makeTestArena();

  // 1. Test full brick wall blocking at (4, 2): spawn directly west at (2, 2) facing +X
  const spWall = gridToWorldCenter(2, 2, 0);
  arena.spawn.x = spWall.x;
  arena.spawn.z = spWall.z;
  playerController.init(arena);
  for (let i = 0; i < 60; i++) {
    playerController.update(0.02, { input: { KeyW: true } });
  }
  const blockedWall = playerController.getState();
  assert.ok(blockedWall.x <= 4 * WORLD_METRICS.cellSize - PLAYER_CONFIG.radius + 1e-3);

  // 2. Test grounded HALF wall blocking at (4, 4)
  const spHalf = gridToWorldCenter(2, 4, 0);
  arena.spawn.x = spHalf.x;
  arena.spawn.z = spHalf.z;
  playerController.init(arena);
  for (let i = 0; i < 60; i++) {
    playerController.update(0.02, { input: { KeyW: true } });
  }
  const blockedHalf = playerController.getState();
  const halfMinX = 4 * WORLD_METRICS.cellSize;
  assert.ok(blockedHalf.x <= halfMinX - PLAYER_CONFIG.radius + 1e-3);
  assert.equal(blockedHalf.grounded, true);
  assert.equal(blockedHalf.y, 0);

  // 3. Jump onto HALF wall at (4, 4) while moving forward (+X)
  playerController.triggerJump();
  let landedOnHalf = false;
  for (let i = 0; i < 80; i++) {
    const s = playerController.update(0.02, { input: { KeyW: true } });
    if (s.x > halfMinX && s.x < halfMinX + WORLD_METRICS.cellSize && s.grounded && Math.abs(s.y - WORLD_METRICS.halfWallHeight) < 1e-3) {
      landedOnHalf = true;
      break;
    }
  }
  assert.equal(landedOnHalf, true, 'player should jump cleanly onto HALF wall and land at y = 1.2');
});

test('playerController exportState / importState round-trips faithfully', () => {
  const arena = makeTestArena();
  playerController.init(arena);
  playerController.update(0.03, { input: { KeyW: true, crouch: true } });
  const saved = playerController.exportState();

  playerController.init(arena);
  assert.equal(playerController.getState().crouched, false);

  const restored = playerController.importState(saved);
  assert.deepEqual(restored, saved);
});
