import { SLOT_COUNT, slotSummary, type SlotSummary } from '../game/saveSlots';

/**
 * The "Select slot" screen. Loading: an expedition's slot resumes it, an empty one starts a new expedition there.
 * Starting a new expedition: only the empty slots can be picked. Either way, a slot's trash can empties it.
 */
export interface SlotScreenOptions {
  mode: 'load' | 'new';
  /** The slot of the expedition being played right now, if one is (it can't be deleted from here). */
  playing: number | null;
  /** The slot the title screen would continue (marked as such). */
  current: number;
  play: (slot: number) => void;
  startNew: (slot: number) => void;
  clear: (slot: number) => Promise<void>;
  close?: () => void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** "Nov 17, 3:40 PM" (with the year, if it isn't this one). */
function when(t: number | null): string {
  if (!t) return 'a while ago';
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), hour: 'numeric', minute: '2-digit' });
}

/** One line identifying a slot's expedition, for the title screen. */
export function slotLine(s: SlotSummary): string {
  return `Slot ${s.slot} · ${s.starIcon} ${s.starName} · last played ${when(s.lastPlayed)}`;
}

function card(s: SlotSummary | null, slot: number, o: SlotScreenOptions): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'slot';
  const main = document.createElement('button');
  main.className = 'slot-main';
  if (s) {
    const tag = s.slot === o.playing ? ' <span class="slot-tag">playing now</span>' : s.slot === o.current && o.playing === null ? ' <span class="slot-tag">last played</span>' : '';
    main.innerHTML = `
      <div class="slot-head">Slot ${slot}${tag}</div>
      <div class="slot-star">${s.starIcon} ${esc(s.starName)}</div>
      <div class="slot-about">${esc(s.starLabel)} · System ${s.systemNumber}</div>
      <div class="slot-stats"><span>✦ ${s.credits.toLocaleString()}</span><span>🎒 ${s.gear} ${s.gear === 1 ? 'piece' : 'pieces'} of gear</span></div>
      <div class="slot-date">Last played ${when(s.lastPlayed)}</div>`;
    if (o.mode === 'new' || s.slot === o.playing) main.disabled = true;
    else main.onclick = () => o.play(slot);
    if (o.mode === 'new') main.title = 'This slot is in use. Empty it with the trash can to start a new expedition here.';
    if (s.slot !== o.playing) {
      const trash = document.createElement('button');
      trash.className = 'slot-trash';
      trash.title = `Delete the expedition in slot ${slot}`;
      trash.textContent = '🗑️';
      trash.onclick = async () => {
        if (!confirm(`Delete the expedition in slot ${slot}? Its progress and photos will be gone for good.`)) return;
        await o.clear(slot);
      };
      wrap.append(main, trash);
      return wrap;
    }
  } else {
    wrap.classList.add('slot-free');
    main.innerHTML = `<div class="slot-head">Slot ${slot}</div><div class="slot-empty">Empty · start a new expedition here</div>`;
    main.onclick = () => {
      if (o.mode === 'load' && !confirm(`Start a new expedition in slot ${slot}?`)) return;
      o.startNew(slot);
    };
  }
  wrap.append(main);
  return wrap;
}

/** Show the slot screen (and redraw it after a slot is emptied). */
export function openSlotScreen(o: SlotScreenOptions) {
  document.getElementById('slots')?.remove();
  const root = document.createElement('div');
  root.id = 'slots';
  const box = document.createElement('div');
  box.className = 'slots-box';
  box.innerHTML = `<h2>${o.mode === 'load' ? 'Load an expedition' : 'Choose a slot for your new expedition'}</h2>
    <p class="slots-note">${o.mode === 'load' ? 'Pick up where you left off, or start a new expedition in an empty slot.' : 'New expeditions go in an empty slot. To reuse one, empty it with its trash can first.'}</p>`;
  const list = document.createElement('div');
  list.className = 'slots-list';
  const redraw = () => {
    list.innerHTML = '';
    for (let slot = 1; slot <= SLOT_COUNT; slot++) list.append(card(slotSummary(slot), slot, { ...o, clear: async (n) => { await o.clear(n); redraw(); } }));
  };
  redraw();
  const back = document.createElement('button');
  back.className = 'ghost slots-back';
  back.textContent = 'Back';
  const close = () => { root.remove(); removeEventListener('keydown', onKey, true); o.close?.(); };
  const onKey = (e: KeyboardEvent) => { if (e.code === 'Escape') { e.stopImmediatePropagation(); close(); } };
  back.onclick = close;
  addEventListener('keydown', onKey, true);
  box.append(list, back);
  root.append(box);
  document.body.append(root);
}
