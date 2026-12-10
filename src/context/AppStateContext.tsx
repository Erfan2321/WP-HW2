import {
  useCallback,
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
import { APP_STORAGE_KEY, loadAppState, saveAppState } from '../storage/index.ts';
import {
  AppStateContext,
  type ActionResult,
  type AppNotice,
  type AppStateContextValue,
  type StudyAnswerCommitValue,
} from './useAppState.ts';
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
  storedValue: string | null;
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
    storedValue: loaded.storedValue,
  };
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(getInitialLoad);
  const [state, setState] = useState(initial.state);
  const [notice, setNotice] = useState(initial.notice);
  // Ephemeral runtime-only Undo/Redo history for normal study sessions (never persisted).
  const [studyHistory, setStudyHistory] =
    useState<StudyHistoryState>(EMPTY_STUDY_HISTORY);

  const stateRef = useRef(initial.state);
  const studyHistoryRef = useRef(EMPTY_STUDY_HISTORY);
  const persistenceBlockedRef = useRef(initial.persistenceBlocked);
  const storedValueRef = useRef(initial.storedValue);
  const writerRef = useRef(false);
  const deadlineStoreRef = useRef<CardDeadlineStore | null>(null);
  const hiddenTimerRef = useRef<number | undefined>(undefined);
  if (deadlineStoreRef.current === null) {
    deadlineStoreRef.current = new CardDeadlineStore();
  }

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

  const syncFromStorage = useCallback(() => {
    const latest = getInitialLoad();
    if (
      latest.storedValue !== storedValueRef.current ||
      latest.persistenceBlocked !== persistenceBlockedRef.current
    ) {
      stateRef.current = latest.state;
      setState(latest.state);
      storedValueRef.current = latest.storedValue;
      persistenceBlockedRef.current = latest.persistenceBlocked;
      deadlineStoreRef.current?.clearAll();
      clearStudyHistory();
      setNotice(latest.notice);
    }
    return latest;
  }, [clearStudyHistory]);

  const commitTransactional = useCallback(
    (nextState: PersistedAppState): { ok: true } | { ok: false; error: string } => {
      const reject = (message: string) => {
        setNotice({ type: 'error', message });
        return { ok: false, error: message } as const;
      };
      if (!writerRef.current) {
        return reject('برای ثبت تغییرات از تب اصلی برنامه استفاده کنید یا آن را ببندید تا این تب فعال شود.');
      }
      if (persistenceBlockedRef.current) {
        return reject('دادهٔ ذخیره‌شده قابل خواندن نیست و ثبت تغییرات امکان‌پذیر نیست.');
      }
      const saved = saveAppState(nextState, undefined, storedValueRef.current);
      if (!saved.ok) {
        if (saved.conflict) syncFromStorage();
        return reject(saved.error);
      }
      storedValueRef.current = saved.storedValue;
      stateRef.current = nextState;
      setState(nextState);
      setNotice((current) => current?.type === 'error' ? null : current);
      return { ok: true };
    },
    [syncFromStorage],
  );

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === APP_STORAGE_KEY || event.key === null) syncFromStorage();
    };
    window.addEventListener('storage', onStorage);
    const pending = new AbortController();
    let release: (() => void) | undefined;

    const enableWrites = () => {
      writerRef.current = true;
      const latest = syncFromStorage();
      if (latest.recovered && !latest.persistenceBlocked) {
        commitTransactional(latest.state);
      }
    };

    if (navigator.locks) {
      // Keep a single writable tab. Other tabs follow storage events and
      // automatically become writable when the preceding tab closes.
      void navigator.locks.request(APP_STORAGE_KEY, { signal: pending.signal }, async () => {
        if (pending.signal.aborted) return;
        enableWrites();
        await new Promise<void>((resolve) => { release = resolve; });
      }).catch(() => {
        if (!pending.signal.aborted) {
          setNotice({ type: 'error', message: 'هماهنگ‌سازی تب‌ها برای ذخیرهٔ ایمن انجام نشد.' });
        }
      });
    } else {
      // Older browsers still reject a write if their stored snapshot is stale.
      enableWrites();
    }

    return () => {
      writerRef.current = false;
      pending.abort();
      release?.();
      window.removeEventListener('storage', onStorage);
    };
  }, [commitTransactional, syncFromStorage]);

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
      const saved = commitTransactional(result.state);
      if (!saved.ok) return saved;
      return { ok: true, value: result.deck };
    },
    [commitTransactional],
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
      const saved = commitTransactional(result.state);
      if (!saved.ok) return saved;
      return { ok: true, value: result.deck };
    },
    [commitTransactional],
  );

  const deleteDeck = useCallback(
    (deckId: string) => {
      const nextState = deleteDeckInState(stateRef.current, deckId);
      if (!commitTransactional(nextState).ok) return;
      if (stateRef.current.activeSession === null) {
        clearStudyHistory();
        deadlineStoreRef.current?.clearAll();
      }
    },
    [clearStudyHistory, commitTransactional],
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
      const saved = commitTransactional(result.state);
      if (!saved.ok) return saved;
      return { ok: true, value: result.card };
    },
    [commitTransactional],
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
      const saved = commitTransactional(result.state);
      if (!saved.ok) return saved;
      return { ok: true, value: result.card };
    },
    [commitTransactional],
  );

  const deleteFlashcard = useCallback(
    (cardId: string) => {
      const prevSession = stateRef.current.activeSession;
      const nextState = deleteFlashcardInState(
        stateRef.current,
        cardId,
        Date.now(),
      );
      if (!commitTransactional(nextState).ok) return;
      if (nextState.activeSession !== prevSession) {
        clearStudyHistory();
      }
    },
    [clearStudyHistory, commitTransactional],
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
      const saved = commitTransactional(result.state);
      if (!saved.ok) return saved;
      return { ok: true, value: result.cards };
    },
    [commitTransactional],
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
      const saved = commitTransactional(result.state);
      if (!saved.ok) return saved;
      if (result.state.activeSession !== prevSession) {
        clearStudyHistory();
      }
      return { ok: true, value: result.cards };
    },
    [clearStudyHistory, commitTransactional],
  );

  const deleteClozeGroup = useCallback(
    (clozeGroupId: string) => {
      const prevSession = stateRef.current.activeSession;
      const nextState = deleteClozeGroupInState(
        stateRef.current,
        clozeGroupId,
        Date.now(),
      );
      if (!commitTransactional(nextState).ok) return;
      if (nextState.activeSession !== prevSession) {
        clearStudyHistory();
      }
    },
    [clearStudyHistory, commitTransactional],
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
      window.clearTimeout(hiddenTimerRef.current);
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

  const continueHiddenCardTimer = useCallback(
    (sessionId: string, cardId: string, cycleKey: string) => {
      const deadlineMs = getCardDeadline(cycleKey);
      if (deadlineMs === undefined) return;
      window.clearTimeout(hiddenTimerRef.current);
      const expire = () => {
        if (getCardDeadline(cycleKey) !== deadlineMs) return;
        const now = Date.now();
        if (now < deadlineMs) {
          hiddenTimerRef.current = window.setTimeout(expire, deadlineMs - now);
          return;
        }
        submitStudyAnswer({ sessionId, cardId, deadlineMs, now, outcome: { kind: 'timeout' } });
      };
      hiddenTimerRef.current = window.setTimeout(expire, Math.max(0, deadlineMs - Date.now()));
    },
    [getCardDeadline, submitStudyAnswer],
  );

  useEffect(() => () => window.clearTimeout(hiddenTimerRef.current), []);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const nextState = updateSettingsInState(stateRef.current, patch);
      commitTransactional(nextState);
    },
    [commitTransactional],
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
      continueHiddenCardTimer,
      updateSettings,
      importBackupDataset,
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
      continueHiddenCardTimer,
      updateSettings,
      importBackupDataset,
    ],
  );

  return (
    <AppStateContext.Provider value={value}>
      {children}
    </AppStateContext.Provider>
  );
}
