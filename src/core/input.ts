import { controls, type Action } from './bindings';

/** Keyboard + mouse state with pointer lock. Gameplay asks about actions; the bindings map them to KeyboardEvent.code. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  lmb = false;
  rmb = false;
  lmbPressed = false;
  rmbPressed = false;
  locked = false;
  /** Sprint/boost switched on, in toggle mode (see controls.boostToggle). */
  private boostOn = false;
  private wasMoving = false;
  /** When true (a menu is open), gameplay ignores input. */
  uiOpen = false;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.target instanceof HTMLInputElement) return; // typing a name, not playing
      if (e.code === 'Tab') e.preventDefault();
      if (this.locked && e.code.startsWith('Arrow')) e.preventDefault();
      this.down.add(e.code);
      this.pressed.add(e.code);
      // toggle mode: each press of the sprint/boost key switches it on or off
      if (controls.boostToggle && !this.uiOpen && (e.code === controls.keys.boost || e.code === controls.alternate('boost'))) this.boostOn = !this.boostOn;
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => { this.down.clear(); this.boostOn = false; });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX * controls.sensitivity;
      this.mouseDY += e.movementY * controls.sensitivity;
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.lmb = true; this.lmbPressed = true; }
      if (e.button === 2) { this.rmb = true; this.rmbPressed = true; }
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.lmb = false;
      if (e.button === 2) this.rmb = false;
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // (Safari's pinch doesn't come as a wheel event)
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) { this.lmb = false; this.rmb = false; this.down.clear(); this.boostOn = false; }
    });
  }

  /**
   * `wheel` counts mouse-wheel notches. A trackpad sends dozens of tiny scrolls for one swipe (which then coasts), so it counts
   * for how far it moved instead; and a pinch comes as a scroll with Ctrl held, which would zoom the whole page.
   */
  private onWheel(e: WheelEvent) {
    if (e.ctrlKey) e.preventDefault();
    if (!this.locked) return;
    if (e.ctrlKey) { this.wheel += e.deltaY / 12; return; }
    const legacy = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
    const trackpad = legacy ? legacy === -3 * e.deltaY : e.deltaMode === 0;
    this.wheel += trackpad ? e.deltaY / 60 : Math.sign(e.deltaY);
  }

  lock() {
    this.canvas.requestPointerLock()?.catch?.(() => {});
  }
  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Action key held (ignored while a menu is open). In toggle mode, sprint/boost is on from one press to the next. */
  key(a: Action): boolean {
    if (this.uiOpen) return false;
    if (a === 'boost' && controls.boostToggle) {
      // (stopping switches it off, so you don't set off at a sprint next time)
      const moving = (['forward', 'back', 'left', 'right', 'up', 'down'] as Action[]).some((m) => this.held(m));
      if (this.wasMoving && !moving) this.boostOn = false;
      this.wasMoving = moving;
      return this.boostOn;
    }
    return this.held(a);
  }
  /** Is the action's key (or its second key) down right now? */
  private held(a: Action): boolean {
    const alt = controls.alternate(a);
    return this.down.has(controls.keys[a]) || (!!alt && this.down.has(alt));
  }
  /** Action key pressed this frame (ignored while a menu is open). */
  hit(a: Action): boolean {
    return !this.uiOpen && this.pressed.has(controls.keys[a]);
  }
  /** Action key pressed this frame regardless of menus (for menu toggles). */
  hitAny(a: Action): boolean {
    return this.pressed.has(controls.keys[a]);
  }
  /** A specific physical key pressed this frame (for fixed, non-remappable keys like dev shortcuts). */
  hitCode(code: string): boolean {
    return this.pressed.has(code);
  }
  /** Swallow a key press so later code this frame doesn't also act on it. */
  consume(a: Action) {
    this.pressed.delete(controls.keys[a]);
  }
  axis(neg: Action, pos: Action): number {
    return (this.key(pos) ? 1 : 0) - (this.key(neg) ? 1 : 0);
  }

  endFrame() {
    this.pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.lmbPressed = false;
    this.rmbPressed = false;
  }
}
