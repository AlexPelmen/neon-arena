'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readSource } = require('../tools/sourceFiles.cjs');
const THREE = require('../vendor/three-r128.min.js');

test('plaster and light cones use bounded shared resources without new lights', () => {
  const ctx = vm.createContext({ THREE });
  const run = script => vm.runInContext(script, ctx);
  for (const name of ['gpuResources', 'factoryResources', 'workshopAtmosphere']) run(readSource(name + '.js'));
  run(`
    const wall = workshopPlasterMaterial(), kit = { root: new THREE.Group() };
    for (let i=0;i<13;i++) {
      const lamp = new THREE.SpotLight(0xd8fff2, 3.4, 30, .9);
      lamp.position.set(i, 7.05, 0); lamp.target.position.set(i, 0, 0);
      kit.root.add(lamp, lamp.target);
    }
    const beams = addWorkshopLightBeams(kit);
    let disposed = 0;
    for (const resource of [wall, wall.bumpMap, beams.geometry, beams.material]) {
      resource.addEventListener('dispose', () => disposed++);
      disposeOwnedGpuResource(resource);
    }
  `);
  assert.equal(run('workshopPlasterMaterial() === wall'), true);
  assert.equal(run('wall.map === null && wall.color.equals(getFactoryResources().solid.color) && wall.bumpScale > 0'), true);
  assert.equal(run('wall.bumpMap.image.width === 256 && wall.bumpMap.image.height === 256 && wall.bumpMap.generateMipmaps'), true);
  assert.equal(run('wall.bumpMap.wrapS === THREE.RepeatWrapping && wall.bumpMap.wrapT === THREE.RepeatWrapping'), true);
  assert.ok(run('wall.bumpMap.image.data.filter((v, i) => i % 4 === 0 && Math.abs(v - 128) <= 3).length >= 256 * 256 * .95'));
  assert.equal(run('beams.isInstancedMesh && beams.count === 13 && !beams.material.depthWrite && beams.material.depthTest'), true);
  assert.equal(run('kit.root.children.filter(o => o.isSpotLight).length'), 13);
  assert.equal(run('beams.instanceMatrix.array.every(Number.isFinite)'), true);
  assert.equal(run('disposed'), 0);
});
