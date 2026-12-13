'use strict';

/* --------------------------- босс и снаряды --------------------------- */

const PROJ_GEO = new THREE.IcosahedronGeometry(0.28, 1);
const PROJ_MAT = new THREE.MeshBasicMaterial({ color: 0xff1744 });

function spawnBoss(level) {
  const hp = BOSS.hp * (1 + (level - 1) * 0.5);
  const rig = buildCreature('tank', BOSS.color);
  const mesh = rig.group;
  const enemy = {
    mesh,
    mat: rig.mat,
    matDark: rig.matDark,
    rig,
    def: CREATURE_DEFS.tank,
    color: BOSS.color, hp, maxHp: hp,
    speed: BOSS.speed * Math.min(1 + (level - 1) * 0.06, 1.4),
    radius: BOSS.radius, dmg: BOSS.dmg + (level - 1) * 4, score: BOSS.score,
    walkPhase: Math.random() * Math.PI * 2,
    faceYaw: Math.atan2(player.x, player.z + 20),
    knockX: 0, knockZ: 0,
    flinchT: 0,
    baseScale: 1.9,
    mats: [rig.mat, rig.matDark, rig.matEye],
    hitCd: 0, flashT: 0, spawnT: 0, isBoss: true, vy: 0, onGround: true, jumpCd: 0,
    downT: 0, downDur: 0, halfDone: false, lift: 0,
    volleyT: 2.5, chargeCd: 3, chargeT: 0, dashX: 0, dashZ: 0,
  };
  mesh.position.set(0, 0, -20);
  mesh.rotation.order = 'YXZ';
  mesh.rotation.y = enemy.faceYaw;
  mesh.scale.setScalar(0.01);
  mesh.traverse(o => { o.userData.enemy = enemy; });
  scene.add(mesh); enemies.push(enemy); enemyMeshes.push(mesh); bossRef = enemy;
  burst(mesh.position, BOSS.color, 30, 12);
  Snd.bossAlarm();
  bossHudEl.classList.remove('hidden');
  bossBarEl.style.width = '100%'; hudCache.boss = 100;
}

function fireBossVolley(e) {
  Snd.bossShot();
  tmpV1.set(player.x, player.y + 1.1, player.z).sub(e.mesh.position).normalize();
  for (let i = -1.5; i <= 1.5; i += 1) {
    tmpV2.copy(tmpV1).applyAxisAngle(tmpV3.set(0, 1, 0), i * 0.16);
    spawnProjectile(e.mesh.position, tmpV2, e.dmg * 0.4);
  }
}

function spawnProjectile(pos, dir, dmg) {
  const mesh = new THREE.Mesh(PROJ_GEO, PROJ_MAT);
  mesh.position.copy(pos);
  mesh.position.y = Math.max(pos.y, 0.8);
  scene.add(mesh);
  projectiles.push({ mesh, vel: dir.clone().multiplyScalar(13), dmg, life: 4 });
}

function updateProjectiles(dt) {
  const px = player.x, py = player.y + 1.1, pz = player.z;
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt * 9; p.mesh.rotation.y += dt * 7;
    let remove = false;
    const dx = p.mesh.position.x - px, dy = p.mesh.position.y - py, dz = p.mesh.position.z - pz;
    if (dx * dx + dy * dy + dz * dz < 0.81) { damagePlayer(p.dmg, p.mesh.position.x, p.mesh.position.z); burst(p.mesh.position, BOSS.color, 8, 7); remove = true; }
    if (p.life <= 0 || Math.abs(p.mesh.position.x) > 30 || Math.abs(p.mesh.position.z) > 30 || p.mesh.position.y < 0.15) remove = true;
    if (remove) { scene.remove(p.mesh); projectiles.splice(i, 1); }
  }
}

