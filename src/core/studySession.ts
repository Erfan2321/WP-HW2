import type {
  Deck,
  Flashcard,
  PersistedAppState,
  ReviewRating,
  StudyCardSnapshot,
  StudyMode,
  StudySession,
  StudySessionStats,
  StudySessionSummary,
  StudyUndoSnapshot,
} from '../types/index.ts';
import {
  getDueCardsForDeck,
  getNearestReviewAt,
  reviewFlashcard,
} from './leitner.ts';

export type DeckStudyAvailability =
  | { kind: 'missing-deck' }
  | { kind: 'empty-deck'; deck: Deck }
  | {
      kind: 'no-due-cards';
      deck: Deck;
      totalCards: number;
      nearestReviewAt: number | null;
    }
  | { kind: 'ready'; deck: Deck; totalCards: number; dueCount: number };

export type StartStudySessionResult =
  | { ok: true; state: PersistedAppState; session: StudySession }
  | { ok: false; error: string };

export type RevealStudyAnswerResult =
  | { ok: true; state: PersistedAppState; session: StudySession }
  | { ok: false; error: string };

export type StudyAnswerOutcome =
  | { kind: 'manual'; rating: ReviewRating }
  | { kind: 'timeout' };

export interface SubmitStudyAnswerInput {
  sessionId: string;
  cardId: string;
  outcome: StudyAnswerOutcome;
  now: number;
  /** Runtime deadline for timed mode; if now >= deadlineMs only timeout is allowed. */
  deadlineMs?: number;
}

export type SubmitStudyAnswerResult =
  | {
      ok: true;
      state: PersistedAppState;
      session: StudySession;
      card: Flashcard;
      boxChanged: boolean;
      timedOut: boolean;
      /** Ephemeral snapshot for Undo/Redo in Work Order 3 (never persisted). */
      undoSnapshot: StudyUndoSnapshot;
    }
  | { ok: false; error: string };

export type EndStudySessionResult =
  | { ok: true; state: PersistedAppState; session: StudySession }
  | { ok: false; error: string };

export type UndoRedoStudyResult =
  | { ok: true; state: PersistedAppState; session: StudySession; card: Flashcard }
  | { ok: false; error: string };

export function hasInProgressSession(
  state: Pick<PersistedAppState, 'activeSession'>,
): boolean {
  return (
    state.activeSession !== null && state.activeSession.status === 'in-progress'
  );
}

export function getCurrentSessionCard(
  state: Pick<PersistedAppState, 'activeSession' | 'flashcards'>,
): Flashcard | null {
  const session = state.activeSession;
  if (!session || session.status !== 'in-progress') {
    return null;
  }
  const currentCardId = session.cardIds[session.currentIndex];
  if (!currentCardId) {
    return null;
  }
  return (
    state.flashcards.find(
      (card) => card.id === currentCardId && card.deckId === session.deckId,
    ) ?? null
  );
}

export function getDeckStudyAvailability(
  state: Pick<PersistedAppState, 'decks' | 'flashcards'>,
  deckId: string,
  now: number = Date.now(),
): DeckStudyAvailability {
  const deck = state.decks.find((item) => item.id === deckId);
  if (!deck) {
    return { kind: 'missing-deck' };
  }

  let totalCards = 0;
  for (const card of state.flashcards) {
    if (card.deckId === deckId) {
      totalCards += 1;
    }
  }

  if (totalCards === 0) {
    return { kind: 'empty-deck', deck };
  }

  const dueCards = getDueCardsForDeck(state.flashcards, deckId, now);
  if (dueCards.length === 0) {
    return {
      kind: 'no-due-cards',
      deck,
      totalCards,
      nearestReviewAt: getNearestReviewAt(state.flashcards, deckId, now),
    };
  }

  return {
    kind: 'ready',
    deck,
    totalCards,
    dueCount: dueCards.length,
  };
}

export function startStudySessionInState(
  state: PersistedAppState,
  deckId: string,
  mode: StudyMode,
  sessionId: string,
  now: number = Date.now(),
): StartStudySessionResult {
  if (hasInProgressSession(state)) {
    return {
      ok: false,
      error:
        'در حال حاضر یک جلسهٔ مطالعه نیمه‌تمام دارید. ابتدا آن را ادامه دهید یا پایان دهید.',
    };
  }

  const deck = state.decks.find((item) => item.id === deckId);
  if (!deck) {
    return { ok: false, error: 'مجموعه مورد نظر پیدا نشد.' };
  }

  const dueCards = getDueCardsForDeck(state.flashcards, deckId, now);
  if (dueCards.length === 0) {
    return {
      ok: false,
      error: 'در حال حاضر هیچ کارتی در این مجموعه سررسید نشده است.',
    };
  }

  const session: StudySession = {
    id: sessionId,
    deckId,
    mode,
    cardIds: dueCards.map((card) => card.id),
    currentIndex: 0,
    phase: 'question',
    status: 'in-progress',
    startedAt: now,
    finishedAt: null,
    stats: {
      totalCards: dueCards.length,
      answeredCount: 0,
      correctCount: 0,
      wrongCount: 0,
      boxChangedCount: 0,
      timedOutCount: 0,
    },
  };

  return {
    ok: true,
    session,
    state: {
      ...state,
      activeSession: session,
    },
  };
}

export function revealStudyAnswerInState(
  state: PersistedAppState,
  expectedSessionId: string,
  expectedCardId: string,
): RevealStudyAnswerResult {
  const session = state.activeSession;
  if (!session || session.id !== expectedSessionId) {
    return { ok: false, error: 'جلسهٔ مطالعه معتبر پیدا نشد.' };
  }
  if (session.status !== 'in-progress') {
    return { ok: false, error: 'این جلسهٔ مطالعه قبلاً پایان یافته است.' };
  }
  if (session.phase !== 'question') {
    return { ok: false, error: 'پاسخ این کارت هم‌اکنون نمایش داده شده است.' };
  }
  const currentCardId = session.cardIds[session.currentIndex];
  if (currentCardId !== expectedCardId) {
    return { ok: false, error: 'کارت فعلی جلسه تغییر کرده است.' };
  }

  const nextSession: StudySession = {
    ...session,
    phase: 'answer',
  };

  return {
    ok: true,
    session: nextSession,
    state: {
      ...state,
      activeSession: nextSession,
    },
  };
}

function toCardSnapshot(card: Flashcard): StudyCardSnapshot {
  return {
    id: card.id,
    box: card.box,
    nextReviewAt: card.nextReviewAt,
    updatedAt: card.updatedAt,
  };
}

export function submitStudyAnswerInState(
  state: PersistedAppState,
  input: SubmitStudyAnswerInput,
): SubmitStudyAnswerResult {
  const session = state.activeSession;
  if (!session || session.id !== input.sessionId) {
    return { ok: false, error: 'جلسهٔ مطالعه معتبر پیدا نشد.' };
  }
  if (session.status !== 'in-progress') {
    return { ok: false, error: 'این جلسهٔ مطالعه قبلاً پایان یافته است.' };
  }

  const currentCardId = session.cardIds[session.currentIndex];
  if (currentCardId !== input.cardId) {
    return { ok: false, error: 'این کارت دیگر کارت فعال جلسه نیست.' };
  }

  const cardIndexInState = state.flashcards.findIndex(
    (item) => item.id === currentCardId && item.deckId === session.deckId,
  );
  const currentCard =
    cardIndexInState >= 0 ? state.flashcards[cardIndexInState] : undefined;
  if (!currentCard) {
    return { ok: false, error: 'کارت فعال جلسه در مجموعه یافت نشد.' };
  }

  let effectiveRating: ReviewRating;
  let timedOut: boolean;

  if (input.outcome.kind === 'timeout') {
    if (session.mode !== 'timed') {
      return {
        ok: false,
        error: 'ثبت اتمام زمان فقط در حالت مطالعهٔ زمان‌دار مجاز است.',
      };
    }
    if (input.deadlineMs !== undefined && input.now < input.deadlineMs) {
      return {
        ok: false,
        error: 'مهلت پاسخ‌گویی به این کارت هنوز به پایان نرسیده است.',
      };
    }
    effectiveRating = 'unknown';
    timedOut = true;
  } else {
    if (session.phase !== 'answer') {
      return {
        ok: false,
        error: 'پیش از ثبت پاسخ باید ابتدا پاسخ کارت را مشاهده کنید.',
      };
    }

    const deadlinePassed =
      session.mode === 'timed' &&
      input.deadlineMs !== undefined &&
      input.now >= input.deadlineMs;

    if (deadlinePassed) {
      effectiveRating = 'unknown';
      timedOut = true;
    } else {
      effectiveRating = input.outcome.rating;
      timedOut = false;
    }
  }

  const reviewed = reviewFlashcard(
    currentCard,
    effectiveRating,
    state.settings,
    input.now,
  );

  const nextFlashcards = state.flashcards.slice();
  nextFlashcards[cardIndexInState] = reviewed.card;

  const previousIndex = session.currentIndex;
  const nextIndex = previousIndex + 1;
  const isCompleted = nextIndex >= session.cardIds.length;

  const previousStats: StudySessionStats = { ...session.stats };
  const nextStats: StudySessionStats = {
    totalCards: session.stats.totalCards,
    answeredCount: session.stats.answeredCount + 1,
    correctCount:
      session.stats.correctCount + (effectiveRating === 'known' ? 1 : 0),
    wrongCount:
      session.stats.wrongCount + (effectiveRating === 'unknown' ? 1 : 0),
    boxChangedCount:
      session.stats.boxChangedCount + (reviewed.boxChanged ? 1 : 0),
    timedOutCount: session.stats.timedOutCount + (timedOut ? 1 : 0),
  };

  const nextSession: StudySession = {
    ...session,
    currentIndex: nextIndex,
    phase: 'question',
    status: isCompleted ? 'completed' : 'in-progress',
    finishedAt: isCompleted ? Math.max(input.now, session.startedAt) : null,
    stats: nextStats,
  };

  const undoSnapshot: StudyUndoSnapshot = {
    previousCard: toCardSnapshot(currentCard),
    nextCard: toCardSnapshot(reviewed.card),
    previousIndex,
    nextIndex,
    previousStats,
    nextStats,
    rating: effectiveRating,
  };

  return {
    ok: true,
    session: nextSession,
    card: reviewed.card,
    boxChanged: reviewed.boxChanged,
    timedOut,
    undoSnapshot,
    state: {
      ...state,
      flashcards: nextFlashcards,
      activeSession: nextSession,
    },
  };
}

export function endStudySessionEarlyInState(
  state: PersistedAppState,
  expectedSessionId: string,
  now: number = Date.now(),
): EndStudySessionResult {
  const session = state.activeSession;
  if (!session || session.id !== expectedSessionId) {
    return { ok: false, error: 'جلسهٔ مطالعه معتبر پیدا نشد.' };
  }
  if (session.status !== 'in-progress') {
    return { ok: false, error: 'این جلسهٔ مطالعه قبلاً پایان یافته است.' };
  }

  const nextSession: StudySession = {
    ...session,
    status: 'ended-early',
    finishedAt: Math.max(now, session.startedAt),
  };

  return {
    ok: true,
    session: nextSession,
    state: {
      ...state,
      activeSession: nextSession,
    },
  };
}

function matchesCardSnapshot(
  card: Flashcard,
  snapshot: StudyCardSnapshot,
): boolean {
  return (
    card.id === snapshot.id &&
    card.box === snapshot.box &&
    card.nextReviewAt === snapshot.nextReviewAt &&
    card.updatedAt === snapshot.updatedAt
  );
}

/**
 * Reverts the most recently answered card in a normal (untimed) study session
 * back to its exact prior box, nextReviewAt, updatedAt, index, and stats.
 */
export function undoStudyAnswerInState(
  state: PersistedAppState,
  expectedSessionId: string,
  snapshot: StudyUndoSnapshot,
): UndoRedoStudyResult {
  const session = state.activeSession;
  if (!session || session.id !== expectedSessionId) {
    return { ok: false, error: 'جلسهٔ مطالعه معتبر پیدا نشد.' };
  }
  if (session.mode !== 'normal') {
    return {
      ok: false,
      error: 'امکان بازگشت (Undo) در حالت مطالعهٔ زمان‌دار مجاز نیست.',
    };
  }
  if (session.status !== 'in-progress') {
    return {
      ok: false,
      error: 'پس از پایان جلسه امکان بازگشت وجود ندارد.',
    };
  }
  if (
    session.currentIndex !== snapshot.nextIndex ||
    session.cardIds[snapshot.previousIndex] !== snapshot.previousCard.id
  ) {
    return {
      ok: false,
      error: 'وضعیت فعلی جلسه با سابقهٔ بازگشت هم‌خوانی ندارد.',
    };
  }

  const cardIdx = state.flashcards.findIndex(
    (item) =>
      item.id === snapshot.previousCard.id && item.deckId === session.deckId,
  );
  const currentCard = cardIdx >= 0 ? state.flashcards[cardIdx] : undefined;
  if (!currentCard || !matchesCardSnapshot(currentCard, snapshot.nextCard)) {
    return {
      ok: false,
      error: 'کارت هدف تغییر کرده یا دیگر متعلق به این وضعیت نیست.',
    };
  }

  const restoredCard: Flashcard = {
    ...currentCard,
    box: snapshot.previousCard.box,
    nextReviewAt: snapshot.previousCard.nextReviewAt,
    updatedAt: snapshot.previousCard.updatedAt,
  };

  const nextFlashcards = state.flashcards.slice();
  nextFlashcards[cardIdx] = restoredCard;

  const nextSession: StudySession = {
    ...session,
    currentIndex: snapshot.previousIndex,
    phase: 'answer',
    status: 'in-progress',
    finishedAt: null,
    stats: { ...snapshot.previousStats },
  };

  return {
    ok: true,
    session: nextSession,
    card: restoredCard,
    state: {
      ...state,
      flashcards: nextFlashcards,
      activeSession: nextSession,
    },
  };
}

/**
 * Re-applies a previously undone answer in a normal study session using the
 * exact timestamps and stats captured in the original snapshot (never Date.now()).
 */
export function redoStudyAnswerInState(
  state: PersistedAppState,
  expectedSessionId: string,
  snapshot: StudyUndoSnapshot,
): UndoRedoStudyResult {
  const session = state.activeSession;
  if (!session || session.id !== expectedSessionId) {
    return { ok: false, error: 'جلسهٔ مطالعه معتبر پیدا نشد.' };
  }
  if (session.mode !== 'normal') {
    return {
      ok: false,
      error: 'امکان انجام مجدد (Redo) در حالت مطالعهٔ زمان‌دار مجاز نیست.',
    };
  }
  if (session.status !== 'in-progress') {
    return {
      ok: false,
      error: 'پس از پایان جلسه امکان انجام مجدد وجود ندارد.',
    };
  }
  if (
    session.currentIndex !== snapshot.previousIndex ||
    session.cardIds[snapshot.previousIndex] !== snapshot.nextCard.id
  ) {
    return {
      ok: false,
      error: 'وضعیت فعلی جلسه با سابقهٔ انجام مجدد هم‌خوانی ندارد.',
    };
  }

  const cardIdx = state.flashcards.findIndex(
    (item) =>
      item.id === snapshot.nextCard.id && item.deckId === session.deckId,
  );
  const currentCard = cardIdx >= 0 ? state.flashcards[cardIdx] : undefined;
  if (
    !currentCard ||
    !matchesCardSnapshot(currentCard, snapshot.previousCard)
  ) {
    return {
      ok: false,
      error: 'کارت هدف تغییر کرده یا دیگر متعلق به این وضعیت نیست.',
    };
  }

  const reappliedCard: Flashcard = {
    ...currentCard,
    box: snapshot.nextCard.box,
    nextReviewAt: snapshot.nextCard.nextReviewAt,
    updatedAt: snapshot.nextCard.updatedAt,
  };

  const nextFlashcards = state.flashcards.slice();
  nextFlashcards[cardIdx] = reappliedCard;

  const isCompleted = snapshot.nextIndex >= session.cardIds.length;
  const nextSession: StudySession = {
    ...session,
    currentIndex: snapshot.nextIndex,
    phase: 'question',
    status: isCompleted ? 'completed' : 'in-progress',
    finishedAt: isCompleted
      ? Math.max(snapshot.nextCard.updatedAt, session.startedAt)
      : null,
    stats: { ...snapshot.nextStats },
  };

  return {
    ok: true,
    session: nextSession,
    card: reappliedCard,
    state: {
      ...state,
      flashcards: nextFlashcards,
      activeSession: nextSession,
    },
  };
}

export function clearTerminalStudySessionInState(
  state: PersistedAppState,
): PersistedAppState {
  if (!state.activeSession || state.activeSession.status === 'in-progress') {
    return state;
  }
  return {
    ...state,
    activeSession: null,
  };
}

export function calculateStudySessionSummary(
  session: StudySession,
  now: number = Date.now(),
): StudySessionSummary {
  const answered = session.stats.answeredCount;
  const successRate =
    answered === 0
      ? 0
      : Math.round((session.stats.correctCount / answered) * 100);
  const endTime = session.finishedAt ?? now;
  const durationMs = Math.max(0, endTime - session.startedAt);

  return {
    correctCount: session.stats.correctCount,
    wrongCount: session.stats.wrongCount,
    successRate,
    durationMs,
    boxChangedCount: session.stats.boxChangedCount,
    timedOutCount: session.stats.timedOutCount,
    mode: session.mode,
  };
}
