import type {
  AppSettings,
  DeckStats,
  Flashcard,
  LeitnerBox,
  ReviewIntervalUnit,
  ReviewRating,
} from '../types/index.ts';

export const MS_PER_MINUTE = 60 * 1000;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const LEITNER_INTERVALS: Readonly<Record<LeitnerBox, number>> = {
  1: 1,
  2: 2,
  3: 4,
  4: 8,
  5: 16,
};

function getBoxIntervalCount(box: LeitnerBox): number {
  switch (box) {
    case 1:
      return LEITNER_INTERVALS[1];
    case 2:
      return LEITNER_INTERVALS[2];
    case 3:
      return LEITNER_INTERVALS[3];
    case 4:
      return LEITNER_INTERVALS[4];
    case 5:
      return LEITNER_INTERVALS[5];
  }
}

function getNextBoxOnKnown(box: LeitnerBox): LeitnerBox {
  switch (box) {
    case 1:
      return 2;
    case 2:
      return 3;
    case 3:
      return 4;
    case 4:
      return 5;
    case 5:
      return 5;
  }
}

export interface NextReviewSchedule {
  previousBox: LeitnerBox;
  nextBox: LeitnerBox;
  nextReviewAt: number;
  boxChanged: boolean;
}

export interface FlashcardReviewResult<T extends Flashcard = Flashcard> {
  card: T;
  previousBox: LeitnerBox;
  nextBox: LeitnerBox;
  boxChanged: boolean;
}

export interface InitialCardSchedule {
  box: LeitnerBox;
  nextReviewAt: number;
}

export function getIntervalUnitMs(intervalUnit: ReviewIntervalUnit): number {
  return intervalUnit === 'minutes' ? MS_PER_MINUTE : MS_PER_DAY;
}

export function getIntervalDurationMs(
  box: LeitnerBox,
  intervalUnit: ReviewIntervalUnit,
): number {
  return getBoxIntervalCount(box) * getIntervalUnitMs(intervalUnit);
}

export function calculateNextReview(
  currentBox: LeitnerBox,
  rating: ReviewRating,
  intervalUnit: ReviewIntervalUnit,
  now: number = Date.now(),
): NextReviewSchedule {
  const nextBox: LeitnerBox =
    rating === 'known' ? getNextBoxOnKnown(currentBox) : 1;
  const nextReviewAt = now + getIntervalDurationMs(nextBox, intervalUnit);

  return {
    previousBox: currentBox,
    nextBox,
    nextReviewAt,
    boxChanged: nextBox !== currentBox,
  };
}

export function reviewFlashcard<T extends Flashcard>(
  card: T,
  rating: ReviewRating,
  settings: Pick<AppSettings, 'intervalUnit'>,
  now: number = Date.now(),
): FlashcardReviewResult<T> {
  const schedule = calculateNextReview(
    card.box,
    rating,
    settings.intervalUnit,
    now,
  );

  const updatedCard: T = {
    ...card,
    box: schedule.nextBox,
    nextReviewAt: schedule.nextReviewAt,
    updatedAt: now,
  };

  return {
    card: updatedCard,
    previousBox: schedule.previousBox,
    nextBox: schedule.nextBox,
    boxChanged: schedule.boxChanged,
  };
}

export function createInitialCardSchedule(
  now: number = Date.now(),
): InitialCardSchedule {
  return {
    box: 1,
    nextReviewAt: now,
  };
}

export function isCardDue(
  card: Pick<Flashcard, 'nextReviewAt'>,
  now: number = Date.now(),
): boolean {
  return card.nextReviewAt <= now;
}

export function getDueCardsForDeck(
  cards: readonly Flashcard[],
  deckId: string,
  now: number = Date.now(),
): Flashcard[] {
  return cards
    .filter((card) => card.deckId === deckId && isCardDue(card, now))
    .sort((a, b) => {
      if (a.nextReviewAt !== b.nextReviewAt) {
        return a.nextReviewAt - b.nextReviewAt;
      }
      if (a.createdAt !== b.createdAt) {
        return a.createdAt - b.createdAt;
      }
      return a.id.localeCompare(b.id);
    });
}

export function getNearestReviewAt(
  cards: readonly Flashcard[],
  deckId: string,
  now: number = Date.now(),
): number | null {
  let nearest: number | null = null;

  for (const card of cards) {
    if (card.deckId !== deckId || card.nextReviewAt <= now) {
      continue;
    }
    if (nearest === null || card.nextReviewAt < nearest) {
      nearest = card.nextReviewAt;
    }
  }

  return nearest;
}

export function getDeckStats(
  cards: readonly Flashcard[],
  deckId: string,
  now: number = Date.now(),
): DeckStats {
  let totalCards = 0;
  let dueCards = 0;
  let nearestFutureReview: number | null = null;

  for (const card of cards) {
    if (card.deckId !== deckId) {
      continue;
    }
    totalCards += 1;
    if (isCardDue(card, now)) {
      dueCards += 1;
    } else if (
      nearestFutureReview === null ||
      card.nextReviewAt < nearestFutureReview
    ) {
      nearestFutureReview = card.nextReviewAt;
    }
  }

  return {
    totalCards,
    dueCards,
    nearestReviewAt: dueCards > 0 ? null : nearestFutureReview,
  };
}
