import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CardDeadlineStore,
  TIMED_MODE_WARNING_THRESHOLD_MS,
  createCardDeadline,
  getCardCycleKey,
  getTimerSnapshot,
} from './studyTimer.ts';

const T0 = 1_700_000_000_000;

describe('studyTimer pure wall-clock calculations', () => {
  it('computes 15s deadline and exact 5s warning & 0s expiry boundaries', () => {
    const deadline = createCardDeadline(T0);
    assert.equal(deadline, T0 + 15_000);
    assert.equal(TIMED_MODE_WARNING_THRESHOLD_MS, 5_000);

    // Fresh start (15s remaining)
    assert.deepEqual(getTimerSnapshot(deadline, T0), {
      remainingMs: 15_000,
      remainingSeconds: 15,
      isWarning: false,
      isExpired: false,
    });

    // 1ms above warning threshold (5001ms -> 6s, no warning)
    assert.deepEqual(getTimerSnapshot(deadline, deadline - 5_001), {
      remainingMs: 5_001,
      remainingSeconds: 6,
      isWarning: false,
      isExpired: false,
    });

    // Exact 5s boundary (5000ms -> 5s, warning active)
    assert.deepEqual(getTimerSnapshot(deadline, deadline - 5_000), {
      remainingMs: 5_000,
      remainingSeconds: 5,
      isWarning: true,
      isExpired: false,
    });

    // 1ms left (1ms -> 1s, warning active, not expired)
    assert.deepEqual(getTimerSnapshot(deadline, deadline - 1), {
      remainingMs: 1,
      remainingSeconds: 1,
      isWarning: true,
      isExpired: false,
    });

    // Exact 0s expiry
    assert.deepEqual(getTimerSnapshot(deadline, deadline), {
      remainingMs: 0,
      remainingSeconds: 0,
      isWarning: true,
      isExpired: true,
    });

    // Overdue after hidden browser tab
    assert.deepEqual(getTimerSnapshot(deadline, deadline + 45_000), {
      remainingMs: 0,
      remainingSeconds: 0,
      isWarning: true,
      isExpired: true,
    });
  });

  it('keeps deadline stable across StrictMode re-mount, reveal, and in-app navigation, but resets on reload', () => {
    const store = new CardDeadlineStore();
    const cycle1 = getCardCycleKey('s1', 'c1', 0);

    const d1 = store.getOrCreateDeadline(cycle1, T0);
    assert.equal(d1, T0 + 15_000);

    // StrictMode double effect / reveal / returning from another route 4s later
    const d1Again = store.getOrCreateDeadline(cycle1, T0 + 4_000);
    assert.equal(d1Again, d1);

    // Advancing to next card creates a fresh deadline and prunes old cycle
    const cycle2 = getCardCycleKey('s1', 'c2', 1);
    const d2 = store.getOrCreateDeadline(cycle2, T0 + 6_000);
    store.pruneExcept(cycle2);
    assert.equal(d2, T0 + 21_000);
    assert.equal(store.getDeadline(cycle1), undefined);

    // Browser reload creates a fresh in-memory store -> resumed card gets full 15s
    const afterReloadStore = new CardDeadlineStore();
    const d2AfterReload = afterReloadStore.getOrCreateDeadline(cycle2, T0 + 50_000);
    assert.equal(d2AfterReload, T0 + 65_000);
  });
});
