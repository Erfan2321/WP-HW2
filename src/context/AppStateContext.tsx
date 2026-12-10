import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createBasicCardInState,
  createClozeCardsInState,
  createDeckInState,
  deleteClozeGroupInState,
  deleteDeckInState,
  deleteFlashcardInState,
  replaceDatasetFromBackupInState,
  updateClozeGroupInState,
  updateDeckInState,
  updateFlashcardInState,
  updateSettingsInState,
} from '../core/stateMutations.ts';
import {
  clearTerminalStudySessionInState,
  endStudySessionEarlyInState,
  redoStudyAnswerInState,
  revealStudyAnswerInState,
  startStudySessionInState,
  submitStudyAnswerInState,
  undoStudyAnswerInState,
  type SubmitStudyAnswerInput,
} from '../core/studySession.ts';
import {
  CardDeadlineStore,
  getCardCycleKey,
} from '../core/studyTimer.ts';
import { loadAppState, saveAppState } from '../storage/index.ts';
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

interface AppStateContextValue {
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
  updateSettings: (patch: Partial<AppSettings>) => void;
  importBackupDataset: (
    payload: ExportPayload,
  ) => ActionResult<PersistedAppState>;
  replaceState: (
    updater: (prev: PersistedAppState) => PersistedAppState,
  ) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

function generateId(prefix: string): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface InitialLoad {
  state: PersistedAppState;
  notice: AppNotice | null;
  recovered: boolean;
  persistenceBlocked: boolean;
}

interface StudyHistoryState {
  sessionId: string | null;
  undoStack: StudyUndoSnapshot[];
  redoStack: StudyUndoSnapshot[];
}

const EMPTY_STUDY_HISTORY: StudyHistoryState = {
  sessionId: null,
  undoStack: [],
  redoStack: [],
};

function getInitialLoad(): InitialLoad {
  const loaded = loadAppState();
  let notice: AppNotice | null = null;

  if (loaded.storageError) {
    notice = { type: 'error', message: loaded.storageError };
  } else if (loaded.recoveredFromCorruption && loaded.warnings.length > 0) {
    notice = {
      type: 'warning',
      message: `بخشی از داده‌های ذخیره‌شده خراب بود و به‌صورت ایمن بازیابی شد: ${loaded.warnings.join(' ')}`,
    };
  }

  return {
    state: loaded.state,
    notice,
    recovered: loaded.recoveredFromCorruption,
    persistenceBlocked: loaded.persistenceBlocked,
  };
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const initialRef = useRef<InitialLoad | null>(null);
  if (initialRef.current === null) {
    initialRef.current = getInitialLoad();
  }

  const [state, setState] = useState<PersistedAppState>(
    () => initialRef.current!.state,
  );
  const [notice, setNotice] = useState<AppNotice | null>(
    () => initialRef.current!.notice,
  );
  // Ephemeral runtime-only Undo/Redo history for normal study sessions (never persisted).
  const [studyHistory, setStudyHistory] =
    useState<StudyHistoryState>(EMPTY_STUDY_HISTORY);

  const stateRef = useRef<PersistedAppState>(state);
  stateRef.current = state;
  const studyHistoryRef = useRef<StudyHistoryState>(studyHistory);
  studyHistoryRef.current = studyHistory;
  const persistenceBlockedRef = useRef(initialRef.current.persistenceBlocked);
  const deadlineStoreRef = useRef<CardDeadlineStore | null>(null);
  if (deadlineStoreRef.current === null) {
    deadlineStoreRef.current = new CardDeadlineStore();
  }

  useEffect(() => {
    if (initialRef.current?.recovered && !persistenceBlockedRef.current) {
      const saveResult = saveAppState(stateRef.current);
      if (!saveResult.ok) {
        setNotice({ type: 'error', message: saveResult.error });
      }
    }
  }, []);

  const commitState = useCallback((nextState: PersistedAppState) => {
    stateRef.current = nextState;
    setState(nextState);
    if (persistenceBlockedRef.current) {
      // Stored data could not be read safely; keep changes in memory only.
      return;
    }
    const saveResult = saveAppState(nextState);
    if (!saveResult.ok) {
      setNotice({ type: 'error', message: saveResult.error });
    }
  }, []);

  /**
   * Transactional commit for study transitions: persists to LocalStorage BEFORE
   * advancing stateRef / React state so a save failure never shows new stats or
   * advances to the next card with stale stored data.
   */
  const commitTransactional = useCallback(
    (nextState: PersistedAppState): { ok: true } | { ok: false; error: string } => {
      if (persistenceBlockedRef.current) {
        const message =
          'ذخیره‌سازی در حافظه محلی غیرفعال است؛ امکان ثبت و ادامهٔ جلسه مطالعه وجود ندارد.';
        setNotice({ type: 'error', message });
        return { ok: false, error: message };
      }
      const saveResult = saveAppState(nextState);
      if (!saveResult.ok) {
        setNotice({ type: 'error', message: saveResult.error });
        return saveResult;
      }
      stateRef.current = nextState;
      setState(nextState);
      return { ok: true };
    },
    [],
  );

  const dismissNotice = useCallback(() => {
    setNotice(null);
  }, []);

  const updateStudyHistory = useCallback((next: StudyHistoryState) => {
    studyHistoryRef.current = next;
    setStudyHistory(next);
  }, []);

  const clearStudyHistory = useCallback(() => {
    updateStudyHistory(EMPTY_STUDY_HISTORY);
  }, [updateStudyHistory]);

  const createDeck = useCallback(
    (name: string): ActionResult<Deck> => {
      const result = createDeckInState(
        stateRef.current,
        name,
        generateId('deck'),
        Date.now(),
      );
      if (!result.ok) {
        return result;
      }
      commitState(result.state);
      return { ok: true, value: result.deck };
    },
    [commitState],
  );

  const updateDeck = useCallback(
    (deckId: string, name: string): ActionResult<Deck> => {
      const result = updateDeckInState(
        stateRef.current,
        deckId,
        name,
        Date.now(),
      );
      if (!result.ok) {
        return result;
      }
      commitState(result.state);
      return { ok: true, value: result.deck };
    },
    [commitState],
  );

  const deleteDeck = useCallback(
    (deckId: string) => {
      const nextState = deleteDeckInState(stateRef.current, deckId);
      commitState(nextState);
      if (stateRef.current.activeSession === null) {
        clearStudyHistory();
        deadlineStoreRef.current?.clearAll();
      }
    },
    [clearStudyHistory, commitState],
  );

  const createBasicCard = useCallback(
    (
      deckId: string,
      question: string,
      answer: string,
    ): ActionResult<BasicFlashcard> => {
      const result = createBasicCardInState(
        stateRef.current,
        deckId,
        question,
        answer,
        generateId('card'),
        Date.now(),
      );
      if (!result.ok) {
        return result;
      }
      commitState(result.state);
      return { ok: true, value: result.card };
    },
    [commitState],
  );

  const updateFlashcard = useCallback(
    (
      cardId: string,
      question: string,
      answer: string,
    ): ActionResult<Flashcard> => {
      const result = updateFlashcardInState(
        stateRef.current,
        cardId,
        question,
        answer,
        Date.now(),
      );
      if (!result.ok) {
        return result;
      }
      commitState(result.state);
      return { ok: true, value: result.card };
    },
    [commitState],
  );

  const deleteFlashcard = useCallback(
    (cardId: string) => {
      const prevSession = stateRef.current.activeSession;
      const nextState = deleteFlashcardInState(
        stateRef.current,
        cardId,
        Date.now(),
      );
      commitState(nextState);
      if (nextState.activeSession !== prevSession) {
        clearStudyHistory();
      }
    },
    [clearStudyHistory, commitState],
  );

  const createClozeCards = useCallback(
    (deckId: string, sourceText: string): ActionResult<ClozeFlashcard[]> => {
      const result = createClozeCardsInState(
        stateRef.current,
        deckId,
        sourceText,
        generateId('cloze'),
        () => generateId('card'),
        Date.now(),
      );
      if (!result.ok) {
        return result;
      }
      commitState(result.state);
      return { ok: true, value: result.cards };
    },
    [commitState],
  );

  const updateClozeGroup = useCallback(
    (
      clozeGroupId: string,
      sourceText: string,
    ): ActionResult<ClozeFlashcard[]> => {
      const prevSession = stateRef.current.activeSession;
      const result = updateClozeGroupInState(
        stateRef.current,
        clozeGroupId,
        sourceText,
        () => generateId('card'),
        Date.now(),
      );
      if (!result.ok) {
        return result;
      }
      commitState(result.state);
      if (result.state.activeSession !== prevSession) {
        clearStudyHistory();
      }
      return { ok: true, value: result.cards };
    },
    [clearStudyHistory, commitState],
  );

  const deleteClozeGroup = useCallback(
    (clozeGroupId: string) => {
      const prevSession = stateRef.current.activeSession;
      const nextState = deleteClozeGroupInState(
        stateRef.current,
        clozeGroupId,
        Date.now(),
      );
      commitState(nextState);
      if (nextState.activeSession !== prevSession) {
        clearStudyHistory();
      }
    },
    [clearStudyHistory, commitState],
  );

  const startStudySession = useCallback(
    (deckId: string, mode: StudyMode): ActionResult<StudySession> => {
      const result = startStudySessionInState(
        stateRef.current,
        deckId,
        mode,
        generateId('session'),
        Date.now(),
      );
      if (!result.ok) {
        return result;
      }
      const saved = commitTransactional(result.state);
      if (!saved.ok) {
        return saved;
      }
      deadlineStoreRef.current?.clearAll();
      clearStudyHistory();
      return { ok: true, value: result.session };
    },
    [clearStudyHistory, commitTransactional],
  );

  const revealStudyAnswer = useCallback(
    (sessionId: string, cardId: string): ActionResult<StudySession> => {
      const result = revealStudyAnswerInState(
        stateRef.current,
        sessionId,
        cardId,
      );
      if (!result.ok) {
        return result;
      }
      const saved = commitTransactional(result.state);
      if (!saved.ok) {
        return saved;
      }
      return { ok: true, value: result.session };
    },
    [commitTransactional],
  );

  const submitStudyAnswer = useCallback(
    (
      input: Omit<SubmitStudyAnswerInput, 'now'> & { now?: number },
    ): ActionResult<StudyAnswerCommitValue> => {
      const previousIndex = stateRef.current.activeSession?.currentIndex ?? 0;
      const result = submitStudyAnswerInState(stateRef.current, {
        ...input,
        now: input.now ?? Date.now(),
      });
      if (!result.ok) {
        return result;
      }
      const saved = commitTransactional(result.state);
      if (!saved.ok) {
        return saved;
      }
      deadlineStoreRef.current?.clearCycle(
        getCardCycleKey(input.sessionId, input.cardId, previousIndex),
      );
      if (
        result.session.mode === 'normal' &&
        result.session.status === 'in-progress'
      ) {
        const currentHistory = studyHistoryRef.current;
        const baseUndo =
          currentHistory.sessionId === result.session.id
            ? currentHistory.undoStack
            : [];
        updateStudyHistory({
          sessionId: result.session.id,
          undoStack: [...baseUndo, result.undoSnapshot],
          redoStack: [],
        });
      } else {
        clearStudyHistory();
      }
      return {
        ok: true,
        value: {
          session: result.session,
          card: result.card,
          boxChanged: result.boxChanged,
          timedOut: result.timedOut,
          undoSnapshot: result.undoSnapshot,
        },
      };
    },
    [clearStudyHistory, commitTransactional, updateStudyHistory],
  );

  const endStudySessionEarly = useCallback(
    (sessionId: string): ActionResult<StudySession> => {
      const result = endStudySessionEarlyInState(
        stateRef.current,
        sessionId,
        Date.now(),
      );
      if (!result.ok) {
        return result;
      }
      const saved = commitTransactional(result.state);
      if (!saved.ok) {
        return saved;
      }
      deadlineStoreRef.current?.clearAll();
      clearStudyHistory();
      return { ok: true, value: result.session };
    },
    [clearStudyHistory, commitTransactional],
  );

  const clearTerminalStudySession = useCallback(() => {
    const nextState = clearTerminalStudySessionInState(stateRef.current);
    if (nextState === stateRef.current) {
      return;
    }
    const saved = commitTransactional(nextState);
    if (saved.ok) {
      deadlineStoreRef.current?.clearAll();
      clearStudyHistory();
    }
  }, [clearStudyHistory, commitTransactional]);

  const undoStudyAnswer = useCallback(
    (sessionId: string): ActionResult<StudySession> => {
      const history = studyHistoryRef.current;
      if (history.sessionId !== sessionId || history.undoStack.length === 0) {
        return { ok: false, error: 'موردی برای بازگشت (Undo) وجود ندارد.' };
      }
      const snapshot = history.undoStack[history.undoStack.length - 1]!;
      const result = undoStudyAnswerInState(
        stateRef.current,
        sessionId,
        snapshot,
      );
      if (!result.ok) {
        clearStudyHistory();
        return result;
      }
      const saved = commitTransactional(result.state);
      if (!saved.ok) {
        // Never move stacks when persistence fails.
        return saved;
      }
      updateStudyHistory({
        sessionId,
        undoStack: history.undoStack.slice(0, -1),
        redoStack: [...history.redoStack, snapshot],
      });
      return { ok: true, value: result.session };
    },
    [clearStudyHistory, commitTransactional, updateStudyHistory],
  );

  const redoStudyAnswer = useCallback(
    (sessionId: string): ActionResult<StudySession> => {
      const history = studyHistoryRef.current;
      if (history.sessionId !== sessionId || history.redoStack.length === 0) {
        return { ok: false, error: 'موردی برای انجام مجدد (Redo) وجود ندارد.' };
      }
      const snapshot = history.redoStack[history.redoStack.length - 1]!;
      const result = redoStudyAnswerInState(
        stateRef.current,
        sessionId,
        snapshot,
      );
      if (!result.ok) {
        clearStudyHistory();
        return result;
      }
      const saved = commitTransactional(result.state);
      if (!saved.ok) {
        // Never move stacks when persistence fails.
        return saved;
      }
      if (result.session.status === 'in-progress') {
        updateStudyHistory({
          sessionId,
          undoStack: [...history.undoStack, snapshot],
          redoStack: history.redoStack.slice(0, -1),
        });
      } else {
        clearStudyHistory();
      }
      return { ok: true, value: result.session };
    },
    [clearStudyHistory, commitTransactional, updateStudyHistory],
  );

  const getOrCreateCardDeadline = useCallback(
    (cycleKey: string, durationSeconds?: number): number => {
      const store = deadlineStoreRef.current!;
      return store.getOrCreateDeadline(cycleKey, Date.now(), durationSeconds);
    },
    [],
  );

  const getCardDeadline = useCallback((cycleKey: string): number | undefined => {
    return deadlineStoreRef.current?.getDeadline(cycleKey);
  }, []);

  const pruneCardDeadlines = useCallback((activeCycleKey: string | null) => {
    deadlineStoreRef.current?.pruneExcept(activeCycleKey);
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const nextState = updateSettingsInState(stateRef.current, patch);
      commitState(nextState);
    },
    [commitState],
  );

  const importBackupDataset = useCallback(
    (payload: ExportPayload): ActionResult<PersistedAppState> => {
      const nextState = replaceDatasetFromBackupInState(
        stateRef.current,
        payload,
      );
      const saved = commitTransactional(nextState);
      if (!saved.ok) {
        return saved;
      }
      deadlineStoreRef.current?.clearAll();
      clearStudyHistory();
      return { ok: true, value: nextState };
    },
    [clearStudyHistory, commitTransactional],
  );

  const replaceState = useCallback(
    (updater: (prev: PersistedAppState) => PersistedAppState) => {
      const nextState = updater(stateRef.current);
      commitState(nextState);
      clearStudyHistory();
    },
    [clearStudyHistory, commitState],
  );

  const canUndoStudy =
    state.activeSession !== null &&
    state.activeSession.status === 'in-progress' &&
    state.activeSession.mode === 'normal' &&
    studyHistory.sessionId === state.activeSession.id &&
    studyHistory.undoStack.length > 0;

  const canRedoStudy =
    state.activeSession !== null &&
    state.activeSession.status === 'in-progress' &&
    state.activeSession.mode === 'normal' &&
    studyHistory.sessionId === state.activeSession.id &&
    studyHistory.redoStack.length > 0;

  const value = useMemo<AppStateContextValue>(
    () => ({
      state,
      decks: state.decks,
      flashcards: state.flashcards,
      activeSession: state.activeSession,
      settings: state.settings,
      notice,
      dismissNotice,
      createDeck,
      updateDeck,
      deleteDeck,
      createBasicCard,
      updateFlashcard,
      deleteFlashcard,
      createClozeCards,
      updateClozeGroup,
      deleteClozeGroup,
      startStudySession,
      revealStudyAnswer,
      submitStudyAnswer,
      endStudySessionEarly,
      clearTerminalStudySession,
      canUndoStudy,
      canRedoStudy,
      undoStudyAnswer,
      redoStudyAnswer,
      getOrCreateCardDeadline,
      getCardDeadline,
      pruneCardDeadlines,
      updateSettings,
      importBackupDataset,
      replaceState,
    }),
    [
      state,
      notice,
      dismissNotice,
      createDeck,
      updateDeck,
      deleteDeck,
      createBasicCard,
      updateFlashcard,
      deleteFlashcard,
      createClozeCards,
      updateClozeGroup,
      deleteClozeGroup,
      startStudySession,
      revealStudyAnswer,
      submitStudyAnswer,
      endStudySessionEarly,
      clearTerminalStudySession,
      canUndoStudy,
      canRedoStudy,
      undoStudyAnswer,
      redoStudyAnswer,
      getOrCreateCardDeadline,
      getCardDeadline,
      pruneCardDeadlines,
      updateSettings,
      importBackupDataset,
      replaceState,
    ],
  );

  return (
    <AppStateContext.Provider value={value}>
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}
