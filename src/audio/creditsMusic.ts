// Credits soundtrack player (GIMME-110). Streams public/audio/credits-theme.{ogg,mp3} through a plain
// HTMLAudioElement with time-based volume fades. It follows the game's sound toggle (`sound.enabled`)
// and never throws or rejects: blocked autoplay ends up in state 'blocked' and retries on the next
// user gesture.
import { sound } from '../sound';

export type CreditsMusicState = 'idle' | 'loading' | 'ready' | 'playing' | 'blocked' | 'stopping' | 'error';

export interface CreditsMusicSource {
  src: string;
  /** MIME type for `canPlayType`, e.g. `audio/ogg; codecs=opus`. */
  type: string;
}

export interface CreditsMusicOptions {
  /** Candidates in order of preference; the first one the browser can play wins. */
  sources?: CreditsMusicSource[];
  /** Target volume after the fade-in (0..1). */
  volume?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  /** Whether game sound is on. Defaults to the global sound toggle. */
  isSoundEnabled?: () => boolean;
}

const BASE = import.meta.env.BASE_URL;

export const CREDITS_MUSIC_SOURCES: CreditsMusicSource[] = [
  { src: `${BASE}audio/credits-theme.ogg`, type: 'audio/ogg; codecs=opus' },
  // Safari before 18.4 cannot decode Ogg/Opus.
  { src: `${BASE}audio/credits-theme.mp3`, type: 'audio/mpeg' },
];

/** How often the mute state is re-read while the track plays. */
const MUTE_POLL_MS = 200;
const FADE_STEP_MS = 16;
const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;

export class CreditsMusic {
  private _state: CreditsMusicState = 'idle';
  private audio: HTMLAudioElement | null = null;
  private preloadPromise: Promise<boolean> | null = null;
  private fadeTimer: number | null = null;
  private fadeDone: (() => void) | null = null;
  private muteTimer: number | null = null;
  private pendingFadeInMs = 0;
  /** Bumped by play/stop/dispose so a slow play() cannot resurrect a track that was stopped meanwhile. */
  private generation = 0;
  private readonly onGesture = () => { void this.retryAfterGesture(); };
  private readonly sources: CreditsMusicSource[];
  private readonly targetVolume: number;
  private readonly fadeInMs: number;
  private readonly fadeOutMs: number;
  private readonly isSoundEnabled: () => boolean;

  constructor(opts: CreditsMusicOptions = {}) {
    this.sources = opts.sources ?? CREDITS_MUSIC_SOURCES;
    this.targetVolume = clamp01(opts.volume ?? 0.8);
    this.fadeInMs = opts.fadeInMs ?? 1200;
    this.fadeOutMs = opts.fadeOutMs ?? 1500;
    this.isSoundEnabled = opts.isSoundEnabled ?? (() => sound.enabled);
  }

  get state(): CreditsMusicState { return this._state; }
  get currentTime(): number { return this.audio?.currentTime ?? 0; }
  get duration(): number { return this.audio && Number.isFinite(this.audio.duration) ? this.audio.duration : 0; }
  get volume(): number { return this.audio?.volume ?? 0; }
  get muted(): boolean { return this.audio?.muted ?? !this.isSoundEnabled(); }
  get src(): string { return this.audio?.currentSrc || this.audio?.src || ''; }

  /** Fetch enough of the track to start without a gap. Resolves false if no source can be loaded. */
  preload(): Promise<boolean> {
    if (this.preloadPromise) return this.preloadPromise;
    const audio = this.ensureAudio();
    if (!audio) return Promise.resolve(false);
    this._state = 'loading';
    this.preloadPromise = new Promise<boolean>((resolve) => {
      if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) { resolve(true); return; }
      const done = (ok: boolean) => {
        audio.removeEventListener('canplay', onOk);
        audio.removeEventListener('error', onErr);
        resolve(ok);
      };
      const onOk = () => done(true);
      const onErr = () => done(false);
      audio.addEventListener('canplay', onOk);
      audio.addEventListener('error', onErr);
      audio.load();
    }).then((ok) => {
      if (this._state === 'loading') this._state = ok ? 'ready' : 'error';
      if (!ok) this.preloadPromise = null;
      return ok;
    });
    return this.preloadPromise;
  }

  /**
   * Start (or restart) the track with a fade-in. Resolves true once audio is playing, false if the
   * browser blocked autoplay (state 'blocked', retried on the next user gesture) or loading failed.
   */
  async play(opts: { fadeInMs?: number; fromStart?: boolean } = {}): Promise<boolean> {
    const audio = this.ensureAudio();
    if (!audio) return false;
    this.cancelFade();
    this.generation++;
    if (opts.fromStart ?? true) safeSeek(audio, 0);
    this.pendingFadeInMs = opts.fadeInMs ?? this.fadeInMs;
    return this.start(audio);
  }

  /** Fade out and pause. Resolves when the fade has finished (immediately if nothing plays). */
  async stop(opts: { fadeOutMs?: number } = {}): Promise<void> {
    this.removeGestureRetry();
    const gen = ++this.generation;
    const audio = this.audio;
    if (!audio || this._state === 'idle' || this._state === 'error') return;
    if (this._state !== 'playing' && this._state !== 'stopping') {
      this.halt(audio);
      return;
    }
    this._state = 'stopping';
    await this.fadeTo(0, opts.fadeOutMs ?? this.fadeOutMs);
    if (this._state === 'stopping' && gen === this.generation) this.halt(audio);
  }

  /** Jump to `seconds` into the track (credits parade catching up after a late start). */
  seek(seconds: number): void {
    if (this.audio) safeSeek(this.audio, Math.max(0, seconds));
  }

  /** Re-apply the game's sound toggle right away (it is also polled while playing). */
  syncMute(): void {
    if (this.audio) this.audio.muted = !this.isSoundEnabled();
  }

  /** Stop immediately and release the media element. */
  dispose(): void {
    this.generation++;
    this.removeGestureRetry();
    this.cancelFade();
    this.stopMutePoll();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.audio = null;
    this.preloadPromise = null;
    this._state = 'idle';
  }

  // -------------------------------------------------------------------------

  private ensureAudio(): HTMLAudioElement | null {
    if (this.audio) return this.audio;
    if (typeof Audio === 'undefined') { this._state = 'error'; return null; }
    const audio = new Audio();
    const pick = this.sources.find((s) => audio.canPlayType(s.type) !== '') ?? this.sources.at(-1);
    if (!pick) { this._state = 'error'; return null; }
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = 0;
    audio.muted = !this.isSoundEnabled();
    audio.src = pick.src;
    audio.addEventListener('ended', () => {
      this.stopMutePoll();
      this.cancelFade();
      if (this._state === 'playing' || this._state === 'stopping') this._state = 'ready';
    });
    this.audio = audio;
    return audio;
  }

  private async start(audio: HTMLAudioElement): Promise<boolean> {
    const gen = this.generation;
    if (!(await this.preload()) || gen !== this.generation) return false;
    audio.volume = 0;
    this.syncMute();
    try {
      await audio.play();
    } catch (err) {
      if (gen !== this.generation) return false;
      if (isAutoplayBlock(err)) {
        this._state = 'blocked';
        this.addGestureRetry();
      } else if (!isAbort(err)) {
        this._state = 'error';
      }
      return false;
    }
    if (gen !== this.generation) { audio.pause(); return false; }
    this.removeGestureRetry();
    this._state = 'playing';
    this.startMutePoll();
    void this.fadeTo(this.targetVolume, this.pendingFadeInMs);
    return true;
  }

  private async retryAfterGesture(): Promise<void> {
    if (this._state !== 'blocked' || !this.audio) return;
    this.removeGestureRetry();
    await this.start(this.audio);
  }

  private addGestureRetry(): void {
    if (typeof window === 'undefined') return;
    for (const g of GESTURES) window.addEventListener(g, this.onGesture, { capture: true });
  }

  private removeGestureRetry(): void {
    if (typeof window === 'undefined') return;
    for (const g of GESTURES) window.removeEventListener(g, this.onGesture, { capture: true });
  }

  /** Linear, wall-clock based volume ramp (frame drops do not stretch the fade). */
  private fadeTo(target: number, ms: number): Promise<void> {
    this.cancelFade();
    const audio = this.audio;
    if (!audio) return Promise.resolve();
    const from = audio.volume;
    if (ms <= 0 || from === target) { audio.volume = target; return Promise.resolve(); }
    const t0 = performance.now();
    return new Promise<void>((resolve) => {
      this.fadeDone = resolve;
      this.fadeTimer = window.setInterval(() => {
        const k = Math.min(1, (performance.now() - t0) / ms);
        audio.volume = clamp01(from + (target - from) * k);
        if (k >= 1) this.cancelFade();
      }, FADE_STEP_MS);
    });
  }

  private cancelFade(): void {
    if (this.fadeTimer !== null) window.clearInterval(this.fadeTimer);
    this.fadeTimer = null;
    const done = this.fadeDone;
    this.fadeDone = null;
    done?.();
  }

  private halt(audio: HTMLAudioElement): void {
    this.cancelFade();
    this.stopMutePoll();
    audio.pause();
    audio.volume = 0;
    this._state = 'ready';
  }

  private startMutePoll(): void {
    this.stopMutePoll();
    this.muteTimer = window.setInterval(() => this.syncMute(), MUTE_POLL_MS);
  }

  private stopMutePoll(): void {
    if (this.muteTimer !== null) window.clearInterval(this.muteTimer);
    this.muteTimer = null;
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function safeSeek(audio: HTMLAudioElement, t: number): void {
  try { audio.currentTime = t; } catch { /* not seekable yet; starts at 0 anyway */ }
}

const errName = (err: unknown) => (err instanceof Error || err instanceof DOMException ? err.name : '');
const isAutoplayBlock = (err: unknown) => errName(err) === 'NotAllowedError';
/** play() interrupted by pause()/load(): not an error for us. */
const isAbort = (err: unknown) => errName(err) === 'AbortError';

/** Shared instance for the in-game credits. */
export const creditsMusic = new CreditsMusic();
