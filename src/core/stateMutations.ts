import {
  CURRENT_SCHEMA_VERSION,
  type AppSettings,
  type BasicFlashcard,
  type ClozeFlashcard,
  type Deck,
  type ExportPayload,
  type Flashcard,
  type PersistedAppState,
  type StudySession,
} from '../types/index.ts';
import { reconcileClozeGroup } from './cloze.ts';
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
  if (target.kind === 'cloze') {
    return {
      ok: false,
      error: 'سوال و پاسخ کارت جای خالی از متن گروه ساخته می‌شود؛ متن گروه را ویرایش کنید.',
    };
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

  // Answered IDs are session history. Keep their position and recorded stats
  // while there are still cards to review; deleted cards cannot be reopened.
  if (removedIndex < session.currentIndex) {
    return session.status === 'in-progress' ? { ...session } : null;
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
      finishedAt: Math.max(now, session.startedAt),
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
  return deleteFlashcardsInState(state, [cardId], now);
}

/** Removes several cards in one step, reconciling the session for each id. */
export function deleteFlashcardsInState(
  state: PersistedAppState,
  cardIds: readonly string[],
  now: number = Date.now(),
): PersistedAppState {
  if (cardIds.length === 0) {
    return state;
  }
  const removed = new Set(cardIds);
  return {
    ...state,
    flashcards: state.flashcards.filter((card) => !removed.has(card.id)),
    activeSession: reconcileSessionAfterCardsDelete(
      state.activeSession,
      removed,
      now,
    ),
  };
}

function reconcileSessionAfterCardsDelete(
  session: StudySession | null,
  deletedCardIds: Iterable<string>,
  now: number,
): StudySession | null {
  let next = session;
  for (const id of deletedCardIds) {
    next = reconcileSessionAfterCardDelete(next, id, now);
  }
  return next;
}

export type ClozeGroupMutationResult =
  | { ok: true; state: PersistedAppState; cards: ClozeFlashcard[] }
  | { ok: false; error: string };

export function getClozeGroupCards(
  cards: readonly Flashcard[],
  clozeGroupId: string,
): ClozeFlashcard[] {
  return cards
    .filter(
      (card): card is ClozeFlashcard =>
        card.kind === 'cloze' && card.clozeGroupId === clozeGroupId,
    )
    .sort((a, b) => a.clozeIndex - b.clozeIndex);
}

export function createClozeCardsInState(
  state: PersistedAppState,
  deckId: string,
  sourceText: string,
  clozeGroupId: string,
  createId: () => string,
  now: number = Date.now(),
): ClozeGroupMutationResult {
  if (!state.decks.some((deck) => deck.id === deckId)) {
    return { ok: false, error: 'مجموعه مورد نظر پیدا نشد.' };
  }
  if (getClozeGroupCards(state.flashcards, clozeGroupId).length > 0) {
    return { ok: false, error: 'شناسهٔ گروه جای خالی تکراری است.' };
  }

  const result = reconcileClozeGroup({
    sourceText,
    deckId,
    clozeGroupId,
    existingCards: [],
    createId,
    now,
  });
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    cards: result.value.cards,
    state: {
      ...state,
      flashcards: [...state.flashcards, ...result.value.cards],
    },
  };
}

/**
 * Applies a whole cloze-group edit atomically. On validation failure the
 * original state is untouched. Removed blanks go through the same session
 * reconciliation as single-card deletes; new cards never join a running session.
 */
export function updateClozeGroupInState(
  state: PersistedAppState,
  clozeGroupId: string,
  sourceText: string,
  createId: () => string,
  now: number = Date.now(),
): ClozeGroupMutationResult {
  const existing = getClozeGroupCards(state.flashcards, clozeGroupId);
  const first = existing[0];
  if (!first) {
    return { ok: false, error: 'گروه جای خالی مورد نظر پیدا نشد.' };
  }

  const result = reconcileClozeGroup({
    sourceText,
    deckId: first.deckId,
    clozeGroupId,
    existingCards: existing,
    createId,
    now,
  });
  if (!result.ok) {
    return result;
  }

  // Keep the group at its original position in the card list.
  const nextFlashcards: Flashcard[] = [];
  let inserted = false;
  for (const card of state.flashcards) {
    if (card.kind === 'cloze' && card.clozeGroupId === clozeGroupId) {
      if (!inserted) {
        nextFlashcards.push(...result.value.cards);
        inserted = true;
      }
      continue;
    }
    nextFlashcards.push(card);
  }

  return {
    ok: true,
    cards: result.value.cards,
    state: {
      ...state,
      flashcards: nextFlashcards,
      activeSession: reconcileSessionAfterCardsDelete(
        state.activeSession,
        result.value.removedIds,
        now,
      ),
    },
  };
}

export function deleteClozeGroupInState(
  state: PersistedAppState,
  clozeGroupId: string,
  now: number = Date.now(),
): PersistedAppState {
  const ids = getClozeGroupCards(state.flashcards, clozeGroupId).map(
    (card) => card.id,
  );
  return deleteFlashcardsInState(state, ids, now);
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

/**
 * Replaces decks and flashcards from a strictly validated backup payload while
 * preserving user settings and clearing any active session from the old dataset.
 */
export function replaceDatasetFromBackupInState(
  state: PersistedAppState,
  payload: ExportPayload,
): PersistedAppState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    decks: payload.decks.map((deck) => ({ ...deck })),
    flashcards: payload.flashcards.map((card) => ({ ...card })),
    activeSession: null,
    settings: { ...state.settings },
  };
}
