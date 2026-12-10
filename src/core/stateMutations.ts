import type {
  AppSettings,
  BasicFlashcard,
  Deck,
  Flashcard,
  PersistedAppState,
  StudySession,
} from '../types/index.ts';
import { createInitialCardSchedule } from './leitner.ts';

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export type DeckMutationResult =
  | { ok: true; state: PersistedAppState; deck: Deck }
  | { ok: false; error: string };

export type BasicCardMutationResult =
  | { ok: true; state: PersistedAppState; card: BasicFlashcard }
  | { ok: false; error: string };

export type FlashcardMutationResult =
  | { ok: true; state: PersistedAppState; card: Flashcard }
  | { ok: false; error: string };

export function normalizeDeckName(name: string): string {
  return name.trim().toLowerCase();
}

export function validateDeckName(
  name: string,
  existingDecks: readonly Deck[],
  excludeDeckId?: string,
): ValidationResult<string> {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'نام مجموعه نمی‌تواند خالی باشد.' };
  }

  const normalized = normalizeDeckName(trimmed);
  const hasDuplicate = existingDecks.some(
    (deck) =>
      deck.id !== excludeDeckId && normalizeDeckName(deck.name) === normalized,
  );

  if (hasDuplicate) {
    return { ok: false, error: 'مجموعه‌ای با این نام قبلاً ثبت شده است.' };
  }

  return { ok: true, value: trimmed };
}

export function validateFlashcardContent(
  question: string,
  answer: string,
): ValidationResult<{ question: string; answer: string }> {
  const trimmedQuestion = question.trim();
  if (trimmedQuestion.length === 0) {
    return { ok: false, error: 'متن سوال نمی‌تواند خالی باشد.' };
  }

  const trimmedAnswer = answer.trim();
  if (trimmedAnswer.length === 0) {
    return { ok: false, error: 'متن پاسخ نمی‌تواند خالی باشد.' };
  }

  return {
    ok: true,
    value: { question: trimmedQuestion, answer: trimmedAnswer },
  };
}

export function createDeckInState(
  state: PersistedAppState,
  name: string,
  id: string,
  now: number = Date.now(),
): DeckMutationResult {
  const validation = validateDeckName(name, state.decks);
  if (!validation.ok) {
    return validation;
  }

  const deck: Deck = {
    id,
    name: validation.value,
    createdAt: now,
    updatedAt: now,
  };

  return {
    ok: true,
    deck,
    state: {
      ...state,
      decks: [...state.decks, deck],
    },
  };
}

export function updateDeckInState(
  state: PersistedAppState,
  deckId: string,
  name: string,
  now: number = Date.now(),
): DeckMutationResult {
  const target = state.decks.find((deck) => deck.id === deckId);
  if (!target) {
    return { ok: false, error: 'مجموعه مورد نظر پیدا نشد.' };
  }

  const validation = validateDeckName(name, state.decks, deckId);
  if (!validation.ok) {
    return validation;
  }

  const updatedDeck: Deck = {
    ...target,
    name: validation.value,
    updatedAt: now,
  };

  return {
    ok: true,
    deck: updatedDeck,
    state: {
      ...state,
      decks: state.decks.map((deck) =>
        deck.id === deckId ? updatedDeck : deck,
      ),
    },
  };
}

export function deleteDeckInState(
  state: PersistedAppState,
  deckId: string,
): PersistedAppState {
  const nextDecks = state.decks.filter((deck) => deck.id !== deckId);
  const nextFlashcards = state.flashcards.filter(
    (card) => card.deckId !== deckId,
  );
  const nextActiveSession =
    state.activeSession && state.activeSession.deckId === deckId
      ? null
      : state.activeSession;

  return {
    ...state,
    decks: nextDecks,
    flashcards: nextFlashcards,
    activeSession: nextActiveSession,
  };
}

export function createBasicCardInState(
  state: PersistedAppState,
  deckId: string,
  question: string,
  answer: string,
  id: string,
  now: number = Date.now(),
): BasicCardMutationResult {
  const deckExists = state.decks.some((deck) => deck.id === deckId);
  if (!deckExists) {
    return { ok: false, error: 'مجموعه مورد نظر پیدا نشد.' };
  }

  const validation = validateFlashcardContent(question, answer);
  if (!validation.ok) {
    return validation;
  }

  const initialSchedule = createInitialCardSchedule(now);
  const card: BasicFlashcard = {
    kind: 'basic',
    id,
    deckId,
    question: validation.value.question,
    answer: validation.value.answer,
    box: initialSchedule.box,
    nextReviewAt: initialSchedule.nextReviewAt,
    createdAt: now,
    updatedAt: now,
  };

  return {
    ok: true,
    card,
    state: {
      ...state,
      flashcards: [...state.flashcards, card],
    },
  };
}

export function updateFlashcardInState(
  state: PersistedAppState,
  cardId: string,
  question: string,
  answer: string,
  now: number = Date.now(),
): FlashcardMutationResult {
  const target = state.flashcards.find((card) => card.id === cardId);
  if (!target) {
    return { ok: false, error: 'فلش‌کارت مورد نظر پیدا نشد.' };
  }

  const validation = validateFlashcardContent(question, answer);
  if (!validation.ok) {
    return validation;
  }

  const updatedCard: Flashcard = {
    ...target,
    question: validation.value.question,
    answer: validation.value.answer,
    updatedAt: now,
  };

  return {
    ok: true,
    card: updatedCard,
    state: {
      ...state,
      flashcards: state.flashcards.map((card) =>
        card.id === cardId ? updatedCard : card,
      ),
    },
  };
}

function reconcileSessionAfterCardDelete(
  session: StudySession | null,
  deletedCardId: string,
  now: number,
): StudySession | null {
  if (!session) {
    return null;
  }

  const removedIndex = session.cardIds.indexOf(deletedCardId);
  if (removedIndex === -1) {
    return session;
  }

  const nextCardIds = session.cardIds.filter((id) => id !== deletedCardId);
  if (nextCardIds.length === 0) {
    return null;
  }

  // If the deleted card was already answered, stats cannot be decomposed accurately,
  // so clear the active session safely rather than leaving inconsistent counters.
  if (removedIndex < session.currentIndex) {
    return null;
  }

  const nextTotal = nextCardIds.length;
  const nextPhase =
    removedIndex === session.currentIndex ? 'question' : session.phase;

  if (session.status === 'in-progress' && session.currentIndex >= nextTotal) {
    if (session.stats.answeredCount === 0) {
      return null;
    }
    return {
      ...session,
      cardIds: nextCardIds,
      currentIndex: nextTotal,
      phase: 'question',
      status: 'completed',
      finishedAt: now,
      stats: {
        ...session.stats,
        totalCards: nextTotal,
      },
    };
  }

  return {
    ...session,
    cardIds: nextCardIds,
    phase: nextPhase,
    stats: {
      ...session.stats,
      totalCards: nextTotal,
    },
  };
}

export function deleteFlashcardInState(
  state: PersistedAppState,
  cardId: string,
  now: number = Date.now(),
): PersistedAppState {
  const nextFlashcards = state.flashcards.filter((card) => card.id !== cardId);
  const nextActiveSession = reconcileSessionAfterCardDelete(
    state.activeSession,
    cardId,
    now,
  );

  return {
    ...state,
    flashcards: nextFlashcards,
    activeSession: nextActiveSession,
  };
}

export function updateSettingsInState(
  state: PersistedAppState,
  patch: Partial<AppSettings>,
): PersistedAppState {
  const nextIntervalUnit =
    patch.intervalUnit === 'days' || patch.intervalUnit === 'minutes'
      ? patch.intervalUnit
      : state.settings.intervalUnit;

  const nextTimedSeconds =
    typeof patch.timedModeSeconds === 'number' &&
    Number.isInteger(patch.timedModeSeconds) &&
    patch.timedModeSeconds > 0
      ? patch.timedModeSeconds
      : state.settings.timedModeSeconds;

  return {
    ...state,
    settings: {
      intervalUnit: nextIntervalUnit,
      timedModeSeconds: nextTimedSeconds,
    },
  };
}
