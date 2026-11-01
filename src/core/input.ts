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
  /** When true (a menu is open), gameplay ignores input. */
  uiOpen = false;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.target instanceof HTMLInputElement) return; // typing a name, not playing
      if (e.code === 'Tab') e.preventDefault();
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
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
    document.addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) { this.lmb = false; this.rmb = false; this.down.clear(); }
    });
  }

  lock() {
    this.canvas.requestPointerLock()?.catch?.(() => {});
  }
  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Action key held (ignored while a menu is open). */
  key(a: Action): boolean {
    return !this.uiOpen && this.down.has(controls.keys[a]);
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
