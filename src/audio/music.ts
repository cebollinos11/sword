/**
 * Plays a Delver Run's background music (docs/plans/music.md): one looping track per mood, streamed from `public/` (a song decoded whole
 * would cost tens of MB), crossfaded over `music.fade` seconds. `calm` picks up where it left off; `combat` and `boss` start from the top
 * each time. Its own bus, at the Music volume, goes straight to the speakers: the Sound Effects volume never touches it.
 */
import { MUSIC_MOODS, type MusicMood, type MusicTuning } from '../tuning';
import { musicVolume } from './volume';

interface Track {
  readonly el: HTMLAudioElement;
  readonly gain: GainNode;
  /** The pause owed once its fade out ends. */
  pause: ReturnType<typeof setTimeout> | null;
}

export class MusicPlayer {
  private bus: GainNode | null = null;
  private readonly tracks = new Map<MusicMood, Track>();
  /** The mood now playing (or fading in); null for silence; undefined until the first is set, or when a track must be started again. */
  private playing: MusicMood | null | undefined = undefined;

  /** `context`: the WebAudio context to play through, or null until it exists (the first click or key press makes it). */
  constructor(
    private readonly tuning: MusicTuning,
    private readonly context: () => AudioContext | null,
  ) {}

  /** Plays `mood` (null: silence), crossfading from whatever played. Call it every frame; it does nothing while the mood holds. */
  update(mood: MusicMood | null): void {
    if (mood === this.playing) return;
    const ctx = this.context();
    if (!ctx) return;
    const bus = this.busOf(ctx);
    const now = ctx.currentTime;
    const fade = this.tuning.fade;
    for (const m of MUSIC_MOODS) {
      const t = this.tracks.get(m);
      if (m === mood || !t) continue;
      ramp(t.gain.gain, 0, now, fade);
      if (t.pause === null && !t.el.paused) t.pause = setTimeout(() => ((t.pause = null), t.el.pause()), fade * 1000 + 50);
    }
    this.playing = mood;
    if (mood === null) return;
    const t = this.trackOf(ctx, bus, mood);
    if (t.pause !== null) {
      clearTimeout(t.pause);
      t.pause = null;
    }
    else if (mood !== 'calm' && t.el.paused) t.el.currentTime = 0;
    ramp(t.gain.gain, this.tuning.tracks[mood].level, now, fade);
    t.el.play().catch((err: unknown) => {
      // Not allowed to play before the page's first click: try again on the next frame's call. Anything else (the file is missing) stays silent.
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        if (this.playing === mood) this.playing = undefined;
        return;
      }
      console.warn(`Music not played (${this.tuning.tracks[mood].file}):`, err);
    });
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

  private trackOf(ctx: AudioContext, bus: GainNode, mood: MusicMood): Track {
    const had = this.tracks.get(mood);
    if (had) return had;
    const el = new Audio(`${import.meta.env.BASE_URL}${this.tuning.tracks[mood].file}`);
    el.loop = true;
    el.preload = 'auto';
    const gain = ctx.createGain();
    gain.gain.value = 0;
    ctx.createMediaElementSource(el).connect(gain).connect(bus);
    const track: Track = { el, gain, pause: null };
    this.tracks.set(mood, track);
    return track;
  }
}

/** Glides `param` from where it is now to `to` over `seconds`, in a line. */
function ramp(param: AudioParam, to: number, now: number, seconds: number): void {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(to, now + seconds);
}
