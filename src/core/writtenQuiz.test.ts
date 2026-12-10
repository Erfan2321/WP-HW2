import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Flashcard } from '../types/index.ts';
import {
  advanceWrittenQuiz,
  createWrittenQuiz,
  evaluateWrittenAnswer,
  getWrittenQuizResult,
  submitWrittenQuizAnswer,
} from './writtenQuiz.ts';

const NOW = 1_700_000_000_000;

function makeCards(): Flashcard[] {
  return [
    {
      kind: 'basic',
      id: 'b1',
      deckId: 'd1',
      question: 'Keyword for strict TypeScript?',
      answer: '  ABC  ',
      box: 3,
      nextReviewAt: NOW + 50_000,
      createdAt: NOW - 10_000,
      updatedAt: NOW - 5_000,
    },
    {
      kind: 'cloze',
      id: 'c1',
      deckId: 'd1',
      question: 'پایتخت ایران [...] است',
      answer: 'تهران',
      box: 2,
      nextReviewAt: NOW + 20_000,
      createdAt: NOW - 9_000,
      updatedAt: NOW - 4_000,
      clozeGroupId: 'g1',
      clozeSourceText: 'پایتخت ایران [[تهران]] است',
      clozeIndex: 0,
      clozeText: 'تهران',
    },
    {
      kind: 'basic',
      id: 'other',
      deckId: 'd2',
      question: 'Other deck',
      answer: 'Nope',
      box: 1,
      nextReviewAt: NOW,
      createdAt: NOW - 8_000,
      updatedAt: NOW - 3_000,
    },
  ];
}

describe('writtenQuiz isolated practice logic', () => {
  it('returns null for an empty deck', () => {
    assert.equal(createWrittenQuiz('empty-deck', makeCards()), null);
  });

  it('compares answers with trim() on both sides and exact case sensitivity', () => {
    assert.equal(evaluateWrittenAnswer('  ABC  ', 'ABC'), true);
    assert.equal(evaluateWrittenAnswer('ABC', '  ABC\n'), true);
    assert.equal(evaluateWrittenAnswer('abc', 'ABC'), false);
    assert.equal(evaluateWrittenAnswer('Abc', 'ABC'), false);
    assert.equal(evaluateWrittenAnswer('  تهران ', 'تهران'), true);
    assert.equal(evaluateWrittenAnswer('', 'تهران'), false);
  });

  it('runs a full quiz, guards rapid double-submit, records mistakes, and never mutates source cards', () => {
    const sourceCards = makeCards();
    const originalSnapshot = structuredClone(sourceCards);

    const quiz = createWrittenQuiz('d1', sourceCards);
    assert.ok(quiz);
    assert.equal(quiz.questions.length, 2);

    // Question 1: wrong case ("abc" !== "ABC")
    const afterQ1 = submitWrittenQuizAnswer(quiz, '  abc  ');
    assert.equal(afterQ1.currentEvaluation?.isCorrect, false);
    assert.equal(afterQ1.wrongCount, 1);
    assert.equal(afterQ1.correctCount, 0);

    // Rapid duplicate submit on same question must be a no-op
    const duplicateSubmit = submitWrittenQuizAnswer(afterQ1, 'ABC');
    assert.strictEqual(duplicateSubmit, afterQ1);
    assert.equal(duplicateSubmit.wrongCount, 1);
    assert.equal(duplicateSubmit.correctCount, 0);

    // Advance to Question 2 and submit correct trimmed Persian answer
    const q2 = advanceWrittenQuiz(afterQ1);
    assert.equal(q2.currentIndex, 1);
    assert.equal(q2.currentEvaluation, null);

    // Cannot advance before submitting Q2
    assert.strictEqual(advanceWrittenQuiz(q2), q2);

    const afterQ2 = submitWrittenQuizAnswer(q2, '  تهران  ');
    assert.equal(afterQ2.currentEvaluation?.isCorrect, true);
    assert.equal(afterQ2.correctCount, 1);
    assert.equal(afterQ2.wrongCount, 1);

    const completed = advanceWrittenQuiz(afterQ2);
    assert.equal(completed.status, 'completed');

    const result = getWrittenQuizResult(completed);
    assert.deepEqual(result, {
      deckId: 'd1',
      totalQuestions: 2,
      correctCount: 1,
      wrongCount: 1,
      mistakes: [
        {
          cardId: 'b1',
          question: 'Keyword for strict TypeScript?',
          userAnswer: 'abc',
          correctAnswer: 'ABC',
        },
      ],
    });

    // Source flashcards (box, nextReviewAt, updatedAt, etc.) are 100% untouched
    assert.deepEqual(sourceCards, originalSnapshot);
  });

  it('produces an empty mistakes list when all answers are correct', () => {
    const quiz = createWrittenQuiz('d1', makeCards());
    assert.ok(quiz);

    const step1 = advanceWrittenQuiz(submitWrittenQuizAnswer(quiz, 'ABC'));
    const done = advanceWrittenQuiz(submitWrittenQuizAnswer(step1, 'تهران'));
    const result = getWrittenQuizResult(done);

    assert.equal(result.correctCount, 2);
    assert.equal(result.wrongCount, 0);
    assert.deepEqual(result.mistakes, []);
  });
});
