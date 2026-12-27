(function () {
  window.RVG = window.RVG || {};

  const FULL_BOX = [[0, 0, 0, 1, 1, 1]];
  const SLAB_BOTTOM = [[0, 0, 0, 1, 0.5, 1]];
  const SLAB_TOP = [[0, 0.5, 0, 1, 1, 1]];
  const CROSS_BOX = [[0.15, 0, 0.15, 0.85, 0.85, 0.85]];

  function getCollisionBoxes(state) {
    const id = state & 0xFF;
    if (id === 0) return null;
    const b = RVG.getBlock(id);
    if (!b.solid) return null;

    if (b.shape === 'full') return FULL_BOX;
    if (b.shape === 'slab') {
      return ((state >> 8) & 1) ? SLAB_TOP : SLAB_BOTTOM;
    }
    if (b.shape === 'stair') {
      const meta = (state >> 8) & 0xFF;
      const dir = meta & 0x03;
      const upDown = (meta & 0x04) !== 0;
      const base = upDown ? [0, 0.5, 0, 1, 1, 1] : [0, 0, 0, 1, 0.5, 1];
      const sy0 = upDown ? 0 : 0.5;
      const sy1 = upDown ? 0.5 : 1;
      let step;
      if (dir === 0) step = [0, sy0, 0, 1, sy1, 0.5];
      else if (dir === 1) step = [0.5, sy0, 0, 1, sy1, 1];
      else if (dir === 2) step = [0, sy0, 0.5, 1, sy1, 1];
      else step = [0, sy0, 0, 0.5, sy1, 1];
      return [base, step];
    }
    return FULL_BOX;
  }

  function getRayBoxes(state) {
    const id = state & 0xFF;
    if (id === 0) return null;
    const b = RVG.getBlock(id);
    if (b.liquid) return null;
    if (b.shape === 'cross') return CROSS_BOX;
    return getCollisionBoxes(state);
  }

  function intersectRayAABB(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
    let tMin = -Infinity;
    let tMax = Infinity;
    let nx = 0, ny = 0, nz = 0;

    // X slab
    if (Math.abs(dx) < 1e-8) {
      if (ox < minX || ox > maxX) return null;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - ox) * inv;
      let t2 = (maxX - ox) * inv;
      let n = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
      if (t1 > tMin) { tMin = t1; nx = n; ny = 0; nz = 0; }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return null;
    }

    // Y slab
    if (Math.abs(dy) < 1e-8) {
      if (oy < minY || oy > maxY) return null;
    } else {
      const inv = 1 / dy;
      let t1 = (minY - oy) * inv;
      let t2 = (maxY - oy) * inv;
      let n = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
      if (t1 > tMin) { tMin = t1; nx = 0; ny = n; nz = 0; }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return null;
    }

    // Z slab
    if (Math.abs(dz) < 1e-8) {
      if (oz < minZ || oz > maxZ) return null;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - oz) * inv;
      let t2 = (maxZ - oz) * inv;
      let n = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
      if (t1 > tMin) { tMin = t1; nx = 0; ny = 0; nz = n; }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return null;
    }

    if (tMax < 0) return null;
    const t = tMin >= 0 ? tMin : 0;
    return { t, nx, ny, nz };
  }

  function raycastVoxel(world, ox, oy, oz, dx, dy, dz, maxDist = 6.0) {
    let vx = Math.floor(ox);
    let vy = Math.floor(oy);
    let vz = Math.floor(oz);

    const stepX = dx > 0 ? 1 : (dx < 0 ? -1 : 0);
    const stepY = dy > 0 ? 1 : (dy < 0 ? -1 : 0);
    const stepZ = dz > 0 ? 1 : (dz < 0 ? -1 : 0);

    const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;

    let tMaxX = stepX > 0 ? (vx + 1 - ox) * tDeltaX : (stepX < 0 ? (ox - vx) * tDeltaX : Infinity);
    let tMaxY = stepY > 0 ? (vy + 1 - oy) * tDeltaY : (stepY < 0 ? (oy - vy) * tDeltaY : Infinity);
    let tMaxZ = stepZ > 0 ? (vz + 1 - oz) * tDeltaZ : (stepZ < 0 ? (oz - vz) * tDeltaZ : Infinity);

    let lastNx = 0, lastNy = 0, lastNz = 0;
    let dist = 0;

    for (let i = 0; i < 64; i++) {
      if (vy >= 0 && vy < 128) {
        const state = world.getBlockState(vx, vy, vz);
        const boxes = getRayBoxes(state);
        if (boxes) {
          let best = null;
          for (let b = 0; b < boxes.length; b++) {
            const box = boxes[b];
            const res = intersectRayAABB(
              ox, oy, oz, dx, dy, dz,
              vx + box[0], vy + box[1], vz + box[2],
              vx + box[3], vy + box[4], vz + box[5]
            );
            if (res && res.t <= maxDist && (!best || res.t < best.t)) {
              best = res;
            }
          }
          if (best) {
            const useFace = best.t === 0 ? { nx: lastNx, ny: lastNy, nz: lastNz } : best;
            return {
              x: vx,
              y: vy,
              z: vz,
              blockId: state & 0xFF,
              meta: (state >> 8) & 0xFF,
              nx: useFace.nx,
              ny: useFace.ny,
              nz: useFace.nz,
              dist: best.t,
              hitPoint: [ox + dx * best.t, oy + dy * best.t, oz + dz * best.t],
              boxes,
            };
          }
        }
      }

      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          dist = tMaxX;
          if (dist > maxDist) break;
          vx += stepX;
          tMaxX += tDeltaX;
          lastNx = -stepX; lastNy = 0; lastNz = 0;
        } else {
          dist = tMaxZ;
          if (dist > maxDist) break;
          vz += stepZ;
          tMaxZ += tDeltaZ;
          lastNx = 0; lastNy = 0; lastNz = -stepZ;
        }
      } else {
        if (tMaxY < tMaxZ) {
          dist = tMaxY;
          if (dist > maxDist) break;
          vy += stepY;
          tMaxY += tDeltaY;
          lastNx = 0; lastNy = -stepY; lastNz = 0;
        } else {
          dist = tMaxZ;
          if (dist > maxDist) break;
          vz += stepZ;
          tMaxZ += tDeltaZ;
          lastNx = 0; lastNy = 0; lastNz = -stepZ;
        }
      }
    }
    return null;
  }

  function overlapsWorldAABB(world, minX, minY, minZ, maxX, maxY, maxZ) {
    const x0 = Math.floor(minX), x1 = Math.floor(maxX - 1e-6);
    const y0 = Math.floor(minY), y1 = Math.floor(maxY - 1e-6);
    const z0 = Math.floor(minZ), z1 = Math.floor(maxZ - 1e-6);

    for (let y = y0; y <= y1; y++) {
      if (y < 0) return true;
      if (y >= 128) continue;
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const state = world.getBlockState(x, y, z);
          const boxes = getCollisionBoxes(state);
          if (!boxes) continue;
          for (let i = 0; i < boxes.length; i++) {
            const b = boxes[i];
            if (
              maxX > x + b[0] + 1e-6 && minX < x + b[3] - 1e-6 &&
              maxY > y + b[1] + 1e-6 && minY < y + b[4] - 1e-6 &&
              maxZ > z + b[2] + 1e-6 && minZ < z + b[5] - 1e-6
            ) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  function sweepAxis(world, minX, minY, minZ, maxX, maxY, maxZ, delta, axis) {
    if (Math.abs(delta) < 1e-7) return 0;

    // Expand query region along sweep direction
    const qMinX = axis === 0 && delta < 0 ? minX + delta : minX;
    const qMaxX = axis === 0 && delta > 0 ? maxX + delta : maxX;
    const qMinY = axis === 1 && delta < 0 ? minY + delta : minY;
    const qMaxY = axis === 1 && delta > 0 ? maxY + delta : maxY;
    const qMinZ = axis === 2 && delta < 0 ? minZ + delta : minZ;
    const qMaxZ = axis === 2 && delta > 0 ? maxZ + delta : maxZ;

    const x0 = Math.floor(qMinX), x1 = Math.floor(qMaxX);
    const y0 = Math.floor(qMinY), y1 = Math.floor(qMaxY);
    const z0 = Math.floor(qMinZ), z1 = Math.floor(qMaxZ);

    let allowed = delta;
    const EPS = 1e-4;

    for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= 128) continue;
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const state = world.getBlockState(x, y, z);
          const boxes = getCollisionBoxes(state);
          if (!boxes) continue;

          for (let i = 0; i < boxes.length; i++) {
            const b = boxes[i];
            const bx0 = x + b[0], by0 = y + b[1], bz0 = z + b[2];
            const bx1 = x + b[3], by1 = y + b[4], bz1 = z + b[5];

            if (axis === 1) {
              if (maxX <= bx0 + EPS || minX >= bx1 - EPS || maxZ <= bz0 + EPS || minZ >= bz1 - EPS) continue;
              if (delta > 0 && maxY <= by0 + EPS) {
                allowed = Math.min(allowed, by0 - maxY);
              } else if (delta < 0 && minY >= by1 - EPS) {
                allowed = Math.max(allowed, by1 - minY);
              }
            } else if (axis === 0) {
              if (maxY <= by0 + EPS || minY >= by1 - EPS || maxZ <= bz0 + EPS || minZ >= bz1 - EPS) continue;
              if (delta > 0 && maxX <= bx0 + EPS) {
                allowed = Math.min(allowed, bx0 - maxX);
              } else if (delta < 0 && minX >= bx1 - EPS) {
                allowed = Math.max(allowed, bx1 - minX);
              }
            } else {
              if (maxX <= bx0 + EPS || minX >= bx1 - EPS || maxY <= by0 + EPS || minY >= by1 - EPS) continue;
              if (delta > 0 && maxZ <= bz0 + EPS) {
                allowed = Math.min(allowed, bz0 - maxZ);
              } else if (delta < 0 && minZ >= bz1 - EPS) {
                allowed = Math.max(allowed, bz1 - minZ);
              }
            }
          }
        }
      }
    }
    return allowed;
  }

  function movePlayerWithPhysics(world, player, dx, dy, dz) {
    const r = player.radius;
    const h = player.height;
    let x = player.x;
    let y = player.y;
    let z = player.z;

    // 1. Vertical sweep
    const ay = sweepAxis(world, x - r, y, z - r, x + r, y + h, z + r, dy, 1);
    y += ay;
    const hitGround = dy < 0 && Math.abs(ay - dy) > 1e-5;
    const hitCeiling = dy > 0 && Math.abs(ay - dy) > 1e-5;

    // 2. Horizontal X & Z with smooth step-up for slabs & stairs!
    const origX = x, origZ = z;
    let ax = sweepAxis(world, x - r, y, z - r, x + r, y + h, z + r, dx, 0);
    x += ax;
    let az = sweepAxis(world, x - r, y, z - r, x + r, y + h, z + r, dz, 2);
    z += az;

    const blockedHoriz = Math.abs(ax - dx) > 1e-5 || Math.abs(az - dz) > 1e-5;
    if (blockedHoriz && (player.onGround || hitGround) && !player.crouching) {
      const STEP_H = 0.55;
      // Check if player can lift up STEP_H and advance farther cleanly
      if (!overlapsWorldAABB(world, origX - r, y + STEP_H, origZ - r, origX + r, y + STEP_H + h, origZ + r)) {
        const sx = sweepAxis(world, origX - r, y + STEP_H, origZ - r, origX + r, y + STEP_H + h, origZ + r, dx, 0);
        const sz = sweepAxis(world, origX + sx - r, y + STEP_H, origZ - r, origX + sx + r, y + STEP_H + h, origZ + r, dz, 2);
        const origDist = ax * ax + az * az;
        const stepDist = sx * sx + sz * sz;
        if (stepDist > origDist + 1e-5) {
          const drop = sweepAxis(
            world,
            origX + sx - r, y + STEP_H, origZ + sz - r,
            origX + sx + r, y + STEP_H + h, origZ + sz + r,
            -STEP_H, 1
          );
          x = origX + sx;
          z = origZ + sz;
          y = y + STEP_H + drop;
        }
      }
    }

    // Prevent falling below bedrock y=1
    if (y < 1) y = 1;

    player.x = x;
    player.y = y;
    player.z = z;
    return { hitGround, hitCeiling };
  }

  function blockOverlapsPlayer(player, bx, by, bz, state) {
    const boxes = getCollisionBoxes(state);
    if (!boxes) return false;
    const minX = player.x - player.radius;
    const maxX = player.x + player.radius;
    const minY = player.y;
    const maxY = player.y + player.height;
    const minZ = player.z - player.radius;
    const maxZ = player.z + player.radius;

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (
        maxX > bx + b[0] + 0.02 && minX < bx + b[3] - 0.02 &&
        maxY > by + b[1] + 0.02 && minY < by + b[4] - 0.02 &&
        maxZ > bz + b[2] + 0.02 && minZ < bz + b[5] - 0.02
      ) {
        return true;
      }
    }
    return false;
  }

  RVG.Physics = {
    getCollisionBoxes,
    getRayBoxes,
    raycastVoxel,
    movePlayerWithPhysics,
    blockOverlapsPlayer,
    overlapsWorldAABB,
  };
})();
