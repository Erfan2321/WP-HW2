import type { CardSearchFilter, Flashcard } from '../types/index.ts';
import { isCardDue } from './leitner.ts';

/**
 * Pure derived filtering over the master flashcards list.
 * Never mutates the source array and never touches storage.
 */
export function filterFlashcards(
  cards: readonly Flashcard[],
  filter: CardSearchFilter,
  now: number,
): Flashcard[] {
  const normalizedQuery = filter.query.trim().toLowerCase();
  const hasQuery = normalizedQuery.length > 0;

  return cards.filter((card) => {
    if (filter.status === 'due' && !isCardDue(card, now)) {
      return false;
    }
    if (filter.status === 'not-due' && isCardDue(card, now)) {
      return false;
    }
    if (!hasQuery) {
      return true;
    }
    return (
      card.question.toLowerCase().includes(normalizedQuery) ||
      card.answer.toLowerCase().includes(normalizedQuery)
    );
  });
}

/**
 * Earliest future timestamp where any card crosses from "not-due" to "due",
 * or null if all cards are already due (or the list is empty).
 */
export function getNextCardDueTransitionAt(
  cards: readonly Flashcard[],
  now: number,
): number | null {
  let nearest: number | null = null;
  for (const card of cards) {
    if (card.nextReviewAt > now) {
      if (nearest === null || card.nextReviewAt < nearest) {
        nearest = card.nextReviewAt;
      }
    }
  }
  return nearest;
}
