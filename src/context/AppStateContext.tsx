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
  revealStudyAnswerInState,
  startStudySessionInState,
  submitStudyAnswerInState,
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

  const stateRef = useRef<PersistedAppState>(state);
  stateRef.current = state;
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
    },
    [commitState],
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
      const nextState = deleteFlashcardInState(
        stateRef.current,
        cardId,
        Date.now(),
      );
      commitState(nextState);
    },
    [commitState],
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
      return { ok: true, value: result.cards };
    },
    [commitState],
  );

  const deleteClozeGroup = useCallback(
    (clozeGroupId: string) => {
      commitState(
        deleteClozeGroupInState(stateRef.current, clozeGroupId, Date.now()),
      );
    },
    [commitState],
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
      return { ok: true, value: result.session };
    },
    [commitTransactional],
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
    [commitTransactional],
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
      return { ok: true, value: result.session };
    },
    [commitTransactional],
  );

  const clearTerminalStudySession = useCallback(() => {
    const nextState = clearTerminalStudySessionInState(stateRef.current);
    if (nextState === stateRef.current) {
      return;
    }
    const saved = commitTransactional(nextState);
    if (saved.ok) {
      deadlineStoreRef.current?.clearAll();
    }
  }, [commitTransactional]);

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
      return { ok: true, value: nextState };
    },
    [commitTransactional],
  );

  const replaceState = useCallback(
    (updater: (prev: PersistedAppState) => PersistedAppState) => {
      const nextState = updater(stateRef.current);
      commitState(nextState);
    },
    [commitState],
  );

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
