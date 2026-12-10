import type {
  Flashcard,
  FlashcardKind,
  WrittenQuizMistake,
  WrittenQuizResult,
} from '../types/index.ts';

export interface WrittenQuizQuestion {
  cardId: string;
  question: string;
  expectedAnswer: string;
  kind: FlashcardKind;
}

export interface WrittenQuizEvaluation {
  cardId: string;
  question: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
}

export interface WrittenQuizState {
  deckId: string;
  /** Independent practice snapshot of all cards in the selected deck. */
  questions: WrittenQuizQuestion[];
  currentIndex: number;
  currentEvaluation: WrittenQuizEvaluation | null;
  correctCount: number;
  wrongCount: number;
  mistakes: WrittenQuizMistake[];
  status: 'in-progress' | 'completed';
}

/**
 * Creates a standalone practice quiz snapshot for a deck.
 * Never mutates cards, Leitner boxes, schedules, or study sessions.
 */
export function createWrittenQuiz(
  deckId: string,
  cards: readonly Flashcard[],
): WrittenQuizState | null {
  const questions: WrittenQuizQuestion[] = [];
  for (const card of cards) {
    if (card.deckId === deckId) {
      questions.push({
        cardId: card.id,
        question: card.question,
        expectedAnswer: card.answer,
        kind: card.kind,
      });
    }
  }

  if (questions.length === 0) {
    return null;
  }

  return {
    deckId,
    questions,
    currentIndex: 0,
    currentEvaluation: null,
    correctCount: 0,
    wrongCount: 0,
    mistakes: [],
    status: 'in-progress',
  };
}

/**
 * Exact comparison after trimming whitespace on both sides.
 * Case-sensitive by specification ("ABC" !== "abc").
 */
export function evaluateWrittenAnswer(
  userAnswer: string,
  expectedAnswer: string,
): boolean {
  return userAnswer.trim() === expectedAnswer.trim();
}

/**
 * Evaluates the current question at most once (idempotent against rapid double-submit).
 */
export function submitWrittenQuizAnswer(
  quiz: WrittenQuizState,
  userAnswer: string,
): WrittenQuizState {
  if (quiz.status !== 'in-progress' || quiz.currentEvaluation !== null) {
    return quiz;
  }

  const currentQuestion = quiz.questions[quiz.currentIndex];
  if (!currentQuestion) {
    return quiz;
  }

  const trimmedUserAnswer = userAnswer.trim();
  const trimmedExpected = currentQuestion.expectedAnswer.trim();
  const isCorrect = evaluateWrittenAnswer(
    userAnswer,
    currentQuestion.expectedAnswer,
  );

  const evaluation: WrittenQuizEvaluation = {
    cardId: currentQuestion.cardId,
    question: currentQuestion.question,
    userAnswer: trimmedUserAnswer,
    correctAnswer: trimmedExpected,
    isCorrect,
  };

  const nextMistakes = isCorrect
    ? quiz.mistakes
    : [
        ...quiz.mistakes,
        {
          cardId: currentQuestion.cardId,
          question: currentQuestion.question,
          userAnswer: trimmedUserAnswer,
          correctAnswer: trimmedExpected,
        },
      ];

  return {
    ...quiz,
    currentEvaluation: evaluation,
    correctCount: quiz.correctCount + (isCorrect ? 1 : 0),
    wrongCount: quiz.wrongCount + (isCorrect ? 0 : 1),
    mistakes: nextMistakes,
  };
}

export function advanceWrittenQuiz(quiz: WrittenQuizState): WrittenQuizState {
  if (quiz.status !== 'in-progress' || quiz.currentEvaluation === null) {
    return quiz;
  }

  const nextIndex = quiz.currentIndex + 1;
  if (nextIndex >= quiz.questions.length) {
    return {
      ...quiz,
      currentIndex: quiz.questions.length,
      currentEvaluation: null,
      status: 'completed',
    };
  }

  return {
    ...quiz,
    currentIndex: nextIndex,
    currentEvaluation: null,
  };
}

export function getWrittenQuizResult(quiz: WrittenQuizState): WrittenQuizResult {
  return {
    deckId: quiz.deckId,
    totalQuestions: quiz.questions.length,
    correctCount: quiz.correctCount,
    wrongCount: quiz.wrongCount,
    mistakes: quiz.mistakes.map((mistake) => ({ ...mistake })),
  };
}
