'use strict';

/* ------- прыжки врагов на ящики, где стоит игрок ------- */

// Попытка прыгнуть на тот ящик, где стоит игрок: видит — пытается запрыгнуть
function tryJumpToPlayerCrate(e) {
  if (e.isBoss || !e.onGround || e.jumpCd > 0) return;
  if (!player.onGround || player.y < 0.5) return;
  const ex = e.mesh.position.x, ez = e.mesh.position.z;
  for (const c of crateAABBs) {
    // ящик, на котором стоит игрок
    if (player.y < c.maxY - 0.3 || !circleOverlapsCrate(player.x, player.z, CFG.playerRadius, c)) continue;
    // враг уже стоит на этом ящике — не прыгаем на месте
    if (e.mesh.position.y >= c.maxY - 0.3 && circleOverlapsCrate(ex, ez, e.radius, c)) continue;
    // ближайшая точка AABB к врагу — если рядом, прыгаем
    const cx = clamp(ex, c.minX, c.maxX);
    const cz = clamp(ez, c.minZ, c.maxZ);
    const dx = ex - cx, dz = ez - cz;
    const reach = e.radius + 2.6;
    if (dx * dx + dz * dz <= reach * reach) {
      e.vy = CFG.enemyJumpSpeed;
      e.onGround = false;
      e.jumpCd = 1.4;
      return;
    }
  }
}

// физика врага в воздухе: гравитация, приземление на землю/ящики, проверка опоры
function updateEnemyAir(e, dt) {
  if (e.jumpCd > 0) e.jumpCd -= dt;
  const ex = e.mesh.position.x, ez = e.mesh.position.z;
  if (e.onGround && e.mesh.position.y > 0 && !standingOnCrate(ex, ez, e.radius)) e.onGround = false;
  tryJumpToPlayerCrate(e);
  if (e.onGround) return;
  const prevY = e.mesh.position.y;
  e.vy -= CFG.gravity * dt;
  e.mesh.position.y += e.vy * dt;
  if (e.mesh.position.y <= 0) {
    e.mesh.position.y = 0;
    e.vy = 0;
    e.onGround = true;
    return;
  }
  if (e.vy <= 0) {
    for (const c of crateAABBs) {
      if (prevY >= c.maxY - 0.001 && e.mesh.position.y <= c.maxY && circleOverlapsCrate(ex, ez, e.radius, c)) {
        e.mesh.position.y = c.maxY;
        e.vy = 0;
        e.onGround = true;
        break;
      }
    }
  }
}