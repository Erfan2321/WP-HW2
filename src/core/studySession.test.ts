import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  APP_STORAGE_KEY,
  createDefaultAppState,
  loadAppState,
  sanitizeAppState,
  saveAppState,
  type StorageLike,
} from '../storage/index.ts';
import type { BasicFlashcard, PersistedAppState } from '../types/index.ts';
import { MS_PER_DAY, MS_PER_MINUTE } from './leitner.ts';
import {
  createDeckInState,
  updateSettingsInState,
} from './stateMutations.ts';
import {
  calculateStudySessionSummary,
  clearTerminalStudySessionInState,
  endStudySessionEarlyInState,
  getCurrentSessionCard,
  getDeckStudyAvailability,
  hasInProgressSession,
  redoStudyAnswerInState,
  revealStudyAnswerInState,
  startStudySessionInState,
  submitStudyAnswerInState,
  undoStudyAnswerInState,
} from './studySession.ts';

const NOW = 1_700_000_000_000;

function makeCard(
  overrides: Partial<BasicFlashcard> & Pick<BasicFlashcard, 'id' | 'deckId'>,
): BasicFlashcard {
  return {
    kind: 'basic',
    question: `Q-${overrides.id}`,
    answer: `A-${overrides.id}`,
    box: 1,
    nextReviewAt: NOW,
    createdAt: NOW - 10_000,
    updatedAt: NOW - 10_000,
    ...overrides,
  };
}

function makeStateWithDeck(): PersistedAppState {
  const d1 = createDeckInState(createDefaultAppState(), 'Deck 1', 'd1', NOW);
  if (!d1.ok) throw new Error(d1.error);
  const d2 = createDeckInState(d1.state, 'Deck 2', 'd2', NOW);
  if (!d2.ok) throw new Error(d2.error);
  return d2.state;
}

describe('studySession pure transitions', () => {
  it('orders due cards oldest nextReviewAt first without mutating cards on start', () => {
    const base = makeStateWithDeck();
    const state: PersistedAppState = {
      ...base,
      flashcards: [
        makeCard({ id: 'future', deckId: 'd1', nextReviewAt: NOW + 60_000 }),
        makeCard({ id: 'due-b', deckId: 'd1', nextReviewAt: NOW - 1_000, createdAt: NOW - 2_000 }),
        makeCard({ id: 'due-a', deckId: 'd1', nextReviewAt: NOW - 5_000, createdAt: NOW - 1_000 }),
        makeCard({ id: 'due-c', deckId: 'd1', nextReviewAt: NOW - 1_000, createdAt: NOW - 3_000 }),
        makeCard({ id: 'other-deck', deckId: 'd2', nextReviewAt: NOW - 9_000 }),
      ],
    };

    const started = startStudySessionInState(state, 'd1', 'normal', 's1', NOW);
    assert.equal(started.ok, true);
    if (!started.ok) return;

    // due-a (-5000), then tie at -1000 broken by createdAt: due-c (-3000) before due-b (-2000)
    assert.deepEqual(started.session.cardIds, ['due-a', 'due-c', 'due-b']);
    assert.equal(started.session.currentIndex, 0);
    assert.equal(started.session.phase, 'question');
    assert.equal(started.session.status, 'in-progress');
    assert.equal(started.session.finishedAt, null);
    assert.deepEqual(started.state.flashcards, state.flashcards);
    assert.equal(sanitizeAppState(started.state).recoveredFromCorruption, false);
  });

  it('reports missing deck, empty deck, and nearest future review accurately', () => {
    const base = makeStateWithDeck();
    assert.equal(
      getDeckStudyAvailability(base, 'nope', NOW).kind,
      'missing-deck',
    );
    assert.equal(getDeckStudyAvailability(base, 'd1', NOW).kind, 'empty-deck');

    const withFuture: PersistedAppState = {
      ...base,
      flashcards: [
        makeCard({ id: 'f1', deckId: 'd1', nextReviewAt: NOW + 50_000 }),
        makeCard({ id: 'f2', deckId: 'd1', nextReviewAt: NOW + 10_000 }),
      ],
    };
    const availability = getDeckStudyAvailability(withFuture, 'd1', NOW);
    assert.equal(availability.kind, 'no-due-cards');
    if (availability.kind === 'no-due-cards') {
      assert.equal(availability.totalCards, 2);
      assert.equal(availability.nearestReviewAt, NOW + 10_000);
    }

    const startBlocked = startStudySessionInState(
      withFuture,
      'd1',
      'normal',
      's1',
      NOW,
    );
    assert.equal(startBlocked.ok, false);
  });

  it('enforces single in-progress session but allows starting after terminal session', () => {
    const base = makeStateWithDeck();
    const state: PersistedAppState = {
      ...base,
      flashcards: [
        makeCard({ id: 'c1', deckId: 'd1', nextReviewAt: NOW }),
        makeCard({ id: 'c2', deckId: 'd2', nextReviewAt: NOW }),
      ],
    };

    const s1 = startStudySessionInState(state, 'd1', 'normal', 's1', NOW);
    assert.equal(s1.ok, true);
    if (!s1.ok) return;
    assert.equal(hasInProgressSession(s1.state), true);

    const blocked = startStudySessionInState(s1.state, 'd2', 'normal', 's2', NOW);
    assert.equal(blocked.ok, false);

    const ended = endStudySessionEarlyInState(s1.state, 's1', NOW + 5_000);
    assert.equal(ended.ok, true);
    if (!ended.ok) return;
    assert.equal(hasInProgressSession(ended.state), false);

    const s2 = startStudySessionInState(ended.state, 'd2', 'timed', 's2', NOW + 6_000);
    assert.equal(s2.ok, true);
    if (!s2.ok) return;
    assert.equal(s2.session.id, 's2');
    assert.equal(s2.session.deckId, 'd2');
  });

  it('blocks manual answers before reveal and blocks timeout in normal mode', () => {
    const base = makeStateWithDeck();
    const state: PersistedAppState = {
      ...base,
      flashcards: [makeCard({ id: 'c1', deckId: 'd1', nextReviewAt: NOW })],
    };
    const started = startStudySessionInState(state, 'd1', 'normal', 's1', NOW);
    assert.equal(started.ok, true);
    if (!started.ok) return;

    const preReveal = submitStudyAnswerInState(started.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 1_000,
    });
    assert.equal(preReveal.ok, false);

    const timeoutInNormal = submitStudyAnswerInState(started.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'timeout' },
      now: NOW + 20_000,
    });
    assert.equal(timeoutInNormal.ok, false);

    const revealed = revealStudyAnswerInState(started.state, 's1', 'c1');
    assert.equal(revealed.ok, true);
    if (!revealed.ok) return;
    assert.equal(revealed.session.phase, 'answer');

    // Second reveal is rejected
    assert.equal(revealStudyAnswerInState(revealed.state, 's1', 'c1').ok, false);
  });

  it('atomically updates box, nextReviewAt (minutes & days), stats, and summary without mutating old schedules', () => {
    const base = updateSettingsInState(makeStateWithDeck(), {
      intervalUnit: 'minutes',
    });
    const state: PersistedAppState = {
      ...base,
      flashcards: [
        makeCard({ id: 'c1', deckId: 'd1', box: 1, nextReviewAt: NOW - 3_000 }),
        makeCard({ id: 'c2', deckId: 'd1', box: 5, nextReviewAt: NOW - 2_000 }),
        makeCard({ id: 'c3', deckId: 'd1', box: 3, nextReviewAt: NOW - 1_000 }),
      ],
    };

    const started = startStudySessionInState(state, 'd1', 'normal', 's1', NOW);
    assert.equal(started.ok, true);
    if (!started.ok) return;

    // Card 1: box 1 -> known -> box 2 (+2 min), boxChanged=true
    const r1 = revealStudyAnswerInState(started.state, 's1', 'c1');
    assert.ok(r1.ok);
    const a1 = submitStudyAnswerInState(r1.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 10_000,
    });
    assert.ok(a1.ok);
    assert.equal(a1.card.box, 2);
    assert.equal(a1.card.nextReviewAt, NOW + 10_000 + 2 * MS_PER_MINUTE);
    assert.equal(a1.boxChanged, true);
    assert.equal(a1.session.currentIndex, 1);
    assert.equal(a1.session.phase, 'question');
    assert.equal(a1.session.stats.boxChangedCount, 1);
    assert.equal(a1.undoSnapshot.previousCard.box, 1);
    assert.equal(a1.undoSnapshot.nextCard.box, 2);

    // Switch settings to days mid-session: c1's already-scheduled timestamp must NOT change
    const switchedToDays = updateSettingsInState(a1.state, {
      intervalUnit: 'days',
    });
    assert.equal(
      switchedToDays.flashcards.find((c) => c.id === 'c1')?.nextReviewAt,
      NOW + 10_000 + 2 * MS_PER_MINUTE,
    );

    // Card 2: box 5 -> known -> stays box 5 (+16 days), boxChanged=false
    const r2 = revealStudyAnswerInState(switchedToDays, 's1', 'c2');
    assert.ok(r2.ok);
    const a2 = submitStudyAnswerInState(r2.state, {
      sessionId: 's1',
      cardId: 'c2',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 25_000,
    });
    assert.ok(a2.ok);
    assert.equal(a2.card.box, 5);
    assert.equal(a2.card.nextReviewAt, NOW + 25_000 + 16 * MS_PER_DAY);
    assert.equal(a2.boxChanged, false);
    assert.equal(a2.session.stats.boxChangedCount, 1);

    // Card 3: box 3 -> unknown -> box 1 (+1 day), boxChanged=true, session completed
    const r3 = revealStudyAnswerInState(a2.state, 's1', 'c3');
    assert.ok(r3.ok);
    const a3 = submitStudyAnswerInState(r3.state, {
      sessionId: 's1',
      cardId: 'c3',
      outcome: { kind: 'manual', rating: 'unknown' },
      now: NOW + 40_000,
    });
    assert.ok(a3.ok);
    assert.equal(a3.card.box, 1);
    assert.equal(a3.card.nextReviewAt, NOW + 40_000 + 1 * MS_PER_DAY);
    assert.equal(a3.session.status, 'completed');
    assert.equal(a3.session.finishedAt, NOW + 40_000);
    assert.equal(a3.session.currentIndex, 3);
    assert.equal(a3.session.stats.boxChangedCount, 2);
    assert.equal(sanitizeAppState(a3.state).recoveredFromCorruption, false);

    // Terminal session rejects any further events
    assert.equal(revealStudyAnswerInState(a3.state, 's1', 'c3').ok, false);
    assert.equal(endStudySessionEarlyInState(a3.state, 's1', NOW + 50_000).ok, false);
    assert.equal(getCurrentSessionCard(a3.state), null);

    const summary = calculateStudySessionSummary(a3.session);
    assert.deepEqual(summary, {
      correctCount: 2,
      wrongCount: 1,
      successRate: 67,
      durationMs: 40_000,
      boxChangedCount: 2,
      timedOutCount: 0,
      mode: 'normal',
    });

    const cleared = clearTerminalStudySessionInState(a3.state);
    assert.equal(cleared.activeSession, null);
  });

  it('handles timed mode: timeout before/after reveal, deadline click race, and stale callbacks', () => {
    const base = makeStateWithDeck();
    const state: PersistedAppState = {
      ...base,
      flashcards: [
        makeCard({ id: 'c1', deckId: 'd1', box: 3, nextReviewAt: NOW - 2_000 }),
        makeCard({ id: 'c2', deckId: 'd1', box: 2, nextReviewAt: NOW - 1_000 }),
      ],
    };

    const started = startStudySessionInState(state, 'd1', 'timed', 's1', NOW);
    assert.ok(started.ok);

    // Timeout rejected before deadline
    const earlyTimeout = submitStudyAnswerInState(started.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'timeout' },
      now: NOW + 14_999,
      deadlineMs: NOW + 15_000,
    });
    assert.equal(earlyTimeout.ok, false);

    // Manual answer in QUESTION phase is rejected even at/after deadline
    const manualPreReveal = submitStudyAnswerInState(started.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 15_000,
      deadlineMs: NOW + 15_000,
    });
    assert.equal(manualPreReveal.ok, false);

    // Timeout in QUESTION phase at exact deadline succeeds
    const t1 = submitStudyAnswerInState(started.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'timeout' },
      now: NOW + 15_000,
      deadlineMs: NOW + 15_000,
    });
    assert.ok(t1.ok);
    assert.equal(t1.timedOut, true);
    assert.equal(t1.card.box, 1);
    assert.equal(t1.session.currentIndex, 1);
    assert.equal(t1.session.stats.wrongCount, 1);
    assert.equal(t1.session.stats.timedOutCount, 1);
    assert.equal(t1.session.stats.boxChangedCount, 1);

    // Stale callback / double-click targeting c1 is rejected and NEVER touches c2
    const staleForC1 = submitStudyAnswerInState(t1.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'timeout' },
      now: NOW + 15_010,
      deadlineMs: NOW + 15_000,
    });
    assert.equal(staleForC1.ok, false);
    assert.equal(t1.state.flashcards.find((c) => c.id === 'c2')?.box, 2);

    // Reveal c2, then user clicks "known" right at deadline (now >= deadlineMs) -> forced Timeout!
    const r2 = revealStudyAnswerInState(t1.state, 's1', 'c2');
    assert.ok(r2.ok);
    const raceClick = submitStudyAnswerInState(r2.state, {
      sessionId: 's1',
      cardId: 'c2',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 30_000,
      deadlineMs: NOW + 30_000,
    });
    assert.ok(raceClick.ok);
    assert.equal(raceClick.timedOut, true);
    assert.equal(raceClick.card.box, 1);
    assert.equal(raceClick.session.status, 'completed');
    assert.equal(raceClick.session.stats.correctCount, 0);
    assert.equal(raceClick.session.stats.wrongCount, 2);
    assert.equal(raceClick.session.stats.timedOutCount, 2);
  });

  it('ends early without touching unanswered cards and handles 0-answered successRate safely', () => {
    const base = makeStateWithDeck();
    const c1 = makeCard({ id: 'c1', deckId: 'd1', box: 2, nextReviewAt: NOW - 2_000 });
    const c2 = makeCard({ id: 'c2', deckId: 'd1', box: 4, nextReviewAt: NOW - 1_000 });
    const state: PersistedAppState = { ...base, flashcards: [c1, c2] };

    const started = startStudySessionInState(state, 'd1', 'normal', 's1', NOW);
    assert.ok(started.ok);

    // End immediately with 0 answered
    const endedZero = endStudySessionEarlyInState(started.state, 's1', NOW + 3_000);
    assert.ok(endedZero.ok);
    assert.equal(endedZero.session.status, 'ended-early');
    assert.deepEqual(endedZero.state.flashcards, [c1, c2]);
    assert.equal(calculateStudySessionSummary(endedZero.session).successRate, 0);
    assert.equal(sanitizeAppState(endedZero.state).recoveredFromCorruption, false);

    // Answer c1 then end early -> c2 completely untouched
    const r1 = revealStudyAnswerInState(started.state, 's1', 'c1');
    assert.ok(r1.ok);
    const a1 = submitStudyAnswerInState(r1.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 2_000,
    });
    assert.ok(a1.ok);
    const endedAfterOne = endStudySessionEarlyInState(a1.state, 's1', NOW + 5_000);
    assert.ok(endedAfterOne.ok);
    assert.deepEqual(
      endedAfterOne.state.flashcards.find((c) => c.id === 'c2'),
      c2,
    );
    assert.equal(endedAfterOne.session.stats.answeredCount, 1);
    assert.equal(calculateStudySessionSummary(endedAfterOne.session).successRate, 100);
    assert.equal(sanitizeAppState(endedAfterOne.state).recoveredFromCorruption, false);
  });

  it('keeps state unchanged on save failure and allows exact retry when storage recovers', () => {
    const store = new Map<string, string>();
    let failSaves = false;
    const flakyStorage: StorageLike = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        if (failSaves) {
          const err = new Error('Storage full');
          err.name = 'QuotaExceededError';
          throw err;
        }
        store.set(k, v);
      },
      removeItem: (k) => {
        store.delete(k);
      },
    };

    const base = makeStateWithDeck();
    const initial: PersistedAppState = {
      ...base,
      flashcards: [
        makeCard({ id: 'c1', deckId: 'd1', box: 2, nextReviewAt: NOW - 2_000 }),
        makeCard({ id: 'c2', deckId: 'd1', box: 1, nextReviewAt: NOW - 1_000 }),
      ],
    };
    const started = startStudySessionInState(initial, 'd1', 'timed', 's1', NOW);
    assert.ok(started.ok);
    assert.equal(saveAppState(started.state, flakyStorage).ok, true);

    // Simulate transactional commit helper: save before mutating committed state
    let committed = started.state;
    const tryCommit = (next: PersistedAppState): boolean => {
      const saved = saveAppState(next, flakyStorage);
      if (!saved.ok) return false;
      committed = next;
      return true;
    };

    const deadline = NOW + 15_000;
    failSaves = true;
    const timeoutAttempt1 = submitStudyAnswerInState(committed, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'timeout' },
      now: deadline,
      deadlineMs: deadline,
    });
    assert.ok(timeoutAttempt1.ok);
    assert.equal(tryCommit(timeoutAttempt1.state), false);

    // Committed & stored state must remain on c1 with 0 answered
    assert.equal(committed.activeSession?.currentIndex, 0);
    assert.equal(committed.activeSession?.stats.answeredCount, 0);
    assert.equal(
      loadAppState(flakyStorage).state.activeSession?.currentIndex,
      0,
    );

    // Storage recovers -> retry targeting the same card with timeout succeeds
    failSaves = false;
    const timeoutRetry = submitStudyAnswerInState(committed, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'timeout' },
      now: deadline + 2_000,
      deadlineMs: deadline,
    });
    assert.ok(timeoutRetry.ok);
    assert.equal(tryCommit(timeoutRetry.state), true);
    assert.equal(committed.activeSession?.currentIndex, 1);
    assert.equal(committed.activeSession?.stats.timedOutCount, 1);
    assert.equal(committed.flashcards.find((c) => c.id === 'c1')?.box, 1);
    assert.equal(
      loadAppState(flakyStorage).state.activeSession?.currentIndex,
      1,
    );
    assert.ok(store.has(APP_STORAGE_KEY));
  });

  it('supports multi-step Undo/Redo in normal mode with exact timestamp restoration and branching', () => {
    const base = updateSettingsInState(makeStateWithDeck(), {
      intervalUnit: 'minutes',
    });
    const c1 = makeCard({
      id: 'c1',
      deckId: 'd1',
      box: 2,
      nextReviewAt: NOW - 5_000,
      updatedAt: NOW - 8_000,
    });
    const c2 = makeCard({
      id: 'c2',
      deckId: 'd1',
      box: 1,
      nextReviewAt: NOW - 3_000,
      updatedAt: NOW - 7_000,
    });
    const c3 = makeCard({
      id: 'c3',
      deckId: 'd1',
      box: 3,
      nextReviewAt: NOW - 1_000,
      updatedAt: NOW - 6_000,
    });
    const started = startStudySessionInState(
      { ...base, flashcards: [c1, c2, c3] },
      'd1',
      'normal',
      's1',
      NOW,
    );
    assert.ok(started.ok);

    // Answer c1 (known -> box 3) and c2 (unknown -> box 1)
    const r1 = revealStudyAnswerInState(started.state, 's1', 'c1');
    assert.ok(r1.ok);
    const a1 = submitStudyAnswerInState(r1.state, {
      sessionId: 's1',
      cardId: 'c1',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 10_000,
    });
    assert.ok(a1.ok);

    const r2 = revealStudyAnswerInState(a1.state, 's1', 'c2');
    assert.ok(r2.ok);
    const a2 = submitStudyAnswerInState(r2.state, {
      sessionId: 's1',
      cardId: 'c2',
      outcome: { kind: 'manual', rating: 'unknown' },
      now: NOW + 20_000,
    });
    assert.ok(a2.ok);
    assert.equal(a2.session.currentIndex, 2);

    // Undo c2 -> restores c2's exact previous box/nextReviewAt/updatedAt and index=1
    const u2 = undoStudyAnswerInState(a2.state, 's1', a2.undoSnapshot);
    assert.ok(u2.ok);
    assert.equal(u2.session.currentIndex, 1);
    assert.equal(u2.session.phase, 'answer');
    assert.equal(u2.card.box, c2.box);
    assert.equal(u2.card.nextReviewAt, c2.nextReviewAt);
    assert.equal(u2.card.updatedAt, c2.updatedAt);
    assert.deepEqual(u2.session.stats, a1.session.stats);
    assert.equal(sanitizeAppState(u2.state).recoveredFromCorruption, false);

    // Undo c1 as well -> back to index=0 with exact original c1
    const u1 = undoStudyAnswerInState(u2.state, 's1', a1.undoSnapshot);
    assert.ok(u1.ok);
    assert.equal(u1.session.currentIndex, 0);
    assert.equal(u1.card.box, c1.box);
    assert.equal(u1.card.nextReviewAt, c1.nextReviewAt);
    assert.equal(u1.card.updatedAt, c1.updatedAt);
    assert.equal(u1.session.stats.answeredCount, 0);

    // Redo c1 -> restores exact snapshot timestamps (does NOT recompute with Date.now)
    const redo1 = redoStudyAnswerInState(u1.state, 's1', a1.undoSnapshot);
    assert.ok(redo1.ok);
    assert.equal(redo1.session.currentIndex, 1);
    assert.equal(redo1.session.phase, 'question');
    assert.equal(redo1.card.box, 3);
    assert.equal(redo1.card.nextReviewAt, a1.card.nextReviewAt);
    assert.equal(redo1.card.updatedAt, a1.card.updatedAt);
    assert.deepEqual(redo1.session.stats, a1.session.stats);
    assert.equal(sanitizeAppState(redo1.state).recoveredFromCorruption, false);

    // Branching after Undo: re-answer c2 with 'known' instead of previous 'unknown'
    const r2Again = revealStudyAnswerInState(redo1.state, 's1', 'c2');
    assert.ok(r2Again.ok);
    const a2Branch = submitStudyAnswerInState(r2Again.state, {
      sessionId: 's1',
      cardId: 'c2',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 35_000,
    });
    assert.ok(a2Branch.ok);
    assert.equal(a2Branch.card.box, 2);
    assert.equal(a2Branch.session.stats.correctCount, 2);
    assert.equal(a2Branch.session.stats.wrongCount, 0);

    // Old redo snapshot from before the branch is rejected as stale
    assert.equal(
      redoStudyAnswerInState(a2Branch.state, 's1', a2.undoSnapshot).ok,
      false,
    );
  });

  it('forbids Undo and Redo in timed mode and on completed/ended-early sessions', () => {
    const base = makeStateWithDeck();
    const state: PersistedAppState = {
      ...base,
      flashcards: [
        makeCard({ id: 'c1', deckId: 'd1', nextReviewAt: NOW - 2_000 }),
        makeCard({ id: 'c2', deckId: 'd1', nextReviewAt: NOW - 1_000 }),
      ],
    };

    const timed = startStudySessionInState(state, 'd1', 'timed', 's-timed', NOW);
    assert.ok(timed.ok);
    const r1 = revealStudyAnswerInState(timed.state, 's-timed', 'c1');
    assert.ok(r1.ok);
    const a1 = submitStudyAnswerInState(r1.state, {
      sessionId: 's-timed',
      cardId: 'c1',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 3_000,
      deadlineMs: NOW + 15_000,
    });
    assert.ok(a1.ok);

    assert.equal(
      undoStudyAnswerInState(a1.state, 's-timed', a1.undoSnapshot).ok,
      false,
    );
    assert.equal(
      redoStudyAnswerInState(a1.state, 's-timed', a1.undoSnapshot).ok,
      false,
    );

    // Normal session ended early also rejects undo
    const normal = startStudySessionInState(state, 'd1', 'normal', 's-norm', NOW);
    assert.ok(normal.ok);
    const rn = revealStudyAnswerInState(normal.state, 's-norm', 'c1');
    assert.ok(rn.ok);
    const an = submitStudyAnswerInState(rn.state, {
      sessionId: 's-norm',
      cardId: 'c1',
      outcome: { kind: 'manual', rating: 'known' },
      now: NOW + 2_000,
    });
    assert.ok(an.ok);
    const ended = endStudySessionEarlyInState(an.state, 's-norm', NOW + 4_000);
    assert.ok(ended.ok);
    assert.equal(
      undoStudyAnswerInState(ended.state, 's-norm', an.undoSnapshot).ok,
      false,
    );
  });
});
