/** Remappable keyboard controls: game actions → KeyboardEvent.code, plus control options. Saved per browser. */

export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'up' | 'down' | 'boost'
  | 'use' | 'land' | 'exit' | 'target' | 'autopilot' | 'map' | 'bait' | 'uv' | 'view' | 'music' | 'whistle' | 'roll' | 'dismiss' | 'zoomIn' | 'zoomOut' | 'camera' | 'snap' | 'pause';

/** Every action, grouped and described for the controls screen. */
export const ACTIONS: { id: Action; label: string; group: string }[] = [
  { id: 'forward', label: 'Forward (or ↑)', group: 'Moving' },
  { id: 'back', label: 'Back (or ↓)', group: 'Moving' },
  { id: 'left', label: 'Left (or ←)', group: 'Moving' },
  { id: 'right', label: 'Right (or →)', group: 'Moving' },
  { id: 'up', label: 'Jump · jetpack (hold) · fly up · take off', group: 'Moving' },
  { id: 'down', label: 'Crouch · fly down', group: 'Moving' },
  { id: 'boost', label: 'Sprint · boost (or right Shift)', group: 'Moving' },
  { id: 'use', label: 'Interact · board ship · get up', group: 'Actions' },
  { id: 'land', label: 'Land · dock · engage autopilot on the star chart', group: 'Actions' },
  { id: 'exit', label: 'Step outside (from the pilot seat)', group: 'Actions' },
  { id: 'target', label: "Target what you're looking at", group: 'Actions' },
  { id: 'autopilot', label: 'Autopilot · recall ship (with beacon)', group: 'Actions' },
  { id: 'bait', label: 'Drop bait', group: 'Actions' },
  { id: 'camera', label: 'Raise · lower camera', group: 'Actions' },
  { id: 'snap', label: 'Snap a photo (while framing)', group: 'Actions' },
  { id: 'uv', label: 'UV filter (while framing)', group: 'Actions' },
  { id: 'zoomIn', label: 'Zoom in (while framing)', group: 'Actions' },
  { id: 'zoomOut', label: 'Zoom out (while framing)', group: 'Actions' },
  { id: 'whistle', label: 'Critter whistle (with the whistle)', group: 'Actions' },
  { id: 'dismiss', label: 'Release a pet (hold, while pointing at it)', group: 'Actions' },
  { id: 'map', label: 'Star chart', group: 'Other' },
  { id: 'roll', label: 'Camera roll (quick look)', group: 'Other' },
  { id: 'view', label: 'First / third-person view', group: 'Other' },
  { id: 'music', label: 'Music on / off', group: 'Other' },
  { id: 'pause', label: 'Pause (or Esc)', group: 'Other' },
];

export const DEFAULT_KEYS: Record<Action, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', up: 'Space', down: 'KeyC', boost: 'ShiftLeft',
  use: 'KeyE', land: 'KeyL', exit: 'KeyX', target: 'KeyT', autopilot: 'KeyR', map: 'KeyM', bait: 'KeyB', uv: 'KeyF', view: 'KeyV', music: 'KeyN', whistle: 'KeyG', roll: 'Tab', dismiss: 'KeyQ', zoomIn: 'KeyQ', zoomOut: 'KeyZ', camera: 'KeyH', snap: 'Enter', pause: 'KeyP',
};

/** Second keys, so either hand can do the moving: each works unless you've given it another job. */
const ALTERNATES: Partial<Record<Action, string>> = { forward: 'ArrowUp', back: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', boost: 'ShiftRight', snap: 'NumpadEnter' };

/** Zooming only happens while framing and releasing a pet only while not, so these can share a key. */
const canShare = (a: Action, b: Action) => (a === 'dismiss' && (b === 'zoomIn' || b === 'zoomOut')) || (b === 'dismiss' && (a === 'zoomIn' || a === 'zoomOut'));

/** Keys that can't be bound: Escape always closes windows / pauses, and system modifier keys. */
export const RESERVED = new Set(['Escape', 'MetaLeft', 'MetaRight', 'F9', 'ContextMenu']);

const STORE = 'expedition-controls';

const NAMES: Record<string, string> = {
  Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R-Shift', ControlLeft: 'Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'Alt', AltRight: 'R-Alt',
  Tab: 'Tab', Enter: 'Enter', Backspace: 'Bksp', CapsLock: 'Caps', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
};

class Controls {
  keys: Record<Action, string> = { ...DEFAULT_KEYS };
  /** C (or whatever crouch is bound to) toggles crouching instead of being held. */
  crouchToggle = false;
  /** Sprint (on foot) and boost (flying) toggle on and off with a press instead of being held. */
  boostToggle = false;
  /** Mouse look/steer speed multiplier. */
  sensitivity = 1;
  /** Labels from the player's real keyboard layout, where the browser can tell us (so AZERTY shows A for KeyQ). */
  private layout: Map<string, string> | null = null;

  constructor() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE) ?? 'null');
      if (d?.keys) {
        for (const a of Object.keys(DEFAULT_KEYS) as Action[]) if (typeof d.keys[a] === 'string') this.keys[a] = d.keys[a];
        // an action added since these were saved (like pause) doesn't take a key the player has already given to something else
        for (const a of Object.keys(DEFAULT_KEYS) as Action[]) {
          if (typeof d.keys[a] !== 'string' && (Object.keys(this.keys) as Action[]).some((b) => b !== a && this.keys[b] === this.keys[a] && !canShare(a, b))) this.keys[a] = '';
        }
      }
      this.crouchToggle = !!d?.crouchToggle;
      this.boostToggle = !!d?.boostToggle;
      if (typeof d?.sensitivity === 'number') this.sensitivity = d.sensitivity;
    } catch { /* ignore */ }
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
    kb?.getLayoutMap?.().then((m) => (this.layout = m)).catch(() => {});
  }

  save() {
    try { localStorage.setItem(STORE, JSON.stringify({ keys: this.keys, crouchToggle: this.crouchToggle, boostToggle: this.boostToggle, sensitivity: this.sensitivity })); } catch { /* ignore */ }
  }

  /** Bind an action to a key. If another action had that key, it takes this action's old key (a swap). */
  set(action: Action, code: string) {
    const other = (Object.keys(this.keys) as Action[]).find((a) => a !== action && this.keys[a] === code && !canShare(a, action));
    if (other) this.keys[other] = this.keys[action];
    this.keys[action] = code;
    this.save();
    return other ?? null;
  }

  reset() {
    this.keys = { ...DEFAULT_KEYS };
    this.crouchToggle = false;
    this.boostToggle = false;
    this.sensitivity = 1;
    this.save();
  }

  /** An action's second key, if it has one and it's still free. */
  alternate(a: Action): string | null {
    const code = ALTERNATES[a];
    return code && !Object.values(this.keys).includes(code) ? code : null;
  }

  codeLabel(code: string): string {
    if (!code) return '—';
    if (NAMES[code]) return NAMES[code];
    const fromLayout = this.layout?.get(code);
    if (fromLayout && fromLayout.trim()) return fromLayout.toUpperCase();
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
    return code;
  }

  label(a: Action): string {
    return this.codeLabel(this.keys[a]);
  }

  /** The four movement keys as one label: "WASD" for letters, otherwise spaced out (e.g. "↑←↓→"). */
  moveLabel(): string {
    const l = (['forward', 'left', 'back', 'right'] as Action[]).map((a) => this.label(a));
    return l.every((x) => x.length === 1) ? l.join('') : l.join(' ');
  }
}

export const controls = new Controls();
