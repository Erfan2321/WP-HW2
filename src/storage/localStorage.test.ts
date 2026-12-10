import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_TIMED_MODE_SECONDS,
  type PersistedAppState,
} from '../types/index.ts';
import {
  APP_STORAGE_KEY,
  createDefaultAppState,
  loadAppState,
  sanitizeAppState,
  saveAppState,
  type StorageLike,
} from './index.ts';

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

const NOW = 1_700_000_000_000;

function makeValidState(): PersistedAppState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    decks: [
      {
        id: 'deck-1',
        name: 'لغات انگلیسی',
        createdAt: NOW - 10_000,
        updatedAt: NOW - 5_000,
      },
    ],
    flashcards: [
      {
        kind: 'basic',
        id: 'card-1',
        deckId: 'deck-1',
        question: 'Resilient',
        answer: 'تاب‌آور',
        box: 2,
        nextReviewAt: NOW + 1_000,
        createdAt: NOW - 9_000,
        updatedAt: NOW - 4_000,
      },
      {
        kind: 'cloze',
        id: 'card-2',
        deckId: 'deck-1',
        question: 'React uses a [...] DOM.',
        answer: 'virtual',
        box: 3,
        nextReviewAt: NOW + 2_000,
        createdAt: NOW - 8_000,
        updatedAt: NOW - 3_000,
        clozeGroupId: 'cloze-grp-1',
        clozeSourceText: 'React uses a [[virtual]] DOM.',
        clozeIndex: 0,
        clozeText: 'virtual',
      },
    ],
    activeSession: {
      id: 'session-1',
      deckId: 'deck-1',
      mode: 'timed',
      cardIds: ['card-1', 'card-2'],
      currentIndex: 1,
      phase: 'question',
      status: 'in-progress',
      startedAt: NOW - 1_000,
      finishedAt: null,
      stats: {
        totalCards: 2,
        answeredCount: 1,
        correctCount: 1,
        wrongCount: 0,
        boxChangedCount: 1,
        timedOutCount: 0,
      },
    },
    settings: {
      intervalUnit: 'minutes',
      timedModeSeconds: 15,
    },
  };
}

describe('localStorage persistence & corruption recovery', () => {
  it('returns default state cleanly when key is missing or empty', () => {
    const storage = new MemoryStorage();

    const missing = loadAppState(storage);
    assert.deepEqual(missing.state, createDefaultAppState());
    assert.equal(missing.recoveredFromCorruption, false);
    assert.equal(missing.warnings.length, 0);
    assert.equal(missing.storageError, null);

    storage.setItem(APP_STORAGE_KEY, '   ');
    const empty = loadAppState(storage);
    assert.deepEqual(empty.state, createDefaultAppState());
    assert.equal(empty.recoveredFromCorruption, false);
  });

  it('recovers safely from malformed JSON without throwing', () => {
    const storage = new MemoryStorage();
    storage.setItem(APP_STORAGE_KEY, '{"decks": [');

    const result = loadAppState(storage);
    assert.deepEqual(result.state, createDefaultAppState());
    assert.equal(result.recoveredFromCorruption, true);
    assert.ok(result.warnings.length > 0);
    assert.equal(result.storageError, null);
  });

  it('recovers safely from invalid root structures (null, array, primitive)', () => {
    for (const raw of [null, [], 'hello', 42]) {
      const sanitized = sanitizeAppState(raw);
      assert.deepEqual(sanitized.state, createDefaultAppState());
      assert.equal(sanitized.recoveredFromCorruption, true);
    }
  });

  it('drops cards missing box or having out-of-range box while keeping valid cards', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      APP_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        decks: [
          { id: 'd1', name: 'Deck 1', createdAt: NOW, updatedAt: NOW },
        ],
        flashcards: [
          {
            kind: 'basic',
            id: 'valid-card',
            deckId: 'd1',
            question: 'Q1',
            answer: 'A1',
            box: 1,
            nextReviewAt: NOW,
            createdAt: NOW,
            updatedAt: NOW,
          },
          {
            kind: 'basic',
            id: 'missing-box',
            deckId: 'd1',
            question: 'Q2',
            answer: 'A2',
            nextReviewAt: NOW,
            createdAt: NOW,
            updatedAt: NOW,
          },
          {
            kind: 'basic',
            id: 'invalid-box-99',
            deckId: 'd1',
            question: 'Q3',
            answer: 'A3',
            box: 99,
            nextReviewAt: NOW,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
        activeSession: null,
        settings: { intervalUnit: 'days', timedModeSeconds: 15 },
      }),
    );

    const result = loadAppState(storage);
    assert.equal(result.recoveredFromCorruption, true);
    assert.equal(result.state.flashcards.length, 1);
    assert.equal(result.state.flashcards[0]?.id, 'valid-card');
  });

  it('drops orphan cards referencing non-existent deckId and duplicate IDs', () => {
    const sanitized = sanitizeAppState({
      schemaVersion: 1,
      decks: [
        { id: 'd1', name: 'Deck 1', createdAt: NOW, updatedAt: NOW },
        { id: 'd1', name: 'Duplicate Deck', createdAt: NOW, updatedAt: NOW },
      ],
      flashcards: [
        {
          kind: 'basic',
          id: 'c1',
          deckId: 'd1',
          question: 'Q1',
          answer: 'A1',
          box: 2,
          nextReviewAt: NOW,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          kind: 'basic',
          id: 'c1',
          deckId: 'd1',
          question: 'Duplicate Card',
          answer: 'A1',
          box: 2,
          nextReviewAt: NOW,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          kind: 'basic',
          id: 'orphan-card',
          deckId: 'missing-deck',
          question: 'Orphan',
          answer: 'A',
          box: 1,
          nextReviewAt: NOW,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      activeSession: null,
      settings: { intervalUnit: 'days', timedModeSeconds: 15 },
    });

    assert.equal(sanitized.recoveredFromCorruption, true);
    assert.equal(sanitized.state.decks.length, 1);
    assert.equal(sanitized.state.flashcards.length, 1);
    assert.equal(sanitized.state.flashcards[0]?.id, 'c1');
  });

  it('resets corrupted activeSession to null without losing valid decks/cards', () => {
    const valid = makeValidState();
    const corruptedSession = {
      ...valid,
      activeSession: {
        ...valid.activeSession,
        currentIndex: 99, // out of bounds
      },
    };

    const sanitized = sanitizeAppState(corruptedSession);
    assert.equal(sanitized.recoveredFromCorruption, true);
    assert.equal(sanitized.state.activeSession, null);
    assert.equal(sanitized.state.decks.length, 1);
    assert.equal(sanitized.state.flashcards.length, 2);
  });

  it('rejects activeSession violating status, finishedAt, or stats invariants', () => {
    const valid = makeValidState();
    const baseSession = valid.activeSession!;
    const invalidSessions = [
      // answeredCount does not match currentIndex
      { ...baseSession, currentIndex: 0 },
      // in-progress must have finishedAt === null
      { ...baseSession, finishedAt: NOW },
      // completed must have currentIndex === cardIds.length and finishedAt >= startedAt
      { ...baseSession, status: 'completed', currentIndex: 1, finishedAt: NOW },
      { ...baseSession, status: 'completed', currentIndex: 2, finishedAt: null, stats: { ...baseSession.stats, answeredCount: 2, correctCount: 2 } },
      { ...baseSession, status: 'completed', currentIndex: 2, finishedAt: baseSession.startedAt - 1, stats: { ...baseSession.stats, answeredCount: 2, correctCount: 2 } },
      // ended-early requires finishedAt >= startedAt
      { ...baseSession, status: 'ended-early', finishedAt: null },
      // boxChangedCount > answeredCount
      { ...baseSession, stats: { ...baseSession.stats, boxChangedCount: 2 } },
      // timedOutCount > 0 in normal mode
      { ...baseSession, mode: 'normal', stats: { ...baseSession.stats, correctCount: 0, wrongCount: 1, timedOutCount: 1 } },
    ];

    for (const badSession of invalidSessions) {
      const sanitized = sanitizeAppState({ ...valid, activeSession: badSession });
      assert.equal(sanitized.recoveredFromCorruption, true);
      assert.equal(sanitized.state.activeSession, null);
      assert.equal(sanitized.state.decks.length, 1);
      assert.equal(sanitized.state.flashcards.length, 2);
    }
  });

  it('falls back to default settings when settings are corrupted', () => {
    const sanitized = sanitizeAppState({
      schemaVersion: 1,
      decks: [],
      flashcards: [],
      activeSession: null,
      settings: {
        intervalUnit: 'weeks',
        timedModeSeconds: -5,
      },
    });

    assert.equal(sanitized.recoveredFromCorruption, true);
    assert.deepEqual(sanitized.state.settings, {
      intervalUnit: 'days',
      timedModeSeconds: DEFAULT_TIMED_MODE_SECONDS,
    });
  });

  it('does not overwrite data written by an unsupported schema version', () => {
    const storage = new MemoryStorage();
    const future = JSON.stringify({ ...makeValidState(), schemaVersion: 2 });
    storage.setItem(APP_STORAGE_KEY, future);

    const result = loadAppState(storage);
    assert.deepEqual(result.state, createDefaultAppState());
    assert.equal(result.persistenceBlocked, true);
    assert.ok(result.storageError !== null);
    assert.equal(storage.getItem(APP_STORAGE_KEY), future);
  });

  it('blocks persistence when the stored data cannot be read', () => {
    const storage: StorageLike = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {},
      removeItem() {},
    };
    assert.equal(loadAppState(storage).persistenceBlocked, true);
    assert.equal(loadAppState(new MemoryStorage()).persistenceBlocked, false);
  });

  it('drops items with timestamps outside the Date range before formatting', () => {
    const valid = makeValidState();
    const [basic, cloze] = valid.flashcards;
    assert.ok(basic && cloze);
    const sanitized = sanitizeAppState({
      ...valid,
      activeSession: null,
      decks: [
        ...valid.decks,
        { id: 'd-bad', name: 'Bad', createdAt: 1e20, updatedAt: NOW },
      ],
      flashcards: [
        { ...basic, nextReviewAt: 9e15 },
        { ...basic, id: 'neg', nextReviewAt: -5 },
        cloze,
      ],
    });
    assert.equal(sanitized.recoveredFromCorruption, true);
    assert.deepEqual(
      sanitized.state.decks.map((d) => d.id),
      ['deck-1'],
    );
    assert.deepEqual(
      sanitized.state.flashcards.map((c) => c.id),
      ['card-2'],
    );
  });

  it('drops cloze cards with inconsistent metadata and keeps healthy ones', () => {
    const valid = makeValidState();
    const [basic, cloze] = valid.flashcards;
    assert.ok(basic && cloze && cloze.kind === 'cloze');
    const sanitized = sanitizeAppState({
      ...valid,
      activeSession: null,
      flashcards: [
        basic,
        cloze,
        { ...cloze, id: 'dup-index' },
        { ...cloze, id: 'bad-text', clozeGroupId: 'g2', clozeText: 'real' },
        { ...cloze, id: 'bad-src', clozeGroupId: 'g3', clozeSourceText: '[[x' },
      ],
    });
    assert.deepEqual(
      sanitized.state.flashcards.map((c) => c.id),
      ['card-1', 'card-2'],
    );
    assert.equal(sanitized.recoveredFromCorruption, true);
  });

  it('renames normalized duplicate deck names instead of losing their cards', () => {
    const sanitized = sanitizeAppState({
      schemaVersion: 1,
      decks: [
        { id: 'd1', name: 'React', createdAt: NOW, updatedAt: NOW },
        { id: 'd2', name: ' react ', createdAt: NOW, updatedAt: NOW },
      ],
      flashcards: [],
      activeSession: null,
      settings: { intervalUnit: 'days', timedModeSeconds: 15 },
    });
    assert.deepEqual(
      sanitized.state.decks.map((d) => d.name),
      ['React', 'react (2)'],
    );
    assert.equal(sanitized.recoveredFromCorruption, true);
  });

  it('round-trips a full valid state cleanly (basic + cloze + activeSession + settings)', () => {
    const storage = new MemoryStorage();
    const original = makeValidState();

    const saveResult = saveAppState(original, storage);
    assert.deepEqual(saveResult, { ok: true, storedValue: JSON.stringify(original) });

    const loadResult = loadAppState(storage);
    assert.equal(loadResult.recoveredFromCorruption, false);
    assert.equal(loadResult.warnings.length, 0);
    assert.equal(loadResult.storageError, null);
    assert.deepEqual(loadResult.state, original);
  });

  it('rejects a stale write without overwriting the current tab’s changes', () => {
    const storage = new MemoryStorage();
    const initial = makeValidState();
    assert.ok(saveAppState(initial, storage).ok);
    const snapshot = loadAppState(storage);
    const modified = { ...initial, decks: initial.decks.map((deck) => ({ ...deck, name: 'New name' })) };
    assert.ok(saveAppState(modified, storage, snapshot.storedValue).ok);

    const staleSave = saveAppState(snapshot.state, storage, snapshot.storedValue);
    assert.ok(!staleSave.ok && staleSave.conflict);
    assert.deepEqual(loadAppState(storage).state, modified);
  });

  it('handles storage access errors and QuotaExceededError gracefully', () => {
    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        const quotaError = new Error('Storage full');
        quotaError.name = 'QuotaExceededError';
        throw quotaError;
      },
      removeItem() {
        throw new Error('SecurityError');
      },
    };

    const loadResult = loadAppState(throwingStorage);
    assert.deepEqual(loadResult.state, createDefaultAppState());
    assert.ok(loadResult.storageError !== null);

    const saveResult = saveAppState(createDefaultAppState(), throwingStorage);
    assert.equal(saveResult.ok, false);
    if (!saveResult.ok) {
      assert.ok(saveResult.error.length > 0);
    }
  });
});
