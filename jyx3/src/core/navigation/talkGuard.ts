/**
 * Protection & hold-to-advance guard for story dialogue (`scope === 'talk'`).
 *
 * Rules:
 * 1. In `talk`, Space/Enter advancing enforces a protection window (`pressGuardMs`)
 *    after entering `talk` or advancing a line so accidental/rapid presses never
 *    skip multiple lines at once.
 * 2. Holding Space/Enter in `talk` continuously advances dialogue after an initial
 *    hold guard (`holdDelayMs`) at a controlled interval (`holdIntervalMs`).
 * 3. Choice boxes (`scope === 'choice'`) and all other scopes are NEVER delayed by
 *    this protection timer (fresh presses respond immediately), while held repeats
 *    (`repeat === true`) remain blocked outside `talk`.
 */
export interface TalkGuardConfig {
  /** Minimum ms after entering `talk` or advancing a line before another press can advance `talk`. */
  pressGuardMs: number;
  /** Minimum ms a key must be held before continuous repeat advancement begins in `talk`. */
  holdDelayMs: number;
  /** Minimum ms between consecutive repeat advances while holding Space/Enter in `talk`. */
  holdIntervalMs: number;
  /** Brief gap (ms) during `talk -> null -> talk` transitions treated as continuous dialogue. */
  continuationGapMs: number;
}

export const DEFAULT_TALK_GUARD_CONFIG: TalkGuardConfig = {
  pressGuardMs: 260,
  holdDelayMs: 400,
  holdIntervalMs: 300,
  continuationGapMs: 150,
};

export class TalkAdvanceGuard {
  private readonly cfg: TalkGuardConfig;
  private currentScope: string | undefined = undefined;
  private talkEnteredAt = -Infinity;
  private lastTalkAdvanceAt = -Infinity;
  private holdStartAt: number | null = null;
  private leftTalkExplicitly = false;

  constructor(config: Partial<TalkGuardConfig> = {}) {
    this.cfg = { ...DEFAULT_TALK_GUARD_CONFIG, ...config };
  }

  /** Sync active UI scope (e.g. from MutationObserver or before handling a keydown). */
  syncScope(scope: string | undefined, now: number): void {
    if (scope === this.currentScope) return;
    const prev = this.currentScope;
    this.currentScope = scope;

    if (scope === 'talk') {
      const isContinuousTalkLine =
        !this.leftTalkExplicitly &&
        prev !== 'choice' &&
        now - this.lastTalkAdvanceAt <= this.cfg.continuationGapMs;

      if (!isContinuousTalkLine) {
        this.talkEnteredAt = now;
        if (this.holdStartAt !== null) {
          this.holdStartAt = now;
        }
      }
      this.leftTalkExplicitly = false;
    } else if (scope === 'choice') {
      this.leftTalkExplicitly = true;
    }
  }

  /**
   * Decide whether a Space/Enter (`accept`) keydown should be allowed to trigger.
   * Non-`talk` scopes (including `choice`) are never delayed by `talk` protection,
   * and always reject `repeat === true`.
   */
  shouldAllowAccept(scope: string | undefined, repeat: boolean, now: number): boolean {
    this.syncScope(scope, now);

    if (scope !== 'talk') {
      if (!repeat) {
        this.holdStartAt = now;
      }
      return !repeat;
    }

    if (!repeat) {
      this.holdStartAt = now;
      const guardBase = Math.max(this.talkEnteredAt, this.lastTalkAdvanceAt);
      if (now - guardBase < this.cfg.pressGuardMs) {
        return false;
      }
      this.lastTalkAdvanceAt = now;
      return true;
    }

    if (this.holdStartAt === null) {
      this.holdStartAt = Number.isFinite(this.talkEnteredAt) ? this.talkEnteredAt : now;
    }
    if (now - this.holdStartAt < this.cfg.holdDelayMs) {
      return false;
    }
    const intervalBase = Math.max(this.talkEnteredAt, this.lastTalkAdvanceAt);
    if (now - intervalBase < this.cfg.holdIntervalMs) {
      return false;
    }
    this.lastTalkAdvanceAt = now;
    return true;
  }

  /** Called when Space/Enter is released. */
  onAcceptKeyUp(): void {
    this.holdStartAt = null;
  }

  /** Called on window blur / pause. */
  reset(): void {
    this.holdStartAt = null;
  }
}
