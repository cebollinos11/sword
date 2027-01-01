/**
 * Plays a Delver Run's background music (docs/plans/music.md): one looping track per mood, crossfaded over `music.fade` seconds. `calm` picks
 * up where it left off; the others start from the top each time. Its own bus, at the Music volume, goes straight to the speakers: the
 * Sound Effects volume never touches it. A long track is streamed from `public/` (a song decoded whole would cost tens of MB); a `gapless` one
 * is decoded whole and looped sample for sample.
 */
import { MUSIC_MOODS, type MusicMood, type MusicTrack, type MusicTuning } from '../tuning';
import { musicVolume } from './volume';

/** A track that plays into its own gain, paused and resumed where it was. */
interface Track {
  readonly gain: GainNode;
  readonly paused: boolean;
  /** Plays on from where it was paused, or from the top. Rejects with a NotAllowedError when the page may not play yet. */
  play(fromTop: boolean): Promise<void>;
  pause(): void;
}

/** A long track, streamed through an `<audio>` element. */
function streamedTrack(ctx: AudioContext, url: string, gain: GainNode): Track {
  const el = new Audio(url);
  el.loop = true;
  el.preload = 'auto';
  ctx.createMediaElementSource(el).connect(gain);
  return {
    gain,
    get paused() {
      return el.paused;
    },
    play(fromTop) {
      if (fromTop && el.paused) el.currentTime = 0;
      return el.play();
    },
    pause: () => el.pause(),
  };
}

/** A short track made to loop seamlessly, fetched and decoded whole, looped by WebAudio. Silent until it has loaded. */
function gaplessTrack(ctx: AudioContext, url: string, gain: GainNode): Track {
  let buffer: AudioBuffer | null = null;
  let source: AudioBufferSourceNode | null = null;
  /** Where in the track it was paused (seconds), and the context time it would have started at to be where it is now. */
  let offset = 0;
  let startedAt = 0;
  let wanted = false;
  const start = () => {
    if (!buffer || source) return;
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    source.start(0, offset);
    startedAt = ctx.currentTime - offset;
  };
  const loaded = fetch(url)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`${url}: ${res.status}`))))
    .then((data) => ctx.decodeAudioData(data))
    .then((decoded) => {
      buffer = decoded;
      if (wanted) start();
    });
  return {
    gain,
    get paused() {
      return !wanted;
    },
    play(fromTop) {
      if (fromTop && !wanted) offset = 0;
      wanted = true;
      start();
      return loaded;
    },
    pause() {
      wanted = false;
      if (!source || !buffer) return;
      offset = (ctx.currentTime - startedAt) % buffer.duration;
      source.stop();
      source.disconnect();
      source = null;
    },
  };
}

/** The seconds a cut from one track to silence, or into the next, takes: just enough not to click. */
const CUT = 0.15;

export class MusicPlayer {
  private bus: GainNode | null = null;
  private readonly tracks = new Map<MusicMood, Track>();
  /** The pause owed to each track once its fade out ends. */
  private readonly pauses = new Map<MusicMood, ReturnType<typeof setTimeout>>();
  /** The mood now playing (or fading in); null for silence; undefined until the first is set, or when a track must be started again. */
  private playing: MusicMood | null | undefined = undefined;

  /** `context`: the WebAudio context to play through, or null until it exists (the first click or key press makes it). */
  constructor(
    private readonly tuning: MusicTuning,
    private readonly context: () => AudioContext | null,
  ) {}

  /** Plays `mood` (null: silence), crossfading from whatever played. Call it every frame; it does nothing while the mood holds. */
  update(called: MusicMood | null): void {
    // (The Mirror Hall and its fight may have no track of their own.)
    const { mirror, mirrorFight } = this.tuning.tracks;
    const mood = called === 'mirror' && !mirror ? 'calm' : called === 'mirrorFight' && !mirrorFight ? 'combat' : called;
    if (mood === this.playing) return;
    const ctx = this.context();
    if (!ctx) return;
    const now = ctx.currentTime;
    // The Mirror Hall's song is cut as the glass cracks, and its fight's comes in whole as it bursts: no crossfade.
    const fade = mood === 'mirrorFight' || (mood === null && this.playing === 'mirror') ? CUT : this.tuning.fade;
    for (const m of MUSIC_MOODS) {
      const t = this.tracks.get(m);
      if (m === mood || !t) continue;
      ramp(t.gain.gain, 0, now, fade);
      if (!this.pauses.has(m) && !t.paused) this.pauses.set(m, setTimeout(() => (this.pauses.delete(m), t.pause()), fade * 1000 + 50));
    }
    this.playing = mood;
    if (mood === null) return;
    const spec = this.tuning.tracks[mood]!;
    const t = this.trackOf(ctx, mood, spec);
    // Before the mirror its fight's track is loaded too, so it comes in as the glass bursts.
    if (called === 'mirror' && mirrorFight) this.trackOf(ctx, 'mirrorFight', mirrorFight);
    // A track still fading out comes back where it is; any other fight's track starts from the top.
    const pending = this.pauses.get(mood);
    if (pending !== undefined) clearTimeout(pending);
    this.pauses.delete(mood);
    ramp(t.gain.gain, spec.level, now, fade);
    t.play(pending === undefined && mood !== 'calm').catch((err: unknown) => {
      // Not allowed to play before the page's first click: try again on the next frame's call. Anything else (the file is missing) stays silent.
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        if (this.playing === mood) this.playing = undefined;
        return;
      }
      console.warn(`Music not played (${spec.file}):`, err);
    });
  }

  private trackOf(ctx: AudioContext, mood: MusicMood, spec: MusicTrack): Track {
    const had = this.tracks.get(mood);
    if (had) return had;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.busOf(ctx));
    const url = `${import.meta.env.BASE_URL}${spec.file}`;
    const track = spec.gapless ? gaplessTrack(ctx, url, gain) : streamedTrack(ctx, url, gain);
    this.tracks.set(mood, track);
    return track;
  }

  private busOf(ctx: AudioContext): GainNode {
    if (this.bus) return this.bus;
    const bus = ctx.createGain();
    bus.gain.value = musicVolume.gain();
    // The menu's Music volume: a short glide, so dragging the slider does not click.
    musicVolume.listen((gain) => bus.gain.setTargetAtTime(gain, ctx.currentTime, 0.02));
    bus.connect(ctx.destination);
    return (this.bus = bus);
  }
}

/** Glides `param` from where it is now to `to` over `seconds`, in a line. */
function ramp(param: AudioParam, to: number, now: number, seconds: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(to, now + seconds);
}
