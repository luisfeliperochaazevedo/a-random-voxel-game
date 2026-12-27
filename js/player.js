(function () {
  window.RVG = window.RVG || {};

  const B = RVG.BlockId;

  class Player {
    constructor(savedPlayer, mode) {
      const p = savedPlayer || {};
      this.x = typeof p.x === 'number' ? p.x : 8.5;
      this.y = typeof p.y === 'number' ? p.y : 60;
      this.z = typeof p.z === 'number' ? p.z : 8.5;
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
      this.yaw = typeof p.yaw === 'number' ? p.yaw : 0;
      this.pitch = typeof p.pitch === 'number' ? p.pitch : -0.15;

      this.radius = 0.30;
      this.baseHeight = 1.80;
      this.height = 1.80;

      this.mode = mode || 'creative'; // 'creative' | 'survival'
      this.flying = this.mode === 'creative' ? Boolean(p.flying) : false;
      this.onGround = false;
      this.inWater = false;
      this.headInWater = false;
      this.crouching = false;
      this.sprinting = false;

      this.health = typeof p.health === 'number' ? p.health : 20;
      this.maxHealth = 20;
      this.fallPeakY = this.y;
      this.damageFlash = 0;

      this.hotbar = Array.isArray(p.hotbar) && p.hotbar.length === 9
        ? p.hotbar.slice()
        : RVG.DEFAULT_HOTBAR.slice();
      this.selectedSlot = typeof p.selectedSlot === 'number' ? p.selectedSlot : 0;

      this.stepDist = 0;
      this.breakTargetKey = null;
      this.breakProgress = 0;
      this.creativeBreakCooldown = 0;
      this.placeCooldown = 0;
    }

    getEyePos() {
      const eyeOff = this.crouching ? 1.32 : 1.62;
      return {
        x: this.x,
        y: this.y + eyeOff,
        z: this.z,
        yaw: this.yaw,
        pitch: this.pitch,
        headInWater: this.headInWater,
      };
    }

    getLookVector() {
      const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      return {
        x: -sy * cp,
        y: sp,
        z: -cy * cp,
      };
    }

    getFacingDir4() {
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      if (Math.abs(fz) >= Math.abs(fx)) {
        return fz < 0 ? 0 : 2; // 0: North (-Z), 2: South (+Z)
      }
      return fx > 0 ? 1 : 3; // 1: East (+X), 3: West (-X)
    }

    getSelectedBlockId() {
      return this.hotbar[this.selectedSlot] || B.GRASS;
    }

    toggleFlight() {
      if (this.mode !== 'creative') return false;
      this.flying = !this.flying;
      if (this.flying) {
        this.vy = 0;
        this.fallPeakY = this.y;
      }
      return this.flying;
    }

    setMode(newMode) {
      this.mode = newMode;
      if (newMode !== 'creative') {
        this.flying = false;
      }
      this.breakProgress = 0;
    }

    update(dt, world, input) {
      if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt);
      if (this.creativeBreakCooldown > 0) this.creativeBreakCooldown = Math.max(0, this.creativeBreakCooldown - dt);
      if (this.placeCooldown > 0) this.placeCooldown = Math.max(0, this.placeCooldown - dt);

      // Check water status
      const feetId = world.getBlockId(Math.floor(this.x), Math.floor(this.y + 0.15), Math.floor(this.z));
      const waistId = world.getBlockId(Math.floor(this.x), Math.floor(this.y + 0.85), Math.floor(this.z));
      const eyePos = this.getEyePos();
      const headId = world.getBlockId(Math.floor(eyePos.x), Math.floor(eyePos.y), Math.floor(eyePos.z));

      const wasInWater = this.inWater;
      this.inWater = feetId === B.WATER || waistId === B.WATER;
      this.headInWater = headId === B.WATER;

      if (!wasInWater && this.inWater && this.vy < -5) {
        RVG.Audio.playSplash();
      }

      // Crouch handling
      this.crouching = input.down && !this.flying;
      this.height = this.crouching ? 1.48 : this.baseHeight;

      // Movement vector in XZ from yaw
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);

      let wishX = fx * input.moveZ + rx * input.moveX;
      let wishZ = fz * input.moveZ + rz * input.moveX;
      const wishLen = Math.hypot(wishX, wishZ);
      if (wishLen > 1e-4) {
        const norm = Math.min(1, wishLen) / wishLen;
        wishX *= norm;
        wishZ *= norm;
      }

      this.sprinting = input.sprint && input.moveZ > 0.25 && !this.crouching;

      if (this.flying) {
        const speed = this.sprinting ? 15.5 : 9.5;
        const targetVx = wishX * speed;
        const targetVz = wishZ * speed;
        let targetVy = 0;
        if (input.jump) targetVy += this.sprinting ? 10.5 : 7.8;
        if (input.down) targetVy -= this.sprinting ? 10.5 : 7.8;

        const blend = Math.min(1, dt * 12);
        this.vx += (targetVx - this.vx) * blend;
        this.vy += (targetVy - this.vy) * blend;
        this.vz += (targetVz - this.vz) * blend;
        this.fallPeakY = this.y;
      } else if (this.inWater) {
        const speed = this.sprinting ? 4.4 : 3.2;
        const accel = dt * 10;
        this.vx += (wishX * speed - this.vx) * Math.min(1, accel);
        this.vz += (wishZ * speed - this.vz) * Math.min(1, accel);

        // Gravity & swimming buoyancy
        this.vy -= 9.5 * dt;
        if (input.jump) {
          this.vy = Math.min(4.8, this.vy + 22 * dt);
        } else if (input.down) {
          this.vy = Math.max(-5.0, this.vy - 16 * dt);
        } else {
          this.vy *= Math.pow(0.15, dt);
        }
        this.fallPeakY = this.y;
      } else {
        // Ground / Air walk
        let speed = 4.6;
        if (this.sprinting) speed = 6.9;
        else if (this.crouching) speed = 2.4;

        const accel = this.onGround ? Math.min(1, dt * 18) : Math.min(1, dt * 6);
        this.vx += (wishX * speed - this.vx) * accel;
        this.vz += (wishZ * speed - this.vz) * accel;

        // Gravity
        this.vy = Math.max(-32, this.vy - 24.0 * dt);

        if (input.jump && this.onGround) {
          this.vy = 8.4;
          this.onGround = false;
        }
      }

      const prevX = this.x, prevZ = this.z;
      const res = RVG.Physics.movePlayerWithPhysics(world, this, this.vx * dt, this.vy * dt, this.vz * dt);

      if (res.hitGround) {
        if (this.mode === 'survival' && !this.inWater && !this.flying) {
          const fallDist = this.fallPeakY - this.y;
          if (fallDist > 3.6) {
            const dmg = Math.floor(fallDist - 3.0);
            this.health = Math.max(0, this.health - dmg);
            this.damageFlash = 0.35;
            RVG.Audio.playBlock('dirt', true);
            if (this.health <= 0) {
              // Respawn cleanly
              const sp = world.getSpawnPoint();
              this.x = sp.x; this.y = sp.y; this.z = sp.z;
              this.vx = this.vy = this.vz = 0;
              this.health = this.maxHealth;
              RVG.UI.showToast(RVG.getLang() === 'en' ? 'You fell! Respawned.' : 'Você caiu! Renascido no início.');
            }
          }
        }
        this.vy = 0;
        this.onGround = true;
        this.fallPeakY = this.y;
      } else {
        this.onGround = false;
        if (this.y > this.fallPeakY) this.fallPeakY = this.y;
      }

      if (res.hitCeiling && this.vy > 0) {
        this.vy = 0;
      }

      // Footsteps audio
      if (this.onGround && !this.flying) {
        const dist = Math.hypot(this.x - prevX, this.z - prevZ);
        this.stepDist += dist;
        if (this.stepDist >= (this.sprinting ? 1.85 : 2.2)) {
          this.stepDist = 0;
          const underId = world.getBlockId(Math.floor(this.x), Math.floor(this.y - 0.1), Math.floor(this.z));
          const b = RVG.getBlock(underId);
          RVG.Audio.playStep(this.inWater ? 'water' : (b.sound || 'stone'));
        }
      }
    }

    raycastTarget(world) {
      const eye = this.getEyePos();
      const dir = this.getLookVector();
      return RVG.Physics.raycastVoxel(world, eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 6.2);
    }

    tryBreak(dt, world, target, spawnParticles) {
      if (!target) {
        this.breakTargetKey = null;
        this.breakProgress = 0;
        return false;
      }
      const b = RVG.getBlock(target.blockId);
      if (b.unbreakable && this.mode !== 'creative') return false;
      if (target.y <= 0 && this.mode !== 'creative') return false;

      const key = `${target.x},${target.y},${target.z}`;
      if (this.mode === 'creative') {
        if (this.creativeBreakCooldown > 0) return false;
        this.creativeBreakCooldown = 0.19;
        world.setBlockState(target.x, target.y, target.z, 0);
        RVG.Audio.playBlock(b.sound, true);
        if (spawnParticles) spawnParticles(target.x + 0.5, target.y + 0.5, target.z + 0.5, target.blockId);
        return true;
      }

      // Survival mode timed break
      if (this.breakTargetKey !== key) {
        this.breakTargetKey = key;
        this.breakProgress = 0;
      }
      const dur = Math.max(0.12, b.hardness * 0.7);
      this.breakProgress += dt / dur;
      if (this.breakProgress >= 1.0) {
        this.breakProgress = 0;
        this.breakTargetKey = null;
        world.setBlockState(target.x, target.y, target.z, 0);
        RVG.Audio.playBlock(b.sound, true);
        if (spawnParticles) spawnParticles(target.x + 0.5, target.y + 0.5, target.z + 0.5, target.blockId);
        return true;
      }
      return false;
    }

    tryPlace(world, target) {
      if (!target || this.placeCooldown > 0) return false;
      const selId = this.getSelectedBlockId();
      if (!selId) return false;
      const selDef = RVG.getBlock(selId);

      // Special case: merging two matching slabs into a full block!
      if (selDef.shape === 'slab' && target.blockId === selId) {
        const hitMeta = target.meta & 1;
        if ((hitMeta === 0 && target.ny === 1) || (hitMeta === 1 && target.ny === -1)) {
          const fullId = selDef.fullBlockId || selId;
          if (!RVG.Physics.blockOverlapsPlayer(this, target.x, target.y, target.z, fullId)) {
            world.setBlockState(target.x, target.y, target.z, fullId);
            this.placeCooldown = 0.18;
            RVG.Audio.playBlock(selDef.sound, false);
            return true;
          }
        }
      }

      // Target placement voxel
      const targetDef = RVG.getBlock(target.blockId);
      const replaceTarget = targetDef.shape === 'cross';
      const px = replaceTarget ? target.x : target.x + target.nx;
      const py = replaceTarget ? target.y : target.y + target.ny;
      const pz = replaceTarget ? target.z : target.z + target.nz;

      if (py < 1 || py >= 127) return false;
      const existingId = world.getBlockId(px, py, pz);
      const existingDef = RVG.getBlock(existingId);
      if (existingId !== 0 && !existingDef.liquid && existingDef.shape !== 'cross') {
        return false;
      }

      let meta = 0;
      const fracY = target.hitPoint[1] - Math.floor(target.hitPoint[1]);

      if (selDef.shape === 'slab') {
        if (target.ny === -1) meta = 1;
        else if (target.ny === 1) meta = 0;
        else meta = fracY > 0.5 ? 1 : 0;
      } else if (selDef.shape === 'stair') {
        const dir = this.getFacingDir4();
        const upDown = target.ny === -1 || (target.ny === 0 && fracY > 0.5);
        meta = dir | (upDown ? 4 : 0);
      } else if (selDef.liquid) {
        meta = 8; // source water block!
      }

      const newState = selId | (meta << 8);
      if (selDef.solid && RVG.Physics.blockOverlapsPlayer(this, px, py, pz, newState)) {
        return false;
      }

      world.setBlockState(px, py, pz, newState);
      this.placeCooldown = 0.18;
      RVG.Audio.playBlock(selDef.sound, false);
      return true;
    }

    pickBlock(target) {
      if (!target || !target.blockId) return false;
      const id = target.blockId;
      const existingIdx = this.hotbar.indexOf(id);
      if (existingIdx !== -1) {
        this.selectedSlot = existingIdx;
      } else {
        this.hotbar[this.selectedSlot] = id;
      }
      RVG.Audio.playClick();
      return true;
    }

    serialize() {
      return {
        x: Number(this.x.toFixed(3)),
        y: Number(this.y.toFixed(3)),
        z: Number(this.z.toFixed(3)),
        yaw: Number(this.yaw.toFixed(4)),
        pitch: Number(this.pitch.toFixed(4)),
        flying: this.flying,
        health: this.health,
        hotbar: this.hotbar.slice(),
        selectedSlot: this.selectedSlot,
      };
    }
  }

  RVG.Player = Player;
})();
