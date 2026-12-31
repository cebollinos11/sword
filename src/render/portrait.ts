/**
 * The Lobby's portrait of you: your Fighter drawn live and close up, in your Body, Weapon and Size, at the game's own low
 * resolution (as many screen pixels to a drawn pixel as the Arena behind the menu). A small Duel of its own is stepped with
 * the Intents of `portraitShow.ts` (it stands, walks a little and swings now and then; only stands where the player asked for
 * reduced motion) and only your Fighter is drawn, the camera going along with it, in a studio light like the thumbnails'
 * (`src/thumbs`). Render-only: nothing here touches a Match being played.
 *
 * One view lives for the page: the Lobby redraws its DOM on every change, so each redraw hands the same canvas to the
 * new portrait (`attach`). It draws only while that canvas is in the page.
 */
import * as THREE from 'three';
import { createMatch, DIRECTIONS, IDLE_INTENT, stepMatch, TICK_SECONDS, type MatchState } from '../sim';
import { sizedTuning, weaponByName, type Size, type TuningData } from '../tuning';
import { isBody, type Body } from './bodyModel';
import { drawnPose, FighterView } from './fighterView';
import { SHOW_SECONDS, showIntent } from './portraitShow';
import { PS1_LINES } from './stage';

/** What the portrait shows. */
export interface PortraitLook {
  readonly body: string;
  readonly weapon: string;
  readonly size?: Size;
  /** Your Team's colour. */
  readonly colour: number;
}

/** Start over after this long, four rounds of the show, so the little Duel never runs into anything a long one might (s). */
const LOOP_SECONDS = 4 * SHOW_SECONDS;
/** Which way it faces and walks: across the line to its opponent, who stands idle out of reach. */
const YAW = Math.PI / 2;
/** Ticks stepped before it is first seen, to turn that way. */
const TURN_TICKS = 45;
/** The close-up, thigh to over the head, for the standard Height (m): how much shows top to bottom, and the height its middle is at. */
const CLOSE_UP = { tall: 1.62, middle: 1.25 };
/** The same while it walks: back far enough to see the legs, over the heads along the Lobby's foot. */
const WALKING = { tall: 2.55, middle: 0.82 };
/** The fewest lines it is drawn in, however small its box. */
const MIN_LINES = 180;
/** How fast the camera eases between the two (per second). */
const EASE = 2.6;
/** ...and turned this far round from the Fighter's front (radians). */
const CLOSE_UP_TURN = 0.4;
/** The player's own camera: radians turned per pixel dragged, how far up and down it tilts (radians), and how far in and out it zooms (times the close-up's distance). */
const DRAG = 0.008;
const TILT = { least: -0.15, most: 0.8 };
const ZOOM = { least: 0.55, most: 1.7 };
/** Zoom per pixel of wheel, and how much one wheel event may count for (px): a notch is about 100. */
const WHEEL = 0.0012;
const WHEEL_MOST = 150;
/** The middle of the picture goes up toward the face zooming in, and down toward the feet zooming out (m per zoom of 1). */
const ZOOM_RISE = 0.55;
/** How fast the camera catches up with the mouse (per second). */
const FOLLOW = 14;
/** At most this many Ticks caught up in one frame (after the tab was hidden, say). */
const MAX_CATCH_UP = 8;

/** See `PortraitView.travel`: metres walked, radians turned and tilted, and the zoom (1 is the close-up's distance). */
export interface PortraitTravel {
  readonly right: number;
  readonly back: number;
  readonly turn: number;
  readonly tilt: number;
  readonly zoom: number;
}

const clamp = (v: number, least: number, most: number): number => Math.min(most, Math.max(least, v));

export class PortraitView {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
  private view: FighterView | null = null;
  private drawn: { body: Body; colour: number } | null = null;
  private look: PortraitLook | null = null;
  private match: MatchState | null = null;
  private prev: MatchState | null = null;
  private matchKey = '';
  private carry = 0;
  /** How far back the camera has eased for a walk: 0 close up, 1 all the way. */
  private out = 0;
  private walking = false;
  /** How far it has walked since its little Duel began (m), backwards taken off. */
  private walked = 0;
  private startX = 0;
  /** The player's own camera: turned round from the close-up's angle, tilted up, and zoomed; `wanted` by the mouse, `own` as eased. */
  private wanted = { turn: 0, tilt: 0, zoom: 1 };
  private readonly own = { turn: 0, tilt: 0, zoom: 1 };
  private last = 0;
  private running = false;
  private shown = { w: 0, h: 0, lines: 0 };
  /** Whether the canvas has a box on the page (not inside something hidden): only then is it stepped and drawn. */
  private boxed = true;

  /** Throws where WebGL is not to be had: the Lobby then keeps the picture. */
  constructor(private readonly tuning: TuningData) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'portrait-3d';
    this.canvas.style.imageRendering = 'pixelated';
    this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x3a3226, 1.4));
    const key = new THREE.DirectionalLight(0xffe8cc, 2.2);
    // As the thumbnails' light, which is set for a Fighter facing +z, turned to the way this one faces.
    const turned = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), YAW);
    key.position.copy(turned(3, 5, 4));
    const rim = new THREE.DirectionalLight(0x9fc0ff, 1.6);
    rim.position.copy(turned(-4, 3, -5));
    this.scene.add(key, rim);
    this.listen();
    // Watched rather than asked each frame: asking would force a layout every frame of a Match, while the HUD changes.
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(([entry]) => {
        this.boxed = !!entry && entry.contentRect.width > 0 && entry.contentRect.height > 0;
      }).observe(this.canvas);
    }
  }

  /** Drag to turn round the Fighter, wheel to zoom, double click for the close-up again. */
  private listen(): void {
    this.canvas.style.touchAction = 'pan-y';
    let held: { id: number; x: number; y: number } | null = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && !held) held = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    // On the window, not captured: a Lobby redraw moves the canvas to a new box, which would end a capture mid-drag.
    window.addEventListener('pointermove', (e) => {
      if (held?.id !== e.pointerId) return;
      this.wanted.turn -= (e.clientX - held.x) * DRAG;
      this.wanted.tilt = clamp(this.wanted.tilt + (e.clientY - held.y) * DRAG, TILT.least, TILT.most);
      held.x = e.clientX;
      held.y = e.clientY;
    });
    const drop = (e: PointerEvent) => {
      if (held?.id === e.pointerId) held = null;
    };
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        // Firefox counts a wheel in lines.
        const pixels = clamp(e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 33), -WHEEL_MOST, WHEEL_MOST);
        this.wanted.zoom = clamp(this.wanted.zoom * Math.exp(pixels * WHEEL), ZOOM.least, ZOOM.most);
      },
      { passive: false },
    );
    this.canvas.addEventListener('dblclick', () => {
      // The short way round, however many times it was turned.
      this.own.turn = Math.atan2(Math.sin(this.own.turn), Math.cos(this.own.turn));
      this.wanted = { turn: 0, tilt: 0, zoom: 1 };
    });
  }

  /** Show the portrait in `container` (in place of whatever canvas it held), with `look`; it draws until taken out of the page. */
  attach(container: HTMLElement, look: PortraitLook): void {
    this.look = look;
    if (this.canvas.parentElement !== container) container.prepend(this.canvas);
    if (!this.running) {
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this.frame);
    }
  }

  /**
   * What the hall behind needs to go along: how far this Fighter has walked, seen from the close-up's angle (metres to its right and back away
   * from the scene), and the player's own camera round it. A camera moved the same way keeps the floor under the feet.
   */
  get travel(): PortraitTravel {
    return { right: -Math.sin(CLOSE_UP_TURN) * this.walked, back: Math.cos(CLOSE_UP_TURN) * this.walked, ...this.own };
  }

  private readonly frame = (now: number): void => {
    if (!this.canvas.isConnected || !this.look) {
      this.running = false;
      return;
    }
    requestAnimationFrame(this.frame);
    // In the page but not shown (the Lobby is hidden behind a Match): nothing to draw, so neither step nor draw.
    if (!this.boxed) {
      this.last = now;
      return;
    }
    this.step(now);
    this.draw();
  };

  /** The little Duel: a fresh one for a new Weapon or Size, stepped through the show at the Tick rate. */
  private step(now: number): void {
    const look = this.look!;
    const weapons = Object.keys(this.tuning.weapons);
    const weapon = this.tuning.weapons[look.weapon] ? look.weapon : weapons[0]!;
    const key = JSON.stringify([weapon, look.size ?? null]);
    if (key !== this.matchKey || !this.match || this.match.duel.tick * TICK_SECONDS > LOOP_SECONDS) {
      this.match = createMatch(this.tuning, { bestOf: 1, weapons: [weapon, weapons[0]!], arena: this.tuning.arena.editor, sizes: [look.size] });
      for (let i = 0; i < TURN_TICKS; i++) this.match = stepMatch(this.match, [{ ...IDLE_INTENT, face: YAW }, IDLE_INTENT], this.tuning);
      this.startX = this.match.duel.fighters[0]!.position.x;
      this.prev = this.match;
      this.matchKey = key;
      this.carry = 0;
    }
    const elapsed = Math.min((now - this.last) / 1000, MAX_CATCH_UP * TICK_SECONDS);
    this.carry += elapsed;
    // Zoomed by the player, it stays at the distance they chose.
    this.out += ((this.walking && this.wanted.zoom === 1 ? 1 : 0) - this.out) * (1 - Math.exp(-EASE * elapsed));
    const follow = 1 - Math.exp(-FOLLOW * elapsed);
    for (const k of ['turn', 'tilt', 'zoom'] as const) this.own[k] += (this.wanted[k] - this.own[k]) * follow;
    this.last = now;
    while (this.carry >= TICK_SECONDS) {
      this.prev = this.match;
      const seconds = Math.max(0, this.match.duel.tick - TURN_TICKS) * TICK_SECONDS;
      const directions = this.tuning.weapons[weapon]!.attacks ?? DIRECTIONS;
      const intent = this.still.matches ? { ...IDLE_INTENT, face: YAW } : showIntent(seconds, directions, YAW, this.tuning.fighter.backwardWalkFactor, this.tuning.weapons[weapon]!.lunge?.distance, this.tuning.fighter.walkSpeed);
      this.walking = intent.move.x !== 0;
      this.match = stepMatch(this.match, [intent, IDLE_INTENT], this.tuning);
      this.carry -= TICK_SECONDS;
    }
  }

  private draw(): void {
    const look = this.look!;
    const match = this.match!;
    const body: Body = isBody(look.body) ? look.body : 'skeleton';
    if (this.drawn?.body !== body || this.drawn.colour !== look.colour) {
      const drawn = { body, colour: look.colour };
      this.drawn = drawn;
      const next = new FighterView(look.colour, this.tuning, body);
      // The last look stays up until the new one's model is in (or failed: then its bare Skeleton shows), never the Skeleton meanwhile.
      void next.ready.then(() => {
        if (this.drawn !== drawn) return next.dispose();
        if (this.view) {
          this.scene.remove(this.view.root);
          this.view.dispose();
        }
        this.view = next;
        this.scene.add(next.root);
      });
    }
    if (!this.view) return;
    const f = match.duel.fighters[0]!;
    const pose = drawnPose(this.prev!.duel, match.duel, 0, this.carry / TICK_SECONDS, this.tuning);
    this.view.update(pose, weaponByName(sizedTuning(this.tuning, f.size), f.weapon), f.size);

    this.fit();
    // The feet as drawn, between the two Ticks (the Duel's own position steps, which would shake a close-up).
    const alpha = this.carry / TICK_SECONDS;
    const was = this.prev!.duel.fighters[0]!.position;
    const x = was.x + (f.position.x - was.x) * alpha;
    const z = was.z + (f.position.z - was.z) * alpha;
    // Further back for a taller Fighter, no nearer for a small one, so a small one looks it.
    const height = f.size?.height ?? 1;
    this.walked = x - this.startX;
    const shot = (k: 'tall' | 'middle') => (CLOSE_UP[k] + (WALKING[k] - CLOSE_UP[k]) * this.out) * Math.max(1, height);
    const { turn, tilt, zoom } = this.own;
    const tall = shot('tall') * zoom;
    const yaw = YAW + CLOSE_UP_TURN + turn;
    const back = tall / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    const target = new THREE.Vector3(x, f.y + shot('middle') + (1 - zoom) * ZOOM_RISE * Math.max(1, height), z);
    const out = Math.cos(tilt) * back;
    this.camera.position.set(target.x + Math.sin(yaw) * out, target.y + 0.12 + Math.sin(tilt) * back, target.z + Math.cos(yaw) * out);
    this.camera.lookAt(target);
    this.renderer.render(this.scene, this.camera);
  }

  /** Match the canvas to its box, drawn at the game's resolution: PS1_LINES to the window's height, or finer in a small box (a phone's), which gets MIN_LINES. */
  private fit(): void {
    const box = this.canvas.parentElement!;
    const w = box.clientWidth;
    const h = box.clientHeight;
    const lines = Math.max(PS1_LINES / (window.innerHeight || h || 1), MIN_LINES / (h || 1));
    if (w === this.shown.w && h === this.shown.h && lines === this.shown.lines) return;
    this.shown = { w, h, lines };
    this.renderer.setPixelRatio(lines);
    this.renderer.setSize(Math.max(1, w), Math.max(1, h), false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }
}
