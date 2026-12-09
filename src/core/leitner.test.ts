import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BasicFlashcard, LeitnerBox, ReviewRating } from '../types/index.ts';
import {
  LEITNER_INTERVALS,
  MS_PER_DAY,
  MS_PER_MINUTE,
  calculateNextReview,
  createInitialCardSchedule,
  getDeckStats,
  getDueCardsForDeck,
  getNearestReviewAt,
  isCardDue,
  reviewFlashcard,
} from './leitner.ts';

const BASE_NOW = 1_700_000_000_000;

function makeCard(
  overrides: Partial<BasicFlashcard> & { id: string; deckId?: string },
): BasicFlashcard {
  return {
    kind: 'basic',
    deckId: overrides.deckId ?? 'deck-1',
    question: 'Q',
    answer: 'A',
    box: 1,
    nextReviewAt: BASE_NOW,
    createdAt: BASE_NOW - 10_000,
    updatedAt: BASE_NOW - 10_000,
    ...overrides,
  };
}

describe('Leitner transition table (all 10 states)', () => {
  const transitionCases: ReadonlyArray<{
    box: LeitnerBox;
    rating: ReviewRating;
    expectedBox: LeitnerBox;
    expectedInterval: number;
    expectedChanged: boolean;
  }> = [
    // Known transitions
    { box: 1, rating: 'known', expectedBox: 2, expectedInterval: 2, expectedChanged: true },
    { box: 2, rating: 'known', expectedBox: 3, expectedInterval: 4, expectedChanged: true },
    { box: 3, rating: 'known', expectedBox: 4, expectedInterval: 8, expectedChanged: true },
    { box: 4, rating: 'known', expectedBox: 5, expectedInterval: 16, expectedChanged: true },
    { box: 5, rating: 'known', expectedBox: 5, expectedInterval: 16, expectedChanged: false },
    // Unknown transitions
    { box: 1, rating: 'unknown', expectedBox: 1, expectedInterval: 1, expectedChanged: false },
    { box: 2, rating: 'unknown', expectedBox: 1, expectedInterval: 1, expectedChanged: true },
    { box: 3, rating: 'unknown', expectedBox: 1, expectedInterval: 1, expectedChanged: true },
    { box: 4, rating: 'unknown', expectedBox: 1, expectedInterval: 1, expectedChanged: true },
    { box: 5, rating: 'unknown', expectedBox: 1, expectedInterval: 1, expectedChanged: true },
  ];

  it('uses exact fixed intervals 1, 2, 4, 8, 16', () => {
    assert.deepEqual(LEITNER_INTERVALS, { 1: 1, 2: 2, 3: 4, 4: 8, 5: 16 });
  });

  for (const tc of transitionCases) {
    it(`days mode: box ${tc.box} + ${tc.rating} -> box ${tc.expectedBox} (+${tc.expectedInterval}d)`, () => {
      const result = calculateNextReview(tc.box, tc.rating, 'days', BASE_NOW);

      assert.equal(result.previousBox, tc.box);
      assert.equal(result.nextBox, tc.expectedBox);
      assert.equal(result.boxChanged, tc.expectedChanged);
      assert.equal(
        result.nextReviewAt,
        BASE_NOW + tc.expectedInterval * MS_PER_DAY,
      );
    });

    it(`minutes mode: box ${tc.box} + ${tc.rating} -> box ${tc.expectedBox} (+${tc.expectedInterval}m)`, () => {
      const result = calculateNextReview(tc.box, tc.rating, 'minutes', BASE_NOW);

      assert.equal(result.previousBox, tc.box);
      assert.equal(result.nextBox, tc.expectedBox);
      assert.equal(result.boxChanged, tc.expectedChanged);
      assert.equal(
        result.nextReviewAt,
        BASE_NOW + tc.expectedInterval * MS_PER_MINUTE,
      );
    });
  }

  it('reviewFlashcard returns a new card object without mutating original', () => {
    const original = makeCard({ id: 'c1', box: 3 });
    const result = reviewFlashcard(
      original,
      'known',
      { intervalUnit: 'days' },
      BASE_NOW,
    );

    assert.equal(original.box, 3);
    assert.equal(result.card.box, 4);
    assert.equal(result.boxChanged, true);
    assert.equal(result.card.nextReviewAt, BASE_NOW + 8 * MS_PER_DAY);
    assert.equal(result.card.updatedAt, BASE_NOW);
  });
});

describe('Leitner scheduling helpers', () => {
  it('createInitialCardSchedule places new cards in box 1 as immediately due', () => {
    const schedule = createInitialCardSchedule(BASE_NOW);
    assert.equal(schedule.box, 1);
    assert.equal(schedule.nextReviewAt, BASE_NOW);
    assert.equal(isCardDue(schedule, BASE_NOW), true);
  });

  it('isCardDue checks nextReviewAt <= now', () => {
    assert.equal(isCardDue({ nextReviewAt: BASE_NOW - 1 }, BASE_NOW), true);
    assert.equal(isCardDue({ nextReviewAt: BASE_NOW }, BASE_NOW), true);
    assert.equal(isCardDue({ nextReviewAt: BASE_NOW + 1 }, BASE_NOW), false);
  });

  it('getDueCardsForDeck filters by deck and sorts oldest due first with stable tie-breakers', () => {
    const cards = [
      makeCard({ id: 'c-future', nextReviewAt: BASE_NOW + 5000 }),
      makeCard({ id: 'c-other-deck', deckId: 'deck-2', nextReviewAt: BASE_NOW - 9999 }),
      makeCard({ id: 'c-tie-b', nextReviewAt: BASE_NOW - 1000, createdAt: BASE_NOW - 200 }),
      makeCard({ id: 'c-tie-a', nextReviewAt: BASE_NOW - 1000, createdAt: BASE_NOW - 300 }),
      makeCard({ id: 'c-oldest', nextReviewAt: BASE_NOW - 5000 }),
      makeCard({ id: 'c-now', nextReviewAt: BASE_NOW }),
    ];

    const due = getDueCardsForDeck(cards, 'deck-1', BASE_NOW);
    assert.deepEqual(
      due.map((c) => c.id),
      ['c-oldest', 'c-tie-a', 'c-tie-b', 'c-now'],
    );
  });

  it('getNearestReviewAt returns earliest future timestamp or null when empty/none', () => {
    assert.equal(getNearestReviewAt([], 'deck-1', BASE_NOW), null);

    const cards = [
      makeCard({ id: 'c1', nextReviewAt: BASE_NOW + 10_000 }),
      makeCard({ id: 'c2', nextReviewAt: BASE_NOW + 3_000 }),
      makeCard({ id: 'c3', deckId: 'deck-2', nextReviewAt: BASE_NOW + 1_000 }),
    ];
    assert.equal(getNearestReviewAt(cards, 'deck-1', BASE_NOW), BASE_NOW + 3_000);
  });

  it('getDeckStats computes totalCards, dueCards, and nearestReviewAt accurately', () => {
    const cards = [
      makeCard({ id: 'c1', nextReviewAt: BASE_NOW + 5_000 }),
      makeCard({ id: 'c2', nextReviewAt: BASE_NOW + 2_000 }),
      makeCard({ id: 'c3', deckId: 'deck-2', nextReviewAt: BASE_NOW - 1_000 }),
    ];

    assert.deepEqual(getDeckStats(cards, 'deck-1', BASE_NOW), {
      totalCards: 2,
      dueCards: 0,
      nearestReviewAt: BASE_NOW + 2_000,
    });

    assert.deepEqual(getDeckStats(cards, 'deck-2', BASE_NOW), {
      totalCards: 1,
      dueCards: 1,
      nearestReviewAt: null,
    });

    assert.deepEqual(getDeckStats(cards, 'deck-empty', BASE_NOW), {
      totalCards: 0,
      dueCards: 0,
      nearestReviewAt: null,
    });
  });
});
