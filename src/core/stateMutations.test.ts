import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  APP_STORAGE_KEY,
  createDefaultAppState,
  createExportPayload,
  loadAppState,
  parseBackupJson,
  sanitizeAppState,
  saveAppState,
  serializeExportPayload,
  type StorageLike,
} from '../storage/index.ts';
import { getDeckStats } from './leitner.ts';
import {
  revealStudyAnswerInState,
  startStudySessionInState,
  submitStudyAnswerInState,
} from './studySession.ts';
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
} from './stateMutations.ts';

const NOW = 1_700_000_000_000;

it('preserves the active session and its answer history after deleting an answered card', () => {
  const deck = createDeckInState(createDefaultAppState(), 'Test', 'd1', NOW);
  assert.ok(deck.ok);
  const first = createBasicCardInState(deck.state, 'd1', 'Q1', 'A1', 'c1', NOW);
  assert.ok(first.ok);
  const second = createBasicCardInState(first.state, 'd1', 'Q2', 'A2', 'c2', NOW + 1);
  assert.ok(second.ok);
  const started = startStudySessionInState(second.state, 'd1', 'normal', 's1', NOW + 2);
  assert.ok(started.ok);
  const revealed = revealStudyAnswerInState(started.state, 's1', 'c1');
  assert.ok(revealed.ok);
  const answered = submitStudyAnswerInState(revealed.state, {
    sessionId: 's1', cardId: 'c1', outcome: { kind: 'manual', rating: 'known' }, now: NOW + 3,
  });
  assert.ok(answered.ok);

  const edited = deleteFlashcardInState(answered.state, 'c1', NOW + 4);
  assert.deepEqual(edited.flashcards.map((card) => card.id), ['c2']);
  const restored = sanitizeAppState(edited);
  assert.equal(restored.recoveredFromCorruption, false);
  assert.equal(restored.state.activeSession?.currentIndex, 1);
  assert.equal(restored.state.activeSession?.stats.correctCount, 1);
  assert.ok(revealStudyAnswerInState(restored.state, 's1', 'c2').ok);
});

describe('Deck CRUD and cascade delete', () => {
  it('rejects empty and duplicate deck names (case-insensitive for English)', () => {
    const base = createDefaultAppState();

    const empty = createDeckInState(base, '   ', 'd1', NOW);
    assert.equal(empty.ok, false);

    const created = createDeckInState(base, '  English Vocab  ', 'd1', NOW);
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.deck.name, 'English Vocab');

    const duplicate = createDeckInState(
      created.state,
      'english vocab',
      'd2',
      NOW + 1,
    );
    assert.equal(duplicate.ok, false);
  });

  it('allows updating a deck name while excluding itself from duplicate check', () => {
    const base = createDefaultAppState();
    const d1 = createDeckInState(base, 'React', 'd1', NOW);
    assert.equal(d1.ok, true);
    if (!d1.ok) return;

    const d2 = createDeckInState(d1.state, 'TypeScript', 'd2', NOW);
    assert.equal(d2.ok, true);
    if (!d2.ok) return;

    // Renaming d1 to 'REACT' (only case changed) succeeds
    const selfRename = updateDeckInState(d2.state, 'd1', 'REACT', NOW + 10);
    assert.equal(selfRename.ok, true);
    if (!selfRename.ok) return;
    assert.equal(selfRename.deck.name, 'REACT');

    // Renaming d1 to 'typescript' conflicts with d2
    const conflict = updateDeckInState(
      selfRename.state,
      'd1',
      'typescript',
      NOW + 20,
    );
    assert.equal(conflict.ok, false);
  });

  it('cascade deletes all cards and active session belonging to the deleted deck', () => {
    const base = createDefaultAppState();
    const d1 = createDeckInState(base, 'Deck 1', 'd1', NOW);
    assert.equal(d1.ok, true);
    if (!d1.ok) return;
    const d2 = createDeckInState(d1.state, 'Deck 2', 'd2', NOW);
    assert.equal(d2.ok, true);
    if (!d2.ok) return;

    const c1 = createBasicCardInState(d2.state, 'd1', 'Q1', 'A1', 'c1', NOW);
    assert.equal(c1.ok, true);
    if (!c1.ok) return;
    const c2 = createBasicCardInState(c1.state, 'd2', 'Q2', 'A2', 'c2', NOW);
    assert.equal(c2.ok, true);
    if (!c2.ok) return;

    const stateWithSession = {
      ...c2.state,
      activeSession: {
        id: 's1',
        deckId: 'd1',
        mode: 'normal' as const,
        cardIds: ['c1'],
        currentIndex: 0,
        phase: 'question' as const,
        status: 'in-progress' as const,
        startedAt: NOW,
        finishedAt: null,
        stats: {
          totalCards: 1,
          answeredCount: 0,
          correctCount: 0,
          wrongCount: 0,
          boxChangedCount: 0,
          timedOutCount: 0,
        },
      },
    };

    const afterDelete = deleteDeckInState(stateWithSession, 'd1');
    assert.deepEqual(
      afterDelete.decks.map((d) => d.id),
      ['d2'],
    );
    assert.deepEqual(
      afterDelete.flashcards.map((c) => c.id),
      ['c2'],
    );
    assert.equal(afterDelete.activeSession, null);
  });
});

describe('Flashcard CRUD and session reconciliation', () => {
  it('validates non-empty question/answer and initializes new cards in box 1 as due', () => {
    const base = createDefaultAppState();
    const d1 = createDeckInState(base, 'Deck 1', 'd1', NOW);
    assert.equal(d1.ok, true);
    if (!d1.ok) return;

    assert.equal(
      createBasicCardInState(d1.state, 'd1', '   ', 'A', 'c1', NOW).ok,
      false,
    );
    assert.equal(
      createBasicCardInState(d1.state, 'd1', 'Q', '   ', 'c1', NOW).ok,
      false,
    );

    const created = createBasicCardInState(
      d1.state,
      'd1',
      '  What is 2+2? ',
      ' 4 ',
      'c1',
      NOW,
    );
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.card.question, 'What is 2+2?');
    assert.equal(created.card.answer, '4');
    assert.equal(created.card.box, 1);
    assert.equal(created.card.nextReviewAt, NOW);
  });

  it('preserves box and nextReviewAt when editing a flashcard', () => {
    const base = createDefaultAppState();
    const d1 = createDeckInState(base, 'Deck 1', 'd1', NOW);
    assert.equal(d1.ok, true);
    if (!d1.ok) return;

    const c1 = createBasicCardInState(d1.state, 'd1', 'Old Q', 'Old A', 'c1', NOW);
    assert.equal(c1.ok, true);
    if (!c1.ok) return;

    const promotedState = {
      ...c1.state,
      flashcards: c1.state.flashcards.map((card) => ({
        ...card,
        box: 4 as const,
        nextReviewAt: NOW + 99_999,
      })),
    };

    const edited = updateFlashcardInState(
      promotedState,
      'c1',
      'New Q',
      'New A',
      NOW + 500,
    );
    assert.equal(edited.ok, true);
    if (!edited.ok) return;

    assert.equal(edited.card.question, 'New Q');
    assert.equal(edited.card.answer, 'New A');
    assert.equal(edited.card.box, 4);
    assert.equal(edited.card.nextReviewAt, NOW + 99_999);
    assert.equal(edited.card.updatedAt, NOW + 500);
  });

  it('keeps activeSession valid after deleting an unanswered card in session', () => {
    const base = createDefaultAppState();
    const d1 = createDeckInState(base, 'Deck 1', 'd1', NOW);
    assert.equal(d1.ok, true);
    if (!d1.ok) return;

    const c1 = createBasicCardInState(d1.state, 'd1', 'Q1', 'A1', 'c1', NOW);
    assert.equal(c1.ok, true);
    if (!c1.ok) return;

    const c2 = createBasicCardInState(c1.state, 'd1', 'Q2', 'A2', 'c2', NOW);
    assert.equal(c2.ok, true);
    if (!c2.ok) return;

    const withSession = {
      ...c2.state,
      activeSession: {
        id: 's1',
        deckId: 'd1',
        mode: 'normal' as const,
        cardIds: ['c1', 'c2'],
        currentIndex: 0,
        phase: 'answer' as const,
        status: 'in-progress' as const,
        startedAt: NOW,
        finishedAt: null,
        stats: {
          totalCards: 2,
          answeredCount: 0,
          correctCount: 0,
          wrongCount: 0,
          boxChangedCount: 0,
          timedOutCount: 0,
        },
      },
    };

    const afterDelete = deleteFlashcardInState(withSession, 'c1', NOW + 100);
    assert.deepEqual(afterDelete.activeSession?.cardIds, ['c2']);
    assert.equal(afterDelete.activeSession?.phase, 'question');
    assert.equal(afterDelete.activeSession?.stats.totalCards, 1);

    // Ensure sanitized state reports zero corruption warnings
    const sanitized = sanitizeAppState(afterDelete);
    assert.equal(sanitized.recoveredFromCorruption, false);
  });

  it('updates intervalUnit setting cleanly', () => {
    const base = createDefaultAppState();
    const updated = updateSettingsInState(base, { intervalUnit: 'minutes' });
    assert.equal(updated.settings.intervalUnit, 'minutes');
    assert.equal(updated.settings.timedModeSeconds, 15);
  });
});

describe('Cloze group mutations', () => {
  const SOURCE = 'پایتخت ایران [[تهران]] و پایتخت فرانسه [[پاریس]] است';

  function ids(prefix: string): () => string {
    let n = 0;
    return () => `${prefix}-${++n}`;
  }

  function setup() {
    const d1 = createDeckInState(createDefaultAppState(), 'Geo', 'd1', NOW);
    assert.ok(d1.ok);
    const basic = createBasicCardInState(d1.state, 'd1', 'Q', 'A', 'b1', NOW);
    assert.ok(basic.ok);
    const cloze = createClozeCardsInState(basic.state, 'd1', SOURCE, 'g1', ids('c'), NOW);
    assert.ok(cloze.ok);
    return cloze.state;
  }

  it('creates one independent card per blank and counts them in deck stats', () => {
    const state = setup();
    assert.deepEqual(
      state.flashcards.map((c) => c.id),
      ['b1', 'c-1', 'c-2'],
    );
    const stats = getDeckStats(state.flashcards, 'd1', NOW);
    assert.equal(stats.totalCards, 3);
    assert.equal(stats.dueCards, 3);
    assert.equal(sanitizeAppState(state).recoveredFromCorruption, false);
  });

  it('rejects invalid cloze text without touching state', () => {
    const state = setup();
    const bad = createClozeCardsInState(state, 'd1', 'بدون [[ بسته', 'g2', ids('x'), NOW);
    assert.equal(bad.ok, false);
    const badEdit = updateClozeGroupInState(state, 'g1', '[[]]', ids('x'), NOW);
    assert.equal(badEdit.ok, false);
    assert.equal(state.flashcards.length, 3);
  });

  it('blocks editing generated cloze question/answer through the basic path', () => {
    const state = setup();
    const result = updateFlashcardInState(state, 'c-1', 'hack', 'hack', NOW);
    assert.equal(result.ok, false);
  });

  it('edits a group in one mutation, preserving schedules and keeping list position', () => {
    const state = setup();
    const promoted = {
      ...state,
      flashcards: state.flashcards.map((c) =>
        c.id === 'c-2' ? { ...c, box: 3 as const, nextReviewAt: NOW + 50_000 } : c,
      ),
    };
    const edited = updateClozeGroupInState(
      promoted,
      'g1',
      'پایتخت فرانسه [[پاریس]] است و پایتخت آلمان [[برلین]].',
      ids('n'),
      NOW + 10,
    );
    assert.ok(edited.ok);
    assert.deepEqual(
      edited.state.flashcards.map((c) => [c.id, c.box, c.nextReviewAt]),
      [
        ['b1', 1, NOW],
        ['c-2', 3, NOW + 50_000],
        ['n-1', 1, NOW + 10],
      ],
    );
    assert.equal(sanitizeAppState(edited.state).recoveredFromCorruption, false);
  });

  it('reconciles the active session after removing several cloze cards and never adds new ones', () => {
    const state = setup();
    const withSession = {
      ...state,
      activeSession: {
        id: 's1',
        deckId: 'd1',
        mode: 'normal' as const,
        cardIds: ['b1', 'c-1', 'c-2'],
        currentIndex: 1,
        phase: 'answer' as const,
        status: 'in-progress' as const,
        startedAt: NOW,
        finishedAt: null,
        stats: {
          totalCards: 3,
          answeredCount: 1,
          correctCount: 1,
          wrongCount: 0,
          boxChangedCount: 1,
          timedOutCount: 0,
        },
      },
    };

    // Change both blanks: c-1 and c-2 are removed, two new cards are created.
    const edited = updateClozeGroupInState(withSession, 'g1', '[[الف]] و [[ب]]', ids('n'), NOW + 1);
    assert.ok(edited.ok);
    const session = edited.state.activeSession;
    assert.ok(session);
    assert.deepEqual(session.cardIds, ['b1']);
    assert.equal(session.status, 'completed');
    assert.equal(session.stats.totalCards, 1);
    assert.equal(session.stats.answeredCount, 1);
    assert.equal(sanitizeAppState(edited.state).recoveredFromCorruption, false);

    // Deleting the group from a session where its cards are still pending.
    const atStart = {
      ...withSession,
      activeSession: {
        ...withSession.activeSession,
        currentIndex: 0,
        phase: 'question' as const,
        stats: { ...withSession.activeSession.stats, answeredCount: 0, correctCount: 0, boxChangedCount: 0 },
      },
    };
    const deleted = deleteClozeGroupInState(atStart, 'g1', NOW + 2);
    assert.deepEqual(deleted.flashcards.map((c) => c.id), ['b1']);
    assert.deepEqual(deleted.activeSession?.cardIds, ['b1']);
    assert.equal(deleted.activeSession?.stats.totalCards, 1);
    assert.equal(deleted.activeSession?.currentIndex, 0);
    assert.equal(sanitizeAppState(deleted).recoveredFromCorruption, false);
  });

  it('cascade-deletes basic and cloze cards with their deck', () => {
    const state = setup();
    const afterDelete = deleteDeckInState(state, 'd1');
    assert.equal(afterDelete.flashcards.length, 0);
    assert.equal(afterDelete.decks.length, 0);
  });
});

describe('Backup dataset replacement and transactional write failure', () => {
  it('replaces decks and flashcards, clears activeSession, and preserves user settings', () => {
    const d1 = createDeckInState(createDefaultAppState(), 'Old Deck', 'old-d', NOW);
    assert.ok(d1.ok);
    const c1 = createBasicCardInState(d1.state, 'old-d', 'Old Q', 'Old A', 'old-c', NOW);
    assert.ok(c1.ok);
    const stateBefore = updateSettingsInState(
      {
        ...c1.state,
        activeSession: {
          id: 's1',
          deckId: 'old-d',
          mode: 'normal',
          cardIds: ['old-c'],
          currentIndex: 0,
          phase: 'question',
          status: 'in-progress',
          startedAt: NOW,
          finishedAt: null,
          stats: {
            totalCards: 1,
            answeredCount: 0,
            correctCount: 0,
            wrongCount: 0,
            boxChangedCount: 0,
            timedOutCount: 0,
          },
        },
      },
      { intervalUnit: 'minutes' },
    );

    const backupDeck = createDeckInState(createDefaultAppState(), 'Imported', 'imp-d', NOW);
    assert.ok(backupDeck.ok);
    let seq = 0;
    const backupCloze = createClozeCardsInState(
      backupDeck.state,
      'imp-d',
      'پایتخت ایران [[تهران]] است',
      'imp-g',
      () => `imp-c-${++seq}`,
      NOW,
    );
    assert.ok(backupCloze.ok);
    const exportedJson = serializeExportPayload(
      createExportPayload(backupCloze.state, NOW + 50),
    );
    const parsed = parseBackupJson(exportedJson);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    const replaced = replaceDatasetFromBackupInState(stateBefore, parsed.data);
    assert.deepEqual(
      replaced.decks.map((d) => d.id),
      ['imp-d'],
    );
    assert.deepEqual(
      replaced.flashcards.map((c) => c.id),
      ['imp-c-1'],
    );
    assert.equal(replaced.activeSession, null);
    assert.deepEqual(replaced.settings, {
      intervalUnit: 'minutes',
      timedModeSeconds: 15,
    });
    assert.equal(sanitizeAppState(replaced).recoveredFromCorruption, false);
  });

  it('preserves previous state and raw LocalStorage value when import save throws QuotaExceededError', () => {
    const store = new Map<string, string>();
    let failWrites = false;
    const flakyStorage: StorageLike = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        if (failWrites) {
          const err = new Error('Storage full');
          err.name = 'QuotaExceededError';
          throw err;
        }
        store.set(k, v);
      },
      removeItem: (k) => {
        store.delete(k);
      },
    };

    const d1 = createDeckInState(createDefaultAppState(), 'Existing', 'd1', NOW);
    assert.ok(d1.ok);
    let committed = d1.state;
    assert.equal(saveAppState(committed, flakyStorage).ok, true);
    const rawBefore = store.get(APP_STORAGE_KEY);
    assert.ok(rawBefore);

    const payload = createExportPayload(
      {
        decks: [{ id: 'd2', name: 'New', createdAt: NOW, updatedAt: NOW }],
        flashcards: [],
      },
      NOW,
    );

    failWrites = true;
    const candidate = replaceDatasetFromBackupInState(committed, payload);
    const saveResult = saveAppState(candidate, flakyStorage);
    assert.equal(saveResult.ok, false);
    if (saveResult.ok) {
      committed = candidate;
    }

    assert.deepEqual(
      committed.decks.map((d) => d.id),
      ['d1'],
    );
    assert.equal(store.get(APP_STORAGE_KEY), rawBefore);
    assert.deepEqual(loadAppState(flakyStorage).state, committed);
  });
});
