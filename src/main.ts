import * as THREE from 'three';
import { Input } from './core/input';
import { audio } from './core/audio';
import { clamp, damp, smoothstep, Rng } from './core/rng';
import { SolarSystem } from './world/system';
import type { Planet } from './world/planet';
import type { Station } from './world/station';
import { Ship, SOI_ALT } from './ship/ship';
import { AIRLOCK_SIDE } from './ship/shipModel';
import { Interior, INT, type Interactable } from './ship/interior';
import { InteriorWalker, SurfaceWalker } from './player/walker';
import { Progress, type Photo, type PetRecord, type CatalogEntry } from './game/progress';
import { evaluateShot, captureCanvas, captureFull, clearLine, bodyBlocks, type ShotEval, type SceneryContext } from './game/photo';
import { putPhoto, deletePhotos } from './game/photoStore';
import { currentSlot, setCurrentSlot, slotSummary, clearSlot, playSlot, newExpedition, takeNewSeed, takeAutostart } from './game/saveSlots';
import { openSlotScreen, slotLine } from './ui/slots';
import { pinClue, fieldNotes } from './game/fieldNotes';
import { EventManager, EVENTS, articleFor, type CamInfo, type EventKind, type RareEvent } from './world/events';
import './world/spaceEvents'; // registers the space events
import { fills, isActive, activeCount, refillRequests, retireRequests, eventRequest, clockText, MAX_ACCEPTED, type Request } from './game/requests';
import { renderPostcard, POSTCARD_TAG, POSTCARD_LINK } from './ui/postcard';
import { CONFIG } from './config';
import { getPhoto } from './game/photoStore';
import { loadArchive, saveArchive, type Archive } from './game/archive';
import { itemById, ITEMS, type ItemId, type SuitId } from './game/items';
import { Detector, type Blip } from './ui/detector';
import { UI, K, KB } from './ui/ui';
import { controls } from './core/bindings';
import type { Collider } from './core/physics';
import { rollTab, catalogTab, shopTab, gearTab, helpTab, mapTab, pauseTab, lockerTab, reconstructorTab, photoWallTab, requestsTab } from './ui/panels';
import { PlayerModel } from './player/playerModel';
import { BALANCE, costOf } from './game/balance';
import { ShipPet, separatePets, PET_COST, PET_LIMIT, AQUARIUM_MAX, DISMISS_HOLD } from './ship/pet';
import type { Species, Creature } from './world/creatures';
import { startWarpTunnel } from './ui/warpTunnel';
import { PLANET_TYPES, type PlanetType } from './world/planetTypes';
import { STAR, STARS, type StarKind } from './world/stars';
import { catalogSections, isSighting, sectionReward, FULL_CATALOG_REWARD, type CatalogSection } from './game/catalog';

type Mode = 'pilot' | 'interior' | 'onfoot';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

const VIEW_KEY = 'expedition-view';
const UP = new THREE.Vector3(0, 1, 0);

/** A player-typed name, made safe to show in the HUD's HTML. */
const safeName = (n: string) => n.replace(/[<>&]/g, '');
/** The game's name as the start of a file name, e.g. "expedition". */
const fileTag = CONFIG.gameName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'postcard';

const PET_NAMES = ['Biscuit', 'Mochi', 'Pip', 'Bean', 'Nugget', 'Pudding', 'Sprout', 'Button', 'Tofu', 'Waffles', 'Peanut', 'Dumpling', 'Noodle', 'Pickle', 'Sunny', 'Comet', 'Pebble', 'Muffin'];

const SELL_TIP = '📷 Fly home to sell your photos (M → Home Station)';

/** The photo a postcard is made from: a catalog entry, or a camera-roll photo. */
export interface PostcardPhoto { thumb: string; name: string; stars: number; planetName: string; photoId?: number }

/** Ship-local exit point beside the airlock door (on the ground). */
const DOOR_OUTSIDE = new THREE.Vector3(12.5 * AIRLOCK_SIDE, 0, -0.5);

/** Finishing this many systems completes the expedition. */
const EXPEDITION_SYSTEMS = 3;
/** Seconds for a hydroponics planter to ripen. */
const HYDRO_GROW = 150;

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly scene = new THREE.Scene();
  readonly input: Input;
  readonly ui = new UI();
  sys!: SolarSystem;
  ship!: Ship;
  interior!: Interior;
  readonly inWalk = new InteriorWalker();
  readonly surf = new SurfaceWalker();
  progress: Progress;
  mode: Mode = 'interior';
  time = 0;
  /** What's kept of the systems you've left. */
  archive: Archive = { photos: {}, species: {} };
  private pastSpecies = new Map<string, Species>();
  /** It couldn't be read this session: leaving now would overwrite it with far less. */
  private archiveMissing = false;
  private saveWarnAt = 0;
  private warping = false;
  /** Tell them about the trophy their old save had earned, when they begin. */
  private trophyWaiting = false;
  /** The warp's big moment is playing: the game is out of your hands, and the camera follows this script. */
  private cine: { kind: 'depart' | 'arrive'; t: number; beat: number; carded: boolean; ending: boolean } | null = null;
  private stopTunnel: (() => void) | null = null;
  /** The catalog id hanging in the cabin right now. */
  private wallShown: string | null = null;
  started = false;
  paused = false;
  framing = false;
  /** The camera key's been tapped: the camera stays up until it's tapped again (for trackpads, where holding right-click is hard). */
  private cameraUp = false;
  zoom = 1;
  uvFilter = false;
  targetLock: Planet | Station | null = null;
  /** World picked on the star chart (L engages the autopilot to it). */
  mapSelection: Planet | Station | null = null;
  /** Autopilot can only be engaged from the pilot seat or the star chart station beside it. */
  mapCanEngage = false;
  /** Third-person camera on foot and inside the ship (V toggles; framing a photo is always first person). */
  thirdPerson = false;
  readonly player = new PlayerModel();
  /** Economy knobs, exposed for live tuning from the console (game.balance.photoReward = 0.3). */
  readonly balance = BALANCE;
  /** Which catalog page is showing: a section key, 'sightings', or null for the overview. */
  catalogPage: string | null = null;
  /** Rare events across the system. */
  events!: EventManager;
  /** The pet aboard ship (rebuilt by the Bio Reconstructor). */
  /** The pets aboard, each with the save record it came from. */
  pets: { pet: ShipPet; record: PetRecord }[] = [];
  /** The pet you're pointing at, if any, and where it is. */
  private aimPet: ShipPet | null = null;
  private petFocus = new THREE.Vector3();
  private lastPetSound = 0;
  private pinItems: { id: string; icon: string; title: string; clue: string; timed: boolean }[] = [];
  private pinSecond = -1;
  /** Would the photo in the viewfinder fill a request you've taken on? */
  private previewFills = false;
  // holding the dismiss key: on which pet, how far along, and (once done) waiting for the key to come back up
  private dismissTarget: ShipPet | null = null;
  private dismissHold = 0;
  private dismissLatch = false;
  private tpDist = 5;
  private camDist = 5;
  private camLift = 0;
  private escGuard = 0;
  /** Game time of the last critter whistle (creatures react once per whistle). */
  private whistleAt = 0;
  private camBaseQuat = new THREE.Quaternion();
  /** Looking at the parked ship: starts on the side away from the airlock (docked, the station's on that side), and the mouse swings it round. */
  private orbitYaw = -0.9 * AIRLOCK_SIDE;
  private orbitPitch = 0.25;
  private lastEval: ShotEval | null = null;
  private evalTimer = 0;
  private capturePending: ShotEval | null = null;
  private shutter = false;
  /** Where plants are tucked away under the parked ship (planet, and the spot's direction), so they come back when it leaves. */
  private tuckedOn: { planet: Planet; dir: THREE.Vector3 } | null = null;
  private currentPlanet: Planet | null = null;
  private visited = new Set<number>();
  private lantern: THREE.PointLight;
  private focused: Interactable | null = null;
  private tutorial = 0;
  private saveTimer = 0;
  private hydroTimer = 0;
  private fogColor = new THREE.Color();
  private wantLock = false;
  /** Playing on with a saved expedition (rather than starting a new one). */
  private continuing = false;
  /** Set while a window closes to make way for the pause menu, so closing it doesn't capture the mouse. */
  private switchingToPause = false;
  private detector = new Detector(document.getElementById('detector') as HTMLCanvasElement);
  private hudDt = 0;
  /** How far you've turned the view round the ship, on autopilot. */
  private lookYaw = 0;
  private lookPitch = 0;
  /** The chase camera's downward tilt near a planet (eased). */
  private camTilt = 0;
  /** Seconds spent on foot this session (for the view-toggle tip). */
  private footTime = 0;

  constructor() {
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.autoClear = false;
    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 400000);
    this.scene.background = new THREE.Color('#05040f');
    this.scene.fog = new THREE.Fog('#ffffff', 1e8, 1e9);
    this.input = new Input(canvas);
    this.lantern = new THREE.PointLight('#ffe6c0', 0, 28, 1.2);
    this.scene.add(this.lantern);
    addEventListener('resize', () => {
      this.renderer.setSize(innerWidth, innerHeight);
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
    });

    // which save slot this is (worked out before the new-expedition seed below is used up)
    currentSlot();
    // seed: a new expedition just picked on the slot screen, or URL ?seed=, overrides the saved game
    const newSeed = takeNewSeed();
    const urlSeed = new URLSearchParams(location.search).get('seed');
    const saved = newSeed ? null : Progress.load();
    if (saved && (!urlSeed || urlSeed === saved.seed)) { this.progress = saved; this.continuing = true; }
    else this.progress = new Progress(newSeed || urlSeed || randomSeed());

    // first person to begin with; the V toggle is remembered
    try { this.thirdPerson = localStorage.getItem(VIEW_KEY) === '3'; } catch { /* ignore */ }

    // The browser itself releases pointer lock on Esc (the key may never reach us), so losing the lock opens the pause menu.
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && this.started && !this.ui.panelOpen && !this.ui.dialogOpen && !this.wantLock && !this.cine) {
        this.openPause();
        this.escGuard = performance.now();
      }
      if (document.pointerLockElement) this.wantLock = false;
    });
    canvas.addEventListener('click', () => { if (this.started && !this.ui.panelOpen && !this.input.locked) this.lock(); });
    // Esc closes the topmost window; only with nothing open does it bring up the pause menu
    addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || e.repeat || !this.started || this.cine) return;
      if (performance.now() - this.escGuard < 300) return; // this same Esc just opened the pause menu via the lock release
      if (this.ui.dialogOpen) this.ui.closeDialog();
      else if (this.ui.panelOpen) this.ui.closePanel();
      else this.openPause();
    });
    // the pause key (P unless remapped) leaves fullscreen alone, unlike Esc; it also resumes, and reaches the pause menu from any other window
    addEventListener('keydown', (e) => {
      if (e.code !== controls.keys.pause || e.repeat || !this.started || this.cine || this.ui.dialogOpen) return;
      if (e.target instanceof HTMLInputElement) return;
      if (this.ui.panelOpen === 'pause') this.ui.closePanel();
      else this.pauseFromAnywhere();
    });
  }

  async init() {
    // arriving from a warp: the view from inside it, while the new system loads
    if (this.progress.firstLightDue) {
      document.getElementById('title')!.classList.add('warping');
      document.getElementById('load-label')!.textContent = 'Warping to a new star…';
      this.stopTunnel = startWarpTunnel(document.getElementById('warp-tunnel') as HTMLCanvasElement);
    }
    document.getElementById('seed-label')!.textContent = `system seed: ${this.progress.seed}${this.progress.systemNumber > 1 ? ` · system ${this.progress.systemNumber}` : ''}`;
    Progress.onSaveFailed = () => {
      if (performance.now() < this.saveWarnAt) return;
      this.saveWarnAt = performance.now() + 60000;
      audio.error();
      this.ui.toast("⚠️ Your progress couldn't be saved: this browser's storage may be full.", false, 8000);
    };
    if (this.progress.systemNumber > 1) {
      const archive = await loadArchive(this.progress.seed);
      if (archive) this.archive = archive;
      else this.archiveMissing = true;
    }
    // browsers only allow sound after a click or key press, so the title music starts on the first one
    const startMusic = () => {
      audio.start();
      if (audio.ctx?.state !== 'running') return;
      removeEventListener('pointerdown', startMusic);
      removeEventListener('keydown', startMusic);
    };
    addEventListener('pointerdown', startMusic);
    addEventListener('keydown', startMusic);
    this.sys = new SolarSystem(this.progress.systemSeed, this.scene, this.progress.systemVersion, this.progress.systemNumber, this.pickStar());
    const fill = document.getElementById('load-fill')!;
    const label = document.getElementById('load-label')!;
    await this.sys.build((f, l) => {
      fill.style.width = `${Math.round(f * 100)}%`;
      if (!this.progress.firstLightDue) label.textContent = l;
    });
    this.ship = new Ship(this.sys, this.scene);
    this.ship.buildingsOn = (p) => this.sys.contents[p.index].obstacles;
    this.ship.solidsNear = () => this.events?.solids() ?? [];
    this.events = new EventManager(this.sys.planets, {
      scene: this.scene,
      contentOf: (p) => this.sys.contents[p.index],
      sound: (kind, vol) => (kind === 'whale' ? audio.whaleSong(vol) : kind === 'chime' ? audio.chime(4, 0.15 * vol) : audio.thump(vol)),
    });
    this.events.onStart = (e) => this.onEventStart(e);
    this.events.onEnd = (e) => this.onEventEnd(e);
    // pinned clues for views that are no longer on the list come off
    const listed = new Set(catalogSections(this.sys).flatMap((s) => s.entries.map((e) => e.id)));
    this.progress.pins = this.progress.pins.filter((id) => !id.includes('-S-') || listed.has(id));
    // photos already taken go by each critter's current name (older saves may hold a name that's since changed)
    for (const c of this.sys.contents) for (const s of c.species) {
      const got = this.progress.catalog[s.id];
      if (got) got.name = s.name;
      for (const p of this.progress.roll) if (p.subjectId === s.id) p.subjectName = s.name;
    }
    refillRequests(this.sys, this.progress);
    this.ship.engineLevel = this.progress.has('engine3') ? 2 : this.progress.has('engine2') ? 1 : 0;
    this.ship.placeDocked(0);
    this.interior = new Interior();
    // the science station's hologram cycles through your camera roll and catalog photos
    this.interior.holoSource = () => [...new Set([...this.progress.roll.map((p) => p.thumb), ...Object.values(this.progress.catalog).map((e) => e.thumb)].filter(Boolean))];
    this.registerStations();
    this.restorePets();
    this.renderPins();
    this.initHelpButton();
    this.applyGear();
    this.refreshPhotoWall();
    this.interior.setTrophies(this.progress.trophies);
    // (a save from before there were trophies may have this system finished already)
    this.trophyWaiting = this.finished() && this.awardTrophy();
    // pre-compile shaders so the first frames don't hitch
    this.updateWorld(0);
    this.renderer.compile(this.scene, this.camera);
    label.textContent = this.progress.credits || Object.keys(this.progress.catalog).length ? 'Welcome back, Explorer!' : 'Your ship is ready.';
    document.getElementById('title-buttons')!.classList.remove('hidden');
    // Continue a saved expedition (the slot played most recently), or Begin a new one
    const play = document.getElementById('btn-play')!;
    play.textContent = this.continuing ? 'Continue' : 'Begin';
    play.onclick = () => this.start();
    const summary = this.continuing ? slotSummary(currentSlot()) : null;
    document.getElementById('slot-label')!.textContent = summary ? slotLine(summary) : '';
    if (this.progress.firstLightDue) {
      // (browsers only allow sound and mouse control after a click, so a new page needs one before the show can begin)
      label.textContent = 'A new star is just ahead…';
      play.textContent = '✨ Step into First Light';
      play.onclick = () => this.arrive();
    }
    document.getElementById('btn-load')!.onclick = () => this.openSlots('load');
    document.getElementById('btn-new')!.onclick = () => this.openSlots('new');
    // a slot just picked on the slot screen: straight in (except mid-warp, where the arrival needs a click)
    if (takeAutostart() && !this.progress.firstLightDue) this.start();
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.frame(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  start() {
    audio.start();
    audio.setMood(57, [0, 2, 4, 7, 9]);
    document.getElementById('title')!.classList.add('hidden');
    this.ui.show('hud', true);
    this.started = true;
    if (!this.progress.tutorialDone && !this.progress.tips.has('briefing')) {
      // a brand-new expedition: the mission briefing first, then the welcome tips once it's closed
      this.progress.tips.add('briefing');
      this.progress.save();
      this.showBriefing(() => {
        this.ui.toast('Welcome aboard, Explorer! 🌟', true, 4000);
        setTimeout(() => this.spine('seat', this.seatHint()), 1500);
      });
      return;
    }
    this.lock();
    if (!this.progress.tutorialDone) {
      this.ui.toast('Welcome aboard, Explorer! 🌟', true, 4000);
      if (this.mode === 'interior') setTimeout(() => this.spine('seat', this.seatHint()), 1500);
    } else this.ui.toast('Welcome back, Explorer! 🌟', true);
    this.catalogNudge();
    if (this.trophyWaiting) setTimeout(() => this.ui.toast('🏆 You finished this system! Its trophy is in the cabinet at the head of your bed.', false, 7000), 2500);
  }

  /** The mission briefing: the lore and the core loop in a nutshell. Shown once per new expedition; "?" reopens it. */
  showBriefing(after?: () => void) {
    const fromGame = !this.ui.panelOpen;
    if (fromGame) { this.input.uiOpen = true; this.input.unlock(); }
    const html = `<div class="trophy">🔭</div>
      <h2>Your mission</h2>
      <p class="brief-lead">You are a <b>researcher</b> exploring a brand-new star system. We need to learn all about its planets and the creatures who live there. But we don't want to hurt them! You'll do your research by <b>taking pictures</b>. 📷</p>
      <div class="brief-steps">
        <div><span>🚀</span><div><b>Fly</b> to a planet and land. Take the pilot seat with ${KB('use')} and pick a world on the star chart (${KB('map')}).</div></div>
        <div><span>📸</span><div><b>Photograph</b> creatures, rare plants, landmarks and views. Hold ${K('Right-click')} or tap ${KB('camera')} to frame, ${K('Left-click')} or ${KB('snap')} to snap.</div></div>
        <div><span>🏠</span><div><b>Fly home</b> to the station to sell your photos and fill in your <b>catalog</b>.</div></div>
        <div><span>🛍️</span><div><b>Buy gear</b> like suits, lenses and upgrades to reach new worlds and new critters.</div></div>
        <div><span>🌌</span><div>When you're ready to move on, buy a <b>Warp Charge</b> from the shop, and travel to a <b>new star system</b>!</div></div>
      </div>
      <p class="meta">Bigger, centred, facing-you shots earn more ✦. Reopen this any time with the ? button in any menu.</p>`;
    this.ui.dialog(html, "Let's go! 🚀", () => {
      if (fromGame) { this.input.uiOpen = false; this.lock(); }
      after?.();
    }, { confetti: false, cls: 'briefing' });
  }

  /** Save this expedition and go back to the main menu (which offers to continue it). */
  quitToMenu() {
    this.progress.save();
    setCurrentSlot(currentSlot());
    location.href = location.pathname;
  }

  /** The slot screen: load a saved expedition, or choose an empty slot for a new one. */
  openSlots(mode: 'load' | 'new') {
    const leave = () => { if (this.started) this.progress.save(); };
    openSlotScreen({
      mode,
      playing: this.started ? currentSlot() : null,
      current: currentSlot(),
      play: (slot) => { leave(); playSlot(slot); },
      startNew: (slot) => { leave(); void newExpedition(slot, randomSeed()); },
      clear: async (slot) => {
        await clearSlot(slot);
        // emptied the very expedition the title screen was about to continue: start the title screen afresh
        if (!this.started && slot === currentSlot() && this.continuing) location.href = location.pathname;
      },
    });
  }

  lock() {
    this.wantLock = true;
    this.input.lock();
  }

  // ================================================================ main loop
  private frame(dt: number) {
    if (this.started && !this.paused) this.update(dt);
    else if (!this.started) { this.idleTitle(dt); audio.update(); }
    this.render();
    if (this.capturePending) this.finishCapture();
    this.ui.show('pause-btn', this.started && !this.input.locked && !this.ui.panelOpen && !this.ui.dialogOpen && !this.cine);
    this.input.endFrame();
  }

  private idleTitle(dt: number) {
    this.time += dt * 0.2;
    this.sys.update(this.time, dt);
    // slow cinematic orbit around the home planet
    const home = this.sys.home;
    const a = performance.now() * 0.00004;
    const c = home.group.position;
    this.camera.position.set(c.x + Math.cos(a) * home.R * 3.2, c.y + home.R * 0.9, c.z + Math.sin(a) * home.R * 3.2);
    this.camera.lookAt(c);
    this.camera.updateMatrixWorld();
    this.updateAtmosphere(dt);
  }

  private update(dt: number) {
    this.time += dt;
    this.sys.update(this.time, dt);
    if (this.cine) {
      this.updateCine(dt);
      this.updateEvents(dt);
      this.updateWorld(dt);
      audio.update();
      return;
    }
    this.handleGlobalKeys();

    switch (this.mode) {
      case 'pilot': this.framing = this.cameraUp = false; this.updatePilot(dt); break;
      case 'interior': this.updateInterior(dt); break;
      case 'onfoot': this.updateOnFoot(dt); break;
    }
    this.updateEvents(dt);
    this.updateWorld(dt);
    this.tickRequests(dt);
    this.evaluateFrame(dt);
    this.hudDt = dt;
    this.updateHud();
    audio.update();

    // hydroponics growth
    if (this.progress.has('hydroKit')) {
      this.hydroTimer += dt;
      if (this.hydroTimer > 1) {
        this.progress.hydro = this.progress.hydro.map((s) => Math.min(1, s + this.hydroTimer / HYDRO_GROW));
        this.hydroTimer = 0;
        this.interior.setHydro(true, this.progress.hydro);
      }
    }
    this.saveTimer += dt;
    if (this.saveTimer > 20) { this.saveTimer = 0; this.progress.save(); }
  }

  private handleGlobalKeys() {
    const i = this.input;
    if (i.hitAny('music')) this.ui.toast(audio.toggleMusic() ? '🎵 Music on' : '🔇 Music off');
    if (import.meta.env.DEV && i.hitCode('F9')) this.debugGiveAll();
    if (i.hitAny('map')) {
      if (this.ui.panelOpen === 'map') this.ui.closePanel();
      else if (!this.ui.panelOpen) this.openMap(this.mode === 'pilot');
    }
    if (this.ui.panelOpen === 'map' && !this.ui.dialogOpen && i.hitAny('land')) {
      i.consume('land'); // or the pilot would also land/dock on the same press once the chart closes
      this.engageMapSelection();
    }
    if (i.hit('view') && this.mode !== 'pilot') this.toggleView();
    if (i.hitAny('roll')) {
      if (this.ui.panelOpen === 'roll') this.ui.closePanel();
      else if (!this.ui.panelOpen) this.openRoll();
    }
  }

  private toggleView() {
    this.thirdPerson = !this.thirdPerson;
    this.spineDone('view');
    try { localStorage.setItem(VIEW_KEY, this.thirdPerson ? '3' : '1'); } catch { /* ignore */ }
    this.camDist = 0.5;
    audio.blip();
    this.ui.toast(this.thirdPerson ? '🎥 Third-person view' : '👀 First-person view');
  }

  engageMapSelection() {
    const t = this.mapSelection;
    if (!t || !this.mapCanEngage) { audio.error(); return; }
    this.ui.closePanel();
    this.setAutopilot(t);
  }

  // ================================================================ pilot
  private updatePilot(dt: number) {
    const i = this.input;
    const ship = this.ship;
    const flying = ship.state === 'flying';
    let pilot = null;
    if (flying && !i.uiOpen) {
      // on autopilot the mouse looks around the ship, and the ship flies itself
      if (ship.autopilot) {
        this.lookYaw -= i.mouseDX * 0.004;
        this.lookPitch = clamp(this.lookPitch - i.mouseDY * 0.003, -0.95, 1.1);
      }
      pilot = {
        yaw: ship.autopilot ? 0 : i.mouseDX,
        pitch: ship.autopilot ? 0 : i.mouseDY,
        move: new THREE.Vector3(i.axis('left', 'right'), i.axis('down', 'up'), i.axis('back', 'forward')),
        boost: i.key('boost'),
      };
      if (ship.autopilot && (pilot.move.lengthSq() > 0)) {
        ship.autopilot = null;
        this.ui.toast('Autopilot off — manual control');
      }
    } else if (!i.uiOpen) {
      this.orbitYaw -= i.mouseDX * 0.004;
      this.orbitPitch = clamp(this.orbitPitch + i.mouseDY * 0.003, -0.2, 1.3);
    }
    ship.update(dt, this.time, pilot);
    this.handleShipEvents();
    this.showPlayer(null, dt);

    if (i.hit('use')) { this.leaveSeat(); return; }
    if (i.hit('land')) {
      if (ship.canDock()) { ship.dock(); this.ui.toast('Docking…'); }
      else if (ship.canLand()) { ship.land(); audio.whoosh(); }
      else if (ship.state === 'landed') ship.takeOff();
      else if (ship.state === 'docked') this.openStation();
      else if (ship.planet) this.ui.toast('Get closer to the ground and slow down to land');
      else if (ship.station) this.ui.toast('Fly up to the glowing docking port to dock');
    }
    if (i.hit('up')) {
      if (ship.state === 'landed') ship.takeOff();
      else if (ship.state === 'docked') ship.undock();
    }
    if (i.hit('exit') && ship.state === 'landed') this.exitShip(true);
    if (i.hit('target')) this.pickTarget();
    if (i.hit('autopilot')) {
      if (ship.autopilot) { ship.autopilot = null; this.ui.toast('Autopilot off'); }
      else if (this.targetLock) this.setAutopilot(this.targetLock);
      else this.ui.toast(`No target. Look at a planet and press ${KB('target')}, or open the star chart with ${KB('map')}`);
    }

    this.chaseCamera(dt);
    audio.setEngine(ship.throttle, Math.min(1, ship.speed / 400));
  }

  private handleShipEvents() {
    for (const e of this.ship.events) {
      switch (e) {
        case 'landed':
          audio.thump(0.5);
          this.ui.toast(`Landed on ${this.ship.planet?.name}!`);
          this.spineDone('chart'); // (flown there by hand: that counts too)
          this.spineDone('land');
          if (this.mode === 'pilot') {
            if (this.spineDue('outside')) setTimeout(() => this.spine('outside', `Press ${KB('exit')} to step outside, or ${KB('use')} to get up`), 800);
            else setTimeout(() => this.ui.toast(`Press ${KB('exit')} to step outside, or ${KB('use')} to get up`, false, 5000), 800);
          }
          break;
        case 'docked':
          audio.chime(3);
          this.ui.toast('Docked at Home Station 🏠');
          this.orbitYaw = -0.9 * AIRLOCK_SIDE;
          this.progress.save();
          if (this.mode === 'pilot') this.openStation();
          break;
        case 'arrived':
          audio.chime(2);
          if (this.ship.station) { this.ship.dock(); this.ui.toast('Arrived home — docking…'); }
          else if (this.ship.planet) {
            this.ui.toast(`Arrived at ${this.ship.planet.name}. Fly down and press ${KB('land')} to land`, false, 5000);
          } else this.ui.toast('Arrived');
          break;
        case 'bump':
          audio.thump(0.4);
          break;
        case 'takeoff':
          audio.whoosh();
          break;
        case 'hot':
          if (Math.random() < 0.02) this.ui.toast(STAR.danger === 'heat' ? `☀️ Too hot! Steer away from ${STAR.word}` : `🕳️ Too close! Steer away from ${STAR.word}`);
          break;
      }
    }
  }

  private chaseCamera(dt: number) {
    const ship = this.ship;
    ship.root.updateMatrixWorld(true);
    const sp = ship.worldPos(_v);
    const sq = ship.worldQuat(_q);
    const cam = this.camera;
    if (ship.state === 'landed' || ship.state === 'docked') {
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(sq);
      const local = new THREE.Vector3(Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch), Math.sin(this.orbitPitch), Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch)).multiplyScalar(40);
      cam.position.copy(local.applyQuaternion(sq)).add(sp).addScaledVector(up, 3);
      _m.lookAt(cam.position, sp.clone().addScaledVector(up, 2), up);
      cam.quaternion.setFromRotationMatrix(_m);
      this.camBaseQuat.copy(sq);
    } else {
      this.camBaseQuat.slerp(sq, damp(5, dt));
      // near a small planet the horizon dips well below level: tilt the view down towards it
      let tilt = 0;
      const pl = ship.planet;
      if (pl) tilt = Math.min(0.45, Math.acos(Math.min(1, pl.R / ship.root.position.length())) * 0.55);
      // eased, so arriving at (or leaving) a planet doesn't jolt the view
      this.camTilt += (tilt - this.camTilt) * damp(1.5, dt);
      const tq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -this.camTilt);
      // autopilot over: ease back round behind the ship, the short way
      if (!ship.autopilot) {
        this.lookYaw = Math.atan2(Math.sin(this.lookYaw), Math.cos(this.lookYaw)) * (1 - damp(2.5, dt));
        this.lookPitch *= 1 - damp(2.5, dt);
      }
      const camQ = this.camBaseQuat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.lookPitch, this.lookYaw, 0, 'YXZ'))).multiply(tq);
      const off = new THREE.Vector3(0, 9, 34).applyQuaternion(camQ);
      cam.position.copy(sp).add(off);
      const look = new THREE.Vector3(0, 3, -30).applyQuaternion(camQ).add(sp);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camBaseQuat);
      _m.lookAt(cam.position, look, up);
      cam.quaternion.setFromRotationMatrix(_m);
    }
    // keep the camera above ground
    const p = ship.planet;
    if (p) {
      const local = p.group.worldToLocal(cam.position.clone());
      const r = local.length();
      const g = p.groundRadius(local.clone().divideScalar(r)) + 2;
      if (r < g) { local.multiplyScalar(g / r); cam.position.copy(p.group.localToWorld(local)); }
    }
    const fast = clamp((ship.speed - 150) / 1200, 0, 1);
    const fov = 70 + fast * 22;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * damp(3, dt); cam.updateProjectionMatrix(); }
    document.getElementById('speedlines')!.style.opacity = String(fast);
    cam.updateMatrixWorld();
  }

  private pickTarget() {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    let best: Planet | Station | null = null;
    let bestA = 0.35;
    const bodies: (Planet | Station)[] = [...this.sys.planets, this.sys.station];
    for (const b of bodies) {
      const to = b.group.position.clone().sub(this.camera.position);
      const d = to.length();
      const ang = fwd.angleTo(to) - Math.atan(('R' in b ? (b as Planet).R : 200) / d);
      if (ang < bestA) { bestA = ang; best = b; }
    }
    if (best) {
      this.targetLock = best;
      this.mapSelection = best; // the star chart opens with the same world selected
      audio.blip(true);
      this.ui.toast(`Target: ${best.name}. Press ${KB('autopilot')} for autopilot`);
    } else audio.error();
  }

  setAutopilot(t: Planet | Station) {
    if (this.mode === 'onfoot') { this.ui.toast('Get back in your ship first!'); audio.error(); return; }
    this.targetLock = t;
    const ship = this.ship;
    if ((ship.station === t && ship.state === 'docked') || (ship.planet === t && ship.state === 'landed')) {
      this.ui.toast(`You're already at ${t.name}`);
      return;
    }
    ship.autopilot = t;
    if (ship.state === 'landed') ship.takeOff();
    if (ship.state === 'docked') ship.undock();
    audio.blip(true);
    const req = 'type' in t ? (t as Planet).type.requirement : undefined;
    this.ui.toast(`Autopilot engaged → ${t.name}`);
    if (req && !this.progress.has(req)) setTimeout(() => this.ui.toast(`⚠️ You'll need a ${itemById(req).name} to go outside there`, false, 4500), 1200);
    if (this.mode === 'interior') setTimeout(() => this.ui.toast('Feel free to wander the ship while we travel ☕'), 2500);
    else if (this.mode === 'pilot' && !this.progress.tips.has('wander')) {
      this.progress.tips.add('wander');
      setTimeout(() => this.ui.toast(`Feel free to wander about the ship while we travel (${KB('use')} to get up) ☕`, false, 6000), 2500);
    }
    if (this.ui.panelOpen) this.ui.closePanel();
    this.spineDone('chart');
    if (this.tutorial < 2 && !this.progress.tutorialDone) this.tutorial = 2;
  }

  // ================================================================ interior
  private leaveSeat() {
    if (this.ui.guideActive('outside') && this.ship.state === 'landed') {
      // got up instead of stepping straight out: show them the way
      this.ui.guideDone('outside');
      this.spine('airlock', `Head to the airlock 🚪 in the back part of the ship and press ${KB('use')} to go outside`);
    }
    this.mode = 'interior';
    this.inWalk.pos.set(0, 0, INT.seat.z + 1.4);
    this.inWalk.yaw = Math.PI;
    this.inWalk.bodyYaw = Math.PI;
    this.inWalk.pitch = -0.1;
    audio.blip();
    audio.engineOff();
    if (this.ship.state === 'flying' && !this.ship.autopilot) this.ui.toast('The ship will drift to a stop while you walk around');
  }

  private updateInterior(dt: number) {
    this.ship.update(dt, this.time, null);
    this.handleShipEvents();
    if (this.ship.autopilot || this.ship.state !== 'landed' && this.ship.state !== 'docked') audio.setEngine(this.ship.throttle * 0.4, Math.min(1, this.ship.speed / 400));
    else audio.engineOff();
    const w = this.inWalk;
    w.faceMove = this.thirdPerson;
    this.updateFraming(dt);
    if (this.thirdPerson && !this.framing && this.input.wheel) this.tpDist = clamp(this.tpDist * Math.pow(1.15, this.input.wheel), 2, 10);
    w.update(dt, this.input, this.interior, this.framing);
    for (let i = this.pets.length - 1; i >= 0; i--) {
      const { pet } = this.pets[i];
      pet.update(dt, this.time, w.pos);
      if (pet.gone) { pet.dispose(); this.pets.splice(i, 1); }
    }
    separatePets(this.pets.map((p) => p.pet), this.interior, dt);
    // standing at the science station, its hologram shows your photos
    this.interior.holoFocus(Math.hypot(w.pos.x + 3.3, w.pos.z + 2.5) < 2.6, w.eyeLocal(_v3));
    // camera: first person at the eye, or behind the explorer (pulled in front of walls)
    this.ship.root.updateMatrixWorld(true);
    const look = w.lookQuatLocal(new THREE.Quaternion());
    const eye = w.eyeLocal(_v);
    const camLocal = eye.clone();
    let showBody = false;
    if (this.thirdPerson && !this.framing) {
      const pivot = _v2.set(w.pos.x, 1.45, w.pos.z);
      const back = new THREE.Vector3(0, 0, 1).applyQuaternion(look);
      this.easeCamDist(this.interior.rayClear(pivot, back, Math.min(this.tpDist, 3.2)), dt);
      camLocal.copy(pivot).addScaledVector(back, this.camDist);
      showBody = this.camDist > 0.9;
    }
    this.showPlayer(showBody ? 'interior' : null, dt);
    this.camera.position.copy(camLocal).applyMatrix4(this.ship.root.matrixWorld);
    this.camera.quaternion.copy(this.ship.worldQuat(_q)).multiply(look);
    this.setFov(this.framing ? 60 / this.zoom : this.thirdPerson ? 70 : 75, dt);
    this.camera.updateMatrixWorld();
    document.getElementById('speedlines')!.style.opacity = '0';
    // (with the camera up from the camera key, the use key still works on whatever you're next to: it lowers the camera first)
    const reach = this.framing && this.cameraUp && this.input.hit('use');
    if (this.framing && !reach) { this.focused = null; this.updateDismiss(null, dt); return; }

    // interactable in focus (in third person: whatever is ahead of the explorer in the camera's heading)
    const fwdLocal = new THREE.Vector3(0, 0, -1).applyQuaternion(look);
    if (this.thirdPerson) fwdLocal.setY(0).normalize();
    this.aimAtPet(eye, fwdLocal);
    let best: Interactable | null = null;
    let bestScore = Infinity;
    for (const it of this.interior.interactables) {
      if (it.enabled && !it.enabled()) continue;
      const to = it.pos.clone().sub(eye);
      const d = to.length();
      if (d > it.radius + 1.6) continue;
      // nothing through walls: if you can't see it, it isn't offered
      if (this.interior.wallBetween(eye, it.pos)) continue;
      if (this.thirdPerson) to.y = 0;
      const ang = fwdLocal.angleTo(to.normalize());
      if (ang > 0.7) continue;
      const score = d + ang * 3;
      if (score < bestScore) { bestScore = score; best = it; }
    }
    if (reach) {
      if (!best) { this.focused = null; this.updateDismiss(null, dt); return; }
      this.cameraUp = this.framing = false;
    }
    this.focused = best;
    if (best && this.input.hit('use')) best.action();
    if (best?.id === 'pet' && this.input.hit('bait')) this.feedPet();
    this.updateDismiss(best?.id === 'pet' ? this.aimPet : null, dt);
  }

  private registerStations() {
    const I = this.interior;
    I.register({ id: 'seat', pos: new THREE.Vector3(0, 1, INT.seat.z), radius: 1.2, label: () => `${KB('use')} Take the controls`, action: () => this.sitDown() });
    I.register({ id: 'chart', pos: new THREE.Vector3(0, 1.1, -9.9), radius: 1.0, label: () => `${KB('use')} Star chart`, action: () => this.openMap(true) });
    I.register({ id: 'science', pos: new THREE.Vector3(-3.3, 1.5, -2.5), radius: 1.2, label: () => `${KB('use')} Science station — photos & catalog`, action: () => this.openScience() });
    I.register({
      id: 'hydro', pos: new THREE.Vector3(2.6, 1.3, -4.5), radius: 1.3,
      label: () => {
        if (!this.progress.has('hydroKit')) return 'Empty planters… (buy a Hydroponics Kit at the station)';
        const ripe = this.progress.hydro.filter((s) => s >= 1).length;
        return ripe ? `${KB('use')} Harvest Snack Berries (${ripe} ripe)` : `Berries growing… ${Math.round(Math.min(...this.progress.hydro) * 100)}%`;
      },
      action: () => this.harvest(),
    });
    I.register({ id: 'cocoa', pos: new THREE.Vector3(3.5, 1.2, -1.4), radius: 1.0, label: () => `${KB('use')} Make cocoa`, action: () => { audio.blip(true); this.ui.toast('You make a warm mug of cocoa. ☕ So cozy.'); } });
    I.register({ id: 'bed', pos: new THREE.Vector3(-3.1 * AIRLOCK_SIDE, 0.7, 2.6), radius: 1.4, label: () => `${KB('use')} ${this.ship.autopilot ? `Nap until we reach ${this.ship.autopilot.name}` : this.ship.planet ? 'Sleep until ' + (this.isNightHere() ? 'morning' : 'night') : 'Take a nap'}`, action: () => this.sleep() });
    I.register({ id: 'photos', pos: new THREE.Vector3(-2.6 * AIRLOCK_SIDE, 1.65, 4.85), radius: 1.4, label: () => `${KB('use')} Photo wall · change your photo`, action: () => this.openPhotoWall() });
    I.register({
      id: 'cargo', pos: new THREE.Vector3(0.4, 1.6, 8.5), radius: 1.5, label: () => `${KB('use')} Equipment`,
      action: () => { this.ui.openPanel('cargo', 'Cargo Hold', [{ id: 'gear', label: 'Equipment' }], 'gear', (_t, b) => gearTab(this, b)); this.panelOpened(); },
    });
    I.register({
      id: 'airlock', pos: new THREE.Vector3(3.8 * AIRLOCK_SIDE, 1.3, 2.5), radius: 1.3,
      label: () => {
        if (this.ship.state === 'docked') return `${KB('use')} Visit the station`;
        if (this.ship.state !== 'landed') return 'Airlock (land first!)';
        const need = this.suitNeeded();
        return need ? `${KB('use')} Go outside · 👕 put on your ${itemById(need).name} first (suit locker)` : `${KB('use')} Go outside`;
      },
      action: () => (this.ship.state === 'docked' ? this.openStation() : this.exitShip(false)),
    });
    // two redundant light switches: cockpit and airlock
    const lightLabel = () => `${KB('use')} ${this.interior.lightsOn ? 'Lights off' : 'Lights on'}`;
    I.register({ id: 'lights-cockpit', pos: new THREE.Vector3(-1.7, 1.3, -5.3), radius: 0.7, label: lightLabel, action: () => this.toggleLights() });
    I.register({ id: 'lights-airlock', pos: new THREE.Vector3(3.7 * AIRLOCK_SIDE, 1.3, 4.1), radius: 0.7, label: lightLabel, action: () => this.toggleLights() });
    I.register({
      id: 'reconstructor', pos: new THREE.Vector3(INT.pod.x, 1.1, INT.pod.z + 0.3), radius: 1.0,
      enabled: () => this.progress.has('reconstructor'),
      label: () => `${KB('use')} Bio Reconstructor${this.pets.length ? '' : ' · rebuild a pet from a photo'}`,
      action: () => this.openReconstructor(),
    });
    I.register({
      id: 'pet', pos: this.petFocus, radius: 0.6,
      enabled: () => !!this.aimPet,
      label: () => `${KB('use')} Pet ${safeName(this.aimPet!.name)}${this.progress.bait > 0 ? ` · ${KB('bait')} Give a Snack Berry (🍓 ${this.progress.bait})` : ''} · <span class="hold-ring">${KB('dismiss')}</span> Hold to release`,
      action: () => this.aimPet?.pet(),
    });
    I.register({
      id: 'locker', pos: new THREE.Vector3(2.6 * AIRLOCK_SIDE, 1.2, 0.7), radius: 1.2,
      label: () => `${KB('use')} Suit locker · wearing ${this.suitName(this.progress.suit)}`,
      action: () => this.openLocker(),
    });
  }

  // ---------------------------------------------------------------- pet

  /** Animals you've photographed (and sold, so they're in the catalog): the ones the Bio Reconstructor can rebuild. */
  petCandidates(): Species[] {
    const here = this.sys.contents.flatMap((c) => c.species.filter((s) => this.progress.catalog[s.id]));
    return [...here, ...Object.keys(this.archive.species).map((id) => this.pastSpeciesById(id)!)];
  }

  /** An animal from a system you've left, with just enough of its planet to say where it came from. */
  private pastSpeciesById(id: string): Species | null {
    const rec = this.archive.species[id];
    if (!rec) return null;
    let s = this.pastSpecies.get(id);
    if (!s) this.pastSpecies.set(id, s = { ...rec, planet: { name: rec.planetName } as Planet });
    return s;
  }

  private findSpecies(id: string): Species | null {
    for (const c of this.sys.contents) { const s = c.species.find((x) => x.id === id); if (s) return s; }
    return this.pastSpeciesById(id);
  }

  /** Every photo you still have: this system's catalog and the ones from systems you've left. */
  library(): Record<string, CatalogEntry> {
    return { ...this.archive.photos, ...this.progress.catalog };
  }

  /** Leave this system behind, keeping its photos and animals. False (and nothing changed) if they couldn't be stored. */
  private async leaveSystem(): Promise<boolean> {
    if (this.archiveMissing) return false;
    const pr = this.progress;
    const tag = `s${pr.systemNumber}/`;
    const next: Archive = { photos: { ...this.archive.photos }, species: { ...this.archive.species } };
    for (const [id, c] of Object.entries(pr.catalog)) if (!isSighting(id)) next.photos[tag + id] = c;
    for (const c of this.sys.contents) {
      for (const { planet, ...s } of c.species) {
        if (pr.catalog[s.id] || pr.pets.some((p) => p.speciesId === s.id)) next.species[tag + s.id] = { ...s, id: tag + s.id, planetName: planet.name };
      }
    }
    if (!(await saveArchive(pr.seed, next))) return false;
    this.archive = next;
    pr.moveToNextSystem(tag);
    pr.save();
    return true;
  }

  /** This system's kind of star. (In dev builds, `?star=blackHole` tries one out.) */
  private pickStar(): StarKind {
    const params = new URLSearchParams(location.search);
    const worlds = params.get('worlds')?.split(',').filter((t) => t in PLANET_TYPES) as PlanetType['id'][] | undefined;
    if (import.meta.env.DEV && worlds?.length) SolarSystem.debugWorlds = worlds;
    const asked = params.get('star');
    return import.meta.env.DEV && asked && asked in STARS ? asked as StarKind : this.progress.starKind;
  }

  /** Have you catalogued this whole system? */
  private finished() {
    return catalogSections(this.sys).every((s) => s.entries.every((e) => this.progress.catalog[e.id]));
  }

  /** This system goes in the trophy cabinet, if it isn't there already. Is it new? */
  private awardTrophy(): boolean {
    const pr = this.progress;
    if (pr.trophies.some((t) => t.system === pr.systemNumber)) return false;
    pr.trophies.push({
      system: pr.systemNumber,
      star: this.sys.starName,
      sun: '#ffd27a',
      kind: this.sys.kind,
      worlds: this.sys.planets.map((p) => ({ color: p.type.mapColor ?? p.type.colors.low, rings: !!p.features?.rings, moon: !!p.features?.moon })),
    });
    this.interior.setTrophies(pr.trophies);
    return true;
  }

  /** Are you sure? Says what you'd be leaving behind. */
  confirmWarp() {
    const pr = this.progress;
    const entries = catalogSections(this.sys).flatMap((s) => s.entries);
    const done = entries.filter((e) => pr.catalog[e.id]).length;
    const accepted = pr.requests.filter(isActive).length;
    const notes = [
      done === entries.length
        ? "You've catalogued <b>this whole system</b>, and its trophy has pride of place in your cabin. Well done!"
        : `You've catalogued <b>${Math.floor((done / entries.length) * 100)}%</b> of this system. Only a finished system earns a trophy, and there's no coming back.`,
      accepted ? `${accepted === 1 ? 'Your request' : `Your ${accepted} requests`} under way will end, with no penalty.` : '',
      pr.roll.length === 1 ? "Your unsold photo will come along and still sell, but it won't add anything to your catalog. Sell it here first if you'd like it to." : '',
      pr.roll.length > 1 ? `Your ${pr.roll.length} unsold photos will come along and still sell, but they won't add anything to your catalog. Sell them here first if you'd like them to.` : '',
    ].filter(Boolean);
    this.ui.dialog(`<div class="trophy">🌌</div><h2>Warp to a new system?</h2>${notes.map((n) => `<p>${n}</p>`).join('')}
      <div class="pc-btns"><button id="warp-go" class="btn pink">🚀 Warp!</button></div>`, 'Stay here', undefined, { confetti: false, cls: 'warp-confirm' });
    document.getElementById('warp-go')!.onclick = () => void this.warp();
  }

  /** Jump: spend the charge and leave this system behind, then watch the station go. (The next system is a fresh page, so nothing of this one lingers.) */
  private async warp() {
    if (this.warping || !this.progress.has('warpCharge') || this.ship.state !== 'docked') { audio.error(); return; }
    this.warping = true;
    this.ui.closeDialog();
    this.ui.closePanel();
    this.input.uiOpen = true;
    this.input.unlock();
    this.ui.fade(true);
    const pause = new Promise((r) => setTimeout(r, 650));
    if (await this.leaveSystem()) {
      await pause;
      this.startCine('depart');
      this.ui.fade(false);
      return;
    }
    this.warping = false;
    this.input.uiOpen = false;
    this.ui.fade(false);
    audio.error();
    this.ui.toast("The warp drive wouldn't start: your photos from this system couldn't be stored, so we've stayed put. Your charge is safe.", false, 8000);
  }

  private startCine(kind: 'depart' | 'arrive') {
    this.cine = { kind, t: 0, beat: 0, carded: false, ending: false };
    this.mode = 'pilot';
    this.input.uiOpen = true;
    this.events.quiet();
    this.ui.show('hud', false);
    if (kind === 'depart') audio.setEngine(0, 0);
  }

  /** You've clicked: out of the warp, and the show begins. */
  private arrive() {
    audio.start();
    audio.setMood(57, [0, 2, 4, 7, 9]);
    this.started = true;
    this.stopTunnel?.();
    this.ui.fade(false);
    document.getElementById('title')!.classList.add('hidden');
    const flash = document.getElementById('warp-flash')!;
    flash.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => { flash.classList.add('out'); flash.classList.remove('on'); }));
    this.sys.station.warpOffset = -90000;
    this.sys.station.warpStretch = 14;
    this.sys.station.warpCharge = 1;
    audio.whoosh();
    this.startCine('arrive');
    this.lock(); // (while the click still counts: the cursor stays out of the picture)
  }

  private updateCine(dt: number) {
    const c = this.cine!;
    c.t += dt;
    this.ship.update(dt, this.time, null);
    if (c.kind === 'depart') this.updateDeparture(c);
    else this.updateArrival(c);
  }

  /** Back away to see the whole station, its engines flare, and it's gone: about eight seconds. */
  private updateDeparture(c: NonNullable<Game['cine']>) {
    const st = this.sys.station, t = c.t;
    const q = st.group.quaternion;
    const base = st.centerAt(this.time, new THREE.Vector3());
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(base);
    const u = smoothstep(0, 4.2, t);
    // out sideways first, to clear the great ring, then round behind the engines
    const pos = at(38 + 300 * smoothstep(0, 2.1, t), 10 + 95 * u, 232 - 790 * u);
    const charge = smoothstep(3, 7, t);
    st.warpCharge = charge;
    // the port faces the home planet, so swing round first and not leave straight through it
    st.warpTurn = smoothstep(0, 5, t) * 0.65;
    const jump = THREE.MathUtils.clamp((t - 7) / 1.1, 0, 1);
    st.warpStretch = 1 + 13 * jump * jump;
    st.warpOffset = 90000 * jump ** 4;
    // the whole station rumbles as the drive winds up
    pos.addScalar(Math.sin(this.time * 41) * charge * charge * 1.6);
    audio.setEngine(charge, charge);
    if (t > 3 + c.beat * 0.8 && c.beat < 5) { audio.thump(0.2 + c.beat * 0.09); c.beat++; }
    if (t > 7 && c.beat < 6) { audio.whoosh(); c.beat = 6; }
    if (t > 7.75 && c.beat < 7) { document.getElementById('warp-flash')!.classList.add('on'); c.beat = 7; }
    if (t > 8.25 && !c.ending) {
      c.ending = true;
      location.href = location.pathname;
    }
    this.camera.position.copy(pos);
    this.camera.up.set(0, 1, 0);
    // from the ship to the whole station, then straight along its way
    this.camera.lookAt(at(0, 0, 166).lerp(at(0, 0, 0), u).lerp(at(0, 0, 600), smoothstep(5, 7.5, t)));
    this.camera.updateMatrixWorld();
  }

  /** The station drops out of warp, then the camera drifts round it until the new star comes into view: First Light. */
  private updateArrival(c: NonNullable<Game['cine']>) {
    const st = this.sys.station, t = c.t;
    const q = st.group.quaternion;
    const base = st.centerAt(this.time, new THREE.Vector3());
    const braking = 1 - (1 - THREE.MathUtils.clamp(t / 1.4, 0, 1)) ** 3;
    st.warpOffset = -90000 * (1 - braking);
    st.warpStretch = 1 + 13 * (1 - braking) ** 2;
    st.warpCharge = 1 - smoothstep(0.8, 3.5, t);
    const toStar = base.clone().negate().normalize();
    const side = new THREE.Vector3().crossVectors(toStar, THREE.Object3D.DEFAULT_UP).normalize();
    const start = new THREE.Vector3(340, 70, 120).applyQuaternion(q).add(base);
    const end = base.clone().addScaledVector(toStar, -560).addScaledVector(side, 260).add(new THREE.Vector3(0, 120, 0));
    const u = smoothstep(2.4, 6.2, t);
    const pos = start.lerp(end, u);
    const look = base.clone().sub(pos).normalize().lerp(toStar, u).normalize();
    this.camera.position.copy(pos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(pos.clone().add(look));
    this.camera.updateMatrixWorld();
    if (t > 5 && !c.carded) {
      c.carded = true;
      this.firstLight();
    }
    if (t > 9.6 && !c.ending) {
      c.ending = true;
      this.ui.fade(true);
      document.getElementById('first-light')!.classList.remove('on');
    }
    if (t > 10.3) {
      this.cine = null;
      st.warpOffset = 0;
      st.warpStretch = 1;
      st.warpCharge = 0;
      this.input.uiOpen = false;
      this.events.wake(this.time);
      this.ui.show('hud', true);
      this.ui.fade(false);
      this.lock();
      this.ui.toast(`Welcome to ${this.sys.starName}! 🌟 ${STAR.welcome}`, true, 6000);
      this.catalogNudge();
    }
  }

  /** Your first sight of this star: its name, and a bonus for getting here. */
  private firstLight() {
    const pr = this.progress;
    const bonus = Math.round(BALANCE.firstLight);
    pr.credits += bonus;
    pr.totalEarned += bonus;
    pr.firstLightDue = false;
    pr.save();
    audio.fanfare();
    const card = document.getElementById('first-light')!;
    card.querySelector('.fl-star')!.textContent = this.sys.starName;
    card.querySelector('.fl-about')!.textContent = `${STAR.label} · System ${pr.systemNumber} · ${this.sys.planets.length} worlds to discover`;
    card.querySelector('.fl-bonus')!.textContent = `+ ✦ ${bonus.toLocaleString()}`;
    card.classList.add('on');
  }

  /** Dev helper: fill in the catalog but for one thing, with a photo of it to sell (console: game.debugFinishSystem()). */
  debugFinishSystem() {
    const pr = this.progress;
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 100;
    c.getContext('2d')!.fillRect(0, 0, 160, 100);
    const thumb = c.toDataURL('image/jpeg', 0.5);
    const entries = catalogSections(this.sys).flatMap((s) => s.entries).filter((e) => !pr.catalog[e.id]);
    const last = entries.pop();
    for (const e of entries) pr.catalog[e.id] = { name: e.name, stars: 1, thumb, planetName: 'Debug', at: Date.now() };
    if (last) pr.roll.push({ id: pr.nextPhotoId++, subjectId: null, subjectName: last.name, kind: 'none', planetName: 'Debug', stars: 0, tags: [], value: 1, isNew: true, thumb, extras: 0, scenery: [{ id: last.id, name: last.name }], subjects: [], facts: [] });
    this.ui.toast('Debug: one photo left to sell to finish this system');
  }

  /** Dev helper: two finished systems in the trophy cabinet, so finishing this one is the third (console: game.debugTrophies()). */
  debugTrophies(n = 2) {
    const pr = this.progress;
    const kinds = ['binary', 'redDwarf', 'nebula', 'blackHole', 'sun'] as const;
    const colors = ['#7fd47a', '#f3c66f', '#8fe08a', '#c8a2ff', '#9fd4ff', '#ffb38a'];
    for (let i = 0; i < n; i++) {
      pr.trophies.unshift({
        system: -100 - pr.trophies.length, star: `Debug Star ${pr.trophies.length + 1}`, sun: '#ffd27a', kind: kinds[i % kinds.length],
        worlds: colors.slice(0, 3 + (i % 3)).map((color, j) => ({ color, rings: j === 1, moon: j === 2 })),
      });
    }
    pr.tips.delete('finale');
    this.interior.setTrophies(pr.trophies);
    pr.save();
    this.ui.toast(`🏆 Debug: ${pr.trophies.length} trophies. Finish this system for the end of the expedition (game.debugFinishSystem()).`, false, 6000);
  }

  /** Dev helper: move straight on to the next system (console: game.debugWarp()). */
  async debugWarp() {
    if (await this.leaveSystem()) location.href = location.pathname;
    else this.ui.toast("The archive couldn't be stored, so we're staying put.");
  }

  private makePet(s: Species, record: PetRecord): ShipPet {
    // swimmers take the first free place in the aquarium
    const taken = this.pets.filter((p) => p.pet.aquatic).map((p) => p.pet.tankSlot);
    let slot = 0;
    while (taken.includes(slot)) slot++;
    const pet: ShipPet = new ShipPet(s, record.name, this.interior, (kind, pitch, vol) => {
      if (this.mode !== 'interior' || this.time - this.lastPetSound < 0.3) return; // one at a time, however many there are
      this.lastPetSound = this.time;
      audio.creature(kind, pitch, vol * clamp(1 - pet.pos.distanceTo(this.inWalk.pos) / 10, 0, 1));
    }, slot);
    this.pets.push({ pet, record });
    this.settleCrowd();
    return pet;
  }

  /** The more pets there are, the less each of them trots after you. */
  private settleCrowd() {
    for (const { pet } of this.pets) pet.followChance = 0.4 / Math.max(1, this.pets.length / 3);
  }

  /** Bring back the saved pets (they're already settled in, so no materialising). */
  private restorePets() {
    if (!this.progress.has('reconstructor')) return;
    for (const record of this.progress.pets) {
      const s = this.findSpecies(record.speciesId);
      if (s) this.makePet(s, record).settle();
    }
  }

  /** Is there room aboard for one more of this animal? If not, why not. */
  petBlocked(s: Species): string | null {
    if (this.pets.length >= PET_LIMIT) return `Pets aboard: ${PET_LIMIT} (the most we can look after)`;
    if (s.gait === 'swim' && this.pets.filter((p) => p.pet.aquatic).length >= AQUARIUM_MAX) return `The aquarium is full (${AQUARIUM_MAX} swimmers)`;
    return null;
  }

  /** A name nobody aboard has yet, if we can. */
  suggestPetName() {
    const used = new Set(this.pets.map((p) => p.pet.name));
    const free = PET_NAMES.filter((n) => !used.has(n));
    const from = free.length ? free : PET_NAMES;
    return from[Math.floor(Math.random() * from.length)];
  }

  rebuildPet(speciesId: string, name: string) {
    const s = this.findSpecies(speciesId);
    if (!s || this.progress.bait < PET_COST || this.petBlocked(s)) { audio.error(); return; }
    this.progress.bait -= PET_COST;
    const record = { speciesId, name };
    this.progress.pets.push(record);
    this.progress.save();
    this.ui.closePanel();
    this.interior.pulsePod(2.5);
    audio.whoosh();
    setTimeout(() => {
      this.makePet(s, record);
      audio.discovery();
      this.ui.toast(`🧬 Say hello to <b>${safeName(name)}</b>!`, true, 4000);
      if (!this.progress.tips.has('pet')) {
        this.progress.tips.add('pet');
        setTimeout(() => this.ui.toast(`Walk up and press ${KB('use')} to pet them, or ${KB('bait')} to share a Snack Berry 🍓 (hold ${KB('dismiss')} to send one back)`, false, 6000), 1800);
      }
    }, 900);
  }

  renamePet(pet: ShipPet, name: string) {
    const entry = this.pets.find((p) => p.pet === pet);
    if (!entry) return;
    pet.name = name;
    entry.record.name = name;
    this.progress.save();
  }

  /** Send a pet back to the photo archive: it shrinks away, and is out of the save straight away. */
  releasePet(pet: ShipPet) {
    const entry = this.pets.find((p) => p.pet === pet);
    if (!entry) return;
    this.progress.pets = this.progress.pets.filter((r) => r !== entry.record);
    this.progress.save();
    pet.leave();
    this.settleCrowd();
    this.interior.pulsePod(1.5);
    this.ui.toast(`${safeName(pet.name)} has gone back into the photo archive. 👋`);
  }

  /** Which pet you're pointing at: the same sort of aim as the stations (distance, and how far off-centre). */
  private aimAtPet(eye: THREE.Vector3, fwd: THREE.Vector3) {
    // while you hold the dismiss key, your aim stays on that pet (another wandering past can't take over)
    const held = this.dismissTarget;
    if (held?.solid && this.input.key('dismiss') && !this.dismissLatch && held.focusPoint(_v3).distanceTo(eye) < 2.6) {
      this.aimPet = held;
      held.focusPoint(this.petFocus);
      return;
    }
    this.aimPet = null;
    let best = Infinity;
    for (const { pet } of this.pets) {
      if (!pet.solid) continue;
      const to = pet.focusPoint(_v3).sub(eye);
      const d = to.length();
      if (d > 2.2) continue;
      if (this.thirdPerson) to.y = 0;
      const ang = fwd.angleTo(to.normalize());
      if (ang > 0.7) continue;
      const score = d + ang * 3;
      if (score < best) { best = score; this.aimPet = pet; }
    }
    if (this.aimPet) this.aimPet.focusPoint(this.petFocus);
  }

  /** Hold the key to dismiss the pet you're pointing at: a ring fills round the key, and only a full ring does it. */
  private updateDismiss(target: ShipPet | null, dt: number) {
    // (while framing, this key may well be zooming)
    const down = this.input.key('dismiss') && !this.framing;
    if (!down) this.dismissLatch = false;
    if (target !== this.dismissTarget) {
      if (this.dismissTarget) this.dismissTarget.heldStill = false;
      this.dismissTarget = target;
      this.dismissHold = 0;
    }
    // it stops where it is for as long as the key is down
    if (target) target.heldStill = down && !this.dismissLatch;
    if (target && down && !this.dismissLatch) {
      this.dismissHold += dt / DISMISS_HOLD;
      if (this.dismissHold >= 1) {
        this.dismissHold = 0;
        this.dismissLatch = true; // not the next one too: let go first
        target.heldStill = false;
        this.releasePet(target);
      }
    } else this.dismissHold = Math.max(0, this.dismissHold - dt * 4);
    this.ui.promptHold(this.dismissHold);
  }

  private feedPet() {
    const pet = this.aimPet;
    if (!pet) return;
    if (this.progress.bait <= 0) { audio.error(); this.ui.toast('No Snack Berries left. Harvest some in the galley 🌱'); return; }
    this.progress.bait--;
    pet.feed();
  }

  openReconstructor() {
    this.ui.openPanel('reconstructor', 'Bio Reconstructor', [{ id: 'pets', label: '🧬 Rebuild' }], 'pets', (_t, b) => reconstructorTab(this, b));
    this.panelOpened();
  }

  private toggleLights() {
    const on = !this.interior.lightsOn;
    this.interior.setLights(on);
    this.progress.lightsOn = on;
    audio.blip(on);
  }

  private sitDown() {
    this.mode = 'pilot';
    audio.blip(true);
    this.spineDone('seat');
    if (this.tutorial === 0 && !this.progress.tutorialDone) {
      this.tutorial = 1;
      if (this.ship.state === 'docked') this.spine('chart', `Press ${KB('up')} to undock. Then press ${KB('map')} to open the star chart and pick a planet`);
    }
  }

  // ---------------------------------------------------------------- tutorial spine
  /** Should this tutorial-spine step still be shown? (Once per expedition; most only while the tutorial is on.) */
  private spineDue(id: string, newcomersOnly = true): boolean {
    return !this.progress.tips.has(`g-${id}`) && (!newcomersOnly || !this.progress.tutorialDone);
  }

  /** A key first-time step: its message stays up, pulsing softly, until you do it. */
  private spine(id: string, msg: string, newcomersOnly = true) {
    if (this.spineDue(id, newcomersOnly)) this.ui.guide(id, msg);
  }

  /** You did it: that step's message goes, and won't come back. */
  private spineDone(id: string) {
    this.progress.tips.add(`g-${id}`);
    this.ui.guideDone(id);
  }

  /** Once you've sold your first photos and left the station: what next? (From the pilot seat, you'll need to get up first.) */
  private catalogNudge() {
    const getUp = this.mode === 'pilot' ? ` (${KB('use')} to get up)` : '';
    if (this.progress.tips.has('catalog-due')) this.spine('catalog', `Visit your ship's Science Station${getUp} and view the Catalog to see what photos are needed. Try to 100% a planet!`, false);
  }

  /** The very first step: walking to the pilot seat (with the movement keys, the arrows too while they're free). */
  private seatHint(): string {
    const keys = controls.alternate('forward') ? `${K(controls.moveLabel())}/${K('Arrows')}` : K(controls.moveLabel());
    return `Walk (${keys}) to the pilot seat at the front and press ${KB('use')}`;
  }

  private harvest() {
    if (!this.progress.has('hydroKit')) { audio.error(); return; }
    const ripe = this.progress.hydro.filter((s) => s >= 1).length;
    if (!ripe) { this.ui.toast('Not ripe yet — give them a little time 🌱'); return; }
    this.progress.hydro = this.progress.hydro.map((s) => (s >= 1 ? 0 : s));
    // (one berry from each ripe planter: four at most)
    this.progress.bait += ripe;
    this.interior.setHydro(true, this.progress.hydro);
    audio.pop();
    this.ui.toast(`Harvested ${ripe} Snack ${ripe === 1 ? 'Berry' : 'Berries'} 🍓 Press ${KB('bait')} on a planet to drop one`);
  }

  private isNightHere(): boolean {
    const p = this.ship.planet;
    if (!p) return false;
    return p.sunElevation(this.ship.root.position.clone().normalize()) < 0;
  }

  private sleep() {
    const p = this.ship.planet;
    const dest = this.ship.autopilot;
    this.ui.fade(true);
    setTimeout(() => {
      if (dest) {
        // nap through the journey and wake up on arrival (the clock on your requests keeps running while you do)
        const speed = this.progress.has('engine3') ? 650 : this.progress.has('engine2') ? 420 : 260;
        this.chargeRequests(this.ship.worldPos().distanceTo(dest.group.position) / speed + 10);
        this.ship.completeAutopilot(this.time);
        this.handleShipEvents();
        this.progress.hydro = this.progress.hydro.map((s) => Math.min(1, s + 0.15));
        this.interior.setHydro(this.progress.has('hydroKit'), this.progress.hydro);
        this.ui.toast(`You wake up refreshed. We've arrived at ${dest.name}! 🌟`, false, 4500);
      } else if (p) {
        const local = this.ship.root.position.clone().normalize();
        // advance this planet's spin until the sun is (almost) at the opposite elevation
        const night = this.isNightHere();
        this.chargeRequests(120);
        for (let i = 0; i < 400; i++) {
          p.spinOffset += 0.02;
          p.update(this.time);
          const el = p.sunElevation(local);
          if (night ? el > 0.5 : el < -0.5) break;
        }
        this.progress.hydro = this.progress.hydro.map((s) => Math.min(1, s + 0.25));
        this.interior.setHydro(this.progress.has('hydroKit'), this.progress.hydro);
        this.ui.toast(night ? 'Good morning! ☀️' : 'The stars are out. 🌙 Some creatures only appear at night…', false, 4500);
      } else this.ui.toast('You take a cozy nap. 💤');
      this.ui.fade(false);
    }, 900);
  }

  /** The suit this planet needs that you own but aren't wearing (null if you're dressed right, or don't own it). */
  private suitNeeded(): Exclude<SuitId, 'default'> | null {
    const req = this.ship.planet?.type.requirement as Exclude<SuitId, 'default'> | undefined;
    return req && this.progress.has(req) && this.progress.suit !== req ? req : null;
  }

  suitName(id: SuitId) {
    return id === 'default' ? 'Explorer Suit' : itemById(id).name;
  }

  /** Change suits (at the locker, or automatically when hopping out from the pilot seat). */
  wearSuit(id: SuitId, quiet = false) {
    if (id !== 'default' && !this.progress.has(id)) return;
    this.progress.suit = id;
    this.player.setSuit(id);
    this.interior.setLocker(this.progress.owned, id);
    this.progress.save();
    if (!quiet) { audio.pop(); this.ui.toast(`👕 You change into your ${this.suitName(id)}`); }
  }

  openLocker() {
    this.ui.openPanel('locker', 'Suit Locker', [{ id: 'suits', label: 'Suits' }], 'suits', (_t, b) => lockerTab(this, b));
    this.panelOpened();
  }

  /** Step outside. From the pilot seat (X) you suit up automatically; through the airlock you have to change at the locker first. */
  private exitShip(fromCockpit: boolean) {
    const ship = this.ship;
    const p = ship.planet;
    if (ship.state !== 'landed' || !p) {
      audio.error();
      this.ui.toast(ship.state === 'docked' ? 'You\'re docked at the station.' : 'Land on a planet first!');
      return;
    }
    const req = p.type.requirement;
    if (req && !this.progress.has(req)) {
      audio.error();
      this.ui.toast(`⚠️ ${p.type.reqMessage}`, false, 5000);
      return;
    }
    const need = this.suitNeeded();
    if (need && !fromCockpit) {
      audio.error();
      this.ui.toast(`⚠️ You'll need your ${itemById(need).name} out there. Put it on at the suit locker first!`, false, 5000);
      return;
    }
    if (need) this.wearSuit(need);
    ship.root.updateMatrix();
    const spawn = DOOR_OUTSIDE.clone().applyMatrix4(ship.root.matrix);
    const dir = spawn.clone().normalize();
    spawn.copy(dir).multiplyScalar(p.groundRadius(dir) + 0.1);
    const facing = new THREE.Vector3(AIRLOCK_SIDE, 0, 0).applyQuaternion(ship.root.quaternion);
    this.surf.fuelMax = this.progress.has('jetpack2') ? 10 : 5;
    this.surf.jetPower = this.progress.has('jetpack2') ? 1.4 : 1;
    this.surf.place(p, spawn, facing);
    this.mode = 'onfoot';
    this.spineDone('outside');
    this.spineDone('airlock');
    audio.engineOff();
    audio.whoosh();
    const tip = `out-${p.index}`;
    if (!this.progress.tips.has(tip)) {
      // first steps on a new world
      this.progress.tips.add(tip);
      this.ui.toast(`Welcome to ${p.name}! 🌍`, true);
      setTimeout(() => this.ui.toast('📷 Take pictures of creatures, exotic sights, and special discoveries!', false, 6000), 1500);
      setTimeout(() => this.spine('frame', `Hold ${K('Right-click')} or tap ${KB('camera')} to frame a shot, ${K('Left-click')} or ${KB('snap')} to snap. Bring photos home to sell!`), 4000);
    }
  }

  private enterShip() {
    this.mode = 'interior';
    this.framing = this.cameraUp = false;
    this.inWalk.pos.copy(INT.airlockInside);
    // facing in from the hatch
    this.inWalk.yaw = AIRLOCK_SIDE * Math.PI / 2;
    this.inWalk.bodyYaw = AIRLOCK_SIDE * Math.PI / 2;
    this.inWalk.pitch = 0;
    audio.setJet(0);
    audio.blip();
    if (this.progress.roll.length && !this.progress.tips.has('sell')) {
      this.progress.tips.add('sell');
      setTimeout(() => this.ui.toast(SELL_TIP, false, 5000), 800);
    }
  }

  // ================================================================ on foot
  private updateOnFoot(dt: number) {
    const i = this.input;
    this.footTime += dt;
    if (this.footTime > 30) this.spine('view', `You can toggle third person and first person view (${KB('view')})`, false);
    const p = this.surf.planet!;
    const ship = this.ship;
    ship.update(dt, this.time, null);
    this.handleShipEvents();
    audio.engineOff();

    // colliders: rocks/trunks nearby, landmarks, and the ship hull (which you can stand on)
    const content = this.sys.contents[p.index];
    const colliders: Collider[] = content.flora.grid.query(this.surf.pos);
    for (const lm of content.landmarks) {
      if (lm.root.position.distanceTo(this.surf.pos) > 120) continue;
      lm.root.updateMatrix();
      for (const c of lm.colliders) colliders.push({ kind: 'sphere', c: c.c.clone().applyMatrix4(lm.root.matrix), r: c.r });
    }
    if (ship.planet === p) colliders.push(...ship.colliders());

    this.updateFraming(dt);

    this.surf.faceMove = this.thirdPerson;
    const res = this.surf.update(dt, i, colliders, this.framing);
    if (res === 'lava') this.ui.toast('🔥 Yeowch! Lava is bouncy here, but hot');

    // bait, whistle & recall
    if (i.hit('bait')) this.dropBait();
    if (i.hit('whistle')) {
      if (!this.progress.has('whistle')) { audio.error(); this.ui.toast('You need a Critter Whistle (station shop)'); }
      else { this.whistleAt = this.time; audio.whistle(); }
    }
    if (i.hit('autopilot')) {
      if (!this.progress.has('recall')) this.ui.toast('You need a Recall Beacon (station shop)');
      else if (ship.state !== 'landed' || ship.planet !== p || ship.root.position.distanceTo(this.surf.pos) > 60) {
        const off = this.surf.heading.clone().multiplyScalar(-25).add(new THREE.Vector3().crossVectors(this.surf.heading, this.surf.up).multiplyScalar(15));
        ship.recallTo(p, this.surf.pos.clone().add(off), this.time);
        audio.whoosh();
        this.ui.toast('📡 Ship recalled!');
      } else this.ui.toast('Your ship is right here!');
    }

    // pet a wild critter within reach (the use key works while framing too, without a prompt, and the camera stays up)
    const pal = this.critterToPet(p);
    if (pal && i.hit('use')) { pal.pet(this.sys.contents[p.index].ctx); i.consume('use'); }

    // board ship from anywhere close to the hull
    let nearShip = false;
    if (ship.planet === p && ship.state === 'landed' && (!this.framing || this.cameraUp)) {
      nearShip = ship.near(this.surf.pos, 5);
      if (nearShip && i.hit('use')) { this.cameraUp = this.framing = false; this.enterShip(); return; }
    }
    this.ui.prompt(this.framing ? null : pal ? `${KB('use')} Pet the ${safeName(pal.name)}` : nearShip ? `${KB('use')} Board ship` : null);

    // camera: first person while framing a photo (or in first-person view), otherwise behind the explorer
    const eye = new THREE.Vector3();
    const q = new THREE.Quaternion();
    this.surf.eye(eye, q);
    let showBody = false;
    if (this.thirdPerson && !this.framing) {
      if (i.wheel) this.tpDist = clamp(this.tpDist * Math.pow(1.15, i.wheel), 2, 10);
      const up = this.surf.pos.clone().normalize();
      const pivot = this.surf.pos.clone().addScaledVector(up, this.surf.eyeH + 0.3);
      const back = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const D = this.tpDist;
      // the camera arm: pivot → behind, bent upwards by `lift` at the far end
      const arm = (t: number, lift: number) => _v2.copy(pivot).addScaledVector(back, t).addScaledVector(up, (lift * t) / D);
      const clearance = (pt: THREE.Vector3) => { const r = pt.length(); return r - p.groundRadius(pt.divideScalar(r)); };
      // a hill behind you: swing the camera up over it…
      let lift = 0;
      for (let k = 2; k <= 8; k++) {
        const need = 0.4 - clearance(arm((D * k) / 8, 0));
        if (need > 0) lift = Math.max(lift, (need * 8) / k);
      }
      lift = Math.min(lift, D * 0.9);
      // …and only pull in if that still isn't enough
      let d = D;
      for (let k = 1; k < 8; k++) {
        const t = (D * k) / 8;
        if (clearance(arm(t, lift)) < 0.3) { d = Math.max(0.5, t - D / 8); break; }
      }
      this.easeCamDist(d, dt);
      this.camLift += (lift - this.camLift) * damp(lift > this.camLift ? 12 : 3, dt);
      eye.copy(arm(this.camDist, this.camLift));
      const r = eye.length();
      const g = p.groundRadius(_v2.copy(eye).divideScalar(r)) + 0.35;
      if (r < g) eye.multiplyScalar(g / r);
      _m.lookAt(eye, pivot, up);
      q.setFromRotationMatrix(_m);
      showBody = this.camDist > 0.9;
    }
    this.showPlayer(showBody ? 'onfoot' : null, dt);
    this.camera.position.copy(p.group.localToWorld(eye));
    this.camera.quaternion.copy(p.group.quaternion).multiply(q);
    this.setFov(this.framing ? 60 / this.zoom : this.thirdPerson ? 70 : 75, dt);
    this.camera.updateMatrixWorld();
    document.getElementById('speedlines')!.style.opacity = '0';
  }

  // ================================================================ camera (on foot, or aboard through the windows)
  /** Hold right-click to raise the camera, or tap the camera key to raise and lower it: zoom, UV filter and the shutter. */
  private updateFraming(dt: number) {
    const i = this.input;
    const wasFraming = this.framing;
    if (i.uiOpen) this.cameraUp = false;
    else if (i.hit('camera')) this.cameraUp = !this.cameraUp;
    this.framing = (i.rmb || this.cameraUp) && !i.uiOpen;
    if (this.framing && !wasFraming) { this.zoom = 1; this.lastEval = null; this.evalTimer = 0; audio.blip(); }
    if (this.framing) {
      const maxZoom = this.progress.has('zoomLens') ? 6 : 2;
      if (i.wheel) this.zoom = clamp(this.zoom * Math.pow(1.15, -i.wheel), 1, maxZoom);
      const zooming = i.axis('zoomOut', 'zoomIn');
      if (zooming) this.zoom = clamp(this.zoom * Math.exp(zooming * 1.2 * dt), 1, maxZoom);
      if (i.hit('uv')) {
        if (this.progress.has('uvFilter')) { this.uvFilter = !this.uvFilter; audio.blip(true); }
        else { audio.error(); this.ui.toast('You need a UV Filter (station shop)'); }
      }
      if (i.lmbPressed || i.hit('snap')) this.snap();
    } else if (i.lmbPressed && this.mode === 'onfoot') {
      this.ui.toast(`Hold ${K('Right-click')} or tap ${KB('camera')} to raise your camera`);
    }
  }

  private setFov(fov: number, dt: number) {
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov += (fov - this.camera.fov) * damp(14, dt); this.camera.updateProjectionMatrix(); }
  }

  /** The planet your photos are of: the one you're standing on, or (aboard) the one the ship is at. */
  private photoPlanet(): Planet | null {
    return this.mode === 'onfoot' ? this.surf.planet : this.ship.planet;
  }

  private shoot(): ShotEval {
    const p = this.photoPlanet();
    const scene = this.sceneryContext();
    const ev = evaluateShot(this.camera, p ? this.sys.contents[p.index].subjects : [], this.uvOn, this.progress, p, scene);
    return this.photoOfAPhoto(ev, scene) ?? ev;
  }

  /** You've pointed the camera at the photo on your cabin wall. And if that photo is itself a photo of the wall… */
  private photoOfAPhoto(ev: ShotEval, scene: SceneryContext): ShotEval | null {
    if (this.mode !== 'interior') return null;
    const camPos = this.camera.getWorldPosition(new THREE.Vector3());
    const at = this.interior.photoInView(this.camera, camPos);
    if (!at || (scene.sight && !scene.sight(at))) return null;
    const pr = this.progress;
    const hung = pr.wall.id ? this.library()[pr.wall.id] : null;
    const recursive = !!hung?.wallShot;
    const bonus = recursive && !pr.tips.has('recursion');
    return {
      ...ev, primary: null, scenery: [], quality: 0, stars: 0, extras: 0, isNew: false, subjects: [], outside: false,
      value: bonus ? 1111 : 1,
      tags: [recursive ? '🌀 Infinite recursion' : '🖼️ Photo of a photo'],
      title: recursive ? 'Photo of a photo of a photo??? Infinite recursion warning!' : 'Photo of a photo?',
      facts: bonus ? ['photoWall', 'recursion'] : ['photoWall'],
    };
  }

  /**
   * Score the shot: for the live viewfinder a dozen times a second and, when the shutter's been pressed, for the photo.
   * Runs at the very end of the update, so it sees exactly what's about to be drawn: the camera, the ship and the creatures
   * have all moved for this frame. That way the preview and the photo always agree with the picture, and with each other.
   */
  private evaluateFrame(dt: number) {
    if (this.shutter) {
      this.shutter = false;
      this.capturePending = this.lastEval = this.shoot();
      this.previewFills = this.evalFills(this.lastEval);
      return;
    }
    if (!this.framing) return;
    this.evalTimer -= dt;
    if (this.evalTimer <= 0) {
      this.evalTimer = 0.08;
      this.lastEval = this.shoot();
      this.previewFills = this.evalFills(this.lastEval);
    }
  }

  /** The record a shot would make as a photo (the picture and its id aside). */
  private photoOf(ev: ShotEval, id: number, thumb: string): Photo {
    const p = this.photoPlanet();
    const cam = this.camInfo(p);
    return {
      id,
      subjectId: ev.primary?.id ?? null,
      subjectName: ev.primary?.name ?? ev.title ?? ev.scenery[0]?.name ?? `${p!.name} scenery`,
      kind: ev.primary?.kind ?? 'none',
      planetName: p?.name ?? (this.ship.station ? 'Home Station' : 'Deep space'),
      stars: ev.stars,
      tags: ev.tags,
      value: ev.value,
      isNew: ev.isNew,
      thumb,
      extras: ev.extras,
      scenery: ev.scenery.map((h) => ({ id: h.id, name: h.name })),
      planet: p?.index,
      night: !!p && p.sunElevation(cam!.up) < -0.05,
      subjects: ev.subjects,
      facts: ev.facts,
    };
  }

  private evalFills(ev: ShotEval): boolean {
    const photo = this.photoOf(ev, this.progress.nextPhotoId, '');
    return this.progress.requests.some((r) => isActive(r) && !r.ready && fills(r, photo));
  }

  /** Third-person camera distance: snaps in when something is in the way, eases back out. */
  private easeCamDist(want: number, dt: number) {
    this.camDist = want < this.camDist ? want : this.camDist + (want - this.camDist) * damp(4, dt);
  }

  /** Put the explorer model in the right frame and animate it (`null` hides it: first person, framing, the pilot seat). */
  private showPlayer(where: 'interior' | 'onfoot' | null, dt: number) {
    const m = this.player;
    const parent = where === 'interior' ? this.interior.root : where === 'onfoot' ? this.surf.planet!.group : null;
    if (!parent) { m.root.visible = m.shadow.visible = false; return; }
    if (m.root.parent !== parent) parent.add(m.root, m.shadow);
    m.root.visible = m.shadow.visible = true;
    if (where === 'interior') {
      const w = this.inWalk;
      m.root.position.set(w.pos.x, 0, w.pos.z);
      m.root.rotation.set(0, w.bodyYaw, 0);
      m.shadow.position.set(w.pos.x, 0.05, w.pos.z);
      m.shadow.scale.setScalar(0.42);
      m.update(dt, { speed: w.speed, grounded: true, crouched: false, jetting: false, swimming: false });
    } else {
      const s = this.surf;
      const up = _v2.copy(s.pos).normalize();
      m.root.position.copy(s.pos);
      _m.lookAt(_v.set(0, 0, 0), s.body, up); // the model faces -Z, so this turns it to face `body`
      m.root.quaternion.setFromRotationMatrix(_m);
      const ground = s.planet!.groundRadius(up);
      const h = s.pos.length() - ground;
      m.shadow.position.copy(up).multiplyScalar(ground + 0.05);
      m.shadow.quaternion.setFromUnitVectors(UP, up);
      m.shadow.scale.setScalar(0.42 * clamp(1 - h / 10, 0.35, 1));
      m.shadow.visible = !s.swimming;
      m.update(dt, { speed: s.speed, grounded: s.grounded, crouched: s.crouched, jetting: s.jetting, swimming: s.swimming });
    }
  }

  /** The wild critter you'd pet with the use key: the nearest within reach, roughly ahead of you (UV ones only while the filter shows them). */
  private critterToPet(p: Planet): Creature | null {
    const me = this.surf.pos;
    const up = _v3.copy(me).normalize();
    let best: Creature | null = null, bestGap = Infinity;
    for (const c of this.sys.contents[p.index].creatures) {
      if (!c.pettable(this.uvOn)) continue;
      const at = c.rig.root.position;
      const gap = at.distanceTo(me) - c.radius;
      if (gap > 1.8 || gap >= bestGap) continue;
      const to = _v2.copy(at).sub(me).projectOnPlane(up);
      if (to.lengthSq() > 0.04 && to.normalize().dot(this.surf.heading) < 0.3) continue;
      best = c; bestGap = gap;
    }
    return best;
  }

  get uvOn() {
    return this.mode !== 'pilot' && this.framing && this.uvFilter;
  }

  private snap() {
    if (this.progress.roll.length >= this.progress.rollMax) {
      audio.error();
      this.ui.toast('📷 Camera roll full! Head home to sell your photos', false, 4000);
      return;
    }
    this.shutter = true; // taken at the end of this frame's update (see evaluateFrame)
    this.spineDone('frame');
  }

  /** Called right after render so the canvas still holds this frame. */
  private finishCapture() {
    const ev = this.capturePending!;
    this.capturePending = null;
    const thumb = captureCanvas(this.renderer.domElement, this.uvOn);
    const id = this.progress.nextPhotoId++;
    captureFull(this.renderer.domElement, this.uvOn).then((b) => b && putPhoto(id, b));
    audio.shutter();
    this.ui.flash();
    const photo = this.photoOf(ev, id, thumb);
    this.progress.roll.push(photo);
    this.onPhotoTaken(photo);
    setTimeout(() => {
      this.ui.polaroid(photo);
      const newOnes = [...(ev.primary && !this.progress.catalog[ev.primary.id] && ev.tags.includes('NEW!') ? [ev.primary.name] : []), ...ev.scenery.filter((h) => h.isNew).map((h) => h.name)];
      if (newOnes.length) { audio.discovery(); this.ui.toast(`✨ New discovery: <b>${newOnes.join(', ')}</b>!`, true); }
      else if (ev.primary) audio.coin();
    }, 250);
    const left = this.progress.rollMax - this.progress.roll.length;
    if (left === 3) setTimeout(() => this.ui.toast('📷 Only 3 shots left on your roll'), 1200);
    if (left === 0) setTimeout(() => this.ui.toast(`📷 Roll full! ${SELL_TIP.slice(3)}`, false, 5000), 1200);
  }

  private dropBait() {
    if (!this.progress.has('hydroKit') && this.progress.bait <= 0) { this.ui.toast('You have no bait. Grow Snack Berries with a Hydroponics Kit'); audio.error(); return; }
    if (this.progress.bait <= 0) { this.ui.toast('Out of Snack Berries! Harvest more in the galley 🌱'); audio.error(); return; }
    const p = this.surf.planet!;
    // dropped from hand height, so mid-jetpack it falls all the way down
    const at = this.surf.pos.clone().addScaledVector(this.surf.body, 2.5).normalize();
    this.sys.contents[p.index].dropBait(at, this.time, this.surf.pos.length() + 1 - p.groundRadius(at));
    this.progress.bait--;
    audio.pop();
    this.ui.toast('🍓 Bait dropped. Back away and wait quietly…');
  }

  // ================================================================ world / atmosphere
  private updateWorld(dt: number) {
    this.tuckUnderShip();
    // which planet are we "at"?
    const planet = this.mode === 'onfoot' ? this.surf.planet : this.ship.planet;
    if (planet !== this.currentPlanet) {
      for (const p of this.sys.planets) for (const m of p.fogMaterials) { const want = p === planet; if ((m as THREE.MeshToonMaterial).fog !== want) { (m as THREE.MeshToonMaterial).fog = want; m.needsUpdate = true; } }
      this.currentPlanet = planet;
      for (const c of this.sys.contents) if (c.planet !== planet) c.mist?.setActive(false);
      if (planet) {
        audio.setMood(planet.type.music.root, planet.type.music.scale);
        if (!this.visited.has(planet.index)) {
          this.visited.add(planet.index);
          const req = planet.type.requirement;
          const extra = req && !this.progress.has(req) ? ` · 🔒 needs ${itemById(req).name}` : '';
          this.ui.toast(`🪐 ${planet.name} — ${planet.type.label}${extra}`, true, 4000);
        }
      } else audio.setMood(57, [0, 2, 4, 7, 9]);
    }
    this.ship.model.hull.visible = this.mode !== 'interior';
    if (planet) {
      const content = this.sys.contents[planet.index];
      const camLocal = planet.group.worldToLocal(this.camera.position.clone());
      content.mist?.update(dt, this.time, camLocal, camLocal.length() - planet.R);
      content.focus.copy(this.mode === 'onfoot' ? this.surf.pos : this.ship.root.position);
      const playerHere = this.mode === 'onfoot' ? this.surf.pos : null;
      content.update(dt, {
        player: playerHere,
        playerSprinting: this.surf.sprinting,
        playerCrouched: this.surf.crouched,
        playerFlying: this.surf.jetting,
        uvOn: this.uvOn,
        baits: content.baits,
        time: this.time,
        framing: this.mode === 'onfoot' && this.framing,
        camDir: planet.group.worldToLocal(this.camera.getWorldDirection(new THREE.Vector3()).add(this.camera.position)).sub(camLocal).normalize(),
        whistleAt: this.whistleAt,
        sound: (kind, pitch, wp) => {
          const d = wp.distanceTo(this.camera.position);
          audio.creature(kind, pitch, 0.14 * clamp(1 - d / 70, 0, 1));
        },
      }, camLocal);
    }
    this.updateAtmosphere(dt);
    if (this.mode === 'interior' || this.ship.state === 'docked' || this.ship.state === 'landed') this.interior.update(this.time, this.ship.root.matrixWorld);
  }

  private updateAtmosphere(dt: number) {
    const cam = this.camera.position;
    let density = 0;
    let up = new THREE.Vector3(0, 1, 0);
    let planet: Planet | null = null;
    for (const p of this.sys.planets) {
      const d = cam.distanceTo(p.group.position);
      p.atmosphere.visible = d > p.R * 1.22 && !p.type.airless;
      if (d < p.R + SOI_ALT + 150) planet = p;
    }
    let night = 0;
    if (planet) {
      const rel = cam.clone().sub(planet.group.position);
      const alt = rel.length() - planet.R;
      density = 1 - smoothstep(planet.R * 0.05, planet.R * 0.9, alt);
      if (planet.type.airless) density *= 0.3; // (hardly any sky: the stars show through, even by day)
      up = rel.normalize();
      this.sys.sky.update(cam, up, density, planet.type.sky);
      const sunDir = cam.clone().negate().normalize();
      night = 1 - smoothstep(-0.2, 0.15, sunDir.dot(up));
      this.sys.sky.horizonColor(this.fogColor);
      const fog = this.scene.fog as THREE.Fog;
      fog.color.copy(this.fogColor);
      fog.far = THREE.MathUtils.lerp(60000, (2800 - 600 * night) / (planet.type.haze?.thickness ?? 1), density);
      fog.near = fog.far * 0.2;
      this.sys.ambient.intensity = (THREE.MathUtils.lerp(0.45, planet.type.nightAmbient + 0.15 * (1 - night), density * night) + density * 0.15) * STAR.ambient;
      this.sys.ambient.color.set(night > 0.5 ? '#9aa8ff' : '#e8e4ff');
    } else {
      this.sys.sky.update(cam, up, 0);
      const fog = this.scene.fog as THREE.Fog;
      fog.far = 1e9;
      fog.near = 1e8;
      this.sys.ambient.intensity = 0.45 * STAR.ambient;
      this.sys.ambient.color.set('#b8c4ff');
    }
    this.lantern.position.copy(cam);
    this.lantern.intensity += ((this.mode === 'onfoot' ? night * 3 : 0) - this.lantern.intensity) * Math.min(1, dt * 3);
    this.ui.show('uv-tint', this.uvOn);
  }

  private render() {
    const r = this.renderer;
    r.clear();
    r.render(this.scene, this.camera);
    if (this.started && this.mode === 'interior') {
      // the cabin always draws over the outside world: anything poking into the hull stays outside the walls
      r.clearDepth();
      r.render(this.interior.scene, this.camera);
    }
  }

  /** While the ship is landing or landed, plants and rocks under its hull are hidden, so no tree grows through the cabin. */
  private tuckUnderShip() {
    const ship = this.ship;
    const parked = ship.state === 'landing' || ship.state === 'landed' ? ship.planet : null;
    const dir = parked ? ship.root.position.clone().normalize() : null;
    const t = this.tuckedOn;
    // same planet and spot (the landing only moves the ship straight down): nothing to do
    if (t && parked === t.planet && dir!.angleTo(t.dir) * t.planet.R < 1) return;
    if (!t && !parked) return;
    if (t) this.sys.contents[t.planet.index].flora.tuckAway();
    this.tuckedOn = null;
    if (!parked || !dir) return;
    // the hull's footprint: a long ellipse plus the wings behind the middle, padded by each plant's size
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.root.quaternion).projectOnPlane(dir).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, dir);
    const centre = ship.root.position.clone();
    const rel = new THREE.Vector3();
    this.sys.contents[parked.index].flora.tuckAway((pos, scale) => {
      rel.copy(pos).sub(centre);
      const x = rel.dot(right), z = -rel.dot(fwd);
      const pad = 1 + scale * 1.5;
      return (x / (6 + pad)) ** 2 + (z / (15 + pad)) ** 2 < 1 || (Math.abs(x) < 11.6 + pad && Math.abs(z - 6) < 4 + pad);
    });
    this.tuckedOn = { planet: parked, dir };
  }

  // ================================================================ HUD
  private updateDetector() {
    const on = this.mode === 'onfoot' && this.progress.has('detector') && !this.framing;
    this.ui.show('detector', on);
    if (!on) return;
    const p = this.surf.planet!;
    const content = this.sys.contents[p.index];
    const pos = this.surf.pos;
    const up = pos.clone().normalize();
    const fwd = this.surf.heading;
    const right = new THREE.Vector3().crossVectors(fwd, up);
    const blips: Blip[] = [];
    const rel = new THREE.Vector3();
    const project = (local: THREE.Vector3, kind: Blip['kind']) => {
      rel.copy(local).sub(pos);
      const x = rel.dot(right), z = rel.dot(fwd);
      if (Detector.sees(x, z)) blips.push({ x, z, kind });
    };
    for (const c of content.creatures) {
      if (!c.active) continue;
      if (c.state === 'hidden') {
        if (c.species.special === 'bait') project(c.home.clone().multiplyScalar(p.R), 'burrow');
        continue;
      }
      const kind = c.species.special === 'uv' && !this.uvOn ? 'faint' : this.progress.known(c.species.id) ? 'known' : 'new';
      project(c.rig.root.position, kind);
    }
    for (const f of content.rare) if (f.active) project(f.root.position, this.progress.known(f.id) ? 'flora' : 'new');
    this.detector.draw(blips, this.hudDt);
  }

  private updateHud() {
    this.updateDetector();
    const ui = this.ui;
    const pr = this.progress;
    ui.stats(pr.credits, pr.roll.length, pr.rollMax, pr.bait, pr.has('hydroKit') || pr.bait > 0);
    const ship = this.ship;
    const pl = this.mode === 'onfoot' ? this.surf.planet : ship.planet;
    if (pl) {
      const local = this.mode === 'onfoot' ? this.surf.pos.clone().normalize() : ship.root.position.clone().normalize();
      const el = pl.sunElevation(local);
      // the twilight before sunrise is pre-dawn; after sunset, dusk (the planet spins about its local Y)
      const rising = pl.sunElevation(local.clone().applyAxisAngle(UP, pl.spinRate * 5)) > el;
      const tod = el > 0.25 ? '☀️ Day' : el > 0 ? '🌅 Golden hour' : el > -0.25 ? (rising ? '🌄 Pre-dawn' : '🌆 Dusk') : '🌙 Night';
      ui.location(pl.name, `${pl.type.label} · ${tod}`);
    } else if (ship.station) ui.location('Home Station', ship.state === 'docked' ? 'Docked' : 'Nearby');
    else ui.location('Deep space', ship.autopilot ? `En route to ${ship.autopilot.name}` : 'Between worlds');

    ui.show('crosshair', this.mode !== 'pilot' && !this.framing && !this.thirdPerson);
    ui.show('pilot-info', this.mode === 'pilot');
    ui.show('viewfinder', this.framing);
    ui.show('fuel', this.mode === 'onfoot' && this.surf.fuel < this.surf.fuelMax - 0.01);
    if (this.mode === 'onfoot') document.getElementById('fuel-bar')!.style.width = `${(this.surf.fuel / this.surf.fuelMax) * 100}%`;

    if (this.mode === 'pilot') {
      ui.text('speed', String(Math.round(ship.speed)));
      const alt = ship.altitude();
      ui.show('alt-row', isFinite(alt));
      if (isFinite(alt)) ui.text('alt', String(Math.max(0, Math.round(alt))));
      const hdg = ship.planet && ship.state === 'flying' ? this.compassHeading() : null;
      ui.show('hdg-row', !!hdg);
      if (hdg) ui.text('hdg', hdg);
      ui.show('ap-row', !!ship.autopilot);
      if (ship.autopilot) ui.text('ap-target', ship.autopilot.name);
      let prompt: string | null = null;
      if (ship.state === 'docked') prompt = `${KB('land')} Station services · ${KB('up')} Undock${this.progress.has('warpCharge') ? ` · ${KB('map')} Warp (via Star Chart)` : ''} · ${KB('use')} Get up`;
      else if (ship.state === 'landed') prompt = `${KB('exit')} Step outside · ${KB('up')} Take off · ${KB('use')} Get up`;
      else if (ship.canDock()) prompt = `${KB('land')} Dock`;
      else if (ship.canLand()) prompt = `${KB('land')} Land`;
      else if (ship.state === 'flying' && ship.planet && ship.altitude() < 200) prompt = 'Slow down near the ground to land';
      ui.prompt(prompt);
      // while the autopilot flies, the "get up" hint pulses so people notice they can wander about
      const getUp = ship.autopilot ? `<span class="pulse-hint">${KB('use')} get up</span>` : `${KB('use')} get up`;
      ui.hint(`${ship.autopilot ? `${K('Mouse')} look around · ` : ''}${KB('map')} star chart · ${KB('target')} target · ${KB('autopilot')} autopilot · ${KB('boost')} boost · ${getUp}`);
    } else if (this.framing) {
      if (this.mode === 'interior') ui.prompt(null);
      ui.hint(`${K('Left-click')}/${KB('snap')} snap · ${K('Wheel')}/${KB('zoomIn')}/${KB('zoomOut')} zoom${this.progress.has('uvFilter') ? ` · ${KB('uv')} UV` : ''}${this.cameraUp ? ` · ${KB('camera')} lower camera` : ''}`);
    } else if (this.mode === 'interior') {
      ui.prompt(this.focused ? this.focused.label() : null);
      ui.hint(`${K(controls.moveLabel())} walk · ${KB('use')} interact · ${K('RMB')}/${KB('camera')} camera · ${KB('map')} star chart · ${KB('roll')} photos · ${KB('view')} view`);
    } else {
      ui.hint(`${K('RMB')}/${KB('camera')} camera · ${KB('up')} jump/jetpack · ${KB('down')} crouch${pr.bait ? ` · ${KB('bait')} bait` : ''}${pr.has('recall') ? ` · ${KB('autopilot')} recall` : ''}${pr.has('whistle') ? ` · ${KB('whistle')} whistle` : ''} · ${KB('roll')} photos · ${KB('view')} view`);
    }

    // viewfinder readout
    if (this.framing) {
      const ev = this.lastEval;
      const known = ev?.primary && this.progress.known(ev.primary.id);
      // a subject or your pet gets stars and tags; otherwise the view's name (sights in the sky, the cabin, a starscape)
      const rated = !!ev && ev.stars > 0;
      const status = !ev || rated ? '' : ev.isNew ? 'NEW!  ' : ev.tags.includes('Duplicate') ? 'Duplicate  ' : '';
      ui.text('vf-name', ev?.primary ? (known ? ev.primary.name : '???') : ev ? [ev.title, ...ev.scenery.map((h) => h.label)].filter(Boolean).join(' · ') : '');
      ui.text('vf-stars', rated ? '★'.repeat(ev!.stars) + '☆'.repeat(3 - ev!.stars) : '');
      // (a value only once something's actually framed: a subject, a sight, a pet. Not for an empty landscape or the cabin)
      const target = !!ev && (rated || ev.scenery.length > 0 || ev.facts.includes('photoWall'));
      ui.text('vf-tags', target ? `${this.previewFills ? '📋 Fills a request!  ' : ''}${rated ? ev!.tags.join(' · ') + '  ' : status}≈ ✦${ev!.value}` : this.previewFills ? '📋 Fills a request!' : '');
      ui.text('vf-zoom', `${this.zoom.toFixed(1)}×`);
      ui.text('vf-filter', this.uvFilter && this.progress.has('uvFilter') ? '🟣 UV' : '');
      ui.text('vf-film', `📷 ${pr.rollMax - pr.roll.length} left`);
    }

    // markers
    const target = this.mode === 'pilot' ? ship.autopilot ?? this.targetLock : null;
    if (target) {
      const s = this.project(target.group.position);
      const d = this.camera.position.distanceTo(target.group.position);
      ui.marker('target-marker', s.x, s.y, `${target.name} · ${(d / 1000).toFixed(1)} km`);
    } else ui.marker('target-marker', null, 0, '');
    if (this.mode === 'onfoot' && ship.planet === this.surf.planet) {
      const wp = ship.worldPos();
      const d = wp.distanceTo(this.camera.position);
      if (d > 25) { const s = this.project(wp); ui.marker('ship-marker', s.x, s.y, `${Math.round(d)} m`); }
      else ui.marker('ship-marker', null, 0, '');
    } else ui.marker('ship-marker', null, 0, '');
    // announced events on this planet get a marker (surprise ones don't)
    const here = this.mode === 'onfoot' ? this.surf.planet : this.mode === 'pilot' ? ship.planet : null;
    // reported events here, or (flying) one out in space
    const ev = this.events.active.find((e) => e.announced && (e.info.scope === 'space'
      ? this.mode === 'pilot' && e.info.where !== 'far'
      : e.planet === here && e.onShow && (e.dir || e.kind === 'skyWhale')));
    if (ev) {
      const wp = ev.focusWorld(new THREE.Vector3());
      const d = wp.distanceTo(this.camera.position);
      // out in space there's no need for it once you're close: it would only sit on top of the view
      if (ev.info.scope === 'space' && d <= 1000) ui.marker('event-marker', null, 0, '');
      else {
        const s = this.project(wp);
        (document.querySelector('#event-marker .ev-ico') as HTMLElement).textContent = ev.info.icon;
        ui.marker('event-marker', s.x, s.y, `${ev.info.name} · ${d > 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m'}`);
      }
    } else ui.marker('event-marker', null, 0, '');

    if (!this.input.locked && !this.ui.panelOpen) ui.prompt('🖱️ Click to continue');

    // tutorial nudges
    if (!pr.tutorialDone && this.tutorial === 2 && this.mode === 'pilot' && ship.planet && ship.state === 'flying' && !ship.autopilot) {
      this.tutorial = 3;
      this.spine('land', `Fly down close to the surface, slow down and press ${KB('land')} to land`);
    }
  }

  /** Which way the ship points over the planet: one of 8 compass directions (the planet's spin axis is north). */
  private compassHeading(): string | null {
    const ship = this.ship;
    const up = ship.root.position.clone().normalize();
    if (Math.abs(up.y) > 0.995) return up.y > 0 ? 'North Pole' : 'South Pole';
    const north = new THREE.Vector3(0, 1, 0).projectOnPlane(up).normalize();
    const east = north.clone().cross(up);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.root.quaternion).projectOnPlane(up);
    if (fwd.lengthSq() < 1e-6) return null;
    const deg = (THREE.MathUtils.radToDeg(Math.atan2(fwd.dot(east), fwd.dot(north))) + 360) % 360;
    return ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'][Math.round(deg / 45) % 8];
  }

  /** Screen position of a world point, clamped to the screen edge when off-screen/behind. */
  private project(wp: THREE.Vector3): { x: number; y: number } {
    const v = wp.clone().project(this.camera);
    const behind = v.z > 1;
    let x = v.x, y = v.y;
    if (behind) { x = -x; y = -y; }
    if (behind || Math.abs(x) > 0.95 || Math.abs(y) > 0.9) {
      const m = Math.max(Math.abs(x) / 0.95, Math.abs(y) / 0.9);
      x /= m; y /= m;
    }
    return { x: (x * 0.5 + 0.5) * innerWidth, y: (-y * 0.5 + 0.5) * innerHeight };
  }

  // ================================================================ panels & economy
  private panelOpened() {
    this.input.uiOpen = true;
    this.input.unlock();
    this.ui.onPanelClose = () => {
      this.input.uiOpen = false;
      if (this.started && !this.switchingToPause) this.lock();
    };
  }

  /** The pause menu, from play or straight from another window (without capturing the mouse in between). */
  pauseFromAnywhere() {
    if (this.ui.panelOpen === 'pause') return;
    if (this.ui.panelOpen) {
      this.switchingToPause = true;
      this.ui.closePanel();
      this.switchingToPause = false;
    }
    this.openPause();
  }

  /** Wire up the "?" and ☰ buttons in the menu header, and the ☰ Menu button shown while the mouse is free. */
  private initHelpButton() {
    document.getElementById('panel-help')!.onclick = () => this.showBriefing();
    document.getElementById('panel-menu')!.onclick = () => this.pauseFromAnywhere();
    document.getElementById('pause-btn')!.onclick = () => this.pauseFromAnywhere();
  }

  /** Pause menu: system things only (the catalog lives at the science station and the Home Station). */
  openPause() {
    this.paused = true;
    this.ui.openPanel('pause', 'Paused', [{ id: 'pause', label: 'Menu' }, { id: 'help', label: 'Controls' }], 'pause', (t, b) => {
      if (t === 'pause') pauseTab(this, b);
      else helpTab(b);
    });
    this.panelOpened();
    const prev = this.ui.onPanelClose;
    this.ui.onPanelClose = () => { this.paused = false; prev?.(); };
  }

  /** Quick look at the camera roll, anywhere (a hotkey): photos with their tags and value. */
  openRoll() {
    this.ui.openPanel('roll', 'Camera Roll', [{ id: 'roll', label: `📷 ${this.progress.roll.length}/${this.progress.rollMax}` }], 'roll', (_t, b) => rollTab(this, b, false));
    this.panelOpened();
  }

    openMap(canEngage: boolean) {
    this.mapCanEngage = canEngage;
    this.ui.openPanel('map', 'Star Chart', [{ id: 'map', label: 'System' }], 'map', (_t, b) => mapTab(this, b));
    this.panelOpened();
  }

  /** The catalog section for the planet you're on (or flying at), if any. */
  catalogHere(): string | null {
    const p = this.mode === 'onfoot' ? this.surf.planet : this.ship.planet;
    return p ? `planet-${p.index}` : this.ship.state === 'docked' ? null : 'space';
  }

  openScience(tab = 'catalog') {
    this.catalogPage = this.catalogHere();
    this.ui.openPanel('science', 'Science Station', [{ id: 'roll', label: 'Camera Roll' }, { id: 'catalog', label: 'Catalog' }, { id: 'requests', label: '📋 Requests' }], tab, (t, b) => {
      if (t === 'roll') rollTab(this, b, false);
      else if (t === 'requests') requestsTab(this, b, false);
      else {
        this.spineDone('catalog');
        catalogTab(this, b);
      }
    });
    this.panelOpened();
  }

  openStation() {
    this.catalogPage = this.catalogHere();
    const hasPhotos = this.progress.roll.length > 0;
    this.ui.openPanel('station', 'Home Station', [{ id: 'sell', label: '📷 Sell Photos' }, { id: 'requests', label: '📋 Requests' }, { id: 'shop', label: '🛍️ Shop' }, { id: 'catalog', label: '📖 Catalog' }], hasPhotos ? 'sell' : 'requests', (t, b) => {
      if (t === 'sell') rollTab(this, b, true);
      else if (t === 'requests') requestsTab(this, b, true);
      else if (t === 'shop') shopTab(this, b);
      else catalogTab(this, b);
    });
    this.panelOpened();
    const closed = this.ui.onPanelClose;
    this.ui.onPanelClose = () => { closed?.(); this.catalogNudge(); };
  }

  sellAll() {
    const pr = this.progress;
    const sections = catalogSections(this.sys);
    const complete = (s: CatalogSection) => s.entries.every((e) => pr.catalog[e.id]);
    const doneBefore = new Set(sections.filter(complete).map((s) => s.key));
    let total = 0;
    let discoveries = 0;
    const now = Date.now();
    const kept = new Set(Object.values(pr.catalog).map((c) => c.photoId));
    const listed = new Set(sections.flatMap((s) => s.entries.map((e) => e.id)));
    for (const p of pr.roll) {
      total += p.value;
      // photos of your photo wall aren't discoveries, but they can go on the wall
      if (p.facts?.includes('photoWall')) {
        pr.catalog[`W-${p.id}`] = { name: p.subjectName, stars: 0, thumb: p.thumb, planetName: p.planetName, at: now, photoId: p.id, wallShot: true };
        kept.add(p.id);
      }
      if (p.subjectId) {
        const cur = pr.catalog[p.subjectId];
        if (!cur) discoveries++;
        if (!cur || p.stars >= cur.stars) {
          pr.catalog[p.subjectId] = { name: p.subjectName, stars: p.stars, thumb: p.thumb, planetName: p.planetName, at: now, photoId: p.id };
          kept.add(p.id);
        }
      }
      for (const sc of p.scenery ?? []) {
        // (a sunset on a world where that isn't a catalog view is only of interest to requests)
        if (!pr.catalog[sc.id] && (listed.has(sc.id) || isSighting(sc.id))) { discoveries++; pr.catalog[sc.id] = { name: sc.name, stars: 0, thumb: p.thumb, planetName: p.planetName, at: now, photoId: p.id }; kept.add(p.id); }
      }
    }
    // full-size copies are only kept for photos the catalog still uses
    deletePhotos(pr.roll.map((p) => p.id).filter((id) => !kept.has(id)));
    // finishing a section of the catalog (or the whole thing) earns a bonus
    const newlyDone = sections.filter((s) => !doneBefore.has(s.key) && complete(s));
    const allDone = newlyDone.length > 0 && sections.every(complete);
    const bonus = newlyDone.reduce((b, s) => b + sectionReward(s), 0) + (allDone ? Math.round(FULL_CATALOG_REWARD * BALANCE.catalogReward) : 0);
    // finishing the system: a trophy, a charge for the warp drive (if it isn't charged already), and after three, the end of the expedition
    let freeCharge = false;
    let finale = false;
    if (sections.every(complete) && this.awardTrophy()) {
      if (!pr.has('warpCharge')) { pr.owned.add('warpCharge'); pr.freeCharges++; freeCharge = true; }
      finale = pr.trophies.length >= EXPEDITION_SYSTEMS && !pr.tips.has('finale');
      if (finale) pr.tips.add('finale');
    }
    // requests filled by any photo in the roll pay out
    const done = pr.requests.filter((r) => pr.roll.some((p) => fills(r, p)));
    const paid = done.reduce((a, r) => a + r.reward, 0);
    pr.requests = pr.requests.filter((r) => !done.includes(r));
    retireRequests(pr, done);
    refillRequests(this.sys, pr);
    this.renderPins();
    pr.credits += total + bonus + paid;
    pr.totalEarned += total + bonus + paid;
    pr.roll = [];
    if (!pr.tutorialDone) {
      pr.tutorialDone = true;
      pr.tips.add('catalog-due');
      setTimeout(() => this.ui.toast('Check out the 🛍️ Shop for new gear — new tools open up new worlds and creatures!', false, 6000), 1500);
    }
    pr.save();
    this.refreshPhotoWall();
    audio.chime(5);
    this.ui.toast(`Sold for ✦ ${total}!${discoveries ? ` ${discoveries} new catalog entr${discoveries > 1 ? 'ies' : 'y'} 📖` : ''}`, true);
    if (done.length) setTimeout(() => { audio.coin(); this.ui.toast(`📋 ${done.length} request${done.length > 1 ? 's' : ''} delivered: +✦ ${paid}!`, true, 4500); }, 900);
    if (newlyDone.length) setTimeout(() => this.celebrate(newlyDone, allDone, bonus, freeCharge, finale), 600);
  }

  private celebrate(done: CatalogSection[], all: boolean, bonus: number, freeCharge = false, finale = false) {
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const names = done.map((s) => `<b>${esc(s.title)}</b>`);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    const blurb = (s: CatalogSection) => (s.planet ? 'Every creature, plant, landmark and view' : s.key === 'space' ? 'Every world, moon and wonder, seen from space' : 'Every planet in the sky, and a portrait of your trusty ship');
    const kinds = new Set(done.map(blurb));
    const what = kinds.size === 1 ? `${[...kinds][0]}, all in your album.` : 'Every last discovery, all in your album.';
    const html = all
      ? `<div class="trophy">🌟</div><h2>Master Explorer!</h2><p>You completed ${list}, and with it the <b>entire catalog</b> of this solar system!</p><p>Nothing here has escaped your lens. Incredible work.</p><p>🏆 A tiny hologram of this system now glows in the trophy cabinet, at the head of your bed.</p><p>🌌 ${freeCharge ? "And the station's <b>warp drive</b> is charged, on the house!" : "Your station's <b>warp drive</b> is charged."} When you're ready, warp to a new star system to continue the Expedition.</p><div class="reward">+ ✦ ${bonus.toLocaleString()}</div>`
      : `<div class="trophy">🏆</div><h2>Catalog complete!</h2><p>You completed ${list}!</p><p>${what}</p><div class="reward">+ ✦ ${bonus.toLocaleString()}</div>`;
    audio.fanfare();
    this.ui.dialog(html, all ? 'Hooray! 🎉' : 'Yay!', all ? () => (finale ? this.showFinale() : this.warpHint()) : undefined);
  }

  /** What to do with a charged warp drive. */
  private warpHint() {
    setTimeout(() => this.ui.toast("The station's warp drive is charged. Jump whenever you're ready, from the star chart in your cockpit, while docked.", false, 7000), 600);
  }

  /** Three systems: the end of the expedition (though you can keep going), and one last postcard. */
  private showFinale() {
    const html = `<div class="trophy">🌠</div><h2>The End of the Expedition...</h2>
      <p>Three star systems, every one of them cataloged from end to end. You've truly become a <b>Legendary Explorer</b>.</p>
      <p>You can keep playing as long as you like: there are always more systems out there to warp to, and more critters waiting to meet you.</p>
      <p>Thank you, truly, for playing ${safeName(CONFIG.gameName)}. I deeply appreciate it. If you've enjoyed it, please share it with your friends! 💖</p>
      <div class="pc-btns"><button id="finale-card" class="btn teal">💌 Make a final postcard</button></div>`;
    audio.fanfare();
    this.ui.dialog(html, 'Keep exploring 🚀', () => this.warpHint(), { cls: 'finale' });
    document.getElementById('finale-card')!.onclick = () => void this.makeFinalePostcard();
  }

  /** The last postcard: your ship, with a ringed garden world behind it. */
  async makeFinalePostcard() {
    this.ui.toast('💌 Developing your postcard…');
    const { renderFinale } = await import('./ui/finale');
    const img = await renderFinale();
    const canvas = await renderPostcard(img, {
      name: 'Legendary Explorer', stars: 3, planet: 'the Expedition', planetColor: '#7fd47a',
      kind: 'Three star systems explored, and every last critter, plant and wonder photographed. What a journey!',
    });
    await this.showPostcard(canvas, `${fileTag}-legendary-explorer`, 'Greetings from the Expedition!', () => this.warpHint());
  }

  buy(id: ItemId) {
    const it = itemById(id);
    const price = costOf(it, this.progress.chargesBought);
    if (this.progress.credits < price || this.progress.has(id)) return;
    this.progress.credits -= price;
    if (it.berries) {
      // a consumable: berries go straight in the pantry, and you can buy as many packs as you like
      this.progress.bait += it.berries;
      this.progress.save();
      audio.coin();
      this.ui.toast(`🍓 +${it.berries} Snack Berries (you have ${this.progress.bait})`);
      return;
    }
    this.progress.owned.add(id);
    if (id === 'warpCharge') this.progress.chargesBought++;
    // (a few berries to rebuild your first pet with)
    if (id === 'reconstructor') this.progress.bait += 4;
    this.applyGear();
    this.progress.save();
    audio.coin();
    this.ui.toast(`${it.icon} ${it.name} acquired!`, true);
    if (id === 'warpCharge') this.warpHint();
    if (id === 'reconstructor') setTimeout(() => this.ui.toast(`🍓 +4 Snack Berries, to rebuild your first pet with (you have ${this.progress.bait})`), 1500);
  }

  private applyGear() {
    this.interior.setGear(this.progress.owned);
    this.interior.setLocker(this.progress.owned, this.progress.suit);
    this.interior.setLights(this.progress.lightsOn);
    this.interior.setHydro(this.progress.has('hydroKit'), this.progress.hydro);
    this.ship.engineLevel = this.progress.has('engine3') ? 2 : this.progress.has('engine2') ? 1 : 0;
    this.player.setSuit(this.progress.suit);
  }

  private sceneryContext(): SceneryContext {
    const p = this.photoPlanet();
    const ship = this.ship;
    const aboard = this.mode === 'interior';
    const camPos = this.camera.position;
    ship.root.updateWorldMatrix(true, false);
    let sight: SceneryContext['sight'];
    const pets: NonNullable<SceneryContext['pets']> = [];
    if (aboard) {
      // aboard, the cabin frames the shot: only what shows through a window counts (and no portrait of the ship you're in)
      this.interior.follow(ship.root.matrixWorld);
      const rays = this.interior.viewRays();
      sight = (world) => {
        const d = _v4.copy(world).sub(camPos);
        const len = d.length();
        return rays(camPos, d.divideScalar(len), Math.min(len, 30)) === Infinity;
      };
      // pets count if nothing in the cabin hides most of them (only the ones anywhere near the frame need a proper look)
      for (const { pet } of this.pets) {
        if (!pet.solid) continue;
        _v3.copy(pet.pos).setY(0.4).applyMatrix4(this.interior.root.matrixWorld).project(this.camera);
        if (_v3.z > 1 || Math.abs(_v3.x) > 1.3 || Math.abs(_v3.y) > 1.3) continue;
        const ball = new THREE.Box3().setFromObject(pet.rig.root).getBoundingSphere(new THREE.Sphere());
        const d = ball.center.clone().sub(camPos);
        const len = d.length();
        if (ball.radius > 0.01 && len < 16 && rays(camPos, d.divideScalar(len), Math.max(0, len - ball.radius * 0.5)) === Infinity) {
          pets.push({ name: pet.name, c: ball.center, r: ball.radius });
        }
      }
    }
    const landedHere = !aboard && !!p && ship.planet === p && ship.state === 'landed';
    const shipWorld = landedHere ? ship.root.localToWorld(new THREE.Vector3(0, 1.2, 0)) : null;
    const blockers = landedHere ? [-8, 0, 8].map((z) => ({ c: ship.root.localToWorld(new THREE.Vector3(0, 1.2, z)), r: z ? 5 : 6 })) : [];
    const info = this.camInfo(p);
    // rare events check their own key points against the ground, the ship and the windows
    const clear = (w: THREE.Vector3) => (p ? clearLine(p, camPos, w, { blockers, sight }) : !sight || sight(w));
    const cam = info && p ? { ...info, clear } : null;
    // space events: from anywhere, as long as no planet (or the sun) is in the way
    const spaceCam: CamInfo = { world: camPos.clone(), local: null, up: new THREE.Vector3(0, 1, 0), night: false, clearSpace: (w) => clear(w) && !bodyBlocks(this.sys.planets, camPos, w) };
    // planet events: from that planet, or from anywhere else they're in view (another world, or out in space)
    const camAt = (q: Planet): CamInfo => (q === p && cam ? { ...cam, here: true } : { ...this.camInfo(q)!, clear: (w) => clear(w) && !bodyBlocks(this.sys.planets, camPos, w, q) });
    const seen = [...this.events.seen(this.camera, camAt), ...this.events.seenSpace(this.camera, spaceCam)];
    const events = seen.map((e) => ({ id: e.id, name: e.info.name, label: `${e.info.icon} ${e.info.name}`, base: e.info.base }));
    const station = { c: this.sys.station.group.position, r: 170 };
    return { planets: this.sys.planets, shipWorld, blockers, events, sight, pets, station, wasOutside: !!this.lastEval?.outside };
  }

  /** Dev helper: every tool, plenty of credits and berries (console: game.debugGiveAll(), or F9 in dev builds). */
  debugGiveAll() {
    for (const it of ITEMS) if (!it.berries) this.progress.owned.add(it.id);
    this.progress.credits += 5000;
    this.progress.bait += 20;
    this.applyGear();
    this.progress.save();
    this.ui.toast('🧰 Debug: all tools unlocked, +5000 credits, +20 berries', true);
  }

  /** Dev helper: start a rare event here, announced, near you if you're on foot (console: game.debugEvent('fireflies')). */
  debugEvent(kind: EventKind) {
    if (EVENTS[kind].scope === 'space') {
      // just ahead of the ship
      const at = this.ship.worldPos().add(new THREE.Vector3(0, 0, -1500).applyQuaternion(this.ship.worldQuat()));
      const near = this.sys.planets.reduce((a, b) => (a.group.position.distanceTo(at) < b.group.position.distanceTo(at) ? a : b));
      return this.events.start(kind, near, this.time, true, EVENTS[kind].where ? undefined : at);
    }
    const p = this.mode === 'onfoot' ? this.surf.planet : this.ship.planet ?? this.sys.home;
    return this.events.start(kind, p!, this.time, true, this.mode === 'onfoot' ? this.surf.pos.clone().normalize() : undefined);
  }

  /** Dev helper: drop the ship onto a sunny, grassy spot on planet `idx` (console: game.debugLand(2)). */
  debugLand(idx: number, night = false) {
    const p = this.sys.planets[idx];
    const s = this.ship;
    s.autopilot = null;
    s.state = 'flying';
    s.setFrame(p, this.time);
    const d = new THREE.Vector3();
    for (let i = 0; i < 2000; i++) {
      d.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const h = p.heightAt(d);
      const el = p.sunElevation(d);
      if (p.biomeAt(d.x, d.y, d.z, h) === 'low' && (night ? el < -0.4 : el > 0.4)) break;
    }
    s.root.position.copy(d).multiplyScalar(p.groundRadius(d) + 20);
    _m.lookAt(new THREE.Vector3(), new THREE.Vector3(0, 1, 0).cross(d).normalize(), d);
    s.root.quaternion.setFromRotationMatrix(_m);
    s.vel.set(0, 0, 0);
    s.land();
    this.mode = 'pilot';
  }

  // ---------------------------------------------------------------- rare events & requests

  /** Where the camera is relative to the planet we're at (for events), or null in deep space. */
  private camInfo(planet: Planet | null): CamInfo | null {
    if (!planet) return null;
    const local = planet.group.worldToLocal(this.camera.position.clone());
    const up = local.clone().normalize();
    return { world: this.camera.position.clone(), local, up, night: planet.sunElevation(up) < -0.1 };
  }

  private updateEvents(dt: number) {
    const planet = this.mode === 'onfoot' ? this.surf.planet : this.ship.planet;
    const cam = this.camInfo(planet);
    // aboard and out between the worlds, things sometimes drift across your path
    const ship = this.ship;
    const travelling = this.mode !== 'onfoot' && !ship.planet && !ship.station && (ship.state === 'flying' || !!ship.autopilot);
    let travel: { pos: THREE.Vector3; dir: THREE.Vector3; speed: number } | null = null;
    if (travelling) {
      const pos = ship.worldPos();
      const vel = ship.vel.clone().applyQuaternion(ship.worldQuat().multiply(ship.root.quaternion.clone().invert()));
      const speed = vel.length();
      const dir = vel.lengthSq() > 400 ? vel.normalize() : new THREE.Vector3(0, 0, -1).applyQuaternion(ship.worldQuat());
      travel = { pos, dir, speed };
    }
    this.events.update(dt, this.time, planet && cam ? { planet, cam, playerDir: this.mode === 'onfoot' ? this.surf.pos.clone().normalize() : null } : null, this.camera.position, travel);
  }

  private onEventStart(e: RareEvent) {
    // surprises (on planets and out in space) are there for you to spot, or not
    if (!e.announced) return;
    const space = e.info.scope === 'space';
    audio.blip(true);
    const where = !space ? `on ${e.planet.name}` : e.info.where === 'sun' ? `near ${STAR.word}` : e.info.where === 'far' ? 'in a faraway star system: look for it from space' : `in space near ${e.planet.name}`;
    this.ui.toast(`📡 Reports of ${articleFor(e.info)}${e.info.icon} <b>${e.info.name}</b> ${where}! (star chart)`, false, 6000);
    const req = eventRequest(e, this.progress);
    // (you may still be holding the shot for the same event last time, waiting to sell it)
    if (!this.progress.requests.some((r) => r.text === req.text)) this.progress.requests.push(req);
  }

  private onEventEnd(e: RareEvent) {
    // if you were watching the clock on this one (it's pinned), say it's over
    for (const r of this.progress.requests) {
      if (r.eventUid !== e.uid || r.ready || !this.progress.pins.includes(`R-${r.id}`)) continue;
      audio.error();
      this.ui.toast(`⏰ Out of time: ${(r.what ?? r.text).replace(/<[^>]+>/g, '')}`, false, 6000);
    }
    this.progress.requests = this.progress.requests.filter((r) => r.eventUid !== e.uid || r.ready);
    this.renderPins();
  }

  /** Turn a photo into a shareable postcard: preview, then download, copy or share. */
  async makePostcard(id: string, photo?: PostcardPhoto) {
    const p = photo ?? this.progress.catalog[id];
    if (!p) return;
    const blob = p.photoId !== undefined ? await getPhoto(p.photoId) : null;
    const img: CanvasImageSource & { width: number; height: number } = blob
      ? await createImageBitmap(blob)
      : await new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.src = p.thumb; });
    const planet = this.sys.planets.find((x) => x.name === p.planetName);
    const notes = fieldNotes(this.sys, id, this.progress, true);
    const canvas = await renderPostcard(img, {
      name: p.name, stars: p.stars, planet: p.planetName,
      planetColor: planet ? planet.type.mapColor ?? planet.type.colors.low : '#9fd4ff',
      kind: notes ? notes.lead.replace(/<[^>]+>/g, '') : '',
    });
    await this.showPostcard(canvas, `${fileTag}-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, `Greetings from ${p.planetName}!`);
  }

  /** Preview a finished postcard, with download, copy and share. */
  private async showPostcard(canvas: HTMLCanvasElement, fileName: string, title: string, after?: () => void) {
    const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!png) { audio.error(); return; }
    const file = new File([png], `${fileName}.png`, { type: 'image/png' });
    const canShare = !!navigator.canShare?.({ files: [file] });
    const url = URL.createObjectURL(png);
    this.ui.dialog(`<div class="pc-wrap"><img class="pc-img" src="${url}" alt="Postcard"/></div>
      <div class="pc-btns"><button id="pc-dl" class="btn teal">⬇️ Download</button><button id="pc-copy" class="btn">📋 Copy image</button>${canShare ? '<button id="pc-share" class="btn">📤 Share…</button>' : ''}</div>`,
    'Close', () => { URL.revokeObjectURL(url); after?.(); }, { confetti: false, cls: 'postcard' });
    document.getElementById('pc-dl')!.onclick = () => {
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.click();
      audio.coin();
    };
    document.getElementById('pc-copy')!.onclick = async () => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); this.ui.toast('📋 Postcard copied, ready to paste!'); audio.blip(true); }
      catch { audio.error(); this.ui.toast("Your browser wouldn't let me copy that. Try Download instead."); }
    };
    const share = document.getElementById('pc-share');
    if (share) share.onclick = () => navigator.share({ files: [file], title, text: `${POSTCARD_TAG} ${POSTCARD_LINK}` }).catch(() => {});
  }

  /** Show the pinned clues (catalog entries and requests) on the HUD. */
  renderPins() {
    const pr = this.progress;
    // a request that's gone (delivered, or its event ended) takes its pin with it
    pr.pins = pr.pins.filter((id) => !id.startsWith('R-') || pr.requests.some((r) => `R-${r.id}` === id && isActive(r)));
    const pins = pr.pins.map((id) => {
      if (id.startsWith('R-')) {
        const r = pr.requests.find((x) => `R-${x.id}` === id)!;
        const text = r.text.replace(/<[^>]+>/g, '');
        return { id, icon: r.icon, title: `Request · ✦ ${r.reward}`, clue: r.ready && r.left !== undefined ? `✔ Got the shot! Sell it at Home Station: ${text}` : text, timed: this.requestTimeLeft(r) !== null };
      }
      return { id, ...pinClue(this.sys, id, pr)!, timed: false };
    }).filter((p) => p.clue);
    this.ui.setPins(pins);
    this.pinItems = pins;
    this.showPinTimes();
  }

  /** Put the time left on the pinned requests' countdowns (and on the cards above the science station's window). */
  private showPinTimes() {
    const pr = this.progress;
    const left = (id: string) => {
      const r = pr.requests.find((x) => `R-${x.id}` === id);
      return (r && this.requestTimeLeft(r)) ?? 0;
    };
    for (const p of this.pinItems) if (p.timed) this.ui.pinTime(p.id, clockText(left(p.id)), left(p.id) <= 60);
    this.interior.setPins(this.pinItems.map((p) => (p.timed ? { ...p, title: `${p.title} · ⏳ ${clockText(left(p.id))}` } : p)));
  }

  // ---------------------------------------------------------------- timed requests

  /** Seconds left on a request: your own clock once accepted, or an urgent one's event running out. Null if nothing's counting down. */
  private requestTimeLeft(r: Request): number | null {
    if (r.left !== undefined) return r.left;
    const ev = r.urgent && !r.ready ? this.events.active.find((e) => e.uid === r.eventUid) : null;
    return ev ? ev.timeLeft(this.time) : null;
  }

  /** Take on a request from the board (at the station only): its clock starts now. */
  acceptRequest(r: Request) {
    const pr = this.progress;
    if (r.left !== undefined || activeCount(pr) >= MAX_ACCEPTED) { audio.error(); return; }
    r.left = r.limit ?? 360;
    r.since = pr.nextPhotoId;
    // on your screen, if there's room
    if (pr.pins.length < 3) pr.pins.push(`R-${r.id}`);
    audio.blip(true);
    if (!pr.tips.has('accept')) {
      pr.tips.add('accept');
      this.ui.toast(`⏳ The clock's running! Get the shot and sell it back here before it runs out.`, false, 6000);
    }
    pr.save();
    this.renderPins();
  }

  /** Time passing on the requests you've taken on. (Not while you're in a menu: no rushing the shop.) */
  private tickRequests(dt: number) {
    const pr = this.progress;
    if (!this.input.uiOpen) for (const r of pr.requests) if (r.left !== undefined) r.left -= dt;
    this.waitRecentRequests(dt);
    let expired = false;
    for (const r of pr.requests) {
      if (r.left === undefined) {
        // urgent ones only speak up if you've pinned them (and if you pin one later, it's too late for this one)
        const left = this.requestTimeLeft(r);
        if (left !== null && left <= 60 && !r.warned) {
          r.warned = true;
          if (pr.pins.includes(`R-${r.id}`)) {
            audio.blip();
            this.ui.toast(`⏳ One minute left to photograph ${(r.what ?? r.text).replace(/<[^>]+>/g, '')}`, false, 5000);
          }
        }
        continue;
      }
      if (r.left <= 0) {
        expired = true;
        audio.error();
        this.ui.toast(`⏰ Out of time: ${r.text.replace(/<[^>]+>/g, '')}`, false, 6000);
      } else if (r.left <= 60 && !r.warned) {
        r.warned = true;
        audio.blip();
        this.ui.toast(`⏳ One minute left to deliver: ${r.text.replace(/<[^>]+>/g, '')}`, false, 5000);
      }
    }
    if (expired) {
      // a new one takes its place on the board
      retireRequests(pr, pr.requests.filter((r) => r.left !== undefined && r.left <= 0));
      pr.requests = pr.requests.filter((r) => r.left === undefined || r.left > 0);
      refillRequests(this.sys, pr);
      pr.save();
      this.renderPins();
    }
    // the countdowns tick over once a second
    const sec = Math.floor(this.time);
    if (sec !== this.pinSecond) {
      this.pinSecond = sec;
      if (this.pinItems.some((p) => p.timed)) this.showPinTimes();
    }
  }

  /** Time skipped by sleeping still counts. */
  private chargeRequests(seconds: number) {
    for (const r of this.progress.requests) if (r.left !== undefined) r.left -= seconds;
    this.waitRecentRequests(seconds);
  }

  /** Requests that left the board a while ago can come back. */
  private waitRecentRequests(seconds: number) {
    const pr = this.progress;
    if (!pr.recentRequests.length) return;
    for (const r of pr.recentRequests) r.wait -= seconds;
    pr.recentRequests = pr.recentRequests.filter((r) => r.wait > 0);
  }

  unpinAll() {
    this.progress.pins = [];
    audio.blip();
    this.progress.save();
    this.renderPins();
  }

  /** Pin or unpin a catalog entry's clue (up to three at once). */
  togglePin(id: string) {
    const pins = this.progress.pins;
    if (pins.includes(id)) pins.splice(pins.indexOf(id), 1);
    else if (pins.length >= 3) { audio.error(); this.ui.toast('You can pin up to 3 clues. Unpin one first.'); return; }
    else pins.push(id);
    audio.blip(true);
    this.progress.save();
    this.renderPins();
  }

  /** Every new photo: tick off pinned clues it captures, and cheer if it fills a request. */
  private onPhotoTaken(photo: Photo) {
    // (the big payout for a photo of a photo of a photo is once only)
    if (photo.facts?.includes('recursion')) this.progress.tips.add('recursion');
    const ids = new Set([photo.subjectId, ...(photo.subjects ?? []), ...(photo.scenery ?? []).map((s) => s.id)].filter(Boolean) as string[]);
    const filled = this.progress.requests.filter((r) => !r.ready && fills(r, photo));
    for (const r of filled) {
      r.ready = true;
      // an urgent one's pin ticks off now; a timed one's stays, with its countdown, until it's delivered
      if (r.urgent) ids.add(`R-${r.id}`);
    }
    if (filled.some((r) => r.left !== undefined)) this.renderPins();
    if (filled.length) setTimeout(() => this.ui.toast(`📋 That photo fills a request! Sell it at the station for ✦ ${filled.reduce((a, r) => a + r.reward, 0)}${filled.some((r) => r.left !== undefined) ? ', before time runs out' : ''}`, false, 4500), 900);
    const done = this.progress.pins.filter((id) => ids.has(id));
    if (done.length) this.ui.completePins(done, () => { this.progress.pins = this.progress.pins.filter((id) => !done.includes(id)); this.renderPins(); });
    // that was the last thing left to find here
    const p = photo.planet;
    if (photo.isNew && p !== undefined && !this.progress.tips.has(`all-${p}`) && this.planetAllSnapped(p)) {
      this.progress.tips.add(`all-${p}`);
      setTimeout(() => { audio.fanfare(); this.ui.toast("That's the last discovery for this planet! Head home to sell your photos! 🏠", true, 6000); }, 1800);
    }
  }

  /** Is every catalog entry for this planet either in the catalog or waiting on the camera roll? */
  private planetAllSnapped(index: number): boolean {
    const sec = catalogSections(this.sys).find((s) => s.planet?.index === index);
    if (!sec) return false;
    const snapped = new Set(this.progress.roll.flatMap((ph) => [ph.subjectId, ...(ph.scenery ?? []).map((x) => x.id)]));
    return sec.entries.every((e) => !!this.progress.catalog[e.id] || snapped.has(e.id));
  }

  /** Hang the cabin's photo: your own choice, or whatever the preset picks (most recent or highest rated). */
  refreshPhotoWall() {
    const { wall } = this.progress;
    const catalog = this.library();
    const order = Object.keys(catalog);
    const recency = (id: string) => catalog[id].at ?? order.indexOf(id);
    if (wall.preset !== 'manual' || !wall.id || !catalog[wall.id]) {
      wall.id = [...order].sort((a, b) => (wall.preset === 'best' ? catalog[b].stars - catalog[a].stars : 0) || recency(b) - recency(a))[0] ?? null;
    }
    if (wall.id === this.wallShown) return;
    const id = this.wallShown = wall.id;
    const got = id ? catalog[id] : null;
    this.interior.setPhoto(got?.thumb ?? null);
    // the thumbnail's too small for a frame this big: use the full-size copy, where there is one
    if (got?.photoId !== undefined) void getPhoto(got.photoId).then((blob) => { if (blob && this.wallShown === id) this.interior.setPhoto(URL.createObjectURL(blob)); });
  }

  openPhotoWall() {
    this.ui.openPanel('wall', 'Photo Wall', [{ id: 'wall', label: '🖼️ Your photo' }], 'wall', (_t, b) => photoWallTab(this, b));
    this.panelOpened();
  }
}

/** A fresh seed. Around Halloween, new expeditions always get a system with a spooky world in it. */
function randomSeed(): string {
  const d = new Date();
  const spookySeason = (d.getMonth() === 9 && d.getDate() >= 15) || (d.getMonth() === 10 && d.getDate() <= 7);
  for (let i = 0; i < 50; i++) {
    const seed = rollSeed();
    if (!spookySeason || SolarSystem.planTypes(seed).includes('spooky')) return seed;
  }
  return rollSeed();
}

function rollSeed(): string {
  const r = new Rng(Date.now() ^ Math.floor(Math.random() * 1e9));
  const a = ['cozy', 'sleepy', 'bright', 'gentle', 'tiny', 'velvet', 'misty', 'sunny', 'starry', 'fuzzy', 'lucky', 'mellow'];
  const b = ['comet', 'meadow', 'nebula', 'lantern', 'teacup', 'harbor', 'orchard', 'pebble', 'cloud', 'button', 'marble'];
  return `${r.pick(a)}-${r.pick(b)}-${r.int(10, 99)}`;
}

const game = new Game();
// the console helpers (game.debugGiveAll() and the rest) are for dev builds only
if (import.meta.env.DEV) (window as unknown as { game: Game }).game = game;
game.init();
