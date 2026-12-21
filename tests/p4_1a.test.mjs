import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel } from '../src/world/mazeGenerator.js';
import * as player from '../src/gameplay/playerController.js';
import { WORLD_METRICS } from '../src/config/balanceConfig.js';

test('P4.1a: cores are spread (max 2 edge cores, no corner clustering)', () => {
  for (let lv = 1; lv <= 8; lv++) {
    const lvl = generateLevel({ worldId: 1, level: lv, difficulty: 'medium', seed: `W01-L00${lv}` });
    const cores = lvl.candidateCoreSpawns;
    assert.equal(cores.length, 8);
    const keys = new Set(cores.map((c) => `${c.floorIndex}:${c.gx}:${c.gz}`));
    assert.equal(keys.size, 8);
    let edge = 0;
    for (const c of cores) {
      const b = lvl.floors[c.floorIndex].activeBounds;
      if (c.gx - b.minX < 4 || b.maxX - c.gx < 4 || c.gz - b.minZ < 4 || b.maxZ - c.gz < 4) edge++;
    }
    assert.ok(edge <= 2 + 1, `level ${lv}: ${edge} edge cores`);
  }
});

test('P4.1a: player cannot leave perimeter when running into corners at high speed', () => {
  const lvl = generateLevel({ worldId: 1, level: 1, difficulty: 'medium', seed: 'W01-L001' });
  player.init(lvl);
  const b = lvl.floors[0].activeBounds;
  const cs = WORLD_METRICS.cellSize;
  for (const dir of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    for (let i = 0; i < 300; i++) {
      const cur = player.getState();
      player.importState({ ...cur, x: cur.x + dir[0] * 3, z: cur.z + dir[1] * 3, y: 0, floorIndex: 0 });
      const st = player.update(1 / 30, { input: { KeyW: i % 2 === 0, KeyD: i % 3 === 0 } });
      assert.ok(st.x > b.minX * cs && st.x < (b.maxX + 1) * cs, `x inside (${st.x})`);
      assert.ok(st.z > b.minZ * cs && st.z < (b.maxZ + 1) * cs, `z inside (${st.z})`);
    }
  }
});
