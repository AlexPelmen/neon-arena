'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../three-r128.min.js');

test('hero models receive vertex lighting while preserving baked geometry colors', () => {
  const ctx = vm.createContext({ THREE, WEAPONS: [0x00e5ff, 0xffaa11, 0xa060ff, 0x55ff99].map(color => ({ color })) });
  for (const name of ['heroMaterials', 'glove', 'handModel', 'gunModels']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name + '.js'), 'utf8'), ctx);
  }
  const models = vm.runInContext('[makeLeftHand(false), makeLeftHand(true), ...WEAPONS.map((_, i) => makeGunModel(i))]', ctx);
  for (const model of models) {
    const { position, normal, color } = model.geometry.attributes;
    assert.equal(normal.count, position.count);
    assert.equal(color.count, position.count);
    assert.ok(normal.array.every(Number.isFinite));
    assert.ok(normal.array.some(n => Math.abs(n) > 0.5));
    assert.equal(model.material.isMeshLambertMaterial, true);
    assert.equal(model.material.vertexColors, true);
    assert.equal(model.material.userData.exportUnlit, true);
    const shader = { fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    model.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /diffuseColor\.rgb \* 0\.6 \+ min\(reflectedLight\.directDiffuse/);
  }
});
