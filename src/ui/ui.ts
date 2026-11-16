import type { Photo } from '../game/progress';
import { controls, type Action } from '../core/bindings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const K = (k: string) => `<span class="key">${k}</span>`;
/** Key badge for a remappable action, showing whatever key it's bound to now. */
export const KB = (a: Action) => K(controls.label(a));

/** Thin DOM layer for the HUD, toasts, viewfinder, polaroid and modal panels. */
export class UI {
  private toastEl = $('toasts');
  private guideEl = $('guides');
  private guides = new Map<string, HTMLElement>();
  private promptEl = $('prompt');
  private polTimer = 0;
  panelOpen: string | null = null;
  onPanelClose: (() => void) | null = null;

  show(id: string, on: boolean) {
    $(id).classList.toggle('hidden', !on);
  }

  text(id: string, t: string) {
    const el = $(id);
    if (el.textContent !== t) el.textContent = t;
  }

  html(id: string, h: string) {
    const el = $(id);
    if (el.innerHTML !== h) el.innerHTML = h;
  }

  toast(msg: string, big = false, ms = 3200) {
    const el = document.createElement('div');
    el.className = 'toast' + (big ? ' big' : '');
    el.innerHTML = msg;
    this.toastEl.appendChild(el);
    while (this.toastEl.children.length > 4) this.toastEl.firstChild!.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
  }

  /** A tutorial-spine message: stays up, pulsing softly, until guideDone(id). */
  guide(id: string, msg: string) {
    let el = this.guides.get(id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast guide';
      this.guideEl.appendChild(el);
      this.guides.set(id, el);
    }
    el.innerHTML = msg;
  }

  guideActive(id: string): boolean {
    return this.guides.has(id);
  }

  guideDone(id: string) {
    const el = this.guides.get(id);
    if (!el) return;
    this.guides.delete(id);
    el.classList.add('out');
    setTimeout(() => el.remove(), 400);
  }

  /** How far round the hold-to-confirm ring in the prompt has filled (0–1). */
  promptHold(p: number) {
    this.promptEl.style.setProperty('--hold', String(p));
  }

  prompt(html: string | null) {
    if (!html) { this.promptEl.classList.add('hidden'); return; }
    this.promptEl.classList.remove('hidden');
    if (this.promptEl.innerHTML !== html) this.promptEl.innerHTML = html;
  }

  stats(credits: number, film: number, filmMax: number, bait: number, showBait: boolean) {
    this.text('credits', credits.toLocaleString());
    this.text('film', `${film}/${filmMax}`);
    this.text('bait', String(bait));
    this.show('bait-pill', showBait);
  }

  location(name: string, sub: string) {
    this.text('loc-name', name);
    this.text('loc-sub', sub);
  }

  hint(html: string) {
    this.html('controls-hint', html);
  }

  marker(id: string, x: number | null, y: number, label: string) {
    const el = $(id);
    if (x === null) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    const l = el.querySelector('.tlabel')!;
    if (l.textContent !== label) l.textContent = label;
  }

  flash() {
    const f = $('flash');
    f.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on')));
  }

  fade(on: boolean) {
    $('fade').classList.toggle('on', on);
  }

  polaroid(p: Photo) {
    ($('pol-img') as HTMLImageElement).src = p.thumb;
    this.text('pol-name', p.subjectName);
    this.text('pol-stars', p.stars ? '★'.repeat(p.stars) + '☆'.repeat(3 - p.stars) : '');
    this.text('pol-tags', p.tags.join(' · '));
    this.text('pol-value', `✦ ${p.value}`);
    const el = $('polaroid');
    el.classList.add('hidden');
    void el.offsetWidth;
    el.classList.remove('hidden');
    clearTimeout(this.polTimer);
    this.polTimer = window.setTimeout(() => el.classList.add('hidden'), 3500);
  }

  // ---------- panels ----------
  openPanel(key: string, title: string, tabs: { id: string; label: string }[], active: string, render: (tab: string, body: HTMLElement) => void) {
    this.panelOpen = key;
    this.show('panel', true);
    this.show('panel-menu', key !== 'pause');
    this.text('panel-title', title);
    const tabsEl = $('panel-tabs');
    tabsEl.innerHTML = '';
    const body = $('panel-body');
    const select = (id: string) => {
      tabsEl.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', (t as HTMLElement).dataset.id === id));
      body.innerHTML = '';
      body.scrollTop = 0;
      render(id, body);
    };
    for (const t of tabs) {
      const b = document.createElement('button');
      b.className = 'tab';
      b.textContent = t.label;
      b.dataset.id = t.id;
      b.onclick = () => select(t.id);
      tabsEl.appendChild(b);
    }
    $('panel-close').onclick = () => this.closePanel();
    select(active);
  }

  // ---------- pinned clues ----------
  setPins(items: { id: string; icon: string; title: string; clue: string; timed?: boolean }[]) {
    const box = $('pins');
    box.innerHTML = '';
    for (const it of items) {
      const d = document.createElement('div');
      d.className = 'pin';
      d.dataset.id = it.id;
      d.innerHTML = `<div class="pin-check">✓</div><div class="pin-body"><div class="pin-title">📌 ${it.icon} ${it.title}${it.timed ? ' <span class="pin-time"></span>' : ''}</div><div class="pin-clue">${it.clue}</div></div>`;
      box.appendChild(d);
    }
  }

  /** Update a pinned request's countdown. */
  pinTime(id: string, text: string, low: boolean) {
    const pin = $('pins').querySelector(`.pin[data-id="${CSS.escape(id)}"]`);
    const el = pin?.querySelector('.pin-time');
    if (el && el.textContent !== `⏳ ${text}`) el.textContent = `⏳ ${text}`;
    pin?.classList.toggle('low', low);
  }

  /** Tick off pins (check mark + strike-through), then call `after` once the animation has played. */
  completePins(ids: string[], after: () => void) {
    for (const id of ids) $('pins').querySelector(`.pin[data-id="${CSS.escape(id)}"]`)?.classList.add('done');
    setTimeout(after, 1900);
  }

  // ---------- celebration dialog (sits above panels) ----------
  dialogOpen = false;
  private dialogClose: (() => void) | null = null;

  dialog(html: string, button: string, onClose?: () => void, opts: { confetti?: boolean; cls?: string } = {}) {
    this.dialogOpen = true;
    this.dialogClose = onClose ?? null;
    const box = $('dialog-box');
    box.className = opts.cls ?? '';
    box.innerHTML = html;
    const b = document.createElement('button');
    b.className = 'btn pink';
    b.textContent = button;
    b.onclick = () => this.closeDialog();
    box.appendChild(b);
    const root = $('dialog');
    root.querySelectorAll('.confetti').forEach((c) => c.remove());
    if (opts.confetti === false) { this.show('dialog', true); b.focus(); return; }
    const colors = ['#ff8fa3', '#ffb36b', '#5fd0cf', '#b9a3d9', '#ffd84a', '#9fffa8'];
    for (let i = 0; i < 70; i++) {
      const c = document.createElement('div');
      c.className = 'confetti';
      c.style.left = `${Math.random() * 100}%`;
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = `${2.2 + Math.random() * 2.5}s`;
      c.style.animationDelay = `${Math.random() * 1.2}s`;
      root.appendChild(c);
    }
    this.show('dialog', true);
    b.focus();
  }

  closeDialog() {
    if (!this.dialogOpen) return;
    this.dialogOpen = false;
    this.show('dialog', false);
    const cb = this.dialogClose;
    this.dialogClose = null;
    cb?.();
  }

  closePanel() {
    if (!this.panelOpen) return;
    this.panelOpen = null;
    this.show('panel', false);
    const cb = this.onPanelClose;
    this.onPanelClose = null;
    cb?.();
  }
}
