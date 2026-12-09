import type { LeitnerBox, ReviewRating } from './flashcard.ts';

export type StudyMode = 'normal' | 'timed';

export type StudyCardPhase = 'question' | 'answer';

export type StudySessionStatus = 'in-progress' | 'completed' | 'ended-early';

export interface StudySessionStats {
  totalCards: number;
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  boxChangedCount: number;
  timedOutCount: number;
}

export interface StudySession {
  id: string;
  deckId: string;
  mode: StudyMode;
  /** Card IDs ordered from oldest due timestamp first. */
  cardIds: string[];
  currentIndex: number;
  phase: StudyCardPhase;
  status: StudySessionStatus;
  startedAt: number;
  finishedAt: number | null;
  stats: StudySessionStats;
}

export interface StudySessionSummary {
  correctCount: number;
  wrongCount: number;
  successRate: number;
  durationMs: number;
  boxChangedCount: number;
  timedOutCount: number;
  mode: StudyMode;
}

export interface StudyCardSnapshot {
  id: string;
  box: LeitnerBox;
  nextReviewAt: number;
  updatedAt: number;
}

/**
 * In-memory only snapshot for Undo/Redo during normal study sessions.
 * Never persisted to LocalStorage; cleared on reload or session end.
 */
export interface StudyUndoSnapshot {
  previousCard: StudyCardSnapshot;
  nextCard: StudyCardSnapshot;
  previousIndex: number;
  nextIndex: number;
  previousStats: StudySessionStats;
  nextStats: StudySessionStats;
  rating: ReviewRating;
}
