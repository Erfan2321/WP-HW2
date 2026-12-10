import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Flashcard } from '../types/index.ts';
import { filterFlashcards, getNextCardDueTransitionAt } from './cardFilter.ts';

const NOW = 1_700_000_000_000;

const SAMPLE_CARDS: readonly Flashcard[] = [
  {
    kind: 'basic',
    id: 'c1',
    deckId: 'd1',
    question: 'What is HTTP?',
    answer: 'HyperText Transfer Protocol',
    box: 1,
    nextReviewAt: NOW - 1_000, // due
    createdAt: NOW - 5_000,
    updatedAt: NOW - 5_000,
  },
  {
    kind: 'basic',
    id: 'c2',
    deckId: 'd1',
    question: 'مفهوم Closure در جاوااسکریپت',
    answer: 'دسترسی تابع داخلی به Scope بیرونی',
    box: 2,
    nextReviewAt: NOW, // exact equality boundary -> due
    createdAt: NOW - 4_000,
    updatedAt: NOW - 4_000,
  },
  {
    kind: 'cloze',
    id: 'c3',
    deckId: 'd2',
    question: 'پایتخت ایران [...] و پایتخت فرانسه پاریس است',
    answer: 'تهران',
    box: 3,
    nextReviewAt: NOW + 60_000, // not due
    createdAt: NOW - 3_000,
    updatedAt: NOW - 3_000,
    clozeGroupId: 'g1',
    clozeSourceText: 'پایتخت ایران [[تهران]] و پایتخت فرانسه [[پاریس]] است',
    clozeIndex: 0,
    clozeText: 'تهران',
  },
  {
    kind: 'basic',
    id: 'c4',
    deckId: 'd2',
    question: 'Capital of France',
    answer: 'Paris',
    box: 4,
    nextReviewAt: NOW + 120_000, // not due
    createdAt: NOW - 2_000,
    updatedAt: NOW - 2_000,
  },
];

describe('cardFilter pure search and status filtering', () => {
  it('passes all cards when query is empty or whitespace-only', () => {
    const allEmpty = filterFlashcards(
      SAMPLE_CARDS,
      { query: '', status: 'all' },
      NOW,
    );
    const allSpaces = filterFlashcards(
      SAMPLE_CARDS,
      { query: '   \t ', status: 'all' },
      NOW,
    );
    assert.deepEqual(
      allEmpty.map((c) => c.id),
      ['c1', 'c2', 'c3', 'c4'],
    );
    assert.deepEqual(
      allSpaces.map((c) => c.id),
      ['c1', 'c2', 'c3', 'c4'],
    );
  });

  it('matches English case-insensitively in both question and answer', () => {
    // Matches question ("HTTP") via lowercase query
    assert.deepEqual(
      filterFlashcards(SAMPLE_CARDS, { query: 'http', status: 'all' }, NOW).map(
        (c) => c.id,
      ),
      ['c1'],
    );
    // Matches answer ("Scope") via uppercase query
    assert.deepEqual(
      filterFlashcards(
        SAMPLE_CARDS,
        { query: '  SCOPE ', status: 'all' },
        NOW,
      ).map((c) => c.id),
      ['c2'],
    );
    // Matches answer ("Paris") via mixed case
    assert.deepEqual(
      filterFlashcards(SAMPLE_CARDS, { query: 'pArIs', status: 'all' }, NOW).map(
        (c) => c.id,
      ),
      ['c4'],
    );
  });

  it('searches Cloze cards identically in question and answer', () => {
    assert.deepEqual(
      filterFlashcards(
        SAMPLE_CARDS,
        { query: 'تهران', status: 'all' },
        NOW,
      ).map((c) => c.id),
      ['c3'],
    );
    assert.deepEqual(
      filterFlashcards(
        SAMPLE_CARDS,
        { query: 'پاریس', status: 'all' },
        NOW,
      ).map((c) => c.id),
      ['c3'],
    );
  });

  it('enforces due boundary (nextReviewAt <= now) and composes query AND status', () => {
    // c1 (NOW - 1000) and c2 (NOW === nextReviewAt) are due; c3 & c4 are not-due
    assert.deepEqual(
      filterFlashcards(SAMPLE_CARDS, { query: '', status: 'due' }, NOW).map(
        (c) => c.id,
      ),
      ['c1', 'c2'],
    );
    assert.deepEqual(
      filterFlashcards(SAMPLE_CARDS, { query: '', status: 'not-due' }, NOW).map(
        (c) => c.id,
      ),
      ['c3', 'c4'],
    );

    // Composable AND: "a" appears in c1 ("What"), c4 ("Capital"/"France"/"Paris")
    assert.deepEqual(
      filterFlashcards(SAMPLE_CARDS, { query: 'A', status: 'due' }, NOW).map(
        (c) => c.id,
      ),
      ['c1'],
    );
    assert.deepEqual(
      filterFlashcards(SAMPLE_CARDS, { query: 'A', status: 'not-due' }, NOW).map(
        (c) => c.id,
      ),
      ['c4'],
    );
    assert.deepEqual(
      filterFlashcards(SAMPLE_CARDS, { query: 'تهران', status: 'due' }, NOW),
      [],
    );
  });

  it('does not mutate the source array when filtering', () => {
    const source = SAMPLE_CARDS.map((card) => ({ ...card }));
    const snapshot = structuredClone(source);

    const filtered = filterFlashcards(
      source,
      { query: 'http', status: 'due' },
      NOW,
    );
    assert.equal(filtered.length, 1);
    assert.deepEqual(source, snapshot);
  });

  it('finds the earliest future due transition timestamp accurately', () => {
    assert.equal(getNextCardDueTransitionAt(SAMPLE_CARDS, NOW), NOW + 60_000);
    assert.equal(
      getNextCardDueTransitionAt(SAMPLE_CARDS, NOW + 60_000),
      NOW + 120_000,
    );
    assert.equal(getNextCardDueTransitionAt(SAMPLE_CARDS, NOW + 120_000), null);
    assert.equal(getNextCardDueTransitionAt([], NOW), null);
  });
});
