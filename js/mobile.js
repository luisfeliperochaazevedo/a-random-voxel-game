(function () {
  window.RVG = window.RVG || {};

  class MobileControls {
    constructor(callbacks) {
      this.callbacks = callbacks || {};
      this.overlay = document.getElementById('mobile-controls');
      this.lookZone = document.getElementById('touch-look-zone');
      this.stickZone = document.getElementById('joystick-zone');
      this.stickBase = document.getElementById('joystick-base');
      this.stickKnob = document.getElementById('joystick-knob');

      this.btnJump = document.getElementById('mob-btn-jump');
      this.btnDown = document.getElementById('mob-btn-down');
      this.btnBreak = document.getElementById('mob-btn-break');
      this.btnPlace = document.getElementById('mob-btn-place');

      this.enabled = false;
      this.moveX = 0;
      this.moveZ = 0;
      this.sprint = false;
      this.jump = false;
      this.down = false;
      this.breaking = false;
      this.placing = false;
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;

      this.stickTouchId = null;
      this.lookTouchId = null;
      this.lastLookX = 0;
      this.lastLookY = 0;
      this.lastJumpTap = 0;

      this._bindEvents();
    }

    isTouchDevice() {
      return (
        'ontouchstart' in window ||
        (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
        (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
      );
    }

    updateVisibility(mobileMode, inGame) {
      const want = mobileMode === 'on' || (mobileMode === 'auto' && this.isTouchDevice());
      this.enabled = want && inGame;
      if (this.enabled) {
        this.overlay.classList.remove('hidden');
      } else {
        this.overlay.classList.add('hidden');
        this.resetState();
      }
    }

    resetState() {
      this.moveX = 0;
      this.moveZ = 0;
      this.sprint = false;
      this.jump = false;
      this.down = false;
      this.breaking = false;
      this.placing = false;
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
      this.stickTouchId = null;
      this.lookTouchId = null;
      this.stickKnob.style.transform = 'translate(-50%, -50%)';
    }

    consumeLookDelta() {
      const dx = this.lookDeltaX;
      const dy = this.lookDeltaY;
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
      return { dx, dy };
    }

    _updateStick(clientX, clientY) {
      const rect = this.stickBase.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.44;

      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }

      this.stickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;

      const nx = dx / maxR;
      const ny = -dy / maxR; // up on screen = positive forward moveZ
      const dead = 0.14;
      this.moveX = Math.abs(nx) < dead ? 0 : nx;
      this.moveZ = Math.abs(ny) < dead ? 0 : ny;
      this.sprint = dist > maxR * 0.82 && ny > 0.3;
    }

    _bindHoldBtn(btn, prop, onStart) {
      const setActive = (val, e) => {
        if (e) e.preventDefault();
        this[prop] = val;
        if (val) btn.classList.add('active');
        else btn.classList.remove('active');
        if (val && onStart) onStart();
      };

      btn.addEventListener('touchstart', (e) => setActive(true, e), { passive: false });
      btn.addEventListener('touchend', (e) => setActive(false, e), { passive: false });
      btn.addEventListener('touchcancel', (e) => setActive(false, e), { passive: false });

      // Also support mouse click/hold when testing mobile mode on desktop!
      btn.addEventListener('mousedown', (e) => setActive(true, e));
      window.addEventListener('mouseup', () => {
        if (this[prop]) setActive(false);
      });
    }

    _bindEvents() {
      // Joystick touch + mouse testing
      this.stickZone.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (this.stickTouchId !== null) return;
        const t = e.changedTouches[0];
        this.stickTouchId = t.identifier;
        this._updateStick(t.clientX, t.clientY);
      }, { passive: false });

      window.addEventListener('touchmove', (e) => {
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.stickTouchId) {
            this._updateStick(t.clientX, t.clientY);
          } else if (t.identifier === this.lookTouchId) {
            this.lookDeltaX += t.clientX - this.lastLookX;
            this.lookDeltaY += t.clientY - this.lastLookY;
            this.lastLookX = t.clientX;
            this.lastLookY = t.clientY;
          }
        }
      }, { passive: false });

      const endTouch = (e) => {
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.stickTouchId) {
            this.stickTouchId = null;
            this.moveX = 0;
            this.moveZ = 0;
            this.sprint = false;
            this.stickKnob.style.transform = 'translate(-50%, -50%)';
          }
          if (t.identifier === this.lookTouchId) {
            this.lookTouchId = null;
          }
        }
      };

      window.addEventListener('touchend', endTouch);
      window.addEventListener('touchcancel', endTouch);

      // Look zone
      this.lookZone.addEventListener('touchstart', (e) => {
        if (!this.enabled) return;
        if (this.lookTouchId !== null) return;
        const t = e.changedTouches[0];
        this.lookTouchId = t.identifier;
        this.lastLookX = t.clientX;
        this.lastLookY = t.clientY;
      }, { passive: true });

      // Action buttons
      this._bindHoldBtn(this.btnJump, 'jump', () => {
        const now = performance.now();
        if (now - this.lastJumpTap < 300) {
          if (this.callbacks.onToggleFlight) this.callbacks.onToggleFlight();
          this.lastJumpTap = 0;
        } else {
          this.lastJumpTap = now;
        }
      });

      this._bindHoldBtn(this.btnDown, 'down');
      this._bindHoldBtn(this.btnBreak, 'breaking');
      this._bindHoldBtn(this.btnPlace, 'placing');
    }
  }

  RVG.MobileControls = MobileControls;
})();
