import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultAppState, sanitizeAppState } from '../storage/index.ts';
import {
  createBasicCardInState,
  createDeckInState,
  deleteDeckInState,
  deleteFlashcardInState,
  updateDeckInState,
  updateFlashcardInState,
  updateSettingsInState,
} from './stateMutations.ts';

const NOW = 1_700_000_000_000;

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
