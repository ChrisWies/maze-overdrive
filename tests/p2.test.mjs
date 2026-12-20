import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as balanceConfig from '../src/config/balanceConfig.js';
import * as weaponsRegistry from '../src/config/weaponsRegistry.js';
import * as mazeGenerator from '../src/world/mazeGenerator.js';
import * as playerController from '../src/gameplay/playerController.js';
import * as weapons from '../src/gameplay/weapons.js';
import { findFreePort } from '../scripts/start-dev.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function makeCombatArena(w = 11, h = 11) {
  const { TILE, getWallMaxHp, gridToWorldCenter } = balanceConfig;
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
  const refreshHp = (gx, gz) => {
    const i = gz * w + gx;
    const m = getWallMaxHp(cells[i]);
    hp[i] = m;
    maxHp[i] = m;
  };
  for (let gz = 0; gz < h; gz++) {
    for (let gx = 0; gx < w; gx++) {
      refreshHp(gx, gz);
    }
  }

  const sp = gridToWorldCenter(5, 5, 0);
  return {
    seed: 'COMBAT-TEST',
    floorCount: 1,
    spawn: { gx: 5, gz: 5, floorIndex: 0, x: sp.x, y: 0, z: sp.z, yaw: -Math.PI / 2 },
    floors: [
      {
        index: 0,
        w,
        h,
        cells,
        hp,
        maxHp,
        zones: new Uint8Array(w * h),
        explored: new Uint8Array(w * h),
        totalWalkableCount: w * h,
        exploredCount: 0,
      },
    ],
    setTile(gx, gz, tile) {
      cells[gz * w + gx] = tile;
      refreshHp(gx, gz);
    },
  };
}

test('start-dev.mjs findFreePort skips occupied TCP port and start.bat uses CRLF', async () => {
  const occupied = net.createServer();
  await new Promise((resolve) => occupied.listen(0, '127.0.0.1', resolve));
  const { port: busyPort } = occupied.address();

  try {
    const freePort = await findFreePort(busyPort, busyPort + 20);
    assert.notEqual(freePort, busyPort);
    assert.ok(freePort > busyPort);
  } finally {
    await new Promise((resolve) => occupied.close(resolve));
  }

  const batPath = path.join(ROOT, 'start.bat');
  assert.ok(fs.existsSync(batPath), 'start.bat must exist in repo root');
  const raw = fs.readFileSync(batPath, 'utf8');
  assert.ok(raw.includes('\r\n'), 'start.bat must use CRLF line endings');
  assert.equal((raw.replace(/\r\n/g, '').match(/\n/g) || []).length, 0, 'start.bat must not contain bare LF');
  assert.ok(raw.includes('scripts\\start-dev.mjs'), 'start.bat must launch scripts\\start-dev.mjs');
  assert.ok(raw.includes('.node\\node.exe'), 'start.bat must check portable .node\\node.exe');

  const installBatPath = path.join(ROOT, 'Install.bat');
  assert.ok(fs.existsSync(installBatPath), 'Install.bat must exist in repo root');
  const installRaw = fs.readFileSync(installBatPath, 'utf8');
  assert.ok(installRaw.includes('\r\n'), 'Install.bat must use CRLF line endings');
  assert.equal((installRaw.replace(/\r\n/g, '').match(/\n/g) || []).length, 0, 'Install.bat must not contain bare LF');
  assert.ok(installRaw.includes('scripts\\install-node.ps1'), 'Install.bat must invoke scripts\\install-node.ps1');
  assert.ok(installRaw.includes('npm install'), 'Install.bat must run npm install');

  const ps1Path = path.join(ROOT, 'scripts', 'install-node.ps1');
  assert.ok(fs.existsSync(ps1Path), 'scripts/install-node.ps1 must exist');
});

test('weaponsRegistry defines 5 data-driven weapons and obeys live DEV_OVERRIDES', () => {
  const list = weaponsRegistry.getWeapons();
  assert.equal(list.length, 5);
  assert.deepEqual(list.map((w) => w.id), ['club', 'pistol', 'mg', 'laser', 'railgun']);
  assert.equal(weaponsRegistry.getWeaponStat('pistol', 'wallDmg'), 0);
  assert.equal(weaponsRegistry.getWeaponStat('pistol', 'bounces'), 3);
  assert.equal(weaponsRegistry.getWeaponStat('mg', 'bounces'), 3);
  assert.equal(weaponsRegistry.getWeaponStat('laser', 'bounces'), 0);
  assert.equal(weaponsRegistry.getWeaponStat('railgun', 'unlockLv'), 8);

  balanceConfig.init({ 'WEAPONS.mg.wallDmg': 25 });
  assert.equal(weaponsRegistry.getWeaponStat('mg', 'wallDmg'), 25);
  balanceConfig.init({});

  weaponsRegistry.init({ 'WEAPONS.pistol.dmg': 44 });
  const exported = weaponsRegistry.exportState();
  weaponsRegistry.init({});
  assert.equal(weaponsRegistry.getWeaponStat('pistol', 'dmg'), 18);
  weaponsRegistry.importState(exported);
  assert.equal(weaponsRegistry.getWeaponStat('pistol', 'dmg'), 44);
  weaponsRegistry.init({});
});

test('castVoxelRay clears HALF wall when standing and hits HALF wall when aiming low; ricochet chains 3 concrete bounces', () => {
  const { TILE, gridToWorldCenter } = balanceConfig;
  const arena = makeCombatArena();
  arena.setTile(7, 5, TILE.HALF);

  const originStand = gridToWorldCenter(5, 5, 0);
  // Standing eye height 1.58m > 1.2m HALF wall -> passes over to concrete border at x=10
  const hitOver = weapons.castVoxelRay(arena, { x: originStand.x, y: 1.58, z: originStand.z }, { x: 1, y: 0, z: 0 }, 30, 0);
  assert.equal(hitOver.hit, true);
  assert.equal(hitOver.gx, 10);
  assert.equal(hitOver.tileType, TILE.CONCRETE);

  // Crouched eye height 0.80m < 1.2m HALF wall -> hits HALF wall at (7, 5)
  const hitLow = weapons.castVoxelRay(arena, { x: originStand.x, y: 0.8, z: originStand.z }, { x: 1, y: 0, z: 0 }, 30, 0);
  assert.equal(hitLow.hit, true);
  assert.equal(hitLow.gx, 7);
  assert.equal(hitLow.tileType, TILE.HALF);

  // Diagonal shot inside concrete box reflects 3 times -> 4 segments total
  const emptyBox = makeCombatArena();
  const cOrigin = gridToWorldCenter(5, 5, 0);
  const path3 = weapons.computeRicochetPath(emptyBox, { x: cOrigin.x, y: 1.5, z: cOrigin.z }, { x: 0.8, y: 0, z: 0.6 }, 3, 120, 0);
  assert.equal(path3.active, true);
  assert.equal(path3.bouncePoints.length, 3);
  assert.equal(path3.segments.length, 4);

  // Aiming at non-concrete (SOFT) disables ricochet preview
  emptyBox.setTile(7, 5, TILE.SOFT);
  const noBounce = weapons.computeRicochetPath(emptyBox, { x: cOrigin.x, y: 1.5, z: cOrigin.z }, { x: 1, y: 0, z: 0 }, 3, 42, 0);
  assert.equal(noBounce.active, false);
  assert.equal(noBounce.bouncePoints.length, 0);
});

test('wall HP & destruction rules: pistol 0 wallDmg, MG breaks soft (3) & brick (6), laser breaks basalt, concrete indestructible, crate club-only', () => {
  const { TILE, gridToWorldCenter } = balanceConfig;
  const arena = makeCombatArena();
  arena.setTile(7, 5, TILE.SOFT);
  arena.setTile(8, 5, TILE.BRICK);
  arena.setTile(9, 5, TILE.BASALT);
  arena.setTile(6, 5, TILE.CRATE);

  // 1. Concrete indestructible
  const concRes = mazeGenerator.damageCell(0, 10, 5, 999, { breaksCrates: true }, arena);
  assert.equal(concRes.damaged, false);
  assert.equal(concRes.destroyed, false);
  assert.equal(concRes.immuneReason, 'indestructible');

  // 2. Crate rejects ranged/non-club damage, breaks with Laserkeule
  const crateNo = mazeGenerator.damageCell(0, 6, 5, 50, { breaksCrates: false }, arena);
  assert.equal(crateNo.damaged, false);
  assert.equal(crateNo.immuneReason, 'club_only');

  const sp = gridToWorldCenter(5, 5, 0);
  playerController.init(arena);
  weapons.init(arena, { rng: () => 0.5 });

  // Pistol against crate -> club_only notice, crate intact
  weapons.selectSlot(2);
  weapons.setFiring(true);
  const evCratePistol = weapons.update(0.02, {
    levelData: arena,
    playerState: playerController.getState(),
    aimRay: { origin: { x: sp.x, y: 0.6, z: sp.z }, dir: { x: 1, y: 0, z: 0 } },
  });
  weapons.setFiring(false);
  // Advance projectile into crate
  let crateNotice = false;
  for (let i = 0; i < 10; i++) {
    const ev = weapons.update(0.02, { levelData: arena, playerState: playerController.getState() });
    if (ev.notices.some((n) => n.includes('Laserkeule'))) crateNotice = true;
  }
  assert.equal(crateNotice || evCratePistol.notices.length > 0, true);
  assert.equal(mazeGenerator.getCell(0, 6, 5, arena), TILE.CRATE);

  // Laserkeule breaks crate and refills ammo
  weapons.selectSlot(1);
  weapons.fireOnce({
    levelData: arena,
    playerState: playerController.getState(),
    aimRay: { origin: { x: sp.x, y: 0.6, z: sp.z }, dir: { x: 1, y: 0, z: 0 } },
  });
  assert.equal(mazeGenerator.getCell(0, 6, 5, arena), TILE.EMPTY);

  // 3. MG breaks SOFT (25 HP) in 3 hits (11 * 3 = 33) and BRICK (60 HP) in 6 hits (11 * 6 = 66)
  for (let i = 0; i < 2; i++) {
    const r = mazeGenerator.damageCell(0, 7, 5, 11, { breaksCrates: false }, arena);
    assert.equal(r.destroyed, false);
  }
  const softBreak = mazeGenerator.damageCell(0, 7, 5, 11, { breaksCrates: false }, arena);
  assert.equal(softBreak.destroyed, true);
  assert.ok(softBreak.dirtyChunk);
  assert.equal(mazeGenerator.getCell(0, 7, 5, arena), TILE.EMPTY);

  for (let i = 0; i < 5; i++) {
    const r = mazeGenerator.damageCell(0, 8, 5, 11, { breaksCrates: false }, arena);
    assert.equal(r.destroyed, false);
  }
  const brickBreak = mazeGenerator.damageCell(0, 8, 5, 11, { breaksCrates: false }, arena);
  assert.equal(brickBreak.destroyed, true);
  assert.equal(mazeGenerator.getCell(0, 8, 5, arena), TILE.EMPTY);

  // 4. Continuous Laser breaks BASALT (150 HP)
  weapons.selectSlot(4);
  weapons.setFiring(true);
  const basaltAim = { origin: { x: sp.x, y: 1.5, z: sp.z }, dir: { x: 1, y: 0, z: 0 } };
  for (let i = 0; i < 80; i++) {
    weapons.update(0.05, { levelData: arena, playerState: playerController.getState(), aimRay: basaltAim });
    if (mazeGenerator.getCell(0, 9, 5, arena) === TILE.EMPTY) break;
  }
  weapons.setFiring(false);
  assert.equal(mazeGenerator.getCell(0, 9, 5, arena), TILE.EMPTY, 'laser should melt through basalt');
});

test('concrete ricochet bounce #1+ triggers self-hit damage on player', () => {
  const { gridToWorldCenter } = balanceConfig;
  const arena = makeCombatArena();
  const sp = gridToWorldCenter(8, 5, 0); // close to east concrete wall at x=10 (cell 10)
  arena.spawn.x = sp.x;
  arena.spawn.z = sp.z;

  playerController.init(arena);
  weapons.init(arena, { rng: () => 0.5 });
  weapons.selectSlot(2); // pistol (3 bounces, 18 dmg)

  const aimRay = { origin: { x: sp.x, y: 1.5, z: sp.z }, dir: { x: 1, y: 0, z: 0 } };
  let selfHitEventCount = 0;
  let bounceCount = 0;

  // Verify preview flags self-hit risk
  weapons.update(0.016, { levelData: arena, playerState: playerController.getState(), aimRay });
  assert.equal(weapons.getState().ricochetPreview?.selfHitRisk, true);

  weapons.fireOnce({ levelData: arena, playerState: playerController.getState(), aimRay });
  for (let i = 0; i < 30; i++) {
    const ev = weapons.update(0.02, {
      levelData: arena,
      playerState: playerController.getState(),
      aimRay,
      onPlayerHit: (dmg, meta) => playerController.applyDamage(dmg, meta),
    });
    bounceCount += ev.concreteBounces.length;
    selfHitEventCount += ev.selfHits.length;
    if (selfHitEventCount > 0) break;
  }

  assert.ok(bounceCount >= 1, 'bullet must bounce off concrete');
  assert.ok(selfHitEventCount >= 1, 'bounced bullet must hit player');
  assert.equal(playerController.getState().hp, 82, 'pistol ricochet should deal 18 dmg to player');
});

test('weapons exportState / importState round-trips ammo, slot, and stats cleanly', () => {
  const arena = makeCombatArena();
  weapons.init(arena, { rng: () => 0.5 });
  weapons.selectSlot(3);
  weapons.fireOnce({
    levelData: arena,
    playerState: { x: 11, y: 0, z: 11, floorIndex: 0 },
    aimRay: { origin: { x: 11, y: 1.5, z: 11 }, dir: { x: 1, y: 0, z: 0 } },
  });
  const saved = weapons.exportState();
  assert.equal(saved.activeSlot, 3);
  assert.equal(saved.ammo.mg, 149);

  weapons.init(arena);
  assert.equal(weapons.getState().activeSlot, 2);
  assert.equal(weapons.getState().ammo.mg, 150);

  const restored = weapons.importState(saved);
  assert.equal(restored.activeSlot, 3);
  assert.equal(restored.activeWeaponId, 'mg');
  assert.equal(restored.ammo.mg, 149);
  assert.equal(restored.stats.shots, 1);
});
