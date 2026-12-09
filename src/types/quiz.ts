export interface WrittenQuizMistake {
  cardId: string;
  question: string;
  userAnswer: string;
  correctAnswer: string;
}

export interface WrittenQuizResult {
  deckId: string;
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  mistakes: WrittenQuizMistake[];
}
