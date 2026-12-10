import { DEFAULT_TIMED_MODE_SECONDS } from '../types/index.ts';

export const TIMED_MODE_WARNING_THRESHOLD_MS = 5_000;

export interface StudyTimerSnapshot {
  remainingMs: number;
  /** Whole seconds to display (ceiling), from 0 up to durationSeconds. */
  remainingSeconds: number;
  /** True when at or below the 5-second warning threshold (including 0). */
  isWarning: boolean;
  /** True when now >= deadlineMs. */
  isExpired: boolean;
}

/** Unique identity for one card display within a study session. */
export function getCardCycleKey(
  sessionId: string,
  cardId: string,
  cardIndex: number,
): string {
  return `${sessionId}:${cardId}:${cardIndex}`;
}

export function createCardDeadline(
  shownAt: number,
  durationSeconds: number = DEFAULT_TIMED_MODE_SECONDS,
): number {
  return shownAt + durationSeconds * 1000;
}

export function getTimerSnapshot(
  deadlineMs: number,
  now: number,
): StudyTimerSnapshot {
  const rawRemaining = deadlineMs - now;
  const remainingMs = rawRemaining <= 0 ? 0 : rawRemaining;
  const isExpired = now >= deadlineMs;

  return {
    remainingMs,
    remainingSeconds: remainingMs === 0 ? 0 : Math.ceil(remainingMs / 1000),
    isWarning: remainingMs <= TIMED_MODE_WARNING_THRESHOLD_MS,
    isExpired,
  };
}

/**
 * In-memory (non-persisted) registry of card deadlines keyed by card cycle.
 *
 * - Survives StrictMode double-effects, Reveal transitions, and SPA navigation
 *   away from and back to `/study` so leaving a route cannot reset the 15s timer.
 * - Cleared naturally on a full browser reload, giving the resumed card a fresh
 *   15-second deadline as required.
 */
export class CardDeadlineStore {
  private readonly deadlines = new Map<string, number>();

  getOrCreateDeadline(
    cycleKey: string,
    now: number,
    durationSeconds: number = DEFAULT_TIMED_MODE_SECONDS,
  ): number {
    const existing = this.deadlines.get(cycleKey);
    if (existing !== undefined) {
      return existing;
    }
    const deadline = createCardDeadline(now, durationSeconds);
    this.deadlines.set(cycleKey, deadline);
    return deadline;
  }

  getDeadline(cycleKey: string): number | undefined {
    return this.deadlines.get(cycleKey);
  }

  clearCycle(cycleKey: string): void {
    this.deadlines.delete(cycleKey);
  }

  pruneExcept(activeCycleKey: string | null): void {
    if (activeCycleKey === null) {
      this.deadlines.clear();
      return;
    }
    for (const key of this.deadlines.keys()) {
      if (key !== activeCycleKey) {
        this.deadlines.delete(key);
      }
    }
  }

  clearAll(): void {
    this.deadlines.clear();
  }
}
