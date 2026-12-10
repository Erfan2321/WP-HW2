import { createContext, useContext } from 'react';
import type { SubmitStudyAnswerInput } from '../core/studySession.ts';
import type {
  AppSettings,
  BasicFlashcard,
  ClozeFlashcard,
  Deck,
  ExportPayload,
  Flashcard,
  PersistedAppState,
  StudyMode,
  StudySession,
  StudyUndoSnapshot,
} from '../types/index.ts';

export interface StudyAnswerCommitValue {
  session: StudySession;
  card: Flashcard;
  boxChanged: boolean;
  timedOut: boolean;
  undoSnapshot: StudyUndoSnapshot;
}

export interface AppNotice {
  type: 'warning' | 'error';
  message: string;
}

export type ActionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export interface AppStateContextValue {
  state: PersistedAppState;
  decks: Deck[];
  flashcards: Flashcard[];
  activeSession: StudySession | null;
  settings: AppSettings;
  notice: AppNotice | null;
  dismissNotice: () => void;
  createDeck: (name: string) => ActionResult<Deck>;
  updateDeck: (deckId: string, name: string) => ActionResult<Deck>;
  deleteDeck: (deckId: string) => void;
  createBasicCard: (
    deckId: string,
    question: string,
    answer: string,
  ) => ActionResult<BasicFlashcard>;
  updateFlashcard: (
    cardId: string,
    question: string,
    answer: string,
  ) => ActionResult<Flashcard>;
  deleteFlashcard: (cardId: string) => void;
  createClozeCards: (
    deckId: string,
    sourceText: string,
  ) => ActionResult<ClozeFlashcard[]>;
  updateClozeGroup: (
    clozeGroupId: string,
    sourceText: string,
  ) => ActionResult<ClozeFlashcard[]>;
  deleteClozeGroup: (clozeGroupId: string) => void;
  startStudySession: (
    deckId: string,
    mode: StudyMode,
  ) => ActionResult<StudySession>;
  revealStudyAnswer: (
    sessionId: string,
    cardId: string,
  ) => ActionResult<StudySession>;
  submitStudyAnswer: (
    input: Omit<SubmitStudyAnswerInput, 'now'> & { now?: number },
  ) => ActionResult<StudyAnswerCommitValue>;
  endStudySessionEarly: (sessionId: string) => ActionResult<StudySession>;
  clearTerminalStudySession: () => void;
  canUndoStudy: boolean;
  canRedoStudy: boolean;
  undoStudyAnswer: (sessionId: string) => ActionResult<StudySession>;
  redoStudyAnswer: (sessionId: string) => ActionResult<StudySession>;
  getOrCreateCardDeadline: (
    cycleKey: string,
    durationSeconds?: number,
  ) => number;
  getCardDeadline: (cycleKey: string) => number | undefined;
  pruneCardDeadlines: (activeCycleKey: string | null) => void;
  continueHiddenCardTimer: (sessionId: string, cardId: string, cycleKey: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  importBackupDataset: (
    payload: ExportPayload,
  ) => ActionResult<PersistedAppState>;
}

export const AppStateContext = createContext<AppStateContextValue | null>(null);


export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}
