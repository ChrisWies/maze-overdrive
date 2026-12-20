import test from 'node:test';
import assert from 'node:assert/strict';

import * as balanceConfig from '../src/config/balanceConfig.js';
import * as mazeGenerator from '../src/world/mazeGenerator.js';
import * as playerController from '../src/gameplay/playerController.js';
import * as weapons from '../src/gameplay/weapons.js';
import * as items from '../src/gameplay/items.js';
import * as botManager from '../src/gameplay/botManager.js';
import * as audio from '../src/audio/audio.js';

function countReachable3D(levelData) {
  const { TILE } = balanceConfig;
  const floors = levelData.floors;
  const floorCount = floors.length;
  const w = floors[0].w;
  const h = floors[0].h;
  const slice = w * h;
  const toIdx = (f, gx, gz) => f * slice + gz * w + gx;

  const adj = new Map();
  const addEdge = (a, b) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push(b);
  };
  for (const l of levelData.ladders || []) {
    const a = toIdx(l.fromFloor, l.gx, l.gz);
    const b = toIdx(l.toFloor, l.gx, l.gz);
    addEdge(a, b);
    addEdge(b, a);
  }
  for (const hole of levelData.holes || []) {
    addEdge(toIdx(hole.fromFloor, hole.gx, hole.gz), toIdx(hole.toFloor, hole.gx, hole.gz));
  }

  const visited = new Uint8Array(floorCount * slice);
  const queue = [];
  const startIdx = toIdx(levelData.spawn.floorIndex ?? 0, levelData.spawn.gx, levelData.spawn.gz);
  visited[startIdx] = 1;
  queue.push(startIdx);
  let head = 0;

  while (head < queue.length) {
    const cur = queue[head++];
    const f = Math.floor(cur / slice);
    const rem = cur - f * slice;
    const gz = Math.floor(rem / w);
    const gx = rem - gz * w;
    const fl = floors[f];

    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const ni = cur + dx + dz * w;
      if (visited[ni]) continue;
      if (fl.cells[nz * w + nx] === TILE.EMPTY) {
        visited[ni] = 1;
        queue.push(ni);
      }
    }
    const vEdges = adj.get(cur);
    if (vEdges) {
      for (const next of vEdges) {
        if (!visited[next]) {
          visited[next] = 1;
          queue.push(next);
        }
      }
    }
  }
  return { visited, toIdx };
}

function makeMultiFloorArena(w = 13, h = 13, floorCount = 2) {
  const { TILE, WORLD_METRICS, getWallMaxHp, gridToWorldCenter } = balanceConfig;
  const fh = WORLD_METRICS.floorHeight;
  const floors = [];
  for (let f = 0; f < floorCount; f++) {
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
    const hp = new Uint16Array(w * h);
    const maxHp = new Uint16Array(w * h);
    for (let i = 0; i < cells.length; i++) {
      const m = getWallMaxHp(cells[i]);
      hp[i] = m;
      maxHp[i] = m;
    }
    floors.push({
      index: f,
      label: `E${f + 1}`,
      w,
      h,
      ox: 0,
      oy: 0,
      activeW: w,
      activeH: h,
      activeBounds: { minX: 0, minZ: 0, maxX: w - 1, maxZ: h - 1 },
      cells,
      hp,
      maxHp,
      zones: new Uint8Array(w * h),
      explored: new Uint8Array(w * h),
      totalWalkableCount: (w - 2) * (h - 2),
      exploredCount: 0,
    });
  }

  const sp = gridToWorldCenter(2, 6, 0);
  const ex = gridToWorldCenter(10, 6, floorCount - 1);
  return {
    seed: 'P41-TEST',
    seedHash: 999,
    worldId: 1,
    level: 3,
    difficulty: 'medium',
    floorCount,
    floors,
    ladders: [],
    holes: [],
    switchStairs: [],
    spawn: { gx: 2, gz: 6, floorIndex: 0, x: sp.x, y: 0, z: sp.z, yaw: -Math.PI / 2 },
    exit: { gx: 10, gz: 6, floorIndex: floorCount - 1, x: ex.x, y: (floorCount - 1) * fh, z: ex.z },
    candidateCoreSpawns: [],
    rooms: [],
    vaultAlcoves: [],
    wideCorridorCells: [],
    narrowCorridorCells: [],
    setTile(f, gx, gz, t) {
      floors[f].cells[gz * w + gx] = t;
      const m = getWallMaxHp(t);
      floors[f].hp[gz * w + gx] = m;
      floors[f].maxHp[gz * w + gx] = m;
    },
  };
}

test('getFloorCount scales World 1 L1->1, L2->2, L3->3 and World 6 L1->3', () => {
  assert.equal(balanceConfig.getFloorCount(1, 1), 1);
  assert.equal(balanceConfig.getFloorCount(1, 2), 2);
  assert.equal(balanceConfig.getFloorCount(1, 3), 3);
  assert.equal(balanceConfig.getFloorCount(1, 12), 3);
  assert.equal(balanceConfig.getFloorCount(6, 1), 3);
});

test('multi-floor mazeGenerator builds E1-E3 with distinct activeBounds, vertical links, full 3D reachability, and state round-trip', () => {
  for (const [lv, expectedFloors] of [[2, 2], [3, 3], [12, 3]]) {
    const seed = mazeGenerator.formatCampaignSeed(1, lv);
    const data = mazeGenerator.generateLevel({ worldId: 1, level: lv, seed });
    assert.equal(data.floorCount, expectedFloors, `${seed}: floorCount`);
    assert.equal(data.floors.length, expectedFloors, `${seed}: floors.length`);

    // Verify ladders, switchStairs, holes for every adjacent transition
    for (let f = 0; f < expectedFloors - 1; f++) {
      assert.ok(data.ladders.some((l) => l.fromFloor === f && l.toFloor === f + 1), `${seed}: ladder ${f}->${f + 1}`);
      assert.ok(data.switchStairs.some((s) => s.fromFloor === f && s.toFloor === f + 1), `${seed}: switchStair ${f}->${f + 1}`);
      assert.ok(data.holes.some((h) => h.fromFloor === f + 1 && h.toFloor === f), `${seed}: hole ${f + 1}->${f}`);
    }

    // Cores distributed across floors, exit on top floor
    assert.equal(data.candidateCoreSpawns.length, 8, `${seed}: 8 cores`);
    const coreFloors = new Set(data.candidateCoreSpawns.map((c) => c.floorIndex));
    assert.ok(coreFloors.size >= expectedFloors, `${seed}: cores distributed across all floors`);
    assert.equal(data.exit.floorIndex, expectedFloors - 1, `${seed}: exit on top floor`);

    // Distinct activeBounds on upper floors when size > 20
    if (data.floors[0].w > 20) {
      assert.ok(data.floors[expectedFloors - 1].activeBounds, `${seed}: activeBounds present`);
    }

    // Full 3D graph connectivity from spawn to every core and exit
    const { visited, toIdx } = countReachable3D(data);
    for (const c of data.candidateCoreSpawns) {
      assert.equal(visited[toIdx(c.floorIndex, c.gx, c.gz)], 1, `${seed}: core (${c.floorIndex}:${c.gx},${c.gz}) must be reachable`);
    }
    assert.equal(visited[toIdx(data.exit.floorIndex, data.exit.gx, data.exit.gz)], 1, `${seed}: exit must be reachable`);
  }

  // Round-trip serialization including switch activation
  const lv3 = mazeGenerator.init({ worldId: 1, level: 3, seed: 'W01-L003' });
  const sw0 = lv3.switchStairs[0];
  assert.equal(sw0.active, false);
  const act = mazeGenerator.activateSwitchStair(sw0.id, lv3);
  assert.equal(act.activated, true);
  mazeGenerator.update(0.5);
  const snap = mazeGenerator.exportState();

  mazeGenerator.init({ worldId: 1, level: 1, seed: 'W01-L001' });
  const restored = mazeGenerator.importState(snap);
  assert.equal(restored.floorCount, 3);
  assert.equal(restored.ladders.length, lv3.ladders.length);
  assert.equal(restored.holes.length, lv3.holes.length);
  assert.equal(restored.switchStairs[0].active, true);
  assert.ok(restored.switchStairs[0].animProgress > 0.5);
  assert.deepEqual(restored.floors[1].activeBounds, lv3.floors[1].activeBounds);

  // Bot distribution across floors
  const bs = botManager.init(restored);
  const botFloors = new Set(bs.bots.map((b) => b.floorIndex));
  assert.ok(botFloors.size >= 2, 'multi-floor level distributes bots across multiple floors');
});

test('playerController climbs ladder safely E1 -> E2 -> E1 with zero damage', () => {
  const { WORLD_METRICS, gridToWorldCenter } = balanceConfig;
  const fh = WORLD_METRICS.floorHeight;
  const arena = makeMultiFloorArena(11, 11, 2);
  const lp = gridToWorldCenter(5, 5, 0);
  arena.ladders.push({
    id: 1,
    fromFloor: 0,
    toFloor: 1,
    gx: 5,
    gz: 5,
    attachDir: { dx: 1, dz: 0 },
    x: lp.x,
    z: lp.z,
    bottomY: 0,
    topY: fh,
  });
  arena.spawn.x = lp.x - 0.5;
  arena.spawn.z = lp.z;
  arena.spawn.y = 0;
  arena.spawn.floorIndex = 0;
  playerController.init(arena);

  // Climb UP E1 -> E2
  let climbed = false;
  for (let i = 0; i < 80; i++) {
    const s = playerController.update(0.03, { input: { KeyW: true } });
    if (s.floorIndex === 1 && s.grounded && Math.abs(s.y - fh) < 0.01 && !s.onLadder) {
      climbed = true;
      break;
    }
  }
  assert.equal(climbed, true, 'player should climb ladder safely onto E2');
  assert.equal(playerController.getState().hp, 100, 'ladder causes 0 damage');

  // Step onto ladder from E2 and climb DOWN to E1
  const cur = playerController.exportState();
  playerController.importState({ ...cur, x: lp.x, z: lp.z, y: fh, floorIndex: 1, ladderCooldown: 0, onLadder: false });
  let descended = false;
  for (let i = 0; i < 80; i++) {
    const s = playerController.update(0.03, { input: { KeyS: true } });
    if (s.floorIndex === 0 && s.grounded && Math.abs(s.y) < 0.01 && !s.onLadder) {
      descended = true;
      break;
    }
  }
  assert.equal(descended, true, 'player should climb ladder safely back down to E1');
});

test('playerController falls through floor hole E2 -> E1 and emits fall damage event', () => {
  const { WORLD_METRICS, gridToWorldCenter } = balanceConfig;
  const fh = WORLD_METRICS.floorHeight;
  const arena = makeMultiFloorArena(11, 11, 2);
  const hp = gridToWorldCenter(5, 5, 0);
  arena.holes.push({
    id: 1,
    fromFloor: 1,
    toFloor: 0,
    gx: 5,
    gz: 5,
    x: hp.x,
    z: hp.z,
    topY: fh,
    bottomY: 0,
  });
  arena.spawn.x = hp.x;
  arena.spawn.z = hp.z;
  arena.spawn.y = fh;
  arena.spawn.floorIndex = 1;
  playerController.init(arena);

  let fallEv = null;
  for (let i = 0; i < 80; i++) {
    playerController.update(0.025, { input: {} });
    const ev = playerController.consumeFallEvent();
    if (ev) {
      fallEv = ev;
      break;
    }
  }
  assert.ok(fallEv, 'hole fall must emit pendingFall event on landing');
  assert.equal(fallEv.fromFloor, 1);
  assert.equal(fallEv.toFloor, 0);
  assert.equal(fallEv.damage, 14);
  assert.equal(playerController.getState().floorIndex, 0);
  assert.equal(playerController.getState().y, 0);
});

test('switch-stair blocks climb when inactive, activates via shooting pedestal, and walks cleanly E1 -> E2', () => {
  const { WORLD_METRICS, gridToWorldCenter } = balanceConfig;
  const fh = WORLD_METRICS.floorHeight;
  const arena = makeMultiFloorArena(13, 13, 2);
  const pBot = gridToWorldCenter(3, 5, 0);
  const pTop = gridToWorldCenter(7, 5, 1);
  arena.switchStairs.push({
    id: 1,
    fromFloor: 0,
    toFloor: 1,
    dir: { dx: 1, dz: 0 },
    cells: [{ gx: 3, gz: 6 }, { gx: 4, gz: 6 }, { gx: 5, gz: 6 }],
    landingCell: { gx: 6, gz: 6 },
    pedestal: { gx: 3, gz: 5, floorIndex: 0, x: pBot.x, y: 0, z: pBot.z },
    topPedestal: { gx: 7, gz: 5, floorIndex: 1, x: pTop.x, y: fh, z: pTop.z },
    active: false,
    animProgress: 0,
    bottomY: 0,
    topY: fh,
  });

  // Start facing +X at (2,6)
  const sp = gridToWorldCenter(2, 6, 0);
  arena.spawn.x = sp.x;
  arena.spawn.z = sp.z;
  arena.spawn.yaw = -Math.PI / 2;
  playerController.init(arena);

  // Inactive: walking east stays on floor 0 (y=0)
  for (let i = 0; i < 60; i++) {
    playerController.update(0.02, { input: { KeyW: true } });
  }
  assert.equal(playerController.getState().y, 0);
  assert.equal(playerController.getState().floorIndex, 0);

  // Activate via shooting the pedestal with pistol
  weapons.init(arena);
  weapons.selectSlot(2);
  const shotOrigin = { x: pBot.x, y: 0.9, z: pBot.z + 3.0 };
  const shotDir = { x: 0, y: 0, z: -1 };
  weapons.fireOnce({
    levelData: arena,
    playerState: playerController.getState(),
    aimRay: { origin: shotOrigin, dir: shotDir },
  });
  let activatedByShot = false;
  for (let i = 0; i < 20; i++) {
    const ev = weapons.update(0.02, {
      levelData: arena,
      playerState: playerController.getState(),
      aimRay: { origin: shotOrigin, dir: shotDir },
      onSwitchActivate: (id) => mazeGenerator.activateSwitchStair(id, arena),
    });
    if (ev.switchesActivated.length > 0) {
      activatedByShot = true;
      break;
    }
  }
  assert.equal(activatedByShot, true, 'shooting pedestal must activate switch-stair');
  assert.equal(arena.switchStairs[0].active, true);

  // Reset player before stairs and walk forward up all 6 treads to E2
  playerController.init(arena);
  let reachedTop = false;
  for (let i = 0; i < 120; i++) {
    const s = playerController.update(0.02, { input: { KeyW: true } });
    if (s.floorIndex === 1 && Math.abs(s.y - fh) < 0.01 && s.x > 6 * WORLD_METRICS.cellSize) {
      reachedTop = true;
      break;
    }
  }
  assert.equal(reachedTop, true, 'walking up active 6-tread switch-stair reaches E2 at y=3.6');

  // Walk BACK DOWN from E2 -> E1 cleanly without snapping back up
  let reachedBottom = false;
  let lastY = playerController.getState().y;
  for (let i = 0; i < 150; i++) {
    const s = playerController.update(0.02, { input: { KeyS: true } });
    assert.ok(s.y <= lastY + 0.05, `descending stair must not snap upward (prev=${lastY.toFixed(2)}, cur=${s.y.toFixed(2)})`);
    lastY = s.y;
    if (s.floorIndex === 0 && s.grounded && Math.abs(s.y) < 0.01 && s.x < 3 * WORLD_METRICS.cellSize) {
      reachedBottom = true;
      break;
    }
  }
  assert.equal(reachedBottom, true, 'walking back down active switch-stair returns cleanly to E1 at y=0');
});

test('3D BFS Pfad-Kompass routes around walls, guides to ladder for E2 core, and reroutes via active switch-stair', () => {
  const { TILE, WORLD_METRICS, gridToWorldCenter } = balanceConfig;
  const fh = WORLD_METRICS.floorHeight;
  const arena = makeMultiFloorArena(13, 13, 2);

  // Put a blocking horizontal wall across E1 at z=6 leaving a gap on the west? No: wall at x=5 from z=3..11
  for (let z = 1; z <= 9; z++) {
    arena.setTile(0, 5, z, TILE.BRICK);
  }
  // Ladder at (2, 2) leading to E2
  const lp = gridToWorldCenter(2, 2, 0);
  arena.ladders.push({
    id: 1,
    fromFloor: 0,
    toFloor: 1,
    gx: 2,
    gz: 2,
    attachDir: { dx: 0, dz: -1 },
    x: lp.x,
    z: lp.z,
    bottomY: 0,
    topY: fh,
  });
  // Core on E2 at (8, 6)
  arena.candidateCoreSpawns = [{ gx: 8, gz: 6, floorIndex: 1 }];
  arena.spawn = { ...arena.spawn, gx: 2, gz: 6, x: gridToWorldCenter(2, 6, 0).x, z: gridToWorldCenter(2, 6, 0).z, yaw: 0 };

  // Also place a closer switch-stair at (3..6, 8) that is initially INACTIVE
  const pBot = gridToWorldCenter(3, 7, 0);
  const pTop = gridToWorldCenter(6, 7, 1);
  arena.switchStairs.push({
    id: 1,
    fromFloor: 0,
    toFloor: 1,
    dir: { dx: 1, dz: 0 },
    cells: [{ gx: 3, gz: 8 }, { gx: 4, gz: 8 }, { gx: 5, gz: 8 }],
    landingCell: { gx: 6, gz: 8 },
    pedestal: { gx: 3, gz: 7, floorIndex: 0, x: pBot.x, y: 0, z: pBot.z },
    topPedestal: { gx: 6, gz: 7, floorIndex: 1, x: pTop.x, y: fh, z: pTop.z },
    active: false,
    animProgress: 0,
    bottomY: 0,
    topY: fh,
  });

  items.init(arena);
  const pState = { x: arena.spawn.x, y: 0, z: arena.spawn.z, floorIndex: 0, yaw: 0 };
  const c1 = items.getCompassTarget(pState, arena);
  assert.equal(c1.isPathGuided, true);
  assert.equal(c1.verticalDir, 'up');
  assert.equal(c1.nextTransition.kind, 'ladder');
  // Facing north (yaw=0), ladder at (2,2) is straight ahead (~0 rad), NOT east toward wall!
  assert.ok(Math.abs(c1.relAngle) < 0.35, `compass should point north toward ladder, got ${c1.relAngle.toFixed(2)} rad`);

  // Activate the closer switch-stair -> compass reroutes south through stairs!
  mazeGenerator.activateSwitchStair(1, arena);
  const c2 = items.getCompassTarget(pState, arena);
  assert.equal(c2.nextTransition.kind, 'stairs');
  assert.ok(c2.pathDist < c1.pathDist, 'active switch-stair shortcut must shorten BFS path distance');
  assert.ok(Math.abs(c2.relAngle) > 1.5, 'compass should turn south toward switch-stair shortcut');
});

test('stronger hit flash sets hitFlashDuration=0.52 and lastHitStrength>=0.72, and vertical audio muffles', () => {
  const arena = makeMultiFloorArena(9, 9, 2);
  playerController.init(arena);
  playerController.applyDamage(10);
  const ps = playerController.getState();
  assert.equal(ps.lastHitTimer, 0.52);
  assert.ok(ps.lastHitStrength >= 0.72);
  assert.ok(ps.screenShake >= 0.14);

  const sameFloor = audio.computeStereoParams({ x: 0, z: 0, yaw: 0, floorIndex: 0 }, { x: 6, z: 0, floorIndex: 0 }, 30);
  const otherFloor = audio.computeStereoParams({ x: 0, z: 0, yaw: 0, floorIndex: 0 }, { x: 6, z: 0, floorIndex: 1 }, 30);
  assert.ok(Math.abs(otherFloor.gain - sameFloor.gain * 0.45) < 1e-4, 'cross-floor audio muffled by 0.45x');
  audio.playLadderStep();
  audio.playSwitchActivate();
  audio.playFallLand(true);
});
