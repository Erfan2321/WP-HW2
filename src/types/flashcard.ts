export const LEITNER_BOXES = [1, 2, 3, 4, 5] as const;

export type LeitnerBox = (typeof LEITNER_BOXES)[number];

export type ReviewRating = 'known' | 'unknown';

export type FlashcardKind = 'basic' | 'cloze';

interface FlashcardBase {
  id: string;
  deckId: string;
  question: string;
  answer: string;
  box: LeitnerBox;
  /** Unix timestamp in milliseconds for the next scheduled review. */
  nextReviewAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface BasicFlashcard extends FlashcardBase {
  kind: 'basic';
}

export interface ClozeFlashcard extends FlashcardBase {
  kind: 'cloze';
  /** Shared identifier grouping all cards generated from the same cloze note. */
  clozeGroupId: string;
  /** Original raw text containing [[...]] cloze markers. */
  clozeSourceText: string;
  /** Zero-based position of this blank within the cloze source text. */
  clozeIndex: number;
  /** Exact text inside this blank, used to match unchanged blanks on edit. */
  clozeText: string;
}

export type Flashcard = BasicFlashcard | ClozeFlashcard;

export type ReviewFilterStatus = 'all' | 'due' | 'not-due';

export interface CardSearchFilter {
  query: string;
  status: ReviewFilterStatus;
}
