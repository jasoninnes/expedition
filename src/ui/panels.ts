import * as THREE from 'three';
import { ITEMS, SUITS, itemById, type ItemId, type SuitId } from '../game/items';
import { audio } from '../core/audio';
import { K, KB } from './ui';
import { controls, ACTIONS, RESERVED, type Action } from '../core/bindings';
import type { Game } from '../main';
import type { Planet } from '../world/planet';
import type { Station } from '../world/station';
import { catalogSections } from '../game/catalog';
import { fieldNotes } from '../game/fieldNotes';
import { PET_COST } from '../ship/pet';

const stars = (n: number) => (n ? '★'.repeat(n) + '☆'.repeat(3 - n) : '');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function el(html: string): HTMLElement {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLElement;
}

/** A scrolling main column with a details panel on the right (catalog, camera roll). */
function splitPane(body: HTMLElement): { main: HTMLElement; side: HTMLElement } {
  const wrap = el('<div class="split"><div class="split-main"></div><div class="split-side"></div></div>');
  body.style.height = '100%';
  body.appendChild(wrap);
  return { main: wrap.children[0] as HTMLElement, side: wrap.children[1] as HTMLElement };
}

/** Fill the details panel with an entry's field notes; `photo` overrides the catalog photo (camera roll). */
function showNotes(g: Game, side: HTMLElement, id: string, photo?: { thumb: string; name: string; stars: number }) {
  const got = photo ?? g.progress.catalog[id];
  const notes = fieldNotes(g.sys, id, g.progress, !!got);
  side.innerHTML = '';
  if (!notes) { side.appendChild(el(`<div class="fn-empty">No field notes for this one.</div>`)); return; }
  const facts = notes.facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  const tips = notes.tips.length ? `<h4>${notes.tipsTitle}</h4><ul>${notes.tips.map((t) => `<li>${t}</li>`).join('')}</ul>` : '';
  side.appendChild(el(`<div class="fn">
    ${got ? `<img class="fn-photo" src="${got.thumb}"/>` : `<div class="fn-sil">${notes.icon}</div>`}
    <div class="fn-kind">${notes.kind}</div>
    <div class="fn-name">${got ? esc(got.name) : '???'}</div>
    ${got && got.stars ? `<div class="stars">${stars(got.stars)}</div>` : ''}
    <p class="fn-lead">${notes.lead}</p>
    ${facts ? `<dl class="fn-facts">${facts}</dl>` : ''}
    ${tips}
  </div>`));
  side.scrollTop = 0;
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
    body.appendChild(el(`<div class="empty">Your camera roll is empty.<br/>Land on a planet, hold ${K('Right-click')} to frame a shot and ${K('Left-click')} to snap!</div>`));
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
    const card = el(`<div class="card"><img src="${p.thumb}"/><div class="val">✦ ${p.value}</div><div class="name">${esc(p.subjectName)}</div><div class="stars">${stars(p.stars)}</div><div class="meta">${esc(p.tags.join(' · ') || p.planetName)}</div></div>`);
    const id = p.subjectId ?? p.scenery?.[0]?.id;
    if (id) selectable(card, grid, () => showNotes(g, side, id, { thumb: p.thumb, name: p.subjectName, stars: p.stars }));
    grid.appendChild(card);
  }
  main.appendChild(grid);
}

export function catalogTab(g: Game, body: HTMLElement) {
  const { main, side } = splitPane(body);
  side.appendChild(notesPrompt('any entry, found or not,'));
  let found = 0, total = 0;
  const sections: HTMLElement[] = [];
  for (const s of catalogSections(g.sys)) {
    const p = s.planet;
    const req = p?.type.requirement ? itemById(p.type.requirement) : null;
    let pf = 0;
    const grid = el('<div class="grid"></div>');
    for (const e of s.entries) {
      total++;
      const got = g.progress.catalog[e.id];
      let card: HTMLElement;
      if (got) {
        found++; pf++;
        card = el(`<div class="card"><img src="${got.thumb}"/><div class="name">${esc(got.name)}</div><div class="stars">${stars(got.stars)}</div><div class="meta">${e.kind}</div></div>`);
      } else {
        const icon = e.kind === 'creature' ? '?' : e.kind === 'flora' ? '✿' : e.kind === 'scenery' ? '🌅' : '⛰';
        card = el(`<div class="card locked"><div class="sil">${icon}</div><div class="name">???</div><div class="meta">${esc(e.hint)}</div></div>`);
      }
      selectable(card, grid, () => showNotes(g, side, e.id));
      grid.appendChild(card);
    }
    const reqTxt = req ? ` · needs ${req.icon} ${req.name}${g.progress.has(req.id) ? ' ✔' : ''}` : '';
    const done = pf === s.entries.length ? ' 🏆' : '';
    sections.push(el(`<h3>${esc(s.title)}${done} <span class="meta" style="font-weight:500;font-size:14px;opacity:.65">${p ? p.type.label : ''}${reqTxt}${p ? ' · ' : ''}${pf}/${s.entries.length}</span></h3>`), grid);
  }
  const pct = total ? Math.round((found / total) * 100) : 0;
  main.appendChild(el(`<div class="bar-row"><b>Discovered ${found} / ${total}</b><div class="progress"><div style="width:${pct}%"></div></div><b>${pct}%</b></div>`));
  sections.forEach((s) => main.appendChild(s));
}

export function shopTab(g: Game, body: HTMLElement) {
  body.appendChild(el(`<div class="bar-row"><div style="font-size:18px;font-weight:600">You have <b>✦ ${g.progress.credits}</b></div></div>`));
  for (const it of ITEMS) {
    const owned = g.progress.has(it.id);
    const locked = it.requires && !g.progress.has(it.requires);
    const row = el(`<div class="shop-item"><div class="icon">${it.icon}</div><div class="info"><div class="name">${it.name}</div><div class="desc">${it.desc}</div></div></div>`);
    if (owned) row.appendChild(el(`<div class="owned">Owned ✔</div>`));
    else if (locked) row.appendChild(el(`<div class="meta">Requires ${itemById(it.requires!).name}</div>`));
    else {
      const b = el(`<button class="btn teal">✦ ${it.price}</button>`) as HTMLButtonElement;
      b.disabled = g.progress.credits < it.price;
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
  for (const it of owned) body.appendChild(el(`<div class="shop-item"><div class="icon">${it.icon}</div><div class="info"><div class="name">${it.name}</div><div class="desc">${it.desc}</div></div></div>`));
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
      if (a.id === 'down') {
        const opt = el(`<div class="ctl-row"><span class="ctl-label">Crouch mode</span><div class="seg"></div></div>`);
        const seg = opt.querySelector('.seg')!;
        for (const [label, on] of [['Hold', false], ['Toggle', true]] as const) {
          const sb = el(`<button class="${controls.crouchToggle === on ? 'on' : ''}">${label}</button>`) as HTMLButtonElement;
          sb.onclick = () => { controls.crouchToggle = on; controls.save(); audio.blip(); rerender(); };
          seg.appendChild(sb);
        }
        sec.appendChild(opt);
      }
    }
    cols.appendChild(sec);
  }
  cols.appendChild(el(`<div class="ctl-sec"><h4>Mouse</h4>
    <div class="ctl-row"><span class="ctl-label">Look · steer</span>${K('Mouse')}</div>
    <div class="ctl-row"><span class="ctl-label">Frame a photo (hold)</span>${K('Right-click')}</div>
    <div class="ctl-row"><span class="ctl-label">Snap (or ${KB('use')})</span>${K('Left-click')}</div>
    <div class="ctl-row"><span class="ctl-label">Zoom · camera distance</span>${K('Wheel')}</div>
    <div class="ctl-row"><span class="ctl-label">Close window · pause</span>${K('Esc')}</div>
  </div>`));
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
  const wrap = el('<div class="map-wrap"><canvas id="map-canvas"></canvas><div class="map-side"><div class="map-list"></div><div class="map-go"></div></div></div>');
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
    const disc = sec ? sec.entries.filter((e) => g.progress.catalog[e.id]).length + '/' + sec.entries.length + (sec.entries.every((e) => g.progress.catalog[e.id]) ? ' 🏆' : '') : '';
    const req = !isStation && p.type.requirement ? itemById(p.type.requirement) : null;
    const reqTxt = req ? (g.progress.has(req.id) ? ` · ${req.icon} ✔` : ` · 🔒 needs ${req.name}`) : '';
    const entry = el(`<div class="map-entry"><div class="name">${isStation ? '🏠 Home Station' : '🪐 ' + esc(p.name)}</div><div class="meta">${isStation ? 'Sell photos · shop' : p.type.label + ' · found ' + disc}${reqTxt}</div><div class="meta">${(d / 1000).toFixed(1)} km away</div></div>`);
    entry.onclick = () => select(t);
    entries.set(t, entry);
    list.appendChild(entry);
  }
  select(g.ship.autopilot ?? g.mapSelection);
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
    c.fillStyle = '#ffe9a0';
    c.shadowColor = '#ffcf6a';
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
    }
    const st = g.sys.station.group.position;
    c.fillStyle = '#7ff6ff';
    c.fillRect(X(st) - 4 * devicePixelRatio, Y(st) - 4 * devicePixelRatio, 8 * devicePixelRatio, 8 * devicePixelRatio);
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
    ...SUITS.map((id) => { const it = itemById(id); return { id, icon: it.icon, name: it.name, desc: it.desc.replace(/ Wear it from.*$/, '') }; }),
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

/** Bio Reconstructor: rebuild one of the animals you've photographed as a ship pet, or rename / release the current one. */
export function reconstructorTab(g: Game, body: HTMLElement) {
  const pr = g.progress;
  const pet = g.pet;
  const head = el(`<div class="bar-row"><div style="flex:1;font-size:17px">${pet
    ? `🐾 Your pet: <b>${esc(pet.name)}</b> <span class="meta">(${esc(pet.species.name)} from ${esc(pet.species.planet.name)}${pet.aquatic ? ', in the aquarium' : ''})</span>`
    : 'No pet yet. Rebuild one of the animals you\'ve photographed!'}</div></div>`);
  if (pet) {
    const rn = el(`<button class="btn">Rename</button>`) as HTMLButtonElement;
    rn.onclick = () => nameForm(g, body, `Rename ${pet.name}`, pet.name, 'Save', (n) => { g.renamePet(n); body.innerHTML = ''; reconstructorTab(g, body); });
    const rl = el(`<button class="btn">Release</button>`) as HTMLButtonElement;
    rl.onclick = () => { if (confirm(`Send ${pet.name} back into the photo archive? Their photo stays in your catalog.`)) { g.releasePet(); body.innerHTML = ''; reconstructorTab(g, body); } };
    head.append(rn, rl);
  }
  body.appendChild(head);
  const enough = pr.bait >= PET_COST;
  body.appendChild(el(`<div class="recon-info">🧬 The reconstructor rebuilds a living animal from the data in your photo, so no real critters are taken from their homes. Each rebuild uses <b>🍓 ${PET_COST} Snack Berries</b> (you have ${pr.bait})${pr.has('hydroKit') ? '.' : '. Grow them with a Hydroponics Kit from the shop.'} You can keep one pet at a time; water creatures live in the aquarium.</div>`));
  const list = g.petCandidates();
  if (!list.length) {
    body.appendChild(el(`<div class="empty">No animals in your catalog yet.<br/>Photograph some creatures and sell the photos at the station to add them.</div>`));
    return;
  }
  const grid = el('<div class="grid"></div>');
  for (const s of list) {
    const got = pr.catalog[s.id];
    const isPet = pet?.species === s;
    const card = el(`<div class="card${isPet ? ' selected' : ''}"><img src="${got.thumb}"/><div class="name">${esc(s.name)}</div><div class="meta">${esc(s.planet.name)}${s.gait === 'swim' ? ' · lives in the aquarium' : ''}</div></div>`);
    if (isPet) card.appendChild(el(`<div class="owned" style="margin-top:6px">Your pet ✔</div>`));
    else {
      const b = el(`<button class="btn teal" style="margin-top:6px">Rebuild · 🍓 ${PET_COST}</button>`) as HTMLButtonElement;
      b.disabled = !enough;
      b.onclick = () => nameForm(g, body, `Name your new ${s.name}`, g.suggestPetName(), 'Rebuild 🧬', (n) => g.rebuildPet(s.id, n));
      card.appendChild(b);
    }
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

export function pauseTab(g: Game, body: HTMLElement) {
  const box = el(`<div style="text-align:center;padding:30px">
    <div style="font-size:20px;margin-bottom:20px">Expedition paused</div>
    <div style="display:flex;flex-direction:column;gap:12px;align-items:center"></div>
    <div class="meta" style="margin-top:24px">System seed: <b>${esc(g.progress.seed)}</b> · Progress saves automatically when you dock at home.</div>
  </div>`);
  const col = box.children[1] as HTMLElement;
  const btn = (label: string, cls: string, fn: () => void) => { const b = el(`<button class="btn ${cls}" style="min-width:240px;font-size:18px">${label}</button>`); b.onclick = fn; col.appendChild(b); };
  btn('Resume', 'pink', () => g.ui.closePanel());
  btn('📜 Mission briefing', '', () => g.showBriefing());
  btn(`Music: ${audio.musicOn ? 'on' : 'off'}`, '', () => { audio.toggleMusic(); body.innerHTML = ''; pauseTab(g, body); });
  btn('New expedition (new solar system)', '', () => { if (confirm('Start over in a brand new solar system? Your progress will be lost.')) g.newGame(); });
  body.appendChild(box);
}

export type { ItemId };
