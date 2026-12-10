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
  updateClozeGroupInState,
  updateDeckInState,
  updateFlashcardInState,
  updateSettingsInState,
} from '../core/stateMutations.ts';
import { loadAppState, saveAppState } from '../storage/index.ts';
import type {
  AppSettings,
  BasicFlashcard,
  ClozeFlashcard,
  Deck,
  Flashcard,
  PersistedAppState,
  StudySession,
} from '../types/index.ts';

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
  updateSettings: (patch: Partial<AppSettings>) => void;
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

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const nextState = updateSettingsInState(stateRef.current, patch);
      commitState(nextState);
    },
    [commitState],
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
      updateSettings,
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
      updateSettings,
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
