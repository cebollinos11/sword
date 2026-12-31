/**
 * The game's sounds, synthesised with WebAudio. Every synthesised sound is layered from a
 * few primitives (enveloped tones, filtered noise, and the inharmonic ring of struck metal) and
 * varies a little in pitch and colour each time it plays, so repeated blows never sound canned:
 *  - Swing: a whoosh, deeper and longer for a heavier Weapon, panned across the swing's path;
 *  - Block: steel on steel: a sharp crack, then a ringing, beating clang;
 *  - Hit: a thud with a cut for a blade's edge, a blunt whack for a shaft, a punch for a Kick;
 *  - Chamber: a double clash and a blade sliding along a blade;
 *  - Feint, Kick, Jump: a flick, a snap and a push of air;
 *  - Knockdown, BodyFall, Land: bodies and feet on the Arena's floor (wood, stone, metal, snow);
 *  - Death: a deep, final boom and a body falling; a hiss in Lava, or a pit's spikes; a splash in Water;
 *  - Throw, Clink, Ricochet, Clatter, Thunk: a spinning dagger, a dagger turned aside and whirring away, landing on the floor, a dagger stuck;
 *  - Whirr, FumaStrike: a Fuma's spin in flight and spinning up in the hand; its clang and sparks off a Wall or the floor, heavier where it lodges;
 *  - Disarm: a Weapon struck from the hand, a long bright clang and steel whirring off; its landing is a Clatter, fuller than a dagger's;
 *  - Sheathe, Draw: steel sliding into its slot and seating, and sliding out brighter with a ring;
 *  - The Specials (Quake, Wave, Effect, Cast, Grab, WhirlwindTurn...): each its own voice over recorded clips pitched far down (`layer`) and a driven sub-bass punch
 *    (`thump`), and SpecialHit over each blow one lands;
 *  - WallStrike: a blade knocking on a Wall and ringing;
 *  - DuelStart, DuelEnd, MatchEnd: blades drawn and war drums, a gong, a fanfare;
 *  - CrowdBlow, CrowdFall: a blow on a Soldier near the Player, a falling Soldier's cry; and the Crowd's din (`setCrowd`):
 *    war cries swelling with the fighting heard, from where it is.
 * Where a recorded stock clip fits a cue (see `stockFor`), that plays instead once it has loaded. A cry, a groan of pain, a call on spotting
 * the party is said in its speaker's Voice (`speechFor`, docs/plans/voices.md), one line at a time per speaker. A footstep plays a recorded
 * footfall in its stepper's footing (`stepSound`, docs/plans/footsteps.md), on a steps bus that ducks under the fight's blows.
 * A sound placed in the world (`Placed.at`) is heard from the ears (`setEars`): quieter, muffled and wetter
 * the further off, panned to its side, and not played at all past the hearing range (Tuning Data `audio`).
 * Everything passes through a small room reverb and a compressor, then the player's master volume (`volume.ts`). In slow motion (`setSpeed`)
 * sounds deepen and stretch, and the room grows. Browser-only; never imported by the Simulation.
 */
import type { Direction } from '../sim';
import type {
  EffectSound,
  BlockCue,
  BodyFallCue,
  FootstepCue,
  ClatterCue,
  BindCue, DisarmCue,
  DeathCue,
  DrawCue,
  DuelStartCue,
  HitCue,
  LandCue,
  SheatheCue,
  SoundCue,
  Surface,
  SwingCue,
  ThunkCue,
  FumaStrikeCue,
  WallStrikeCue,
  WhirlCue,
  WaveCue,
  WhirlwindTurnCue,
  SpecialHitCue,
  FlungLook,
} from './cues';
import type { AudioTuning } from '../tuning';
import type { Vec3 } from '../sim';
import { crowdDin, pickFighting, SILENT_DIN, type Din } from './crowdDin';
import type { SoundPlayer } from './listener';
import { TokenBucket } from './stepGate';
import { INAUDIBLE, placement, UNPLACED, type Ears, type Placement } from './spatial';
import { effectsVolume } from './volume';
import { play, STOCK_CLIPS, stockFile, stockFor, type StockClip, type StockPlay } from './stock';
import { silencedBy, allVoiceClips, speechFor } from './voices';
import { DUCKS_STEPS, footstepHearing, stepSound } from './footsteps';
import { allFootingClips } from '../tuning';
import { allUiFiles, UI_CLIPS, uiClips, uiFile, type UiClip, type UiCue } from './ui';

const MASTER_GAIN = 0.55;
/** Seconds between updates of the Crowd's din (its war cries). */
const DIN_EVERY = 0.1;
/** How loud each war cry in the din plays (before distance). */
const SHOUT_LEVEL = 0.6;
/** How loud a flail's whirl whooshes at full charge, and its chain rattles on a stopped blow (the bus level). */
const WHIRL_LEVEL = 0.9;
const RATTLE_LEVEL = 0.8;

/** Seconds the gong or fanfare waits after the blow that ended the Duel, so the Death boom is heard first. */
const ENDING_DELAY = 0.55;
/** Seconds a voice line cut off by its speaker's next one takes to fade out (so it does not click). */
const VOICE_CUT = 0.04;
/** Seconds of the room's reverb tail. */
const ROOM_SECONDS = 1.8;

/** Per-Direction pitch, so the four swings are distinguishable. */
const SWING_PITCH: Record<Direction, number> = { Overhead: 1, Left: 1.1, Right: 0.93, Thrust: 1.3 };
/** Where (-1 left … 1 right) a swing starts and ends in the stereo field. */
const SWING_PAN: Record<Direction, readonly [number, number]> = { Overhead: [0, 0], Left: [-0.6, 0.6], Right: [0.6, -0.6], Thrust: [0, 0] };

/** Partials of a struck metal bar (frequency ratio, level, decay seconds): inharmonic, the high ones dying first. */
const STEEL: readonly (readonly [number, number, number])[] = [
  [1, 1, 0.9],
  [2.76, 0.6, 0.55],
  [5.4, 0.4, 0.3],
  [8.93, 0.25, 0.16],
];
/** Partials of a gong. */
const GONG: readonly (readonly [number, number, number])[] = [
  [1, 1, 3.2],
  [1.47, 0.7, 2.6],
  [1.98, 0.55, 2.2],
  [2.44, 0.4, 1.7],
  [2.99, 0.3, 1.3],
  [3.68, 0.2, 0.9],
];

/** The file a voice clip (named in Tuning Data `audio.voices`) is served from, under the site's base path. */
const voiceFile = (name: string) => `sfx/${name}.mp3`;

/** A random factor within ±`amount` of 1. */
const vary = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;
/** A random level factor within ±`db` decibels. */
const varyDb = (db: number) => 10 ** (((Math.random() * 2 - 1) * db) / 20);

/** How much of a footstep goes into the room, and how long after the foot an armoured Body's kit jingles (s). */
const STEP_WET = 0.08;
const ARMOUR_LAG = 0.015;
/** Seconds the steps take to duck under a blow. */
const DUCK_ATTACK = 0.01;
/** The curve a `thump` is driven through: about four times over, bent smoothly to within ±1. */
const SOFT_CLIP = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(4 * (i / 128 - 1)));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;

/** An enveloped oscillator. Times are seconds after the sound starts. */
interface ToneSpec {
  readonly type?: OscillatorType;
  readonly freq: number;
  /** Glide to this frequency by the end. */
  readonly to?: number;
  /** Seconds to glide over (default: the whole duration). */
  readonly glide?: number;
  readonly at?: number;
  readonly dur: number;
  readonly peak: number;
  readonly attack?: number;
}

/** An enveloped burst of filtered noise. */
interface HissSpec {
  readonly filter: BiquadFilterType;
  readonly freq: number;
  readonly to?: number;
  readonly q?: number;
  readonly at?: number;
  readonly dur: number;
  readonly peak: number;
  readonly attack?: number;
  /** Flutter the level this many times a second (a spinning dagger, a sizzle). */
  readonly flutter?: number;
}

/** The ring of struck metal: `partials` over `base` Hz, each decaying on its own. */
interface RingSpec {
  readonly base: number;
  readonly partials: readonly (readonly [number, number, number])[];
  readonly at?: number;
  readonly peak: number;
  /** Scale every partial's decay. */
  readonly decay?: number;
  readonly attack?: number;
}

/** Seconds a Whirlwind's charge takes to fade when it is cut off. */
const CHARGE_FADE = 0.08;

export class WebAudioPlayer implements SoundPlayer {
  private ctx: AudioContext | null = null;
  private dry: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  /** The steps' own way into `dry` and `reverb`, which ducks under the fight's blows; `stepping` while a footstep is being played. */
  private stepsDry: GainNode | null = null;
  private stepsWet: GainNode | null = null;
  private stepping = false;
  private noise: AudioBuffer | null = null;
  /** Loaded stock clips by file, and the variant of each clip set played last (so it is not played twice running). */
  private readonly clips = new Map<string, AudioBuffer>();
  private readonly lastVariant = new Map<StockClip, number>();
  private readonly lastUi = new Map<UiClip, number>();
  /** How much longer (≥ 1) and deeper (≤ 1) sounds play in slow motion, and how much more of the room is heard. */
  private stretch = 1;
  private deepen = 1;
  private roomBoost = 1;
  /** Where the Player hears from (null: every sound as if at the ears), and where the sound now being played sits. */
  private ears: Ears | null = null;
  private place: Placement = UNPLACED;
  /** The Crowd's din: where it fights, as last heard, when (context seconds), and the war cries owed. */
  private fighting: readonly Vec3[] = [];
  private dinAt = -Infinity;
  private din: Din = SILENT_DIN;
  private shoutDebt = 0;
  /** Rate limits (sounds a second) on the Crowd's blows and cries: each kind's tokens, and when they were last topped up. */
  private readonly tokens = new Map<string, TokenBucket>();
  /** When (context seconds) the last Warband's "I found you" call was played. */
  private spottedAt = -Infinity;
  /** What each speaker is saying (its level, to fade it out, and when it ends), and when each last cried out in pain. */
  private readonly speaking = new Map<string, { level: GainNode; src: AudioBufferSourceNode; until: number }>();
  private readonly lastPain = new Map<string, number>();
  /** Each Fighter's Whirlwind charge still sounding, to cut it off (`stopCharge`). */
  private readonly charges = new Map<number, { level: GainNode; src: AudioBufferSourceNode }>();
  /** The clip each voice line's clip list played last (so it is not played twice running), by the list. */
  private readonly lastLine = new Map<readonly string[], string>();

  /** `hearing`: how far placed sounds carry; without it every sound plays as if at the ears. */
  constructor(private readonly hearing?: AudioTuning) {}

  /**
   * Browsers keep audio suspended until a user gesture. Resume on the first
   * pointer or key press on `target` (and create the context lazily).
   */
  unlockOn(target: EventTarget): void {
    const unlock = () => void this.context()?.resume();
    for (const type of ['pointerdown', 'keydown'] as const) target.addEventListener(type, unlock, { passive: true });
  }

  /** The WebAudio context, once the first click or key press has made it (never made here: the music waits for it). */
  audioContext(): AudioContext | null {
    return this.ctx;
  }

  setSpeed(speed: number): void {
    const slow = Math.min(4, Math.max(1, 1 / Math.max(speed, 0.01)));
    this.stretch = slow ** 0.6;
    this.deepen = slow ** -0.35;
    this.roomBoost = 1 + (slow - 1) * 0.6;
  }

  stopCharge(fighter: number): void {
    const charge = this.charges.get(fighter);
    if (!charge || !this.ctx) return;
    this.charges.delete(fighter);
    // A quick fade, not a click.
    const now = this.ctx.currentTime;
    charge.level.gain.setTargetAtTime(0, now, CHARGE_FADE / 3);
    charge.src.stop(now + CHARGE_FADE * 2);
  }

  setEars(ears: Ears | null): void {
    this.ears = ears;
  }

  setCrowd(fighting: readonly Vec3[]): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.hearing) return;
    this.fighting = fighting;
    const since = ctx.currentTime - this.dinAt;
    if (since < DIN_EVERY) return;
    this.dinAt = ctx.currentTime;
    const crowd = this.hearing.crowd;
    this.din = crowdDin(fighting, this.ears, crowd);
    // War cries: the same few voices pitched up or down, so they are many men.
    this.shoutDebt += this.din.level * crowd.shouts * Math.min(since, 1) * (0.5 + Math.random());
    for (; this.shoutDebt >= 1; this.shoutDebt--) this.fromFighting('shout', SHOUT_LEVEL, 0.8, 1.2);
  }

  play(cue: SoundCue): void {
    const ctx = this.context();
    if (!ctx || ctx.state !== 'running') return;
    // The dead fall silent, even when their death cry is not played (too far off, or one of too many in the Crowd).
    const dead = silencedBy(cue);
    if (dead !== null) this.hush(dead);
    let place = UNPLACED;
    if (this.hearing && cue.sound === 'Footstep') {
      // Its budget (the Crowd's footfalls a second) was spent in front of this player, by the `StepGate`.
      place = footstepHearing(cue, this.ears, this.hearing.steps);
    }
    else if (this.hearing && 'at' in cue) {
      const crowd = cue.sound === 'CrowdBlow' || cue.sound === 'CrowdFall';
      place = placement(cue.at, this.ears, crowd ? this.hearing.crowd : this.hearing, cue.flat);
      if (crowd && !this.crowdAllows(cue, place)) return;
    }
    if (place.gain < INAUDIBLE) return;
    if (cue.sound === 'Spotted') {
      // Warbands spotting the party together call out once: another call within `spottedGap` of the last is not played.
      if (ctx.currentTime - this.spottedAt < (this.hearing?.spottedGap ?? 0)) return;
      this.spottedAt = ctx.currentTime;
    }
    if (DUCKS_STEPS.has(cue.sound)) this.duckSteps();
    this.place = place;
    this.stepping = cue.sound === 'Footstep';
    try {
      this.sound(cue);
    } finally {
      this.place = UNPLACED;
      this.stepping = false;
    }
  }

  private sound(cue: SoundCue): void {
    if (cue.sound === 'Ui') return this.ui(cue);
    const spoke = this.speak(cue);
    const stock = stockFor(cue);
    const recorded = !!stock && this.clip(cue, stock);
    // A flail's blows carry their own layers over whatever plays for the blow itself: the spikes biting, the chain rattling.
    if (cue.sound === 'Hit' && cue.by === 'Ball') this.spikes(cue.strength);
    if ((cue.sound === 'Block' || cue.sound === 'WallStrike') && cue.chain) this.rattle(cue.strength);
    // A Fuma's strike carries its own tail over the clang: whirring off a bounce, or the knock and quiver where it lodges.
    if (cue.sound === 'FumaStrike' && cue.surface !== 'snow') this.fumaStrikeTail(cue);
    if (recorded) return;
    switch (cue.sound) {
      case 'Swing':
        return this.swing(cue);
      case 'Block':
        return this.block(cue);
      case 'Whirl':
        return this.whirl(cue);
      case 'WhirlwindCharge':
        // Recorded only: silent until its clip has loaded.
        return;
      case 'WhirlwindArmed':
        return this.armed();
      case 'RageReady':
        return this.rageReady(cue.charges);
      case 'Effect':
        return cue.on ? this.effectStart(cue.of) : this.effectEnd();
      case 'Cast':
        return cue.of === 'shock' ? this.groan() : cue.of === 'hook' ? this.hookTell() : cue.of === 'dash' ? this.dashTell() : cue.of === 'dashed' ? this.dashOff() : this.fanOut();
      case 'Quake':
        return cue.small ? this.slam() : this.quake();
      case 'SpecialHit':
        return this.specialHit(cue.of);
      case 'Grab':
        return this.grab(cue.by);
      case 'Heave':
        return this.heave();
      case 'Wave':
        return this.wave(cue.of, cue.small);
      case 'Absorb':
        return this.absorb();
      case 'Drain':
        return this.drain();
      case 'RageDenied':
        return this.denied();
      case 'WhirlwindTurn':
        return this.whirlwindTurn(cue);
      case 'Hit':
        return this.hit(cue);
      case 'Chamber':
        return this.chamber();
      case 'Feint':
        return this.feint();
      case 'Kick':
        return this.kick();
      case 'Knockdown':
        return this.knockdown();
      case 'Resist':
        return this.resist();
      case 'BodyFall':
        return this.bodyFall(cue);
      case 'Footstep':
        // The recorded footfall of its stepper's footing; synthesised until the clips have loaded.
        if (this.stepClip(cue)) return;
        return this.footstep(cue);
      case 'Jump':
        return this.jump(cue.surface);
      case 'Land':
        return this.land(cue);
      case 'Death':
        // A Fighter falling from a blow or a height: its cry, or with none, the synthesised boom. Lava and Water sound under the cry.
        if (spoke && (cue.cause === 'Hit' || cue.cause === 'Fall')) return;
        return this.death(cue);
      case 'Throw':
        return cue.shots ? this.throwFan(cue.shots) : this.throwDagger(cue.look);
      case 'Firework':
        return cue.of === 'burst' ? this.shellBurst() : this.fizz(cue.of === 'fly');
      case 'Countdown':
        return this.countdown(cue.gone);
      case 'Whirr':
        return this.whirr(cue.spinUp);
      case 'Sheathe':
        return this.sheathe(cue);
      case 'Draw':
        return this.draw(cue);
      case 'Drag':
        return this.drag();
      case 'Clink':
        return this.clink(cue.look);
      case 'Ricochet':
        return this.ricochet();
      case 'Clatter':
        return cue.weight === undefined ? this.clatter(cue) : this.weaponClatter(cue, cue.weight);
      case 'Disarm':
        return this.disarm(cue);
      case 'Bind':
        return this.bind(cue);
      case 'Thunk':
        return this.thunk(cue);
      case 'FumaStrike':
        return this.fumaStrike(cue);
      case 'WallStrike':
        return this.wallStrike(cue);
      case 'DuelStart':
        return this.duelStart(cue);
      case 'DuelEnd':
        return this.gong(ENDING_DELAY, 1);
      case 'MatchEnd':
        return this.fanfare(ENDING_DELAY);
      case 'Takeover':
        return this.takeover(cue.seconds);
      case 'Door':
        return this.door(cue.opens);
      case 'Forge':
        return this.forge(cue.failed);
      case 'ForgeStrike':
        return this.forgeStrike(cue.power);
      case 'ForgeRestart':
        return this.forgeRestart(cue.lost);
      case 'Heal':
        return this.heal();
      case 'Revive':
        return this.revive();
      case 'CrowdBlow':
        return this.hit({ sound: 'Hit', defender: -1, zone: 'torso', strength: 0.4, by: 'Edge' });
      case 'CrowdFall':
      case 'WhirlwindCry':
      case 'Spotted':
      case 'FumaCry':
      case 'PickUp':
      case 'PrisonerFreed':
      case 'Splatter':
        // A cry, or blood landing, is a recording or nothing: a synthesised one would not pass.
        return;
    }
  }

  // --- Voices ----------------------------------------------------------------------------------

  /**
   * Says `cue`'s voice line in its speaker's Voice, if it has one; true if a clip played. A speaker says one line at a time: a new line cuts
   * off the last, except a groan of pain, which waits its turn (and `painGap` since the speaker's last one) or is not said at all.
   */
  private speak(cue: SoundCue): boolean {
    const voices = this.hearing?.voices;
    const speech = voices && speechFor(cue, voices);
    if (!speech) return false;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const saying = this.speaking.get(speech.speaker);
    const busy = !!saying && saying.until > now;
    if (speech.line === 'pain' && (busy || now - (this.lastPain.get(speech.speaker) ?? -Infinity) < voices.painGap)) return false;
    const last = this.lastLine.get(speech.clips);
    const fresh = speech.clips.length > 1 && last !== undefined ? speech.clips.filter((c) => c !== last) : speech.clips;
    const name = pick(fresh);
    const buffer = this.clips.get(voiceFile(name));
    if (!buffer) return false;
    this.lastLine.set(speech.clips, name);
    this.hush(speech.speaker);
    const rate = speech.rate * vary(speech.jitter) * this.deepen;
    const seconds = buffer.duration / rate;
    const out = this.bus(speech.wet, speech.level, 0, seconds);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(out);
    src.start(now);
    this.speaking.set(speech.speaker, { level: out, src, until: now + seconds });
    if (speech.line === 'pain') this.lastPain.set(speech.speaker, now);
    // Speakers come and go (a Battle's Crowd is hundreds): forget the ones done speaking now and then.
    if (this.speaking.size > 256) for (const [who, s] of this.speaking) if (s.until <= now) this.speaking.delete(who);
    if (this.lastPain.size > 256) for (const [who, t] of this.lastPain) if (now - t >= voices.painGap) this.lastPain.delete(who);
    return true;
  }

  /** Cuts off what `speaker` is saying, if anything, with a short fade. */
  private hush(speaker: string): void {
    const saying = this.speaking.get(speaker);
    if (!saying) return;
    this.speaking.delete(speaker);
    const now = this.ctx!.currentTime;
    if (saying.until <= now) return;
    saying.level.gain.setTargetAtTime(0, now, VOICE_CUT / 3);
    saying.src.stop(now + VOICE_CUT);
  }

  // --- The Crowd -------------------------------------------------------------------------------

  /**
   * Whether one of the Crowd's own sounds plays: a blow only within `blowRange` (further off it is part of the din), and
   * neither more often than its rate a second, so a big melee does not drown the Fighters.
   */
  private crowdAllows(cue: SoundCue, place: Placement): boolean {
    const crowd = this.hearing!.crowd;
    if (cue.sound === 'CrowdBlow') {
      const at = cue.at;
      const ears = this.ears;
      if (at && ears && Math.hypot(at.x - ears.position.x, at.z - ears.position.z) > crowd.blowRange) return false;
    }
    if (place.gain < INAUDIBLE) return false;
    return this.take(cue.sound, cue.sound === 'CrowdBlow' ? crowd.blows : crowd.cries);
  }

  /** A token bucket of `perSecond` (holding at most one second's worth): spends one if there is one. */
  private take(kind: string, perSecond: number): boolean {
    let b = this.tokens.get(kind);
    if (!b) this.tokens.set(kind, (b = new TokenBucket(() => perSecond)));
    return b.take(this.ctx!.currentTime);
  }

  /** One clip of the din (a war cry) from a fighting Soldier (a louder-heard one likelier), heard from there, at a rate in [lo, hi). */
  private fromFighting(clip: StockClip, level: number, lo: number, hi: number): void {
    const i = pickFighting(this.din, Math.random());
    const at = this.fighting[i];
    if (!at) return;
    const place = placement(at, this.ears, this.hearing!.crowd, true);
    if (place.gain < INAUDIBLE) return;
    this.place = place;
    try {
      this.clip({ sound: 'CrowdBlow' }, { clip, level, rate: lo + Math.random() * (hi - lo), at: Math.random() * DIN_EVERY, wet: 0.35 });
    } finally {
      this.place = UNPLACED;
    }
  }

  // --- The graph ---------------------------------------------------------------------------

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof AudioContext === 'undefined') return null;
    const ctx = new AudioContext();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    const master = ctx.createGain();
    master.gain.value = MASTER_GAIN * effectsVolume.gain();
    // The menu's Sound Effects volume (the music has its own): a short glide, so dragging the slider does not click.
    effectsVolume.listen((gain) => master.gain.setTargetAtTime(MASTER_GAIN * gain, ctx.currentTime, 0.02));
    comp.connect(master).connect(ctx.destination);
    this.dry = ctx.createGain();
    this.dry.connect(comp);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = roomImpulse(ctx);
    this.reverb.connect(comp);
    this.stepsDry = ctx.createGain();
    this.stepsDry.connect(this.dry);
    this.stepsWet = ctx.createGain();
    this.stepsWet.connect(this.reverb);
    // Three seconds of white noise, read from a random offset by every noise-based sound.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.ctx = ctx;
    this.loadClips(ctx);
    return ctx;
  }

  /** Fetch every stock clip once (a few hundred kB); until one arrives its cues are synthesised. */
  private loadClips(ctx: AudioContext): void {
    const files = new Set<string>();
    for (const [clip, set] of Object.entries(STOCK_CLIPS) as [StockClip, (typeof STOCK_CLIPS)[StockClip]][]) {
      for (let n = 0; n < set.count; n++) files.add(stockFile(clip, n));
    }
    // Every Voice Pack's lines, too.
    if (this.hearing) for (const name of allVoiceClips(this.hearing.voices)) files.add(voiceFile(name));
    // And every footstep pack's.
    if (this.hearing) for (const name of allFootingClips(this.hearing.steps.footing)) files.add(voiceFile(name));
    // And the interface's.
    for (const file of allUiFiles()) files.add(file);
    for (const file of files) {
      fetch(`${import.meta.env.BASE_URL}${file}`)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`${file}: ${res.status}`))))
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => this.clips.set(file, buffer))
        .catch((err) => console.warn('Stock sound not loaded:', err));
    }
  }

  /** Plays a stock clip for `cue`; false when it has not loaded (the cue is then synthesised). */
  private clip(cue: SoundCue | null, s: StockPlay): boolean {
    const ctx = this.ctx!;
    const set = STOCK_CLIPS[s.clip];
    let variant = s.variant;
    if (variant === undefined) {
      const last = this.lastVariant.get(s.clip);
      variant = Math.floor(Math.random() * (set.count - (last === undefined || set.count < 2 ? 0 : 1)));
      if (last !== undefined && set.count >= 2 && variant >= last) variant++;
    }
    const buffer = this.clips.get(stockFile(s.clip, variant));
    if (!buffer) return false;
    this.lastVariant.set(s.clip, variant);
    const rate = s.rate * vary(0.04) * this.deepen;
    const pan = cue?.sound === 'Swing' ? SWING_PAN[cue.direction] : 0;
    const out = this.bus(s.wet, s.level * set.level, pan, buffer.duration / rate / this.stretch);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(out);
    src.start(ctx.currentTime + s.at * this.stretch);
    if (cue?.sound === 'WhirlwindCharge') {
      this.stopCharge(cue.fighter);
      const charge = { level: out, src };
      this.charges.set(cue.fighter, charge);
      src.onended = () => {
        if (this.charges.get(cue.fighter) === charge) this.charges.delete(cue.fighter);
      };
    }
    return true;
  }

  /**
   * An interface sound (`ui.ts`): its clips straight out, dry and centred, at their own pitch whatever the slow motion; silent until they have
   * loaded (a synthesised click would not pass).
   */
  private ui(cue: UiCue): void {
    const ctx = this.ctx!;
    for (const s of uiClips(cue)) {
      const set = UI_CLIPS[s.clip];
      const variant = s.variant ?? this.uiVariant(s.clip, set.count);
      const buffer = this.clips.get(uiFile(s.clip, variant));
      if (!buffer) continue;
      const g = ctx.createGain();
      g.gain.value = s.level * set.level;
      g.connect(this.dry!);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = s.rate * vary(0.03);
      src.connect(g);
      src.start(ctx.currentTime + s.at);
    }
  }

  /** Any variant of an interface clip set but the one it played last. */
  private uiVariant(clip: UiClip, count: number): number {
    const last = this.lastUi.get(clip);
    let n = Math.floor(Math.random() * (count - (last === undefined || count < 2 ? 0 : 1)));
    if (last !== undefined && count >= 2 && n >= last) n++;
    this.lastUi.set(clip, n);
    return n;
  }

  /**
   * Where one sound's layers go: straight out, and `wet` of it into the room. `pan` places it
   * (-1 left … 1 right), or sweeps it from the first to the second over `panDur` seconds. The sound
   * now being played is heard from where it sits (`place`): its level, side, muffle and room on top.
   */
  private bus(wet: number, level = 1, pan: number | readonly [number, number] = 0, panDur = 0): GainNode {
    const ctx = this.ctx!;
    const place = this.place;
    const g = ctx.createGain();
    g.gain.value = level * place.gain;
    let out: AudioNode = g;
    if (place.cutoff !== null) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = place.cutoff;
      out.connect(lp);
      out = lp;
    }
    // The sound's own pan (a swing's sweep) narrows into what is left to the side it comes from.
    const side = (p: number) => place.pan + p * (1 - Math.abs(place.pan));
    const [from, to] = (typeof pan === 'number' ? [pan, pan] : pan).map(side) as [number, number];
    if (from !== 0 || to !== 0) {
      const p = ctx.createStereoPanner();
      const t = ctx.currentTime;
      p.pan.setValueAtTime(from, t);
      p.pan.linearRampToValueAtTime(to, t + panDur * this.stretch);
      out.connect(p);
      out = p;
    }
    out.connect(this.stepping ? this.stepsDry! : this.dry!);
    const send = ctx.createGain();
    send.gain.value = Math.min(1, (wet + place.wet) * this.roomBoost);
    out.connect(send).connect(this.stepping ? this.stepsWet! : this.reverb!);
    return g;
  }

  /** A gain enveloped from silence to `peak` in `attack` s, then decaying to silence by `dur` s. */
  private envelope(dest: AudioNode, at: number, dur: number, peak: number, attack: number): GainNode {
    const g = this.ctx!.createGain();
    const t = this.ctx!.currentTime + at * this.stretch;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack * this.stretch);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * this.stretch);
    g.connect(dest);
    return g;
  }

  /** A recorded clip under or over a synthesised sound, heard from where that is; left out until it has loaded. */
  private layer(clip: StockClip, level: number, opts: Parameters<typeof play>[2] = {}): void {
    this.clip(null, play(clip, level, opts));
  }

  /**
   * A punch in the chest: a sine dropping fast from `freq` to `to`, driven hard into a soft clip. The clip fattens its tail, and its overtones
   * carry it on speakers too small for the note itself; it also bounds it, whatever it is driven with.
   */
  private thump(dest: AudioNode, freq: number, to: number, dur: number, at = 0): void {
    const ctx = this.ctx!;
    const shaper = ctx.createWaveShaper();
    shaper.curve = SOFT_CLIP;
    shaper.connect(dest);
    this.tone(shaper, { freq: freq * 1.6, to, glide: dur * 0.45, at, dur, peak: 0.95, attack: 0.003 });
    this.hiss(shaper, { filter: 'lowpass', freq: 900, to: 160, q: 0.8, at, dur: Math.min(0.1, dur * 0.4), peak: 0.5, attack: 0.001 });
  }

  private tone(dest: AudioNode, s: ToneSpec): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (s.at ?? 0) * this.stretch;
    const osc = ctx.createOscillator();
    osc.type = s.type ?? 'sine';
    osc.frequency.setValueAtTime(s.freq * this.deepen, t);
    if (s.to !== undefined) osc.frequency.exponentialRampToValueAtTime(s.to * this.deepen, t + (s.glide ?? s.dur) * this.stretch);
    osc.connect(this.envelope(dest, s.at ?? 0, s.dur, s.peak, s.attack ?? 0.003));
    osc.start(t);
    osc.stop(t + s.dur * this.stretch + 0.05);
  }

  private hiss(dest: AudioNode, s: HissSpec): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + (s.at ?? 0) * this.stretch;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = s.filter;
    f.Q.value = s.q ?? 1;
    f.frequency.setValueAtTime(s.freq * this.deepen, t);
    if (s.to !== undefined) f.frequency.exponentialRampToValueAtTime(s.to * this.deepen, t + s.dur * this.stretch);
    let node: AudioNode = src.connect(f);
    if (s.flutter) {
      // Amplitude flutter: a square-ish LFO swinging the level between about 0.2 and 1.
      const am = ctx.createGain();
      am.gain.value = 0.6;
      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = s.flutter / this.stretch;
      const depth = ctx.createGain();
      depth.gain.value = 0.4;
      lfo.connect(depth).connect(am.gain);
      lfo.start(t);
      lfo.stop(t + s.dur * this.stretch + 0.05);
      node = node.connect(am);
    }
    node.connect(this.envelope(dest, s.at ?? 0, s.dur, s.peak, s.attack ?? 0.003));
    src.start(t, Math.random() * 2);
    src.stop(t + s.dur * this.stretch + 0.05);
  }

  private ring(dest: AudioNode, s: RingSpec): void {
    for (const [ratio, level, decay] of s.partials) {
      // Each partial a touch out of tune with the next blow's, and doubled slightly detuned so it beats like real steel.
      const freq = s.base * ratio * vary(0.01);
      const dur = decay * (s.decay ?? 1);
      this.tone(dest, { type: 'sine', freq, at: s.at, dur, peak: s.peak * level, attack: s.attack ?? 0.002 });
      this.tone(dest, { type: 'sine', freq: freq * 1.007, at: s.at, dur: dur * 0.8, peak: s.peak * level * 0.5, attack: s.attack ?? 0.002 });
    }
  }

  // --- Blades ------------------------------------------------------------------------------

  private swing(cue: SwingCue): void {
    const w = cue.weight;
    const pitch = SWING_PITCH[cue.direction] * (1 - 0.35 * w) * vary(0.06);
    const dur = (cue.direction === 'Thrust' ? 0.16 : 0.22) + 0.14 * w;
    const out = this.bus(0.12, 1.7, SWING_PAN[cue.direction], dur);
    // The body of the whoosh: broad, rising as the blade speeds up and falling away.
    this.hiss(out, { filter: 'bandpass', freq: 300 * pitch, to: 1500 * pitch, q: 1.6, dur, peak: 0.55 + 0.2 * w, attack: dur * 0.55 });
    // The edge cutting air: a narrow whistle, stronger on a light blade.
    this.hiss(out, { filter: 'bandpass', freq: 1400 * pitch, to: 3800 * pitch, q: 9, dur: dur * 0.9, peak: 0.35 * (1 - 0.6 * w), attack: dur * 0.6 });
    // A heavy Weapon pushes a low rush of air.
    if (w > 0.3) this.hiss(out, { filter: 'lowpass', freq: 260, to: 520, q: 0.8, dur: dur * 1.1, peak: 0.5 * w, attack: dur * 0.5 });
  }

  private block(cue: BlockCue): void {
    const s = cue.strength;
    const out = this.bus(0.35, 0.55 + 0.45 * s);
    const base = (760 - 200 * cue.weight) * vary(0.08);
    // The crack of contact.
    this.hiss(out, { filter: 'highpass', freq: 3500, q: 0.7, dur: 0.035, peak: 0.9, attack: 0.001 });
    this.hiss(out, { filter: 'bandpass', freq: 2200 * vary(0.1), q: 2, dur: 0.07, peak: 0.6, attack: 0.001 });
    // The steel ringing on: two blades, not quite the same note.
    this.ring(out, { base, partials: STEEL, peak: 0.22, decay: 0.6 + 0.6 * s });
    this.ring(out, { base: base * 1.31 * vary(0.03), partials: STEEL, peak: 0.12, decay: 0.5 + 0.4 * s });
    // The weight of the blow through the arms.
    this.tone(out, { freq: 190, to: 80, dur: 0.1, peak: 0.45 * s });
  }

  private hit(cue: HitCue): void {
    const s = cue.strength;
    const out = this.bus(0.18, 0.9 + 0.5 * s);
    const p = vary(0.08);
    switch (cue.by) {
      case 'Edge':
      case 'Dagger':
      case 'Fuma':
      case 'Spear': {
        const small = cue.by === 'Dagger' ? 0.75 : cue.by === 'Fuma' ? 0.9 : 1;
        // A Spear's head punches in: a deep blow under the cut.
        if (cue.by === 'Spear') this.tone(out, { freq: 70 * p, to: 32, dur: 0.32, peak: 0.9, attack: 0.003 });
        // The cut: a wet, tearing slice.
        this.hiss(out, { filter: 'bandpass', freq: 3800 * p, to: 900 * p, q: 1.4, dur: 0.12 * small, peak: 0.8 * small, attack: 0.002 });
        this.hiss(out, { filter: 'bandpass', freq: 650 * p, q: 2.2, at: 0.01, dur: 0.16, peak: 0.55 * s, attack: 0.004, flutter: 38 });
        // The body taking it.
        this.tone(out, { freq: (cue.zone === 'head' ? 160 : 120) * p, to: 42, dur: 0.24, peak: 0.95 * s, attack: 0.003 });
        break;
      }
      case 'Ball':
      case 'Hammer':
        // A hammer's head, or a flail's spiked ball: a deep, heavy thud through the body (the spikes' crunch is layered on by `spikes`).
        this.hiss(out, { filter: 'lowpass', freq: 700 * p, to: 220, q: 1, dur: 0.12, peak: 0.9, attack: 0.002 });
        this.tone(out, { type: 'triangle', freq: 150 * p, to: 60, dur: 0.16, peak: 0.7 * s });
        this.tone(out, { freq: 78 * p, to: 30, dur: 0.38, peak: 1, attack: 0.003 });
        break;
      case 'Wood':
      case 'Shaft':
        // A blunt, wooden whack.
        this.hiss(out, { filter: 'bandpass', freq: 900 * p, q: 3, dur: 0.06, peak: 0.8, attack: 0.001 });
        this.tone(out, { type: 'triangle', freq: 230 * p, to: 90, dur: 0.12, peak: 0.6 * s });
        this.tone(out, { freq: 110 * p, to: 45, dur: 0.22, peak: 0.85 * s });
        break;
      case 'Kick':
        // A punch to the body: a slap of cloth and a deep thump.
        this.hiss(out, { filter: 'highpass', freq: 1600, q: 0.7, dur: 0.045, peak: 0.6, attack: 0.001 });
        this.hiss(out, { filter: 'lowpass', freq: 500, q: 1, dur: 0.14, peak: 0.8, attack: 0.002 });
        this.tone(out, { freq: 95 * p, to: 38, dur: 0.26, peak: 1, attack: 0.002 });
        break;
    }
    // A blow to the head cracks.
    if (cue.zone === 'head') this.hiss(out, { filter: 'bandpass', freq: 1800 * p, q: 5, dur: 0.05, peak: 0.6 * s, attack: 0.001 });
    // A heavy blow lands with a sub-bass punch.
    if (s > 0.55) this.tone(out, { freq: 58, to: 32, dur: 0.35, peak: 0.9 * (s - 0.4), attack: 0.004 });
  }

  /**
   * One turn of a flail's whirl: a round whoosh of air past the ears, higher, shorter and louder the more the Spin-up is charged (the
   * opponent reads the charge by ear), with a faint rattle of the chain on top.
   */
  private whirl(cue: WhirlCue): void {
    const c = cue.charge;
    const pitch = (0.75 + 0.75 * c) * vary(0.04);
    const dur = 0.3 - 0.12 * c;
    const out = this.bus(0.1, WHIRL_LEVEL * (0.35 + 0.65 * c));
    // The ball through the air: a broad band of noise swelling and fading as it passes.
    this.hiss(out, { filter: 'bandpass', freq: 260 * pitch, to: 700 * pitch, q: 1.4, dur, peak: 0.6, attack: dur * 0.5 });
    // Its spikes whistling, only once it is really going.
    this.hiss(out, { filter: 'bandpass', freq: 1600 * pitch, to: 2600 * pitch, q: 7, dur: dur * 0.8, peak: 0.25 * c, attack: dur * 0.5 });
    // The weight of it: a low rush.
    this.hiss(out, { filter: 'lowpass', freq: 220, to: 380, q: 0.8, dur: dur * 1.1, peak: 0.35 + 0.25 * c, attack: dur * 0.45 });
  }

  /** A Whirlwind's hold armed: a blade drawn back and a bright steel shimmer rising about a fifth. */
  /** Rage for a Special: a flame catching (a rising roar) under a two-note ring, a fourth higher for each charge past the first. */
  private rageReady(charges: number): void {
    const out = this.bus(0.25, 0.7);
    const p = (4 / 3) ** (charges - 1);
    this.hiss(out, { filter: 'bandpass', freq: 260, to: 1500, q: 1.2, dur: 0.4, peak: 0.45, attack: 0.18, flutter: 28 });
    this.tone(out, { type: 'triangle', freq: 330 * p, dur: 0.18, peak: 0.22, attack: 0.005 });
    this.tone(out, { type: 'triangle', freq: 495 * p, at: 0.1, dur: 0.4, peak: 0.26, attack: 0.005 });
    this.ring(out, { base: 990 * p, partials: STEEL.slice(0, 2), at: 0.1, peak: 0.05, decay: 0.5 });
  }

  /** An effect begins, each in a voice of its own: a shell of gold ringing shut, a Weapon catching fire, a heart taking hold, a rising gust. */
  private effectStart(of: EffectSound): void {
    // Whatever it is, it comes on with a blow that is felt.
    this.thump(this.bus(0.35, 1.1), 135, 36, 0.65);
    const out = this.bus(0.4, 1);
    if (of === 'ward') {
      this.layer('shield-block', 1.1, { rate: 0.65, wet: 0.5 });
      this.layer('parry', 0.9, { rate: 0.6, at: 0.03, wet: 0.6 });
      this.tone(out, { type: 'sine', freq: 196, dur: 0.9, peak: 0.45, attack: 0.02 });
      for (const [k, freq] of [523, 784, 1046].entries()) this.tone(out, { type: 'triangle', freq, at: 0.05 * k, dur: 0.9, peak: 0.16, attack: 0.01 });
      this.ring(out, { base: 1046, partials: STEEL.slice(0, 4), at: 0.1, peak: 0.12, decay: 1.4 });
    } else if (of === 'fire') {
      this.layer('lava', 1.3, { rate: 0.85, wet: 0.35 });
      this.layer('heavy-hit', 0.8, { rate: 0.55, wet: 0.4 });
      this.hiss(out, { filter: 'lowpass', freq: 220, to: 1600, q: 0.8, dur: 0.5, peak: 1, attack: 0.09 });
      this.hiss(out, { filter: 'bandpass', freq: 700, to: 2600, q: 1.2, dur: 0.9, peak: 0.4, attack: 0.15, flutter: 24 });
      this.tone(out, { type: 'sine', freq: 90, to: 45, dur: 0.5, peak: 0.7, attack: 0.03 });
    } else if (of === 'drain') {
      this.layer('splatter', 1.1, { variant: 0, rate: 0.65, wet: 0.4 });
      this.thump(this.bus(0.3, 0.9), 88, 38, 0.3, 0.32);
      this.thump(this.bus(0.3, 0.7), 80, 36, 0.3, 0.5);
      for (const at of [0, 0.17]) this.tone(out, { type: 'sine', freq: 78, to: 42, at, dur: 0.2, peak: at ? 0.65 : 0.9, attack: 0.006 });
      this.tone(out, { type: 'sawtooth', freq: 110, to: 147, glide: 0.5, at: 0.1, dur: 0.7, peak: 0.08, attack: 0.2 });
      this.hiss(out, { filter: 'bandpass', freq: 1400, to: 320, q: 3, dur: 0.55, peak: 0.3, attack: 0.3 });
    } else {
      // Three cuts of the air, each quicker than the last.
      for (const [at, rate] of [[0, 1.1], [0.09, 1.35], [0.16, 1.65]] as const) this.layer('swing', 1, { variant: 2, rate, at, wet: 0.35 });
      this.layer('parry', 0.55, { rate: 1.6, at: 0.2, wet: 0.55 });
      this.hiss(out, { filter: 'bandpass', freq: 500, to: 3800, q: 2, dur: 0.5, peak: 0.6, attack: 0.3 });
      for (const [k, freq] of [880, 1175, 1568].entries()) this.tone(out, { type: 'triangle', freq, at: 0.08 * k, dur: 0.16, peak: 0.14, attack: 0.004 });
    }
  }

  /** An effect is over: a falling sigh and two notes down. */
  private effectEnd(): void {
    const out = this.bus(0.25, 0.7);
    this.hiss(out, { filter: 'bandpass', freq: 1800, to: 260, q: 1.5, dur: 0.5, peak: 0.35, attack: 0.03 });
    this.tone(out, { type: 'triangle', freq: 587, to: 494, dur: 0.18, peak: 0.16, attack: 0.005 });
    this.tone(out, { type: 'triangle', freq: 392, to: 294, at: 0.13, dur: 0.36, peak: 0.16, attack: 0.005 });
  }

  /** A wave: lit, humming, let go, singing past, cutting, breaking (`WaveCue`). A glassy fifth runs through all of them. */
  private wave(of: WaveCue['of'], small = false): void {
    if (of === 'hum') {
      // Overlapping the next, with a slow beat between two near notes.
      const out = this.bus(0.15, 0.32);
      for (const [freq, peak] of [[185, 0.4], [187.5, 0.4], [277, 0.16], [555, 0.05]] as const) this.tone(out, { type: 'sine', freq, dur: 0.62, peak, attack: 0.24 });
      return;
    }
    if (of === 'fly') {
      const out = this.bus(0.2, 0.5);
      this.hiss(out, { filter: 'bandpass', freq: 1500 * vary(0.05), to: 1100, q: 3, dur: 0.24, peak: 0.5, attack: 0.08 });
      this.tone(out, { type: 'triangle', freq: 740 * vary(0.02), to: 690, dur: 0.24, peak: 0.12, attack: 0.08 });
      return;
    }
    if (of === 'lit') {
      this.layer('parry', 0.5, { rate: 1.35, at: 0.28, wet: 0.6 });
      this.thump(this.bus(0.3, 0.7), 110, 50, 0.4, 0.28);
      const out = this.bus(0.4, 1);
      this.hiss(out, { filter: 'bandpass', freq: 700, to: 5200, q: 3, dur: 0.45, peak: 0.5, attack: 0.32 });
      for (const [k, freq] of [370, 555, 740, 1110].entries()) this.tone(out, { type: 'triangle', freq, at: 0.07 * k, dur: 0.75 - 0.1 * k, peak: 0.2, attack: 0.012 });
      this.ring(out, { base: 1480, partials: STEEL.slice(0, 3), at: 0.3, peak: 0.1, decay: 0.9 });
      return;
    }
    if (of === 'sent') {
      this.layer('swing', 1.4, { variant: 0, rate: 0.6, wet: 0.45 });
      this.layer('swing', 1, { variant: 1, rate: 1.15, at: 0.03, wet: 0.45 });
      this.layer('heavy-hit', 0.8, { rate: 0.6, wet: 0.4 });
      this.thump(this.bus(0.35, 1.2), 160, 34, 0.7);
      // A deep push, then a whoosh that opens and falls away with it, over a chord thrown forward.
      const out = this.bus(0.45, 1.6);
      const p = vary(0.03);
      this.tone(out, { type: 'sine', freq: 170 * p, to: 42, dur: 0.42, peak: 0.95, attack: 0.004 });
      this.hiss(out, { filter: 'bandpass', freq: 420, to: 3600, q: 0.9, dur: 0.2, peak: 1, attack: 0.1 });
      this.hiss(out, { filter: 'bandpass', freq: 3400, to: 380, q: 1.1, at: 0.14, dur: 0.75, peak: 0.75, attack: 0.04 });
      for (const [freq, to] of [[555, 370], [832, 555], [1110, 740]] as const) this.tone(out, { type: 'sawtooth', freq: freq * p, to: to * p, dur: 0.7, peak: 0.07, attack: 0.015 });
      this.ring(out, { base: 1110 * p, partials: STEEL.slice(0, 4), at: 0.03, peak: 0.13, decay: 0.9 });
      return;
    }
    if (of === 'cut') {
      const out = this.bus(0.3, 1);
      const p = vary(0.05);
      this.hiss(out, { filter: 'highpass', freq: 3800, to: 1500, q: 0.8, dur: 0.12, peak: 0.7, attack: 0.001 });
      this.ring(out, { base: 1480 * p, partials: STEEL.slice(0, 3), peak: 0.16, decay: 0.5 });
      return;
    }
    // Broken: glass and light bursting.
    if (!small) this.thump(this.bus(0.3, 0.7), 140, 48, 0.3);
    const out = this.bus(0.4, small ? 0.6 : 1.1);
    this.tone(out, { type: 'sine', freq: 240, to: 60, dur: 0.22, peak: 0.6, attack: 0.002 });
    this.hiss(out, { filter: 'highpass', freq: 2200, to: 5000, q: 0.7, dur: 0.3, peak: 0.6, attack: 0.001, flutter: 34 });
    for (let k = 0; k < (small ? 3 : 7); k++) this.ring(out, { base: (1400 + 2600 * Math.random()) * vary(0.05), partials: STEEL.slice(0, 2), at: 0.035 * k * (0.6 + 0.8 * Math.random()), peak: 0.09, decay: 0.3 });
  }

  /** A blow on an invulnerable Fighter: a big golden bell, with the thud of what struck it far below. */
  private absorb(): void {
    this.layer('shield-block', 0.8, { rate: 0.8, wet: 0.4 });
    this.layer('parry', 0.6, { rate: 0.75, wet: 0.5 });
    const out = this.bus(0.4, 1);
    const p = vary(0.05);
    this.tone(out, { type: 'sine', freq: 130 * p, to: 80, dur: 0.14, peak: 0.6, attack: 0.002 });
    this.ring(out, { base: 740 * p, partials: STEEL, peak: 0.2, decay: 1.1 });
    this.tone(out, { type: 'triangle', freq: 1480 * p, dur: 0.6, peak: 0.12, attack: 0.002 });
  }

  /** A Special's blow landing, over the Hit's own sound: a punch below it, and what the Special is made of above. */
  private specialHit(of: SpecialHitCue['of']): void {
    const p = vary(0.06);
    const deep = of === 'quick' || of === 'ward' ? 0.55 : of === 'dash' || of === 'wave' || of === 'wrench' ? 1.1 : 0.85;
    this.thump(this.bus(0.25, deep), 165 * p, 44, 0.2 + 0.2 * deep);
    const out = this.bus(0.35, 0.9);
    // The snap of it: a burst of bright noise, over at once.
    this.hiss(out, { filter: 'highpass', freq: 3200, to: 1400, q: 0.7, dur: 0.09, peak: 0.75, attack: 0.001 });
    switch (of) {
      case 'whirl':
        this.layer('heavy-hit', 0.9, { rate: 0.8, wet: 0.3 });
        this.ring(out, { base: 1320 * p, partials: STEEL.slice(0, 3), peak: 0.12, decay: 0.4 });
        return;
      case 'dash':
        // Run through: a long tear with steel singing out of the far side.
        this.layer('hit', 1.1, { rate: 0.72, wet: 0.35 });
        this.layer('parry', 0.6, { rate: 1.35, at: 0.02, wet: 0.55 });
        this.hiss(out, { filter: 'bandpass', freq: 5200 * p, to: 700, q: 1.2, dur: 0.3, peak: 0.8, attack: 0.004 });
        return;
      case 'quake':
        this.layer('thud', 0.9, { rate: 0.7, wet: 0.35 });
        return;
      case 'wave':
        this.layer('hit', 0.9, { rate: 0.8, wet: 0.4 });
        for (const [k, base] of [1110, 1665, 2220].entries()) this.ring(out, { base: base * p, partials: STEEL.slice(0, 2), at: 0.02 * k, peak: 0.13, decay: 0.7 });
        return;
      case 'fire':
        this.layer('lava', 0.7, { rate: 1.3, wet: 0.3 });
        this.layer('heavy-hit', 0.7, { rate: 0.7, wet: 0.3 });
        this.hiss(out, { filter: 'lowpass', freq: 2600, to: 260, q: 0.8, dur: 0.45, peak: 0.9, attack: 0.006, flutter: 26 });
        return;
      case 'drain':
        this.layer('splatter', 0.9, { variant: 0, rate: 0.8, wet: 0.3 });
        return;
      case 'ward':
        this.ring(out, { base: 1046 * p, partials: STEEL.slice(0, 3), peak: 0.16, decay: 0.7 });
        return;
      case 'quick':
        this.layer('swing', 0.8, { variant: 2, rate: 1.6, wet: 0.3 });
        this.ring(out, { base: 2350 * p, partials: STEEL.slice(0, 2), peak: 0.12, decay: 0.25 });
        return;
      case 'wrench':
        this.layer('parry', 1, { rate: 0.75, wet: 0.55 });
        this.layer('clang', 0.9, { rate: 0.7, wet: 0.45 });
        return;
    }
  }

  /** The ground groaning as a shock is wound up: a rumble that rises, with grit rattling over it. */
  private groan(): void {
    // It ends as the blow falls: the breath before it.
    this.hiss(this.bus(0.3, 0.8), { filter: 'bandpass', freq: 180, to: 1500, q: 1.4, dur: 0.66, peak: 0.6, attack: 0.6 });
    const out = this.bus(0.3, 0.9);
    this.tone(out, { type: 'sine', freq: 34, to: 62, glide: 0.6, dur: 0.66, peak: 0.7, attack: 0.4 });
    this.hiss(out, { filter: 'lowpass', freq: 120, to: 420, q: 1.2, dur: 0.66, peak: 0.6, attack: 0.45, flutter: 17 });
    this.hiss(out, { filter: 'bandpass', freq: 2600, to: 4200, q: 1.5, at: 0.15, dur: 0.5, peak: 0.1, attack: 0.3, flutter: 31 });
  }

  /** The ground shaken: a boom far below everything else, the crack of the blow, and stone breaking and rolling away. */
  private quake(): void {
    this.layer('hammer-hit', 1.3, { rate: 0.55, wet: 0.5 });
    this.layer('heavy-hit', 1.1, { rate: 0.5, wet: 0.5 });
    this.layer('environment-hit', 1, { rate: 0.55, at: 0.02, wet: 0.6 });
    this.layer('thud', 0.9, { rate: 0.6, at: 0.12, wet: 0.6 });
    this.thump(this.bus(0.35, 1.5), 130, 27, 1.1);
    const out = this.bus(0.6, 1.9);
    const p = vary(0.05);
    this.tone(out, { type: 'sine', freq: 92 * p, to: 24, dur: 1.3, peak: 1, attack: 0.003 });
    this.tone(out, { type: 'triangle', freq: 150 * p, to: 38, dur: 0.35, peak: 0.7, attack: 0.002 });
    this.hiss(out, { filter: 'lowpass', freq: 2400, to: 180, q: 0.8, dur: 0.28, peak: 0.95, attack: 0.001 });
    this.hiss(out, { filter: 'lowpass', freq: 520, to: 90, q: 1, at: 0.05, dur: 1.4, peak: 0.6, attack: 0.05, flutter: 13 });
    for (let k = 0; k < 7; k++) this.hiss(out, { filter: 'bandpass', freq: 500 + 1300 * Math.random(), q: 3, at: 0.16 + 0.11 * k + 0.06 * Math.random(), dur: 0.05, peak: 0.34 * (1 - k / 9), attack: 0.002 });
  }

  /** A thrown body coming down on its back: a deep thud, the breath knocked out of it, and a few stones. */
  private slam(): void {
    this.layer('heavy-hit', 1.1, { rate: 0.62, wet: 0.35 });
    this.layer('thud', 1.1, { rate: 0.75, wet: 0.35 });
    this.layer('armor', 0.7, { rate: 0.75, at: 0.05, wet: 0.35 });
    this.thump(this.bus(0.3, 1.1), 125, 34, 0.55);
    const out = this.bus(0.35, 1.5);
    const p = vary(0.06);
    this.tone(out, { type: 'sine', freq: 105 * p, to: 30, dur: 0.6, peak: 1, attack: 0.003 });
    this.hiss(out, { filter: 'lowpass', freq: 1500, to: 160, q: 0.8, dur: 0.22, peak: 0.9, attack: 0.001 });
    this.hiss(out, { filter: 'lowpass', freq: 420, to: 110, q: 1, at: 0.04, dur: 0.6, peak: 0.4, attack: 0.04, flutter: 15 });
    for (let k = 0; k < 3; k++) this.hiss(out, { filter: 'bandpass', freq: 700 + 1200 * Math.random(), q: 3, at: 0.14 + 0.1 * k + 0.05 * Math.random(), dur: 0.05, peak: 0.24 * (1 - k / 5), attack: 0.002 });
  }

  /** A body caught: cloth and leather clapped together and dragged tight; with a Weapon, over the steel of its hook biting in. */
  private grab(by: 'hands' | 'weapon'): void {
    this.layer('armor', 0.9, { rate: 0.8, wet: 0.2 });
    this.layer(by === 'weapon' ? 'clang' : 'heavy-hit', 0.8, { rate: by === 'weapon' ? 0.75 : 0.95, wet: 0.25 });
    this.thump(this.bus(0.15, 0.75), 150, 52, 0.26);
    const out = this.bus(0.12, 1.3);
    const p = vary(0.06);
    this.tone(out, { freq: 170 * p, to: 70, dur: 0.16, peak: 0.8, attack: 0.002 });
    this.hiss(out, { filter: 'bandpass', freq: 900 * p, to: 500, q: 0.9, dur: 0.09, peak: 0.9, attack: 0.001 });
    this.hiss(out, { filter: 'bandpass', freq: 1500 * p, to: 700, q: 1.6, at: 0.07, dur: 0.24, peak: 0.35, attack: 0.05, flutter: 27 });
    if (by === 'weapon') this.ring(out, { base: 1150 * p, partials: STEEL.slice(0, 3), peak: 0.2, decay: 0.35 });
  }

  /** A body heaved away: a long strain of cloth and air, rising to the moment it goes. */
  private heave(): void {
    this.layer('swing', 1.2, { variant: 0, rate: 0.62, at: 0.1, wet: 0.25 });
    this.thump(this.bus(0.2, 0.7), 105, 40, 0.4, 0.22);
    const out = this.bus(0.12, 1.2);
    this.hiss(out, { filter: 'bandpass', freq: 190 * vary(0.06), to: 900, q: 1.1, dur: 0.42, peak: 0.85, attack: 0.28 });
    this.tone(out, { freq: 62, to: 110, glide: 0.3, dur: 0.38, peak: 0.45, attack: 0.2 });
  }

  /** A hook about to reach: a scrape of steel drawn back, rising for the 0.2 s of its tell to two hard, high notes a fourth apart, like no swing's sound. */
  private hookTell(): void {
    const out = this.bus(0.25, 1.3);
    this.hiss(out, { filter: 'bandpass', freq: 900, to: 4800, q: 4, dur: 0.24, peak: 0.6, attack: 0.16, flutter: 38 });
    this.tone(out, { type: 'sawtooth', freq: 220, to: 660, glide: 0.2, dur: 0.24, peak: 0.16, attack: 0.1 });
    for (const [at, base] of [[0.17, 1320], [0.24, 1760]] as const) {
      this.tone(out, { type: 'triangle', freq: base, at, dur: 0.3, peak: 0.35, attack: 0.003 });
      this.ring(out, { base, partials: STEEL.slice(0, 3), at, peak: 0.2, decay: 0.45 });
    }
  }

  /** Cards fanned out in the hand: a riffle of stiff paper, quick and rising. */
  private fanOut(): void {
    const out = this.bus(0.12, 1);
    for (let k = 0; k < 9; k++) {
      this.hiss(out, { filter: 'bandpass', freq: (1900 + 230 * k) * vary(0.06), q: 1.6, at: 0.022 * k, dur: 0.018, peak: 0.55, attack: 0.001 });
      this.tone(out, { type: 'triangle', freq: 420 + 45 * k, to: 260, at: 0.022 * k, dur: 0.02, peak: 0.12, attack: 0.001 });
    }
  }

  /** A blade drawn back for a dash: thin steel singing up to a held note, over a breath drawn in. */
  private dashTell(): void {
    const out = this.bus(0.25, 0.9);
    this.hiss(out, { filter: 'bandpass', freq: 500, to: 2600, q: 2.5, dur: 0.52, peak: 0.4, attack: 0.44 });
    this.tone(out, { type: 'triangle', freq: 660, to: 1980, glide: 0.5, dur: 0.55, peak: 0.16, attack: 0.36 });
    this.ring(out, { base: 1980, partials: STEEL.slice(0, 2), at: 0.4, peak: 0.12, decay: 0.3 });
  }

  /** ...and let go: a long tear of air, falling away as its wielder passes. */
  private dashOff(): void {
    this.layer('swing', 1.3, { variant: 0, rate: 0.75, wet: 0.35 });
    this.layer('swing', 1, { variant: 2, rate: 1.35, at: 0.02, wet: 0.35 });
    this.layer('parry', 0.4, { rate: 1.5, wet: 0.5 });
    this.thump(this.bus(0.25, 1), 150, 36, 0.5);
    const out = this.bus(0.25, 1.4);
    const p = vary(0.05);
    this.hiss(out, { filter: 'bandpass', freq: 5200 * p, to: 900 * p, q: 1.4, dur: 0.42, peak: 0.95, attack: 0.02 });
    this.tone(out, { type: 'sine', freq: 190 * p, to: 58, dur: 0.3, peak: 0.6, attack: 0.004 });
    this.ring(out, { base: 2300 * p, partials: STEEL.slice(0, 2), peak: 0.1, decay: 0.4 });
  }

  /** `n` cards leaving the hand at once: one hard slash of air, each card snapped off a hair after the last and fluttering away. */
  private throwFan(n: number): void {
    this.layer('swing', 1.2, { variant: 2, rate: 1.25, wet: 0.25 });
    this.layer('swing', 1, { variant: 1, rate: 1, at: 0.03, wet: 0.25 });
    this.thump(this.bus(0.15, 0.6), 170, 55, 0.24);
    const out = this.bus(0.15, 1.5);
    const p = vary(0.05);
    this.hiss(out, { filter: 'bandpass', freq: 1400 * p, to: 6200 * p, q: 1.6, dur: 0.2, peak: 0.95, attack: 0.02 });
    for (let k = 0; k < n; k++) {
      this.hiss(out, { filter: 'bandpass', freq: (3200 + 700 * k) * p, to: 7400, q: 5, at: 0.02 + 0.018 * k, dur: 0.3, peak: 0.45, attack: 0.02, flutter: 26 + 3 * k });
      this.hiss(out, { filter: 'bandpass', freq: (1800 + 250 * k) * p, q: 1.4, at: 0.018 * k, dur: 0.02, peak: 0.6, attack: 0.001 });
    }
  }

  /** HP drawn from a victim: a wet pull inwards, and one heartbeat as it arrives. */
  private drain(): void {
    this.layer('splatter', 0.7, { variant: 1, rate: 0.75, wet: 0.25 });
    this.thump(this.bus(0.2, 0.6), 95, 42, 0.24, 0.42);
    const out = this.bus(0.2, 0.9);
    this.hiss(out, { filter: 'bandpass', freq: 300, to: 1300 * vary(0.08), q: 4, dur: 0.42, peak: 0.5, attack: 0.34 });
    this.tone(out, { type: 'sine', freq: 82, to: 44, at: 0.42, dur: 0.18, peak: 0.6, attack: 0.005 });
  }

  /** Too little Rage: two dull, damped knocks, the second lower. */
  private denied(): void {
    const out = this.bus(0.05, 0.6);
    this.tone(out, { type: 'triangle', freq: 170, to: 120, dur: 0.08, peak: 0.4, attack: 0.002 });
    this.tone(out, { type: 'triangle', freq: 125, to: 85, at: 0.09, dur: 0.1, peak: 0.4, attack: 0.002 });
  }

  private armed(): void {
    this.layer('parry', 0.55, { rate: 1.2, at: 0.05, wet: 0.5 });
    this.thump(this.bus(0.25, 0.6), 110, 48, 0.32);
    const out = this.bus(0.3, 0.85);
    const p = vary(0.04);
    // The blade drawn back: a quick, rising hiss.
    this.hiss(out, { filter: 'bandpass', freq: 1800 * p, to: 5200 * p, q: 5, dur: 0.18, peak: 0.35, attack: 0.1 });
    // The shimmer: two partials of steel gliding up a fifth, the second a little behind.
    this.tone(out, { type: 'sine', freq: 1100 * p, to: 1650 * p, glide: 0.3, dur: 0.4, peak: 0.16, attack: 0.02 });
    this.tone(out, { type: 'sine', freq: 1100 * p * 1.007, to: 1650 * p * 1.007, glide: 0.3, dur: 0.32, peak: 0.08, attack: 0.02 });
    this.tone(out, { type: 'triangle', freq: 2310 * p, to: 3465 * p, glide: 0.3, at: 0.03, dur: 0.36, peak: 0.07, attack: 0.02 });
    this.ring(out, { base: 1650 * p, partials: STEEL.slice(0, 3), at: 0.28, peak: 0.07, decay: 0.3, attack: 0.01 });
  }

  /**
   * One turn of a Whirlwind's Spin: a broad whoosh of a body-length blade past the ears, higher and louder turn by turn
   * (0.8x to 1.3x pitch), lower for a heavier Weapon.
   */
  private whirlwindTurn(cue: WhirlwindTurnCue): void {
    // The first turn bursts out of the hold; every one of them carries a real blade's whoosh.
    if (cue.turn === 0) {
      this.layer('swing', 1.3, { variant: 0, rate: 0.6, wet: 0.35 });
      this.thump(this.bus(0.3, 1.1), 140, 34, 0.6);
    }
    this.layer('swing', 0.8 + 0.4 * (cue.turn / Math.max(1, cue.of - 1)), { variant: cue.weight > 0.5 ? 0 : 1, rate: 0.8 + 0.45 * (cue.turn / Math.max(1, cue.of - 1)), wet: 0.2 });
    const r = cue.turn / Math.max(1, cue.of - 1);
    const w = cue.weight;
    const pitch = (0.8 + 0.5 * r) * (1 - 0.35 * w) * vary(0.04);
    const dur = 0.3;
    const out = this.bus(0.12, 1.5 * (0.55 + 0.45 * r));
    this.hiss(out, { filter: 'bandpass', freq: 280 * pitch, to: 1300 * pitch, q: 1.3, dur, peak: 0.6 + 0.2 * w, attack: dur * 0.5 });
    this.hiss(out, { filter: 'bandpass', freq: 1300 * pitch, to: 3200 * pitch, q: 8, dur: dur * 0.85, peak: 0.28 * (1 - 0.6 * w), attack: dur * 0.55 });
    this.hiss(out, { filter: 'lowpass', freq: 240, to: 480, q: 0.8, dur: dur * 1.1, peak: 0.3 + 0.3 * w, attack: dur * 0.45 });
  }

  /** A flail's spikes biting: a short crunch of points going in, over the blow itself. */
  private spikes(strength: number): void {
    const out = this.bus(0.15, 0.6 + 0.4 * strength);
    for (const [at, peak] of [[0, 0.7], [0.007, 0.5], [0.016, 0.4]] as const) {
      this.hiss(out, { filter: 'bandpass', freq: 2600 * vary(0.15), q: 3, at, dur: 0.03, peak, attack: 0.001 });
    }
    this.hiss(out, { filter: 'bandpass', freq: 1100 * vary(0.1), to: 500, q: 1.6, at: 0.004, dur: 0.1, peak: 0.45 * strength, attack: 0.002, flutter: 45 });
  }

  /** A flail's chain rattling as its blow is stopped (a Block, a Wall): a quick run of small iron links knocking, fading. */
  private rattle(strength: number): void {
    const out = this.bus(0.25, RATTLE_LEVEL * (0.5 + 0.5 * strength));
    for (let k = 0; k < 7; k++) {
      const at = 0.012 + k * 0.022 * vary(0.3);
      const peak = 0.45 * 0.78 ** k;
      this.hiss(out, { filter: 'bandpass', freq: 3400 * vary(0.2), q: 6, at, dur: 0.025, peak, attack: 0.001 });
      this.tone(out, { freq: 2300 * vary(0.12), at, dur: 0.05, peak: peak * 0.18, attack: 0.001 });
    }
  }

  private chamber(): void {
    const out = this.bus(0.45, 1);
    const base = 980 * vary(0.06);
    // Two clashes, a heartbeat apart: the counter meeting the blow and turning it.
    this.hiss(out, { filter: 'highpass', freq: 3500, q: 0.7, dur: 0.035, peak: 0.9, attack: 0.001 });
    this.ring(out, { base, partials: STEEL, peak: 0.2, decay: 1.1 });
    this.hiss(out, { filter: 'highpass', freq: 4200, q: 0.7, at: 0.07, dur: 0.03, peak: 0.6, attack: 0.001 });
    this.ring(out, { base: base * 1.5, partials: STEEL, at: 0.07, peak: 0.16, decay: 1.3 });
    // The blade sliding along the other's edge.
    this.hiss(out, { filter: 'bandpass', freq: 2800, to: 7500, q: 7, at: 0.05, dur: 0.38, peak: 0.45, attack: 0.08, flutter: 55 });
  }

  /**
   * The view flying to the Soldier a fallen Player will take over, over `seconds`: wind rising as it climbs, a low swell under it,
   * a faster rush as it dives in, and a soft chime as it lands.
   */
  private takeover(seconds: number): void {
    const d = Math.max(0.5, seconds);
    const out = this.bus(0.35, 1.2, [-0.4, 0.4], d);
    this.hiss(out, { filter: 'bandpass', freq: 200, to: 900, q: 1.2, dur: d * 0.75, peak: 0.3, attack: d * 0.4, flutter: 3 });
    this.tone(out, { type: 'sine', freq: 60, to: 95, dur: d, peak: 0.18, attack: d * 0.5 });
    this.hiss(out, { filter: 'bandpass', freq: 500, to: 2600, q: 1.4, at: d * 0.6, dur: d * 0.42, peak: 0.45, attack: d * 0.3 });
    this.tone(out, { type: 'triangle', freq: 660, at: d - 0.05, dur: 0.7, peak: 0.08, attack: 0.01 });
    this.tone(out, { type: 'sine', freq: 990, at: d - 0.03, dur: 0.6, peak: 0.05, attack: 0.01 });
  }

  private feint(): void {
    const out = this.bus(0.05, 1);
    this.hiss(out, { filter: 'bandpass', freq: 900 * vary(0.1), to: 500, q: 1.5, dur: 0.09, peak: 0.6, attack: 0.02 });
  }

  private sheathe(cue: SheatheCue): void {
    const w = cue.weight;
    const p = (1 - 0.3 * w) * vary(0.06);
    const dur = 0.2 + 0.08 * w;
    const out = this.bus(0.15, 0.7);
    // Steel sliding in: a narrow scrape falling as the blade goes home.
    this.hiss(out, { filter: 'bandpass', freq: 4200 * p, to: 2200 * p, q: 8, dur, peak: 0.4, attack: 0.03, flutter: 40 });
    // Seated: a soft knock and a short, damped ring.
    this.tone(out, { freq: 180 * p, to: 90, at: dur * 0.9, dur: 0.08, peak: 0.35, attack: 0.002 });
    this.ring(out, { base: 1100 * p, partials: STEEL.slice(0, 2), at: dur * 0.9, peak: 0.05, decay: 0.25 });
  }

  private draw(cue: DrawCue): void {
    const w = cue.weight;
    const p = (1 - 0.3 * w) * vary(0.06);
    const dur = 0.24 + 0.08 * w;
    const out = this.bus(0.25, 0.8);
    // Steel sliding out: a scrape rising and brightening as the blade clears the slot.
    this.hiss(out, { filter: 'bandpass', freq: 2600 * p, to: 7000 * p, q: 7, dur, peak: 0.45, attack: dur * 0.6, flutter: 45 });
    // Clear of it: the blade rings on.
    this.ring(out, { base: 1500 * p, partials: STEEL, at: dur * 0.85, peak: 0.07, decay: 0.9, attack: 0.008 });
  }

  private wallStrike(cue: WallStrikeCue): void {
    const s = cue.strength;
    const out = this.bus(0.3, 0.5 + 0.5 * s);
    this.knock(out, cue.surface, s);
    // The blade answering: a short, damped ring.
    this.ring(out, { base: 880 * vary(0.06), partials: STEEL, peak: 0.12 * s, decay: 0.35 });
  }

  // --- Bodies and feet ---------------------------------------------------------------------

  private kick(): void {
    const out = this.bus(0.08, 1.2);
    this.hiss(out, { filter: 'bandpass', freq: 240 * vary(0.08), to: 750, q: 1.3, dur: 0.17, peak: 0.6, attack: 0.09 });
    this.hiss(out, { filter: 'highpass', freq: 2500, q: 0.7, dur: 0.07, peak: 0.15, attack: 0.03 });
  }

  private knockdown(): void {
    const out = this.bus(0.2, 1);
    // Driven off the feet: a heavy shove and a scuff.
    this.tone(out, { freq: 75, to: 36, dur: 0.35, peak: 0.8, attack: 0.004 });
    this.hiss(out, { filter: 'bandpass', freq: 1200, to: 400, q: 0.9, at: 0.05, dur: 0.3, peak: 0.25, attack: 0.03 });
  }

  /**
   * A Knockdown resisted (Buckler Rim): the boots set firm (a short, tight stomp, no scuff or slide) under a bright ring of the shield's rim,
   * rising a fourth to a gold shimmer, so it reads as the opposite of a Knockdown's heavy shove.
   */
  private resist(): void {
    const out = this.bus(0.35, 1.1);
    const p = vary(0.03);
    // The stomp: feet planted.
    this.tone(out, { freq: 120 * p, to: 70, dur: 0.12, peak: 0.7, attack: 0.002 });
    this.hiss(out, { filter: 'lowpass', freq: 600, q: 1, dur: 0.06, peak: 0.4, attack: 0.001 });
    // The rim's ring: a crack of contact, then bright steel.
    this.hiss(out, { filter: 'highpass', freq: 4200, q: 0.7, dur: 0.03, peak: 0.6, attack: 0.001 });
    this.ring(out, { base: 1320 * p, partials: STEEL, peak: 0.16, decay: 1.2 });
    // The shimmer, gliding up a fourth.
    this.tone(out, { type: 'triangle', freq: 1760 * p, to: 2350 * p, glide: 0.12, at: 0.04, dur: 0.45, peak: 0.1, attack: 0.01 });
    this.tone(out, { type: 'sine', freq: 2640 * p, to: 3520 * p, glide: 0.12, at: 0.06, dur: 0.4, peak: 0.06, attack: 0.01 });
  }

  private bodyFall(cue: BodyFallCue): void {
    const out = this.bus(0.25, 1);
    this.tone(out, { freq: 85 * vary(0.08), to: 34, dur: 0.38, peak: 0.95, attack: 0.005 });
    this.knock(out, cue.surface, 0.9);
    // Limbs and kit settling a moment later.
    this.knock(out, cue.surface, 0.35, 0.11);
  }

  private jump(surface: Surface): void {
    const out = this.bus(0.05, 0.6);
    this.footfall(out, surface, 0.6);
    this.hiss(out, { filter: 'bandpass', freq: 500, to: 1100, q: 1, dur: 0.18, peak: 0.3, attack: 0.05 });
  }

  private land(cue: LandCue): void {
    const s = cue.strength;
    const out = this.bus(0.2, 0.5 + 0.5 * s);
    this.footfall(out, cue.surface, 1);
    this.tone(out, { freq: 95 * vary(0.08), to: 36, dur: 0.22 + 0.15 * s, peak: 0.9 * s, attack: 0.005 });
    this.knock(out, cue.surface, s);
  }

  /**
   * A footstep (docs/plans/footsteps.md), the same on any floor; its level and place come from `footstepHearing`. The stand-in while the
   * recorded footfalls load (`stepClip`): a heel and a toe for a walk, a harder strike with a rattle of kit for a run, a soft roll of the foot
   * and cloth for a crouch, a scrape for a scuff. The left foot is a shade higher than the right, so a walk has a gait to it.
   */
  private footstep(cue: FootstepCue): void {
    const scuff = cue.stride < (this.hearing?.steps.scuff ?? 0);
    const out = this.bus(0.08, 1);
    const p = vary(0.08) * (cue.foot === 'left' ? 1.04 : 1);
    if (scuff) {
      this.hiss(out, { filter: 'bandpass', freq: 1500 * p, to: 700, q: 1.2, dur: 0.11, peak: 0.5, attack: 0.012 });
      return;
    }
    switch (cue.pace) {
      case 'crouch':
        this.hiss(out, { filter: 'lowpass', freq: 650 * p, q: 0.7, dur: 0.14, peak: 0.7, attack: 0.025 });
        this.hiss(out, { filter: 'bandpass', freq: 2600 * p, q: 0.8, at: 0.02, dur: 0.11, peak: 0.15, attack: 0.03 });
        break;
      case 'walk':
        // Heel, then toe.
        this.tone(out, { freq: 125 * p, to: 70, dur: 0.07, peak: 0.55, attack: 0.002 });
        this.hiss(out, { filter: 'bandpass', freq: 900 * p, q: 1.2, dur: 0.05, peak: 0.55, attack: 0.002 });
        this.hiss(out, { filter: 'highpass', freq: 2200 * p, q: 0.8, at: 0.05, dur: 0.035, peak: 0.2, attack: 0.002 });
        break;
      case 'run':
        this.tone(out, { freq: 105 * p, to: 55, dur: 0.08, peak: 0.85, attack: 0.001 });
        this.hiss(out, { filter: 'bandpass', freq: 1200 * p, q: 1, dur: 0.045, peak: 0.75, attack: 0.001 });
        // Kit jolting with the stride.
        this.hiss(out, { filter: 'highpass', freq: 4200, q: 0.7, at: 0.015, dur: 0.06, peak: 0.12, attack: 0.004 });
        break;
    }
  }

  /** Plays `cue`'s recorded footfall (`stepSound`), with the armour layer over it; false when its clip has not loaded. */
  private stepClip(cue: FootstepCue): boolean {
    const steps = this.hearing?.steps;
    const s = steps && stepSound(cue, steps);
    if (!s) return false;
    const f = steps.footing;
    const level = s.level * varyDb(f.levelJitter);
    if (!this.oneOf(s.clips, s.rate * vary(f.jitter), level, s.muffle, 0)) return false;
    if (s.armour) this.oneOf(s.armour.clips, s.armour.rate * vary(2 * f.jitter), level * s.armour.level, s.muffle, ARMOUR_LAG);
    return true;
  }

  /** One of `clips` (never the one this list played last), at `rate` and `level`, low-passed to `muffle` Hz; false if it has not loaded. */
  private oneOf(clips: readonly string[], rate: number, level: number, muffle: number | null, at: number): boolean {
    const ctx = this.ctx!;
    const last = this.lastLine.get(clips);
    const fresh = clips.length > 1 && last !== undefined ? clips.filter((c) => c !== last) : clips;
    const name = pick(fresh);
    const buffer = this.clips.get(voiceFile(name));
    if (!buffer) return false;
    this.lastLine.set(clips, name);
    const r = rate * this.deepen;
    const out = this.bus(STEP_WET, level, 0, buffer.duration / r);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = r;
    if (muffle !== null) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = muffle;
      src.connect(lp).connect(out);
    } else src.connect(out);
    src.start(ctx.currentTime + at * this.stretch);
    return true;
  }

  /** A blow lands: the steps duck to `audio.steps.duck.gain` at once and come back over its `seconds`, so in a fight the fight is heard. */
  private duckSteps(): void {
    const duck = this.hearing?.steps.duck;
    const ctx = this.ctx;
    if (!duck || !ctx || !this.stepsDry || !this.stepsWet) return;
    const t = ctx.currentTime;
    for (const g of [this.stepsDry, this.stepsWet]) {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(duck.gain, t + DUCK_ATTACK);
      g.gain.setTargetAtTime(1, t + DUCK_ATTACK, (duck.seconds * this.stretch) / 3);
    }
  }

  /** A foot coming down on `surface`. */
  private footfall(out: AudioNode, surface: Surface, level: number): void {
    const p = vary(0.15);
    switch (surface) {
      case 'wood':
        this.hiss(out, { filter: 'bandpass', freq: 520 * p, q: 2.5, dur: 0.06, peak: 0.9 * level, attack: 0.002 });
        this.tone(out, { freq: 150 * p, to: 90, dur: 0.07, peak: 0.6 * level });
        break;
      case 'stone':
        this.hiss(out, { filter: 'highpass', freq: 2400 * p, q: 0.8, dur: 0.04, peak: 0.6 * level, attack: 0.001 });
        this.tone(out, { freq: 110 * p, to: 70, dur: 0.06, peak: 0.6 * level });
        break;
      case 'metal':
        this.hiss(out, { filter: 'bandpass', freq: 1600 * p, q: 3, dur: 0.04, peak: 0.6 * level, attack: 0.001 });
        this.ring(out, { base: 340 * p, partials: STEEL, peak: 0.12 * level, decay: 0.18 });
        break;
      case 'snow':
        // A crunch: a few tiny grains of compacting snow.
        for (let i = 0; i < 5; i++) {
          this.hiss(out, { filter: 'bandpass', freq: (1800 + Math.random() * 2200) * p, q: 2, at: i * 0.016 + Math.random() * 0.01, dur: 0.03, peak: 0.6 * level, attack: 0.002 });
        }
        this.hiss(out, { filter: 'lowpass', freq: 700, q: 0.7, dur: 0.1, peak: 0.4 * level, attack: 0.005 });
        break;
    }
  }

  /** Something heavy striking `surface`: a knock in the floor's or Wall's own voice. */
  private knock(out: AudioNode, surface: Surface, s: number, at = 0): void {
    const p = vary(0.08);
    switch (surface) {
      case 'wood':
        this.tone(out, { type: 'triangle', freq: 210 * p, to: 95, at, dur: 0.14, peak: 0.6 * s });
        this.hiss(out, { filter: 'bandpass', freq: 300 * p, q: 3, at, dur: 0.16, peak: 0.7 * s, attack: 0.003 });
        break;
      case 'stone':
        this.tone(out, { freq: 160 * p, to: 65, at, dur: 0.12, peak: 0.6 * s });
        this.hiss(out, { filter: 'bandpass', freq: 1700 * p, q: 1.2, at, dur: 0.07, peak: 0.45 * s, attack: 0.002 });
        break;
      case 'metal':
        this.hiss(out, { filter: 'bandpass', freq: 1200 * p, q: 2, at, dur: 0.05, peak: 0.6 * s, attack: 0.001 });
        this.ring(out, { base: 190 * p, partials: STEEL, at, peak: 0.2 * s, decay: 0.5 });
        break;
      case 'snow':
        this.hiss(out, { filter: 'lowpass', freq: 600 * p, q: 0.8, at, dur: 0.18, peak: 0.7 * s, attack: 0.006 });
        break;
    }
  }

  private death(cue: DeathCue): void {
    switch (cue.cause) {
      case 'Hit':
      case 'Fall': {
        const out = this.bus(0.5, 1);
        // The final blow: a deep boom that the room carries, and a thin ringing in the ears.
        this.tone(out, { freq: 62, to: 28, dur: 1.4, peak: 1, attack: 0.008 });
        this.hiss(out, { filter: 'lowpass', freq: 900, to: 120, q: 0.9, dur: 0.9, peak: 0.6, attack: 0.01 });
        this.tone(out, { freq: 3150, dur: 1.8, peak: 0.035, attack: 0.25 });
        // The body crumpling a moment later.
        this.tone(out, { freq: 80, to: 32, at: 0.45, dur: 0.4, peak: 0.8, attack: 0.006 });
        this.hiss(out, { filter: 'bandpass', freq: 380, q: 1.5, at: 0.45, dur: 0.22, peak: 0.6, attack: 0.004 });
        break;
      }
      case 'Lava': {
        const out = this.bus(0.3, 1);
        if (cue.pit === 'spikes') {
          // The spikes: a wet, heavy thud, steel grating along steel, and a ring dying in the pit.
          this.hiss(out, { filter: 'lowpass', freq: 1400, to: 180, q: 1, dur: 0.22, peak: 1, attack: 0.002 });
          this.tone(out, { freq: 84, to: 34, dur: 0.5, peak: 0.9, attack: 0.004 });
          this.hiss(out, { filter: 'bandpass', freq: 2400, to: 900, q: 3, at: 0.05, dur: 0.4, peak: 0.45, attack: 0.01, flutter: 31 });
          this.tone(out, { freq: 610, to: 590, at: 0.02, dur: 0.9, peak: 0.12, attack: 0.002 });
          break;
        }
        if (cue.pit === 'water') {
          this.icySplash(out);
          break;
        }
        // A whoomp of flame and a long, crackling hiss.
        this.hiss(out, { filter: 'lowpass', freq: 200, to: 1800, q: 1, dur: 0.6, peak: 0.9, attack: 0.05 });
        this.hiss(out, { filter: 'highpass', freq: 3000, to: 5500, q: 0.7, at: 0.05, dur: 1.6, peak: 0.55, attack: 0.04, flutter: 23 });
        this.tone(out, { freq: 55, to: 35, dur: 1.2, peak: 0.6, attack: 0.05 });
        for (let i = 0; i < 6; i++) {
          this.hiss(out, { filter: 'highpass', freq: 5000, q: 1, at: 0.1 + Math.random() * 1.1, dur: 0.02, peak: 0.6, attack: 0.001 });
        }
        break;
      }
      case 'Water': {
        const out = this.bus(0.3, 1);
        // The splash, then bubbles rising.
        this.hiss(out, { filter: 'bandpass', freq: 2600, to: 450, q: 0.9, dur: 0.7, peak: 1, attack: 0.006 });
        this.tone(out, { freq: 90, to: 40, dur: 0.4, peak: 0.7, attack: 0.004 });
        for (let i = 0; i < 9; i++) {
          const f = 300 + Math.random() * 600;
          this.tone(out, { freq: f, to: f * 2.2, at: 0.25 + Math.random() * 0.9, dur: 0.06, peak: 0.18, attack: 0.004 });
        }
        break;
      }
    }
  }

  /** Black water closing over a Fighter: the ice on it cracks, a deep splash with little spray, and a few slow bubbles under it. */
  private icySplash(out: AudioNode): void {
    for (const [at, freq] of [[0, 4200], [0.03, 3100], [0.11, 5200], [0.19, 2700]] as const) {
      this.hiss(out, { filter: 'bandpass', freq: freq * vary(0.08), q: 4, at, dur: 0.05, peak: 0.7, attack: 0.001 });
      this.tone(out, { freq: freq / 2, to: freq / 2.3, at, dur: 0.16, peak: 0.07, attack: 0.001 });
    }
    this.hiss(out, { filter: 'lowpass', freq: 1500, to: 220, q: 0.9, at: 0.02, dur: 0.9, peak: 1, attack: 0.008 });
    this.tone(out, { freq: 78, to: 30, dur: 0.7, peak: 0.9, attack: 0.005 });
    for (let i = 0; i < 6; i++) {
      const f = 150 + Math.random() * 260;
      this.tone(out, { freq: f, to: f * 1.9, at: 0.5 + Math.random() * 1.2, dur: 0.09, peak: 0.2, attack: 0.006 });
    }
  }

  // --- Daggers ------------------------------------------------------------------------------

  /** A Throwable leaves the hand: a dagger's whoosh fluttering with its spin; a Spear's lower, longer and heavier, with no spin; a Fuma's a broad whirl. */
  private throwDagger(look?: FlungLook): void {
    if (look === 'spear' || look === 'hook') {
      const out = this.bus(0.1, 1.5);
      const p = vary(0.06);
      this.hiss(out, { filter: 'bandpass', freq: 500 * p, to: 1900 * p, q: 2.2, dur: 0.3, peak: 0.7, attack: 0.08 });
      this.hiss(out, { filter: 'lowpass', freq: 260, to: 520, q: 0.8, dur: 0.32, peak: 0.45, attack: 0.08 });
      return;
    }
    if (look === 'rocket') {
      // The cannon's thump, a rush of fire out of it, and the rocket's whistle climbing away.
      const out = this.bus(0.3, 1.5);
      const p = vary(0.05);
      this.tone(out, { freq: 170 * p, to: 42, dur: 0.3, peak: 1, attack: 0.002 });
      this.hiss(out, { filter: 'lowpass', freq: 1800, to: 260, q: 0.8, dur: 0.35, peak: 0.9, attack: 0.002 });
      this.hiss(out, { filter: 'bandpass', freq: 1600 * p, to: 4200, q: 1.6, at: 0.03, dur: 0.6, peak: 0.45, attack: 0.05, flutter: 34 });
      this.tone(out, { freq: 1300 * p, to: 3100 * p, at: 0.05, dur: 0.7, peak: 0.12, attack: 0.08 });
      return;
    }
    if (look === 'fuma') {
      const out = this.bus(0.1, 1.3);
      this.hiss(out, { filter: 'bandpass', freq: 900 * vary(0.06), to: 2400, q: 3, dur: 0.28, peak: 0.6, attack: 0.06, flutter: 24 });
      return;
    }
    const out = this.bus(0.08, 1.2);
    // A whoosh fluttering with the dagger's spin.
    this.hiss(out, { filter: 'bandpass', freq: 1700 * vary(0.08), to: 4800, q: 4, dur: 0.22, peak: 0.6, attack: 0.05, flutter: 26 });
  }

  /**
   * A Fuma in flight: one short stretch of its whirr, a fluttering hum as its four blades cut the air (cues come every few Ticks, so it loops while it
   * flies). `spinUp` (0..1): still spinning up in the hand, the same whirr lower, slower and softer, rising to nearly its flight's as it speeds up.
   */
  private whirr(spinUp?: number): void {
    const up = spinUp ?? 1;
    const winding = spinUp !== undefined;
    const pitch = winding ? 0.5 + 0.3 * up : 1;
    const out = this.bus(0.1, winding ? 0.25 + 0.25 * up : 0.55);
    // Four blades at the Fuma's spin: a flutter of 16 a second in flight, slower while it spins up.
    const flutter = 16 * Math.max(0.35, up);
    this.hiss(out, { filter: 'bandpass', freq: 1300 * pitch * vary(0.04), q: 3.5, dur: 0.13, peak: 0.5, attack: 0.03, flutter });
    this.hiss(out, { filter: 'lowpass', freq: 420 * pitch, q: 0.8, dur: 0.13, peak: 0.3, attack: 0.03, flutter });
  }

  /** A short stretch of a fuse spitting sparks in the hand, or of a rocket's louder fizz as it flies (`flying`). */
  private fizz(flying: boolean): void {
    const out = this.bus(0.08, flying ? 0.7 : 0.4);
    this.hiss(out, { filter: 'highpass', freq: (flying ? 2600 : 4200) * vary(0.1), q: 0.8, dur: 0.14, peak: 0.45, attack: 0.02, flutter: 45 * vary(0.3) });
    if (flying) this.tone(out, { freq: 2700 * vary(0.04), to: 2500, dur: 0.13, peak: 0.08, attack: 0.03 });
    else for (let i = 0; i < 2; i++) this.hiss(out, { filter: 'bandpass', freq: 5200 * vary(0.3), q: 3, at: Math.random() * 0.1, dur: 0.012, peak: 0.6, attack: 0.001 });
  }

  /** A beat of a stuck card's countdown, `gone` (0..1) of the way through: a hard little beep over a tick, higher and louder as it runs out. */
  private countdown(gone: number): void {
    const out = this.bus(0.12, 0.7 + 0.6 * gone);
    const f = 980 * (1 + 0.6 * gone);
    this.tone(out, { type: 'square', freq: f, dur: 0.07, peak: 0.28, attack: 0.002 });
    this.tone(out, { freq: f * 2, dur: 0.09, peak: 0.35, attack: 0.002 });
    this.hiss(out, { filter: 'bandpass', freq: 5200, q: 2, dur: 0.012, peak: 0.5, attack: 0.001 });
  }

  /** A firework shell goes off: a sharp crack over a deep boom that rolls away, then its small shells popping and a long shower of crackles dying out. */
  private shellBurst(): void {
    const out = this.bus(0.55, 1.7);
    this.hiss(out, { filter: 'highpass', freq: 1800, q: 0.7, dur: 0.06, peak: 1, attack: 0.001 });
    this.tone(out, { freq: 130 * vary(0.06), to: 28, dur: 0.75, peak: 1, attack: 0.002 });
    this.hiss(out, { filter: 'lowpass', freq: 1500, to: 120, q: 0.7, dur: 0.95, peak: 1, attack: 0.002 });
    // The small shells (`render/fireworks.ts` lights them as they are heard).
    for (let i = 0; i < 9; i++) {
      const at = 0.24 + 0.085 * i + Math.random() * 0.05;
      this.hiss(out, { filter: 'bandpass', freq: 1500 * vary(0.4), q: 0.9, at, dur: 0.07, peak: 0.55, attack: 0.001 });
      this.tone(out, { freq: 260 * vary(0.3), to: 80, at, dur: 0.08, peak: 0.3, attack: 0.001 });
    }
    // Crackles, thinning out.
    for (let i = 0; i < 34; i++) {
      const u = Math.random();
      const at = 0.35 + 1.9 * u * Math.sqrt(u);
      this.hiss(out, { filter: 'bandpass', freq: 5200 * vary(0.45), q: 2, at, dur: 0.014, peak: 0.5 * (1 - 0.6 * u), attack: 0.001 });
    }
  }

  /** A Fuma strikes a Wall or the floor (synthesised until the clang has loaded, and always in snow): a crack of steel and its ring; in snow a soft thump. */
  private fumaStrike(cue: FumaStrikeCue): void {
    const lodge = !!cue.lodge;
    const out = this.bus(0.3, lodge ? 1 : 0.75);
    if (cue.surface === 'snow') {
      this.hiss(out, { filter: 'lowpass', freq: lodge ? 700 : 1000, q: 0.7, dur: lodge ? 0.14 : 0.09, peak: 0.6, attack: 0.003 });
      return;
    }
    this.hiss(out, { filter: 'highpass', freq: lodge ? 2200 : 3500, q: 0.7, dur: 0.04, peak: 0.8, attack: 0.001 });
    this.ring(out, { base: (lodge ? 1100 : 1800) * vary(0.06), partials: STEEL.slice(0, 3), peak: lodge ? 0.2 : 0.15, decay: lodge ? 0.6 : 0.4 });
  }

  /** Under a Fuma's strike: off a bounce, the Ricochet's whirr away; lodged, a deep knock and the star quivering where it stands. */
  private fumaStrikeTail(cue: FumaStrikeCue): void {
    if (!cue.lodge) return this.ricochet();
    const out = this.bus(0.2, 0.9);
    this.tone(out, { freq: 150 * vary(0.06), to: 55, dur: 0.18, peak: 0.7 });
    this.hiss(out, { filter: 'bandpass', freq: 650, q: 2.5, dur: 0.07, peak: 0.6, attack: 0.001 });
    // Quivering: a ring wobbling as the blade shudders, dying away.
    this.ring(out, { base: (cue.surface === 'metal' ? 1500 : 620) * vary(0.05), partials: STEEL.slice(0, 2), at: 0.02, peak: 0.09, decay: 0.7 });
    this.hiss(out, { filter: 'bandpass', freq: 900, q: 4, at: 0.02, dur: 0.45, peak: 0.12, attack: 0.01, flutter: 22 });
  }

  /** A body scraping along the floor: a low, rough hiss. */
  private drag(): void {
    const out = this.bus(0.12, 0.6);
    this.hiss(out, { filter: 'bandpass', freq: 420 * vary(0.15), q: 1.1, dur: 0.24, peak: 0.55, attack: 0.05, flutter: 30 * vary(0.2) });
  }

  private clink(look?: FlungLook): void {
    if (look === 'card') {
      // Stiff paper slapped aside, fluttering off.
      const out = this.bus(0.2, 0.9);
      this.hiss(out, { filter: 'bandpass', freq: 2100 * vary(0.08), q: 1.1, dur: 0.035, peak: 0.9, attack: 0.001 });
      this.tone(out, { type: 'triangle', freq: 340 * vary(0.06), to: 160, dur: 0.05, peak: 0.35, attack: 0.001 });
      this.hiss(out, { filter: 'bandpass', freq: 2600 * vary(0.08), to: 1500, q: 2.5, at: 0.04, dur: 0.35, peak: 0.3, attack: 0.02, flutter: 24 * vary(0.2) });
      return;
    }
    if (look) {
      // A Spear or a Fuma on a shield, or an iron hook: a heavy clank and the shield's boom.
      const out = this.bus(0.3, 0.9);
      this.hiss(out, { filter: 'highpass', freq: 3000, q: 0.7, dur: 0.04, peak: 0.8, attack: 0.001 });
      this.ring(out, { base: (look === 'spear' ? 900 : 1500) * vary(0.06), partials: STEEL.slice(0, 3), peak: 0.18, decay: 0.5 });
      this.tone(out, { freq: 170, to: 70, dur: 0.14, peak: 0.6 });
      return;
    }
    const out = this.bus(0.3, 0.6);
    this.hiss(out, { filter: 'highpass', freq: 5000, q: 0.7, dur: 0.025, peak: 0.6, attack: 0.001 });
    this.ring(out, { base: 2100 * vary(0.06), partials: STEEL.slice(0, 3), peak: 0.15, decay: 0.35 });
  }

  private ricochet(): void {
    const pan = Math.random() < 0.5 ? -0.5 : 0.5;
    const out = this.bus(0.35, 0.8, [0, pan], 0.6);
    // The spinning blade whirring off, falling in pitch as it goes, and a thin whine of steel set ringing by the Block.
    this.hiss(out, { filter: 'bandpass', freq: 3200 * vary(0.1), to: 1300, q: 5, at: 0.02, dur: 0.6, peak: 0.4, attack: 0.03, flutter: 18 * vary(0.2) });
    this.tone(out, { freq: 3400 * vary(0.06), to: 2300, at: 0.01, dur: 0.45, peak: 0.05 });
  }

  private clatter(cue: ClatterCue): void {
    const out = this.bus(0.2, 0.55);
    if (cue.surface === 'snow') {
      this.hiss(out, { filter: 'lowpass', freq: 1100, q: 0.7, dur: 0.08, peak: 0.4, attack: 0.003 });
      return;
    }
    // Two or three quick bounces, each a tick of steel on the floor, then a short ring.
    const bounces = 2 + Math.floor(Math.random() * 2);
    let at = 0;
    for (let i = 0; i < bounces; i++) {
      const level = 1 - i * 0.35;
      this.hiss(out, { filter: 'bandpass', freq: 3800 * vary(0.15), q: 2, at, dur: 0.02, peak: 0.5 * level, attack: 0.001 });
      this.ring(out, { base: 1900 * vary(0.08), partials: STEEL.slice(0, 2), at, peak: 0.06 * level, decay: 0.18 });
      at += 0.07 * (1 - i * 0.3) * vary(0.2);
    }
  }

  /** A Weapon coming down: a heavy first knock on the floor, its steel jangling, then a few quicker bounces and a rattle as it settles. */
  private weaponClatter(cue: ClatterCue, weight: number): void {
    const out = this.bus(0.3, 0.9);
    if (cue.surface === 'snow') {
      this.hiss(out, { filter: 'lowpass', freq: 800, q: 0.7, dur: 0.14, peak: 0.6, attack: 0.004 });
      this.ring(out, { base: 1100 * vary(0.06), partials: STEEL.slice(0, 2), peak: 0.03, decay: 0.2 });
      return;
    }
    this.knock(out, cue.surface, 0.45 + 0.35 * weight);
    const base = 1250 * (1 - 0.35 * weight) * vary(0.05);
    let at = 0;
    for (const [k, level] of [1, 0.65, 0.42, 0.26, 0.15].entries()) {
      this.hiss(out, { filter: 'bandpass', freq: 3400 * vary(0.15), q: 1.5, at, dur: 0.03, peak: 0.6 * level, attack: 0.001 });
      this.ring(out, { base: base * (1 + 0.13 * k) * vary(0.05), partials: STEEL, at, peak: 0.13 * level, decay: k === 0 ? 0.7 : 0.35 });
      at += [0.13, 0.09, 0.06, 0.045, 0][k]! * vary(0.15);
    }
  }

  /** A Weapon struck from the hand: a hard crack, a long bright clang that rings on, and the steel whirring away as it turns. */
  private disarm(cue: DisarmCue): void {
    const out = this.bus(0.45, 1.05);
    const base = 1180 * (1 - 0.3 * cue.weight) * vary(0.04);
    this.hiss(out, { filter: 'highpass', freq: 3800, q: 0.7, dur: 0.04, peak: 0.9, attack: 0.001 });
    this.tone(out, { freq: 210, to: 90, dur: 0.1, peak: 0.45, attack: 0.001 });
    this.ring(out, { base, partials: STEEL, peak: 0.24, decay: 1.9 });
    this.ring(out, { base: base * 1.5, partials: STEEL.slice(0, 3), at: 0.03, peak: 0.1, decay: 1.5 });
    this.hiss(out, { filter: 'bandpass', freq: 2400 * vary(0.08), to: 1100, q: 5, at: 0.06, dur: 0.5, peak: 0.35, attack: 0.04, flutter: 9 });
  }

  /** Blades grinding in a Bind: a clash, then a rasp of steel climbing in pitch until the Weapon is torn away. */
  private bind(cue: BindCue): void {
    const out = this.bus(0.3, 0.9);
    const base = 760 * (1 - 0.25 * cue.weight) * vary(0.04);
    this.ring(out, { base, partials: STEEL.slice(0, 3), peak: 0.16, decay: 0.5 });
    this.hiss(out, { filter: 'bandpass', freq: 1500 * vary(0.06), to: 4200, q: 6, dur: cue.seconds + 0.12, peak: 0.7, attack: 0.05, flutter: 34 });
    this.hiss(out, { filter: 'bandpass', freq: 620, to: 1500, q: 4, dur: cue.seconds + 0.12, peak: 0.4, attack: 0.08, flutter: 21 });
  }

  private thunk(cue: ThunkCue): void {
    if (cue.look === 'card') {
      // A card's edge in wood or stone, or its flat on the floor: a tick of stiff paper.
      const out = this.bus(0.12, 0.6);
      this.hiss(out, { filter: 'bandpass', freq: (cue.surface === 'snow' ? 900 : 2300) * vary(0.1), q: 1.3, dur: 0.03, peak: 0.6, attack: 0.001 });
      this.tone(out, { type: 'triangle', freq: 380 * vary(0.08), to: 180, dur: 0.035, peak: 0.25, attack: 0.001 });
      return;
    }
    const heavy = cue.look === 'spear';
    const out = this.bus(0.15, heavy ? 0.85 : 0.6);
    // A Spear's head driven in: a deeper knock under the dagger's.
    if (heavy && cue.surface !== 'snow') this.tone(out, { freq: 130 * vary(0.06), to: 55, dur: 0.16, peak: 0.6 });
    if (cue.surface === 'snow') {
      this.hiss(out, { filter: 'lowpass', freq: 900, q: 0.7, dur: 0.1, peak: 0.6, attack: 0.003 });
      return;
    }
    this.tone(out, { freq: 240 * vary(0.08), to: 110, dur: 0.1, peak: 0.6 });
    this.hiss(out, { filter: 'bandpass', freq: 750, q: 3, dur: 0.06, peak: 0.6, attack: 0.001 });
    // The dagger quivering where it stuck.
    this.ring(out, { base: cue.surface === 'metal' ? 1400 : 520, partials: STEEL.slice(0, 2), peak: 0.06, decay: 0.3 });
  }

  /** A Door: the latch and a dry creak of its hinges as it opens, or a heavy wooden thud as it falls shut. */
  private door(opens: boolean): void {
    const out = this.bus(0.35, 0.8);
    if (opens) {
      this.hiss(out, { filter: 'bandpass', freq: 1900 * vary(0.1), q: 4, dur: 0.03, peak: 0.4, attack: 0.001 });
      this.hiss(out, { filter: 'bandpass', freq: 520 * vary(0.12), to: 880, q: 9, at: 0.04, dur: 0.4, peak: 0.7, attack: 0.06, flutter: 38 });
      return;
    }
    this.tone(out, { freq: 120 * vary(0.06), to: 48, dur: 0.22, peak: 0.7, attack: 0.002 });
    this.hiss(out, { filter: 'bandpass', freq: 620, q: 1.5, dur: 0.09, peak: 0.6, attack: 0.001 });
  }

  /** Two items combined: a hammer on an anvil, then a shimmer rising (made) or a crack and a falling thud (both lost). */
  private forge(failed: boolean): void {
    const out = this.bus(0.35, 0.85);
    // The hammer's strike: a bright knock and a short anvil ring.
    this.hiss(out, { filter: 'highpass', freq: 2500, q: 0.7, dur: 0.03, peak: 0.7, attack: 0.001 });
    this.ring(out, { base: 1250 * vary(0.04), partials: STEEL.slice(0, 3), peak: 0.16, decay: 0.6 });
    this.tone(out, { freq: 190, to: 90, dur: 0.12, peak: 0.5 });
    if (failed) {
      // Cracking apart: a dry burst of noise falling in pitch, then a dull thud.
      this.hiss(out, { filter: 'bandpass', freq: 2400, to: 500, q: 1.5, at: 0.18, dur: 0.28, peak: 0.6, attack: 0.002, flutter: 30 });
      this.tone(out, { freq: 120, to: 45, at: 0.34, dur: 0.3, peak: 0.6, attack: 0.004 });
      return;
    }
    // Made: three rising notes of steel, and a shimmer under them.
    for (const [i, base] of [1568, 1976, 2349].entries()) this.ring(out, { base, partials: STEEL.slice(0, 2), at: 0.2 + i * 0.09, peak: 0.07, decay: 0.7, attack: 0.005 });
    this.hiss(out, { filter: 'bandpass', freq: 4000, to: 9000, q: 4, at: 0.2, dur: 0.45, peak: 0.2, attack: 0.15 });
  }

  /** A Fighter healed: a soft, warm chime rising in three notes, with a gentle shimmer under it. */
  private heal(): void {
    const out = this.bus(0.4, 0.8);
    // A major triad climbing (C6, E6, G6): sine bells, quiet and round, not steel.
    for (const [i, base] of [1047, 1319, 1568].entries()) {
      this.tone(out, { freq: base * vary(0.01), at: i * 0.09, dur: 0.9, peak: 0.14, attack: 0.01 });
      this.tone(out, { freq: base * 2 * vary(0.01), at: i * 0.09, dur: 0.5, peak: 0.04, attack: 0.01 });
    }
    // A warm breath of air rising under the notes.
    this.hiss(out, { filter: 'bandpass', freq: 1200, to: 4200, q: 3, dur: 0.6, peak: 0.12, attack: 0.25 });
  }

  /** A Fighter brought back: a low swell, a bright chord blooming over it, and a shimmer rising and falling away. */
  private revive(): void {
    const out = this.bus(0.55, 0.95);
    // The swell: a low note rising, the body of the spell.
    this.tone(out, { freq: 98, to: 196, dur: 0.9, peak: 0.45, attack: 0.5 });
    this.hiss(out, { filter: 'lowpass', freq: 300, to: 900, q: 0.8, dur: 0.8, peak: 0.25, attack: 0.5 });
    // The chord (C5, G5, C6, E6) striking together as the swell peaks, ringing out long.
    for (const [i, base] of [523, 784, 1047, 1319].entries()) {
      this.tone(out, { freq: base * vary(0.01), at: 0.5 + i * 0.03, dur: 1.6, peak: 0.13, attack: 0.012 });
      this.tone(out, { freq: base * 1.006, at: 0.5 + i * 0.03, dur: 1.2, peak: 0.06, attack: 0.012 });
    }
    // A shimmer of light rising over the whole thing.
    this.hiss(out, { filter: 'bandpass', freq: 3000, to: 9000, q: 5, at: 0.3, dur: 1, peak: 0.16, attack: 0.5 });
  }

  /** The forge's round starting over: with strikes `lost`, the metal quenched (steam, and a note sinking); then two light taps on the anvil, rising. */
  private forgeRestart(lost: boolean): void {
    const out = this.bus(0.3, 0.7);
    if (lost) {
      this.hiss(out, { filter: 'bandpass', freq: 5200, to: 1100, q: 0.9, dur: 0.5, peak: 0.45, attack: 0.02, flutter: 25 });
      this.tone(out, { freq: 330, to: 130, dur: 0.38, peak: 0.35, attack: 0.01 });
    }
    // Over before the first ring appears, so the taps set no beat to strike to.
    for (const [i, base] of [1175, 1568].entries()) this.ring(out, { base, partials: STEEL.slice(0, 2), at: 0.5 + i * 0.17, peak: 0.09, decay: 0.3 });
  }

  /** A strike of the forge's build-up: the hammer's knock and the anvil ringing, louder, higher and longer with `power` (0 to 1). */
  private forgeStrike(power: number): void {
    const p = Math.max(0, Math.min(1, power));
    const out = this.bus(0.3 + 0.15 * p, 0.55 + 0.4 * p);
    this.hiss(out, { filter: 'highpass', freq: 2200 + 800 * p, q: 0.7, dur: 0.03, peak: 0.5 + 0.3 * p, attack: 0.001 });
    this.ring(out, { base: (980 + 320 * p) * vary(0.03), partials: STEEL.slice(0, 3), peak: 0.1 + 0.08 * p, decay: 0.35 + 0.5 * p });
    this.tone(out, { freq: 170 + 40 * p, to: 80, dur: 0.1 + 0.06 * p, peak: 0.4 + 0.25 * p });
    // Sparks off the last, hardest strike.
    if (p >= 0.9) this.hiss(out, { filter: 'bandpass', freq: 6000, to: 3000, q: 3, at: 0.02, dur: 0.18, peak: 0.15, attack: 0.002, flutter: 40 });
  }

  // --- The Match ----------------------------------------------------------------------------

  private duelStart(cue: DuelStartCue): void {
    const out = this.bus(0.35, 0.9);
    // Blades drawn: a rising scrape and a shimmer of steel.
    this.hiss(out, { filter: 'bandpass', freq: 1800, to: 7000, q: 6, dur: 0.5, peak: 0.45, attack: 0.25 });
    this.ring(out, { base: 1500, partials: STEEL, at: 0.42, peak: 0.08, decay: 1.4, attack: 0.01 });
    // War drums: one beat per Duel so far, up to three.
    const beats = Math.min(3, Math.max(1, cue.duelNumber));
    for (let i = 0; i < beats; i++) this.drum(out, 0.55 + i * 0.22, i === beats - 1 ? 1 : 0.7);
  }

  private drum(out: AudioNode, at: number, level: number): void {
    this.tone(out, { freq: 82, to: 46, at, dur: 0.55, peak: 0.95 * level, attack: 0.004 });
    this.hiss(out, { filter: 'lowpass', freq: 400, q: 0.8, at, dur: 0.12, peak: 0.6 * level, attack: 0.002 });
    this.hiss(out, { filter: 'bandpass', freq: 1800, q: 1.5, at, dur: 0.03, peak: 0.25 * level, attack: 0.001 });
  }

  private gong(at: number, level: number): void {
    const out = this.bus(0.5, level);
    // The mallet, then the gong blooming and ringing out.
    this.tone(out, { freq: 70, to: 50, at, dur: 0.4, peak: 0.6, attack: 0.004 });
    this.ring(out, { base: 98 * vary(0.03), partials: GONG, at, peak: 0.3, attack: 0.03 });
  }

  private fanfare(at: number): void {
    const out = this.bus(0.4, 0.8);
    this.gong(at, 0.9);
    // A rising call of horns, then the chord held.
    for (const [i, freq] of [261.6, 329.6, 392.0].entries()) this.horn(out, freq, at + 0.15 + i * 0.22, 0.22);
    const held = at + 0.82;
    for (const freq of [261.6, 329.6, 392.0, 523.3]) this.horn(out, freq, held, 1.5);
    for (let i = 0; i < 3; i++) this.drum(out, held + i * 0.12, 0.6 + 0.2 * i);
    // A last flourish of steel.
    this.ring(out, { base: pick([1320, 1480]), partials: STEEL, at: held, peak: 0.07, decay: 1.6 });
  }

  /** A brassy note: detuned saws through a lowpass that opens as it's blown. */
  private horn(out: AudioNode, freq: number, at: number, dur: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at * this.stretch;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.08 * this.stretch);
    f.frequency.exponentialRampToValueAtTime(1300, t + dur * this.stretch);
    f.connect(this.envelope(out, at, dur, 0.09, 0.04));
    for (const detune of [-7, 0, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq * this.deepen;
      osc.detune.value = detune;
      osc.connect(f);
      osc.start(t);
      osc.stop(t + dur * this.stretch + 0.05);
    }
  }
}

/** The room every sound plays in: a stereo tail of decaying, darkening noise. */
function roomImpulse(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * ROOM_SECONDS);
  const ir = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let smooth = 0;
    for (let i = 0; i < length; i++) {
      const k = i / length;
      // Later reflections are softer and duller: a one-pole lowpass that closes as the tail goes on.
      const white = Math.random() * 2 - 1;
      smooth += (white - smooth) * (0.9 - 0.75 * k);
      data[i] = smooth * (1 - k) ** 3.2 * (i < ctx.sampleRate * 0.012 ? i / (ctx.sampleRate * 0.012) : 1);
    }
  }
  return ir;
}
