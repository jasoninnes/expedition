import * as THREE from 'three';
import { CONFIG } from '../config';
import { currentSlot } from '../game/saveSlots';
import { ITEMS, SUITS, itemById, itemDesc, type ItemId, type SuitId } from '../game/items';
import { audio } from '../core/audio';
import { K, KB } from './ui';
import { controls, ACTIONS, RESERVED, type Action } from '../core/bindings';
import type { Game } from '../main';
import type { Planet } from '../world/planet';
import type { Station } from '../world/station';
import { catalogSections, isSighting, type CatalogSection } from '../game/catalog';
import { EVENTS, type EventKind } from '../world/events';
import { fieldNotes } from '../game/fieldNotes';
import { fills, isActive, activeCount, clockText, MAX_ACCEPTED } from '../game/requests';
import { PET_COST, PET_LIMIT, AQUARIUM_MAX } from '../ship/pet';
import { costOf } from '../game/balance';
import { STAR } from '../world/stars';
import type { PostcardPhoto } from '../main';

const stars = (n: number) => (n ? '★'.repeat(n) + '☆'.repeat(3 - n) : '');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function el(html: string): HTMLElement {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLElement;
}

/** A scrolling main column with a details panel on the right (catalog, camera roll). */
function splitPane(body: HTMLElement, into: HTMLElement = body): { main: HTMLElement; side: HTMLElement } {
  const wrap = el('<div class="split"><div class="split-main"></div><div class="split-side"></div></div>');
  body.style.height = '100%';
  into.appendChild(wrap);
  return { main: wrap.children[0] as HTMLElement, side: wrap.children[1] as HTMLElement };
}

/** Fill the details panel with an entry's field notes; `photo` overrides the catalog photo (camera roll). */
function showNotes(g: Game, side: HTMLElement, id: string, photo?: PostcardPhoto, provisional = false) {
  const got = photo ?? g.progress.catalog[id];
  const notes = fieldNotes(g.sys, id, g.progress, !!got);
  side.innerHTML = '';
  side.dataset.id = id;
  if (!notes) { side.appendChild(el(`<div class="fn-empty">No field notes for this one.</div>`)); return; }
  const facts = notes.facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  const tips = notes.tips.length ? `<h4>${notes.tipsTitle}</h4><ul>${notes.tips.map((t) => `<li>${t}</li>`).join('')}</ul>` : '';
  side.appendChild(el(`<div class="fn">
    ${got ? `<img class="fn-photo" src="${got.thumb}"/>` : `<div class="fn-sil">${notes.icon}</div>`}
    <div class="fn-kind">${notes.kind}</div>
    <div class="fn-name">${got ? esc(got.name) : '???'}</div>
    ${got && got.stars ? `<div class="stars">${stars(got.stars)}</div>` : ''}
    ${provisional ? `<div class="fn-roll">📷 On your camera roll. Sell it at the Home Station to report it.</div>` : ''}
    <p class="fn-lead">${notes.lead}</p>
    ${facts ? `<dl class="fn-facts">${facts}</dl>` : ''}
    ${tips}
  </div>`));
  const actions = el('<div class="fn-actions"></div>');
  if (!got) {
    // pinning is how you take a bit of the catalog with you, so the button sits up top
    const pinned = g.progress.pins.includes(id);
    const b = el(`<button class="btn ${pinned ? '' : 'pink'}">${pinned ? '📌 Unpin this clue' : '📌 Pin this clue to your screen'}</button>`) as HTMLButtonElement;
    b.onclick = () => { g.togglePin(id); syncPinMarks(g, side.closest('.cat-page') ?? side.parentElement!); showNotes(g, side, id, photo); };
    actions.appendChild(b);
    side.prepend(actions);
  } else {
    const b = el(`<button class="btn teal">💌 Make a postcard</button>`) as HTMLButtonElement;
    b.onclick = () => g.makePostcard(id, photo);
    actions.appendChild(b);
    side.appendChild(actions);
  }
  side.scrollTop = 0;
}

/** Update every card's pinned look (and its pin button) to match the current pins. */
function syncPinMarks(g: Game, root: ParentNode) {
  root.querySelectorAll<HTMLElement>('.card[data-id]').forEach((c) => {
    const on = g.progress.pins.includes(c.dataset.id!);
    c.classList.toggle('pinned-clue', on);
    const b = c.querySelector<HTMLElement>('.pin-btn');
    if (b) b.title = on ? 'Unpin this clue' : 'Pin this clue to your screen';
  });
  root.querySelectorAll<HTMLElement>('.unpin-all').forEach((b) => setUnpinAll(g, b));
}

/** Make a card selectable: clicking it highlights it and shows its notes. */
function selectable(card: HTMLElement, grid: HTMLElement, onPick: () => void) {
  card.classList.add('pickable');
  card.onclick = () => {
    grid.closest('.split-main')!.querySelectorAll('.card.selected').forEach((c) => c.classList.remove('selected'));
    card.classList.add('selected');
    audio.blip();
    onPick();
  };
}

const notesPrompt = (what: string) => el(`<div class="fn-empty">📖<br/>Click ${what} to read its field notes.</div>`);

export function rollTab(g: Game, body: HTMLElement, canSell: boolean) {
  const roll = g.progress.roll;
  if (!roll.length) {
    body.appendChild(el(`<div class="empty">Your camera roll is empty.<br/>Land on a planet, hold ${K('Right-click')} or tap ${KB('camera')} to frame a shot, and ${K('Left-click')} or ${KB('snap')} to snap!</div>`));
    return;
  }
  const { main, side } = splitPane(body);
  side.appendChild(notesPrompt('a photo'));
  const total = roll.reduce((s, p) => s + p.value, 0);
  const head = el(`<div class="bar-row"><div style="flex:1;font-size:18px;font-weight:600">${roll.length} photo${roll.length > 1 ? 's' : ''} · worth <b>✦ ${total}</b></div></div>`);
  if (canSell) {
    const b = el(`<button class="btn pink">Sell all for ✦ ${total}</button>`) as HTMLButtonElement;
    b.onclick = () => { g.sellAll(); body.innerHTML = ''; rollTab(g, body, canSell); };
    head.appendChild(b);
  } else head.appendChild(el(`<div class="meta">Sell your photos at the Home Station.</div>`));
  main.appendChild(head);
  const grid = el('<div class="grid"></div>');
  for (const p of roll) {
    const forRequest = g.progress.requests.some((r) => fills(r, p));
    const card = el(`<div class="card"><img src="${p.thumb}"/><div class="val${p.value ? '' : ' zero'}">✦ ${p.value}</div><div class="name">${esc(p.subjectName)}</div><div class="stars">${stars(p.stars)}</div>
      <div class="tags">${p.tags.map((t) => `<span class="tag ${tagClass(t)}">${esc(t)}</span>`).join('')}${forRequest ? '<span class="tag req">📋 Request</span>' : ''}</div><div class="meta">${esc(p.planetName)}</div></div>`);
    const id = p.subjectId ?? p.scenery?.[0]?.id;
    if (id) selectable(card, grid, () => showNotes(g, side, id, { thumb: p.thumb, name: p.subjectName, stars: p.stars, planetName: p.planetName, photoId: p.id }));
    grid.appendChild(card);
  }
  main.appendChild(grid);
}

/** Colour-code the little scoring tags on a photo. */
function tagClass(t: string): string {
  if (t.includes('NEW!')) return 'new';
  if (t === 'Duplicate') return 'dup';
  if (t.startsWith('Better shot!')) return 'better';
  return 'beh';
}

/** A catalog entry as the player knows it: reported (sold, in the catalog) or provisional (only on the camera roll so far). */
function entryStatus(g: Game, id: string): { photo: PostcardPhoto; provisional: boolean } | null {
  const c = g.progress.catalog[id];
  if (c) return { photo: { thumb: c.thumb, name: c.name, stars: c.stars, planetName: c.planetName, photoId: c.photoId }, provisional: false };
  let best: { thumb: string; name: string; stars: number; planetName: string; photoId: number } | null = null;
  for (const p of g.progress.roll) {
    const main = p.subjectId === id;
    const sc = p.scenery?.find((x) => x.id === id);
    if (!main && !sc) continue;
    const stars = main ? p.stars : 0;
    if (!best || stars > best.stars) best = { thumb: p.thumb, name: main ? p.subjectName : sc!.name, stars, planetName: p.planetName, photoId: p.id };
  }
  return best ? { photo: best, provisional: true } : null;
}

/** A planet drawn as a little CSS globe in its own colours (rings too, if it has them). */
function globe(p: Planet | null, size: number, icon = ''): string {
  if (!p) return `<div class="globe icon" style="width:${size}px;height:${size}px;font-size:${size * 0.5}px">${icon}</div>`;
  const c = p.type.colors;
  const water = p.type.water && p.type.water.kind !== 'ice' ? `radial-gradient(circle at 62% 66%, ${p.type.water.color} 0 22%, transparent 34%),` : '';
  const bg = `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.55), transparent 32%), ${water} radial-gradient(circle at 45% 45%, ${c.low2} 0%, ${c.low} 35%, ${c.mid} 65%, ${c.high} 100%)`;
  return `<div class="globe${p.features?.rings ? ' ringed' : ''}" style="width:${size}px;height:${size}px;background:${bg}"></div>`;
}

/** Catalog: an overview of worlds; click one for its page of photos and placeholders. Opens at the planet you're on. */
export function catalogTab(g: Game, body: HTMLElement) {
  const sections = catalogSections(g.sys);
  const sec = sections.find((x) => x.key === g.catalogPage);
  if (g.catalogPage === 'sightings') sightingsPage(g, body, sections);
  else if (sec) sectionPage(g, body, sections, sec);
  else catalogHome(g, body, sections);
}

/** "Unpin all" (hidden while nothing is pinned; syncPinMarks keeps its count up to date). */
function unpinAllButton(g: Game, body: HTMLElement): HTMLElement {
  const b = el(`<button class="btn unpin-all"></button>`) as HTMLButtonElement;
  b.onclick = () => { g.unpinAll(); body.innerHTML = ''; catalogTab(g, body); };
  setUnpinAll(g, b);
  return b;
}

function setUnpinAll(g: Game, b: HTMLElement) {
  const n = g.progress.pins.length;
  b.textContent = `📌 Unpin all (${n})`;
  b.classList.toggle('hidden', !n);
}

function openPage(g: Game, body: HTMLElement, key: string | null) {
  g.catalogPage = key;
  audio.blip();
  body.innerHTML = '';
  body.scrollTop = 0;
  catalogTab(g, body);
}

/** Rare events photographed so far (reported or still on the roll). */
function sightingIds(g: Game): string[] {
  const ids = new Set(Object.keys(g.progress.catalog).filter(isSighting));
  for (const p of g.progress.roll) for (const sc of p.scenery ?? []) if (isSighting(sc.id)) ids.add(sc.id);
  return [...ids].filter((id) => EVENTS[id.slice(2) as EventKind]);
}

function countFound(g: Game, s: CatalogSection) {
  let found = 0, roll = 0;
  for (const e of s.entries) { const st = entryStatus(g, e.id); if (st) { if (st.provisional) roll++; else found++; } }
  return { found, roll, total: s.entries.length };
}

function catalogHome(g: Game, body: HTMLElement, sections: CatalogSection[]) {
  body.style.height = '';
  let found = 0, roll = 0, total = 0;
  const counts = sections.map((s) => { const c = countFound(g, s); found += c.found; roll += c.roll; total += c.total; return c; });
  const pct = total ? Math.round((found / total) * 100) : 0;
  const pctRoll = total ? Math.round(((found + roll) / total) * 100) : 0;
  const bar = el(`<div class="bar-row"><b>Discovered ${found} / ${total}</b>${roll ? `<span class="meta">+${roll} on camera roll</span>` : ''}<div class="progress"><div class="roll" style="width:${pctRoll}%"></div><div style="width:${pct}%"></div></div><b>${pct}%</b></div>`);
  bar.appendChild(unpinAllButton(g, body));
  body.appendChild(bar);
  const here = g.catalogHere();
  const grid = el('<div class="cat-tiles"></div>');
  sections.forEach((s, i) => {
    const c = counts[i];
    const p = s.planet;
    const req = p?.type.requirement ? itemById(p.type.requirement) : null;
    const thumbs = s.entries.map((e) => entryStatus(g, e.id)).filter(Boolean).slice(-4).map((st) => `<img src="${st!.photo.thumb}"/>`).join('');
    const done = c.found === c.total;
    const tile = el(`<div class="cat-tile${s.key === here ? ' here' : ''}${done ? ' done' : ''}">
      ${globe(p, 64, s.icon)}
      <div class="cat-info">
        <div class="cat-name">${esc(s.title)}${done ? ' 🏆' : ''}</div>
        <div class="meta">${p ? p.type.label : s.blurb}${req && !g.progress.has(req.id) ? ` · 🔒 ${req.name}` : ''}</div>
        <div class="progress small"><div class="roll" style="width:${((c.found + c.roll) / c.total) * 100}%"></div><div style="width:${(c.found / c.total) * 100}%"></div></div>
        <div class="meta">${c.found}/${c.total} found${c.roll ? ` · +${c.roll} 📷` : ''}</div>
        <div class="cat-thumbs">${thumbs}</div>
      </div>
      ${s.key === here ? '<div class="here-badge">📍 You are here</div>' : ''}
    </div>`);
    tile.onclick = () => openPage(g, body, s.key);
    grid.appendChild(tile);
  });
  const seen = sightingIds(g);
  if (seen.length) {
    const tile = el(`<div class="cat-tile sightings">${globe(null, 64, '✨')}<div class="cat-info"><div class="cat-name">Rare sightings</div><div class="meta">Bonus photos of rare events</div><div class="meta">${seen.length} so far… who knows what else is out there?</div></div></div>`);
    tile.onclick = () => openPage(g, body, 'sightings');
    grid.appendChild(tile);
  }
  body.appendChild(grid);
}

/** Top of a catalog page: back to the overview, plus chips to hop straight to any other world. */
function catalogNav(g: Game, body: HTMLElement, sections: CatalogSection[], active: string): HTMLElement {
  const nav = el('<div class="cat-nav"><button class="btn cat-back">← All worlds</button><div class="cat-chips"></div></div>');
  (nav.querySelector('.cat-back') as HTMLElement).onclick = () => openPage(g, body, null);
  const chips = nav.querySelector('.cat-chips')!;
  const here = g.catalogHere();
  const list: { key: string; label: string; planet: Planet | null; icon: string; count: string }[] = sections.map((s) => {
    const c = countFound(g, s);
    return { key: s.key, label: s.title, planet: s.planet, icon: s.icon ?? '🌅', count: `${c.found + c.roll}/${c.total}` };
  });
  if (sightingIds(g).length) list.push({ key: 'sightings', label: 'Rare sightings', planet: null, icon: '✨', count: String(sightingIds(g).length) });
  for (const it of list) {
    const chip = el(`<button class="cat-chip${it.key === active ? ' on' : ''}">${globe(it.planet, 18, it.icon)}<span>${esc(it.label)}${it.key === here ? ' 📍' : ''}</span><span class="cnt">${it.count}</span></button>`);
    chip.onclick = () => openPage(g, body, it.key);
    chips.appendChild(chip);
  }
  nav.appendChild(unpinAllButton(g, body));
  // keep the active chip in view
  requestAnimationFrame(() => chips.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }));
  return nav;
}

function sectionPage(g: Game, body: HTMLElement, sections: CatalogSection[], s: CatalogSection) {
  const page = el('<div class="cat-page"></div>');
  body.appendChild(page);
  page.appendChild(catalogNav(g, body, sections, s.key));
  const { main, side } = splitPane(body, page);
  side.appendChild(notesPrompt('any entry, found or not,'));
  const p = s.planet;
  const c = countFound(g, s);
  const req = p?.type.requirement ? itemById(p.type.requirement) : null;
  const reqTxt = req ? ` · needs ${req.icon} ${req.name}${g.progress.has(req.id) ? ' ✔' : ''}` : '';
  main.appendChild(el(`<div class="cat-head">${globe(p, 56, s.icon)}<div><div class="cat-title">${esc(s.title)}${c.found === c.total ? ' 🏆' : ''}</div>
    <div class="meta">${p ? p.type.label : s.blurb}${reqTxt} · ${c.found}/${c.total} found${c.roll ? ` · +${c.roll} on camera roll` : ''}</div></div></div>`));
  const grid = el('<div class="grid"></div>');
  for (const e of s.entries) {
    const st = entryStatus(g, e.id);
    let card: HTMLElement;
    if (st) {
      card = el(`<div class="card${st.provisional ? ' provisional' : ''}"><img src="${st.photo.thumb}"/>${st.provisional ? '<div class="roll-banner">📷 On camera roll</div>' : ''}<div class="name">${esc(st.photo.name)}</div><div class="stars">${stars(st.photo.stars)}</div><div class="meta">${e.kind}${st.provisional ? ' · sell to report' : ''}</div></div>`);
      selectable(card, grid, () => showNotes(g, side, e.id, st.photo, st.provisional));
    } else {
      const icon = e.kind === 'creature' ? '?' : e.kind === 'flora' ? (p?.type.fauna === 'none' ? '🪨' : '✿') : e.kind === 'scenery' ? '🌅' : e.kind === 'space' ? '🌌' : '⛰';
      card = el(`<div class="card locked" data-id="${e.id}"><button class="pin-btn">📌</button><div class="sil">${icon}</div><div class="name">???</div><div class="meta">${esc(e.hint)}</div></div>`);
      selectable(card, grid, () => showNotes(g, side, e.id));
      (card.querySelector('.pin-btn') as HTMLElement).onclick = (ev) => {
        ev.stopPropagation();
        g.togglePin(e.id);
        syncPinMarks(g, page);
        if (side.dataset.id === e.id) showNotes(g, side, e.id);
      };
    }
    grid.appendChild(card);
  }
  main.appendChild(grid);
  syncPinMarks(g, page);
}

function sightingsPage(g: Game, body: HTMLElement, sections: CatalogSection[]) {
  const page = el('<div class="cat-page"></div>');
  body.appendChild(page);
  page.appendChild(catalogNav(g, body, sections, 'sightings'));
  const { main, side } = splitPane(body, page);
  side.appendChild(notesPrompt('a sighting'));
  const ids = sightingIds(g);
  main.appendChild(el(`<div class="cat-head">${globe(null, 56, '✨')}<div><div class="cat-title">Rare sightings</div><div class="meta">${ids.length} so far · bonus photos, who knows what else is out there…</div></div></div>`));
  const grid = el('<div class="grid"></div>');
  for (const id of ids) {
    const st = entryStatus(g, id)!;
    const card = el(`<div class="card sighting${st.provisional ? ' provisional' : ''}"><img src="${st.photo.thumb}"/>${st.provisional ? '<div class="roll-banner">📷 On camera roll</div>' : ''}<div class="name">${EVENTS[id.slice(2) as EventKind].icon} ${esc(st.photo.name)}</div><div class="meta">${esc(st.photo.planetName)}</div></div>`);
    selectable(card, grid, () => showNotes(g, side, id, st.photo, st.provisional));
    grid.appendChild(card);
  }
  main.appendChild(grid);
}

export function shopTab(g: Game, body: HTMLElement) {
  // the balance stays pinned to the top, right-aligned above the prices
  body.style.height = '';
  body.appendChild(el(`<div class="shop-head"><div class="meta">Upgrades & supplies</div><div class="shop-balance">You have <b>✦ ${g.progress.credits.toLocaleString()}</b></div></div>`));
  for (const it of ITEMS) {
    const owned = !it.berries && g.progress.has(it.id);
    const locked = it.requires && !g.progress.has(it.requires);
    const row = el(`<div class="shop-item"><div class="icon">${it.icon}</div><div class="info"><div class="name">${it.name}</div><div class="desc">${itemDesc(it)}</div></div></div>`);
    if (owned) row.appendChild(el(`<div class="owned">${it.id === 'warpCharge' ? 'Charged ✔' : 'Owned ✔'}</div>`));
    else if (locked) row.appendChild(el(`<div class="meta">Requires ${itemById(it.requires!).name}</div>`));
    else {
      const price = costOf(it, g.progress.chargesBought);
      const b = el(`<button class="btn teal">✦ ${price}</button>`) as HTMLButtonElement;
      b.disabled = g.progress.credits < price;
      b.onclick = () => { g.buy(it.id); body.innerHTML = ''; shopTab(g, body); };
      row.appendChild(b);
    }
    body.appendChild(row);
  }
}

export function gearTab(g: Game, body: HTMLElement) {
  const owned = ITEMS.filter((i) => g.progress.has(i.id));
  body.appendChild(el(`<div class="bar-row"><div style="font-size:18px;font-weight:600">🍓 Snack Berries: ${g.progress.bait} · 📷 Camera roll: ${g.progress.rollMax} shots</div></div>`));
  if (!owned.length) body.appendChild(el(`<div class="empty">The cargo hold is empty for now.<br/>Buy equipment at the Home Station shop.</div>`));
  for (const it of owned) body.appendChild(el(`<div class="shop-item"><div class="icon">${it.icon}</div><div class="info"><div class="name">${it.name}</div><div class="desc">${itemDesc(it)}</div></div></div>`));
}

/** Controls screen: click any key to rebind it (Esc cancels), choose hold or toggle crouch, and a mouse reference. */
export function helpTab(body: HTMLElement, note = '') {
  const rerender = (n = '') => { body.innerHTML = ''; helpTab(body, n); };
  const wrap = el(`<div class="controls">
    <div class="bar-row"><div style="flex:1">Click a key to change it, then press the new key (${K('Esc')} cancels).<div class="ctl-note">${esc(note)}</div></div></div>
    <div class="ctl-cols"></div>
  </div>`);
  const reset = el(`<button class="btn">Reset to defaults</button>`) as HTMLButtonElement;
  reset.onclick = () => { controls.reset(); audio.blip(); rerender('Controls reset to defaults.'); };
  wrap.querySelector('.bar-row')!.appendChild(reset);
  const cols = wrap.querySelector('.ctl-cols') as HTMLElement;

  const listen = (a: Action, btn: HTMLButtonElement) => {
    btn.blur();
    btn.textContent = 'Press a key…';
    btn.classList.add('listening');
    const h = (e: KeyboardEvent) => {
      window.removeEventListener('keydown', h, true);
      if (!btn.isConnected) return; // the window closed while waiting
      e.preventDefault();
      e.stopImmediatePropagation(); // don't let Esc close the menu, or the key reach the game
      if (e.code === 'Escape') { rerender(); return; }
      if (RESERVED.has(e.code)) { audio.error(); rerender(`${controls.codeLabel(e.code)} can't be used.`); return; }
      const swapped = controls.set(a, e.code);
      audio.blip(true);
      rerender(swapped ? `${actionLabel(swapped)} moved to ${controls.label(swapped)}.` : '');
    };
    window.addEventListener('keydown', h, true);
  };

  for (const group of ['Moving', 'Actions', 'Other']) {
    const sec = el(`<div class="ctl-sec"><h4>${group}</h4></div>`);
    for (const a of ACTIONS.filter((x) => x.group === group)) {
      const row = el(`<div class="ctl-row"><span class="ctl-label">${esc(a.label)}</span></div>`);
      const b = el(`<button class="keybtn">${esc(controls.label(a.id))}</button>`) as HTMLButtonElement;
      b.onclick = () => listen(a.id, b);
      row.appendChild(b);
      sec.appendChild(row);
      // hold or toggle, for crouching and for sprinting/boosting
      const mode = a.id === 'down' ? { label: 'Crouch mode', key: 'crouchToggle' as const } : a.id === 'boost' ? { label: 'Sprint · boost mode', key: 'boostToggle' as const } : null;
      if (mode) {
        const opt = el(`<div class="ctl-row"><span class="ctl-label">${mode.label}</span><div class="seg"></div></div>`);
        const seg = opt.querySelector('.seg')!;
        for (const [label, on] of [['Hold', false], ['Toggle', true]] as const) {
          const sb = el(`<button class="${controls[mode.key] === on ? 'on' : ''}">${label}</button>`) as HTMLButtonElement;
          sb.onclick = () => { controls[mode.key] = on; controls.save(); audio.blip(); rerender(); };
          seg.appendChild(sb);
        }
        sec.appendChild(opt);
      }
    }
    cols.appendChild(sec);
  }
  const mouse = el(`<div class="ctl-sec"><h4>Mouse</h4>
    <div class="ctl-row"><span class="ctl-label">Sensitivity</span><input class="sens" type="range" min="0.2" max="3" step="0.05"/><span class="sens-val"></span></div>
    <div class="ctl-row"><span class="ctl-label">Look · steer</span>${K('Mouse')}</div>
    <div class="ctl-row"><span class="ctl-label">Frame a photo (hold, or tap ${KB('camera')})</span>${K('Right-click')}</div>
    <div class="ctl-row"><span class="ctl-label">Snap (or ${KB('snap')})</span>${K('Left-click')}</div>
    <div class="ctl-row"><span class="ctl-label">Zoom (also the keys above) · camera distance</span>${K('Wheel')}</div>
    <div class="ctl-row"><span class="ctl-label">Close window (or pause, with none open)</span>${K('Esc')}</div>
  </div>`);
  const sens = mouse.querySelector('.sens') as HTMLInputElement;
  const sensVal = mouse.querySelector('.sens-val') as HTMLElement;
  sens.value = String(controls.sensitivity);
  sensVal.textContent = `${controls.sensitivity.toFixed(2)}×`;
  sens.oninput = () => { controls.sensitivity = +sens.value; sensVal.textContent = `${controls.sensitivity.toFixed(2)}×`; controls.save(); };
  cols.appendChild(mouse);
  cols.appendChild(el(`<div class="ctl-sec ctl-tips"><h4>Tips</h4>
    Bigger, centred, facing-you shots earn more stars. Sleeping, snacking, splashing or happy critters earn bonuses!<br/>
    Sunsets, other planets, moons, rings and your ship are worth snapping too.<br/>
    ${KB('down')} to sneak up on shy critters. Special worlds need a special suit: change at the suit locker by the airlock.<br/>
    Autopilot engages from the pilot seat or the chart beside it.
  </div>`));
  body.appendChild(wrap);
}

const actionLabel = (a: Action) => ACTIONS.find((x) => x.id === a)!.label.split(' · ')[0];

/** Top-down star chart; click a world to select it, then L (or the button) engages the autopilot. */
export function mapTab(g: Game, body: HTMLElement) {
  const wrap = el('<div class="map-wrap"><canvas id="map-canvas"></canvas><div class="map-side"><div class="map-list"></div><div class="map-go"></div><div class="map-warp"></div></div></div>');
  body.style.height = '100%';
  body.appendChild(wrap);
  const canvas = wrap.querySelector('canvas') as HTMLCanvasElement;
  const list = wrap.querySelector('.map-list') as HTMLElement;
  const go = wrap.querySelector('.map-go') as HTMLElement;
  const shipPos = g.ship.worldPos();
  const targets: (Planet | Station)[] = [g.sys.station, ...g.sys.planets];
  const sections = catalogSections(g.sys);
  const entries = new Map<Planet | Station, HTMLElement>();
  const select = (t: Planet | Station | null) => {
    g.mapSelection = t;
    if (t) { g.targetLock = t; audio.blip(true); }
    for (const [k, e] of entries) e.classList.toggle('selected', k === t);
    go.innerHTML = '';
    if (!t) { go.appendChild(el(`<div class="meta">Click a world to select it.</div>`)); return; }
    // autopilot only engages from the pilot seat or the chart station beside it
    const blocked = g.mode === 'onfoot' ? '🥾 Board your ship to travel' : !g.mapCanEngage ? '🪑 Sit in cockpit' : null;
    const b = el(`<button class="btn pink">${blocked ?? `🚀 Autopilot to ${esc(t.name)} ${KB('land')}`}</button>`) as HTMLButtonElement;
    b.disabled = !!blocked;
    b.onclick = () => g.engageMapSelection();
    go.appendChild(b);
  };
  for (const t of targets) {
    const isStation = t === g.sys.station;
    const p = t as Planet;
    const d = shipPos.distanceTo(t.group.position);
    const sec = isStation ? null : sections.find((x) => x.planet === p)!;
    const disc = sec ? sec.entries.filter((e) => g.progress.known(e.id)).length + '/' + sec.entries.length + (sec.entries.every((e) => g.progress.catalog[e.id]) ? ' 🏆' : '') : '';
    const req = !isStation && p.type.requirement ? itemById(p.type.requirement) : null;
    const reqTxt = req ? (g.progress.has(req.id) ? ` · ${req.icon} ✔` : ` · 🔒 needs ${req.name}`) : '';
    const evs = isStation ? [] : g.events.active.filter((e) => e.announced && e.onShow && e.planet === p && !e.info.where);
    const evTxt = evs.map((e) => `<div class="map-event">📡 ${e.info.icon} ${e.info.name}${e.info.scope === 'space' ? ' (in space nearby)' : ''} · ${clock(e.timeLeft(g.time))} left</div>`).join('');
    const entry = el(`<div class="map-entry"><div class="name">${isStation ? '🏠 Home Station' : '🪐 ' + esc(p.name)}</div><div class="meta">${isStation ? 'Sell photos · shop · requests' : p.type.label + ' · found ' + disc}${reqTxt}</div><div class="meta">${(d / 1000).toFixed(1)} km away</div>${evTxt}</div>`);
    entry.onclick = () => select(t);
    entries.set(t, entry);
    list.appendChild(entry);
  }
  // which star this is, at the top
  list.prepend(el(`<div class="map-star">${STAR.icon} <b>${esc(g.sys.starName)}</b> · ${STAR.label}</div>`));
  // reports from beyond the planets: by the sun, or in a faraway star system
  for (const e of g.events.active.filter((x) => x.announced && x.info.where)) {
    list.prepend(el(`<div class="map-entry"><div class="map-event">📡 ${e.info.icon} ${e.info.name} ${e.info.where === 'sun' ? `by ${STAR.word}` : '· visible from anywhere in space'} · ${clock(e.timeLeft(g.time))} left</div></div>`));
  }
  select(g.ship.autopilot ?? g.mapSelection);
  // once the station's warp drive is charged: it only works with you docked, and at the controls
  if (g.progress.has('warpCharge')) {
    const blocked = g.ship.state !== 'docked' ? '🛰️ Dock at Home Station to warp' : !g.mapCanEngage ? '🪑 Sit in cockpit to warp' : null;
    const b = el(`<button class="btn teal">${blocked ?? '🌌 Warp to a new system…'}</button>`) as HTMLButtonElement;
    b.disabled = !!blocked;
    b.onclick = () => g.confirmWarp();
    wrap.querySelector('.map-warp')!.appendChild(b);
  }
  const draw = () => {
    if (!canvas.isConnected) return;
    const w = (canvas.width = canvas.clientWidth * devicePixelRatio);
    const h = (canvas.height = canvas.clientHeight * devicePixelRatio);
    const c = canvas.getContext('2d')!;
    const maxR = Math.max(...g.sys.planets.map((p) => p.orbit.radius)) * 1.08;
    const sc = (Math.min(w, h) / 2) / maxR;
    const X = (v: THREE.Vector3) => w / 2 + v.x * sc;
    const Y = (v: THREE.Vector3) => h / 2 + v.z * sc;
    c.clearRect(0, 0, w, h);
    c.fillStyle = STAR.chartColor;
    c.shadowColor = STAR.chartGlow;
    c.shadowBlur = 30;
    c.beginPath(); c.arc(w / 2, h / 2, 14 * devicePixelRatio, 0, Math.PI * 2); c.fill();
    c.shadowBlur = 0;
    for (const p of g.sys.planets) {
      c.strokeStyle = 'rgba(255,255,255,0.12)';
      c.lineWidth = devicePixelRatio;
      c.beginPath(); c.arc(w / 2, h / 2, p.orbit.radius * sc, 0, Math.PI * 2); c.stroke();
      const pos = p.group.position;
      c.fillStyle = p.type.mapColor ?? p.type.colors.low;
      c.beginPath(); c.arc(X(pos), Y(pos), (3 + p.R / 160) * devicePixelRatio, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff';
      c.font = `${13 * devicePixelRatio}px Fredoka, sans-serif`;
      c.textAlign = 'center';
      c.fillText(p.name + (p.type.requirement && !g.progress.has(p.type.requirement) ? ' 🔒' : ''), X(pos), Y(pos) - 14 * devicePixelRatio);
      // something's happening here: a pulsing sparkle ring and the event's icon
      const ev = g.events.active.find((e) => e.announced && e.onShow && e.planet === p && e.info.scope !== 'space');
      if (ev) {
        const pulse = (performance.now() / 900) % 1;
        c.strokeStyle = `rgba(255,216,74,${1 - pulse})`;
        c.lineWidth = 2 * devicePixelRatio;
        c.beginPath(); c.arc(X(pos), Y(pos), (10 + pulse * 22) * devicePixelRatio, 0, Math.PI * 2); c.stroke();
        c.font = `${16 * devicePixelRatio}px sans-serif`;
        c.fillText(ev.info.icon, X(pos) + 18 * devicePixelRatio, Y(pos) + 20 * devicePixelRatio);
      }
    }
    // reported events out in space, where they really are
    for (const ev of g.events.active.filter((e) => e.announced && e.info.scope === 'space' && e.info.where !== 'far')) {
      const at = ev.focusWorld(new THREE.Vector3());
      const pulse = (performance.now() / 900) % 1;
      c.strokeStyle = `rgba(184,138,255,${1 - pulse})`;
      c.lineWidth = 2 * devicePixelRatio;
      c.beginPath(); c.arc(X(at), Y(at), (6 + pulse * 18) * devicePixelRatio, 0, Math.PI * 2); c.stroke();
      c.font = `${16 * devicePixelRatio}px sans-serif`;
      c.textAlign = 'center';
      c.fillText(ev.info.icon, X(at), Y(at) + 6 * devicePixelRatio);
    }
    const st = g.sys.station.group.position;
    c.fillStyle = '#7ff6ff';
    c.fillRect(X(st) - 4 * devicePixelRatio, Y(st) - 4 * devicePixelRatio, 8 * devicePixelRatio, 8 * devicePixelRatio);
    // label beside the square, outlined so it reads over the sun's glow
    c.font = `600 ${12 * devicePixelRatio}px Fredoka, sans-serif`;
    c.textAlign = 'left';
    c.lineWidth = 3 * devicePixelRatio;
    c.strokeStyle = 'rgba(13,11,32,0.9)';
    c.strokeText('Home Station', X(st) + 9 * devicePixelRatio, Y(st) + 4 * devicePixelRatio);
    c.fillStyle = '#7ff6ff';
    c.fillText('Home Station', X(st) + 9 * devicePixelRatio, Y(st) + 4 * devicePixelRatio);
    const sp = g.ship.worldPos();
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(g.ship.worldQuat());
    const a = Math.atan2(fwd.z, fwd.x);
    c.save();
    c.translate(X(sp), Y(sp));
    c.rotate(a);
    c.fillStyle = '#ff8fa3';
    c.beginPath(); c.moveTo(10 * devicePixelRatio, 0); c.lineTo(-6 * devicePixelRatio, 6 * devicePixelRatio); c.lineTo(-6 * devicePixelRatio, -6 * devicePixelRatio); c.fill();
    c.restore();
    const sel = g.mapSelection;
    if (sel) {
      const r = (('R' in sel ? 3 + (sel as Planet).R / 160 : 4) + 9 + Math.sin(performance.now() / 250) * 2) * devicePixelRatio;
      c.strokeStyle = '#ffd84a';
      c.lineWidth = 2.5 * devicePixelRatio;
      c.beginPath(); c.arc(X(sel.group.position), Y(sel.group.position), r, 0, Math.PI * 2); c.stroke();
      c.lineWidth = devicePixelRatio;
    }
    if (g.ship.autopilot) {
      c.strokeStyle = '#ffd84a';
      c.setLineDash([6, 6]);
      c.beginPath(); c.moveTo(X(sp), Y(sp)); c.lineTo(X(g.ship.autopilot.group.position), Y(g.ship.autopilot.group.position)); c.stroke();
      c.setLineDash([]);
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  canvas.onclick = (e) => {
    const r = canvas.getBoundingClientRect();
    const maxR = Math.max(...g.sys.planets.map((p) => p.orbit.radius)) * 1.08;
    const sc = (Math.min(r.width, r.height) / 2) / maxR;
    const mx = (e.clientX - r.left - r.width / 2) / sc;
    const mz = (e.clientY - r.top - r.height / 2) / sc;
    let best: Planet | Station | null = null;
    let bd = Infinity;
    for (const t of targets) {
      const d = Math.hypot(t.group.position.x - mx, t.group.position.z - mz);
      if (d < bd) { bd = d; best = t; }
    }
    if (best && bd * sc < 40) select(best);
  };
}

/** Suit locker: wear one special suit at a time, or the default Explorer Suit. */
export function lockerTab(g: Game, body: HTMLElement) {
  body.appendChild(el(`<div class="bar-row"><div style="font-size:18px;font-weight:600">Wearing: <b>${esc(g.suitName(g.progress.suit))}</b></div></div>`));
  const rows: { id: SuitId; icon: string; name: string; desc: string }[] = [
    { id: 'default', icon: '🧑‍🚀', name: 'Explorer Suit', desc: 'Your trusty everyday suit. Comfy, and fine for any friendly world.' },
    ...SUITS.map((id) => { const it = itemById(id); return { id, icon: it.icon, name: it.name, desc: itemDesc(it).replace(/ Wear it from.*$/, '') }; }),
  ];
  for (const r of rows) {
    const row = el(`<div class="shop-item"><div class="icon">${r.icon}</div><div class="info"><div class="name">${r.name}</div><div class="desc">${r.desc}</div></div></div>`);
    if (g.progress.suit === r.id) row.appendChild(el(`<div class="owned">Wearing ✔</div>`));
    else if (r.id !== 'default' && !g.progress.has(r.id)) row.appendChild(el(`<div class="meta">Buy at the station</div>`));
    else {
      const b = el(`<button class="btn teal">Wear</button>`) as HTMLButtonElement;
      b.onclick = () => { g.wearSuit(r.id); body.innerHTML = ''; lockerTab(g, body); };
      row.appendChild(b);
    }
    body.appendChild(row);
  }
}

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Photos researchers back home would love, delivered by selling a matching photo at the station. The whole board is only at the station; aboard, you see what's under way. */
type Request = Game['progress']['requests'][number];

export function requestsTab(g: Game, body: HTMLElement, atStation: boolean) {
  const pr = g.progress;
  const active = activeCount(pr);
  body.appendChild(el(`<div class="recon-info">${atStation
    ? `📋 Researchers back home would love these shots, and they want them soon. Accept up to ${MAX_ACCEPTED} at a time: that starts the clock. Get the shot and sell it at the station before time runs out. Only photos taken after accepting count.`
    : `📋 The requests you've taken on. Get the shot and sell it at the station before time runs out. Only photos taken after accepting count. New requests are on the board at Home Station.`} <b>${active} of ${MAX_ACCEPTED} accepted.</b></div>`));
  const rank = (r: Request) => (r.urgent ? 0 : r.left !== undefined ? 1 : 2);
  const list = pr.requests.filter((r) => atStation || isActive(r)).sort((a, b) => rank(a) - rank(b));
  if (!list.length) { body.appendChild(el(`<div class="empty">${atStation ? 'No requests right now. Check back soon!' : "You haven't accepted any requests.<br/>See what's on offer at Home Station."}</div>`)); return; }
  const refresh = () => { body.innerHTML = ''; requestsTab(g, body, atStation); };
  const LEVEL = { easy: 'Easy', medium: 'Tricky', hard: 'Tough' };
  let section = -1;
  for (const r of list) {
    // headings between what's under way and what's on offer
    if (rank(r) !== section) {
      section = rank(r);
      body.appendChild(el(`<div class="req-head">${section === 0 ? '📡 Urgent' : section === 1 ? '⏳ Accepted' : `📋 On the board`}</div>`));
    }
    const accepted = r.left !== undefined;
    const ready = r.ready || pr.roll.some((p) => fills(r, p));
    const ev = r.eventUid ? g.events.active.find((e) => e.uid === r.eventUid) : null;
    const level = r.difficulty ? `<span class="req-level ${r.difficulty}">${LEVEL[r.difficulty]}</span>` : '';
    let status = '';
    if (r.urgent) {
      status = ready ? `<div class="status ready">✔ You have this shot${atStation ? '. Sell your photos to deliver it!' : '. Sell it at the station!'}</div>`
        : ev ? `<div class="status">⏳ ${clock(ev.timeLeft(g.time))} left · ${esc(ev.planet.name)}</div>` : '';
    } else if (accepted) {
      status = `<div class="status${ready ? ' ready' : ''}">⏳ ${clockText(r.left!)} left${ready ? ` · ✔ You have this shot${atStation ? '. Sell your photos to deliver it!' : '. Sell it at the station!'}` : ''}</div>`;
    } else status = `<div class="status">${level} · ⏳ ${clockText(r.limit ?? 360)} once accepted</div>`;
    const pid = `R-${r.id}`;
    const pinned = pr.pins.includes(pid);
    const row = el(`<div class="req${r.urgent ? ' urgent' : ''}${pinned ? ' pinned' : ''}${accepted ? ' accepted' : ''}"><div class="icon">${r.icon}</div><div class="info">${r.text}${status}</div><div class="reward">✦ ${r.reward}</div></div>`);
    if (accepted || r.urgent) {
      if (!ready || accepted) {
        const b = el(`<button class="btn req-pin ${pinned ? 'pink' : ''}" title="${pinned ? 'Unpin' : 'Pin to your screen'}">📌${pinned ? ' Pinned' : ''}</button>`) as HTMLButtonElement;
        b.onclick = () => { g.togglePin(pid); refresh(); };
        row.appendChild(b);
      }
    } else if (atStation) {
      const full = active >= MAX_ACCEPTED;
      const b = el(`<button class="btn teal req-pin" ${full ? `disabled title="You've accepted ${MAX_ACCEPTED} already"` : ''}>Accept</button>`) as HTMLButtonElement;
      b.onclick = () => { g.acceptRequest(r); refresh(); };
      row.appendChild(b);
    }
    body.appendChild(row);
  }
}

/** The cabin's photo: the newest, the best, or (Manual) whichever one you click. */
export function photoWallTab(g: Game, body: HTMLElement) {
  const { wall } = g.progress;
  const catalog = g.library();
  g.refreshPhotoWall();
  if (!Object.keys(catalog).length) {
    body.appendChild(el(`<div class="empty">No photos in your catalog yet.<br/>Sell some at the Home Station and they'll appear here.</div>`));
    return;
  }
  const head = el(`<div class="bar-row"><div class="wall-note" style="flex:1"></div><div class="seg"></div></div>`);
  const note = head.querySelector('.wall-note')!;
  const seg = head.querySelector('.seg')!;
  const NOTES = { recent: 'Your wall shows your <b>most recent</b> photo.', best: 'Your wall shows your <b>highest rated</b> photo.', manual: 'Click any photo to hang it on your wall.' };
  const choices = (['recent', 'best', 'manual'] as const).map((id) => {
    const b = el(`<button>${{ recent: '🕒 Most recent', best: '⭐ Highest rated', manual: '✋ Manual' }[id]}</button>`) as HTMLButtonElement;
    b.onclick = () => { wall.preset = id; audio.blip(); show(); };
    seg.appendChild(b);
    return { id, b };
  });
  body.appendChild(head);
  const grid = el('<div class="grid wall-grid"></div>');
  const cards = Object.entries(catalog).reverse().map(([id, c]) => {
    const card = el(`<div class="card pickable"><img src="${c.thumb}"/><div class="name">${esc(c.name)}</div><div class="meta">${esc(c.planetName)} ${stars(c.stars)}</div></div>`);
    // (clicking a photo is always a choice of your own, whichever setting you were on)
    card.onclick = () => { wall.preset = 'manual'; wall.id = id; audio.blip(true); show(); };
    grid.appendChild(card);
    return { id, card };
  });
  body.appendChild(grid);
  const show = () => {
    g.refreshPhotoWall();
    g.progress.save();
    note.innerHTML = NOTES[wall.preset];
    for (const { id, b } of choices) b.classList.toggle('on', wall.preset === id);
    for (const { id, card } of cards) card.classList.toggle('hanging', wall.id === id);
  };
  show();
}

/** Bio Reconstructor: rebuild one of the animals you've photographed as a ship pet, or rename / release the current one. */
export function reconstructorTab(g: Game, body: HTMLElement) {
  const pr = g.progress;
  const aboard = g.pets.map((p) => p.pet).filter((p) => p.solid);
  body.appendChild(el(`<div class="bar-row"><div style="flex:1;font-size:17px">${aboard.length
    ? `🐾 <b>Your pets</b> <span class="meta">${aboard.length} of ${PET_LIMIT}</span>`
    : 'No pets yet. Rebuild one of the animals you\'ve photographed!'}</div></div>`));
  if (aboard.length) {
    const roster = el('<div class="pet-roster"></div>');
    for (const pet of aboard) {
      const row = el(`<div class="pet-row"><div class="pet-name"><b>${esc(pet.name)}</b> <span class="meta">${esc(pet.species.name)} from ${esc(pet.species.planet.name)}${pet.aquatic ? ' · in the aquarium' : ''}</span></div></div>`);
      const rn = el(`<button class="btn">Rename</button>`) as HTMLButtonElement;
      rn.onclick = () => nameForm(g, body, `Rename ${pet.name}`, pet.name, 'Save', (n) => { g.renamePet(pet, n); body.innerHTML = ''; reconstructorTab(g, body); });
      const rl = el(`<button class="btn">Release</button>`) as HTMLButtonElement;
      rl.onclick = () => { if (confirm(`Send ${pet.name} back into the photo archive? Their photo stays in your catalog.`)) { g.releasePet(pet); body.innerHTML = ''; reconstructorTab(g, body); } };
      row.append(rn, rl);
      roster.appendChild(row);
    }
    body.appendChild(roster);
  }
  const enough = pr.bait >= PET_COST;
  body.appendChild(el(`<div class="recon-info">🧬 The reconstructor rebuilds a living animal from the data in your photo, so no real critters are taken from their homes. Each rebuild uses <b>🍓 ${PET_COST} Snack Berries</b> (you have ${pr.bait})${pr.has('hydroKit') ? '.' : '. Grow them with a Hydroponics Kit from the shop.'} You can keep up to ${PET_LIMIT} pets, as many of a kind as you like; water creatures live in the aquarium, which holds ${AQUARIUM_MAX}. To release one, point at it and hold ${KB('dismiss')}.</div>`));
  const list = g.petCandidates();
  if (!list.length) {
    body.appendChild(el(`<div class="empty">No animals in your catalog yet.<br/>Photograph some creatures and sell the photos at the station to add them.</div>`));
    return;
  }
  const grid = el('<div class="grid"></div>');
  for (const s of list) {
    const got = g.library()[s.id];
    const have = aboard.filter((p) => p.species === s).length;
    const card = el(`<div class="card${have ? ' selected' : ''}"><img src="${got.thumb}"/><div class="name">${esc(s.name)}</div><div class="meta">${esc(s.planet.name)}${s.gait === 'swim' ? ' · lives in the aquarium' : ''}</div></div>`);
    if (have) card.appendChild(el(`<div class="owned" style="margin-top:6px">🐾 ${have} aboard</div>`));
    const blocked = g.petBlocked(s);
    const b = el(`<button class="btn teal" style="margin-top:6px">Rebuild · 🍓 ${PET_COST}</button>`) as HTMLButtonElement;
    b.disabled = !enough || !!blocked;
    if (blocked) b.title = blocked;
    b.onclick = () => nameForm(g, body, `Name your new ${s.name}`, g.suggestPetName(), 'Rebuild 🧬', (n) => g.rebuildPet(s.id, n));
    card.appendChild(b);
    if (blocked) card.appendChild(el(`<div class="meta">${esc(blocked)}</div>`));
    grid.appendChild(card);
  }
  body.appendChild(grid);
}

/** A little "name your pet" form that takes over the panel body. */
function nameForm(g: Game, body: HTMLElement, title: string, value: string, ok: string, done: (name: string) => void) {
  body.innerHTML = '';
  const f = el(`<div class="name-form"><div style="font-size:54px">🐾</div><h3>${esc(title)}</h3><input maxlength="18" spellcheck="false"/><div class="row"></div></div>`);
  const input = f.querySelector('input') as HTMLInputElement;
  input.value = value;
  const row = f.querySelector('.row')!;
  const cancel = el(`<button class="btn">Cancel</button>`) as HTMLButtonElement;
  cancel.onclick = () => { body.innerHTML = ''; reconstructorTab(g, body); };
  const go = el(`<button class="btn pink">${ok}</button>`) as HTMLButtonElement;
  const submit = () => { const n = input.value.trim(); if (!n) { input.focus(); return; } audio.blip(true); done(n); };
  go.onclick = submit;
  input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  row.append(cancel, go);
  body.appendChild(f);
  input.focus();
  input.select();
}

const fullscreenLabel = () => `Fullscreen: ${document.fullscreenElement ? 'on' : 'off'}`;
// fullscreen can also end with Esc while the menu is open
document.addEventListener('fullscreenchange', () => {
  const b = document.getElementById('pause-fullscreen');
  if (b) b.textContent = fullscreenLabel();
});

export function pauseTab(g: Game, body: HTMLElement) {
  const box = el(`<div style="text-align:center;padding:30px">
    <div style="font-size:20px;margin-bottom:20px">${esc(CONFIG.gameName)} paused</div>
    <div style="display:flex;flex-direction:column;gap:12px;align-items:center"></div>
    <div class="meta" style="margin-top:24px">Save slot ${currentSlot()} · System seed: <b>${esc(g.progress.seed)}</b>${g.progress.systemNumber > 1 ? ` · System ${g.progress.systemNumber}` : ''} · Progress saves automatically as you play.</div>
  </div>`);
  const col = box.children[1] as HTMLElement;
  const btn = (label: string, cls: string, fn: () => void) => { const b = el(`<button class="btn ${cls}" style="min-width:240px;font-size:18px">${label}</button>`); b.onclick = fn; col.appendChild(b); return b; };
  btn('Resume', 'pink', () => g.ui.closePanel());
  btn('📜 Mission briefing', '', () => g.showBriefing());
  btn(`Music: ${audio.musicOn ? 'on' : 'off'}`, '', () => { audio.toggleMusic(); body.innerHTML = ''; pauseTab(g, body); });
  // (hidden where the page isn't allowed to go fullscreen, such as an embed without permission)
  if (document.fullscreenEnabled) {
    btn(fullscreenLabel(), '', () => {
      (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())
        .catch(() => g.ui.toast("Fullscreen isn't available here."));
    }).id = 'pause-fullscreen';
  }
  // (saves this slot first; other expeditions are loaded and started from the main menu)
  btn('Quit to main menu', '', () => g.quitToMenu());
  body.appendChild(box);
}

export type { ItemId };
