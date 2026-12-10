import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAppState } from '../context/AppStateContext';
import {
  advanceWrittenQuiz,
  createWrittenQuiz,
  getWrittenQuizResult,
  submitWrittenQuizAnswer,
  type WrittenQuizState,
} from '../core/writtenQuiz';

export function WrittenQuizPage() {
  const { deckId } = useParams();
  const { decks, flashcards } = useAppState();

  const deck = deckId ? decks.find((item) => item.id === deckId) : undefined;

  // Practice quiz lives strictly in local component state and never touches
  // Leitner boxes, nextReviewAt timestamps, activeSession, or LocalStorage.
  const [quiz, setQuiz] = useState<WrittenQuizState | null>(() =>
    deck ? createWrittenQuiz(deck.id, flashcards) : null,
  );
  const [quizDeckId, setQuizDeckId] = useState<string | null>(deck?.id ?? null);
  const [typedAnswer, setTypedAnswer] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const nextBtnRef = useRef<HTMLButtonElement | null>(null);

  // Reset practice snapshot if user navigates to another deck's quiz route.
  if (deck && quizDeckId !== deck.id) {
    setQuizDeckId(deck.id);
    setQuiz(createWrittenQuiz(deck.id, flashcards));
    setTypedAnswer('');
  }

  const activeIndex = quiz?.currentIndex ?? 0;
  const hasEvaluation = quiz?.currentEvaluation !== null;
  const isCompleted = quiz?.status === 'completed';

  useEffect(() => {
    if (!quiz || isCompleted) {
      return;
    }
    if (hasEvaluation) {
      nextBtnRef.current?.focus();
    } else {
      inputRef.current?.focus();
    }
  }, [activeIndex, hasEvaluation, isCompleted, quiz]);

  if (!deck) {
    return (
      <section className="container study-shell stack">
        <div className="error-state" role="alert">
          مجموعه مورد نظر برای آزمون نوشتاری پیدا نشد یا ممکن است حذف شده باشد.
        </div>
        <div className="form-actions">
          <Link to="/" className="btn btn-primary">
            بازگشت به مجموعه‌ها
          </Link>
        </div>
      </section>
    );
  }

  if (!quiz) {
    return (
      <section className="container study-shell stack">
        <header className="page-header">
          <h1 className="page-title">آزمون نوشتاری «{deck.name}»</h1>
          <Link to={`/decks/${deck.id}`} className="btn btn-secondary">
            بازگشت به مجموعه
          </Link>
        </header>
        <div className="empty-state stack-sm">
          <h2 className="empty-state-title">
            کارتی برای آزمون نوشتاری وجود ندارد
          </h2>
          <p className="empty-state-text">
            برای شروع آزمون نوشتاری، ابتدا دست‌کم یک فلش‌کارت به این مجموعه
            اضافه کنید.
          </p>
          <div className="form-actions" style={{ justifyContent: 'center' }}>
            <Link to={`/decks/${deck.id}`} className="btn btn-primary">
              افزودن کارت به مجموعه
            </Link>
            <Link to="/" className="btn btn-secondary">
              بازگشت به مجموعه‌ها
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const handleRestart = () => {
    setQuiz(createWrittenQuiz(deck.id, flashcards));
    setTypedAnswer('');
  };

  if (quiz.status === 'completed') {
    const result = getWrittenQuizResult(quiz);
    const successRate =
      result.totalQuestions === 0
        ? 0
        : Math.round((result.correctCount / result.totalQuestions) * 100);

    return (
      <section className="container study-shell stack">
        <div className="surface-card stack">
          <header className="study-summary-header">
            <span className="badge badge-primary">آزمون تمرینی</span>
            <h1 className="page-title">نتیجهٔ آزمون نوشتاری «{deck.name}»</h1>
            <p className="page-subtitle">
              این آزمون صرفاً تمرینی بود و هیچ تغییری در جعبه یا زمان مرور
              کارت‌ها ایجاد نکرد.
            </p>
          </header>

          <dl className="summary-grid">
            <div className="summary-metric">
              <dt className="summary-metric-label">تعداد کل سوال‌ها</dt>
              <dd className="summary-metric-value">{result.totalQuestions}</dd>
            </div>
            <div className="summary-metric">
              <dt className="summary-metric-label">پاسخ درست</dt>
              <dd className="summary-metric-value summary-value-success">
                {result.correctCount}
              </dd>
            </div>
            <div className="summary-metric">
              <dt className="summary-metric-label">پاسخ غلط</dt>
              <dd className="summary-metric-value summary-value-error">
                {result.wrongCount}
              </dd>
            </div>
            <div className="summary-metric">
              <dt className="summary-metric-label">درصد موفقیت</dt>
              <dd className="summary-metric-value">{successRate}٪</dd>
            </div>
          </dl>

          {result.mistakes.length === 0 ? (
            <div className="success-state" role="status">
              عالی! به همهٔ سوال‌های این مجموعه پاسخ دقیق و درست دادید و هیچ
              اشتباهی ثبت نشد.
            </div>
          ) : (
            <div className="stack-sm">
              <h2 className="deck-card-title">
                مرور اشتباه‌ها ({result.mistakes.length})
              </h2>
              <div className="cards-list">
                {result.mistakes.map((mistake, index) => (
                  <article
                    key={`${mistake.cardId}-${index}`}
                    className="flashcard-item quiz-mistake-item"
                  >
                    <div>
                      <div className="flashcard-side-label">سوال</div>
                      <p className="flashcard-side-text">{mistake.question}</p>
                    </div>
                    <div className="flashcard-content">
                      <div>
                        <div className="flashcard-side-label">پاسخ شما</div>
                        <p className="flashcard-side-text quiz-answer-wrong">
                          {mistake.userAnswer.length > 0
                            ? mistake.userAnswer
                            : '(بدون پاسخ)'}
                        </p>
                      </div>
                      <div>
                        <div className="flashcard-side-label">پاسخ صحیح</div>
                        <p className="flashcard-side-text quiz-answer-correct">
                          {mistake.correctAnswer}
                        </p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleRestart}
            >
              شروع مجدد آزمون
            </button>
            <Link to={`/decks/${deck.id}`} className="btn btn-secondary">
              بازگشت به کارت‌های مجموعه
            </Link>
            <Link to="/" className="btn btn-ghost">
              بازگشت به مجموعه‌ها
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const currentQuestion = quiz.questions[quiz.currentIndex]!;
  const evaluation = quiz.currentEvaluation;
  const isLastQuestion = quiz.currentIndex + 1 >= quiz.questions.length;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (quiz.currentEvaluation !== null) {
      return;
    }
    setQuiz((prev) =>
      prev ? submitWrittenQuizAnswer(prev, typedAnswer) : prev,
    );
  };

  const handleNext = () => {
    setQuiz((prev) => (prev ? advanceWrittenQuiz(prev) : prev));
    setTypedAnswer('');
  };

  return (
    <section className="container study-shell stack">
      <header className="study-hud surface-card">
        <div className="study-hud-top">
          <div>
            <h1 className="study-deck-title">آزمون نوشتاری «{deck.name}»</h1>
            <div className="study-hud-badges">
              <span className="badge badge-primary">
                سوال {quiz.currentIndex + 1} از {quiz.questions.length}
              </span>
              <span className="badge badge-success">
                درست: {quiz.correctCount}
              </span>
              <span className="badge badge-error">غلط: {quiz.wrongCount}</span>
              <span className="badge badge-neutral">
                تمرینی (بدون تغییر لایتنر)
              </span>
            </div>
          </div>
          <Link to={`/decks/${deck.id}`} className="btn btn-secondary btn-sm">
            خروج از آزمون
          </Link>
        </div>
        <p className="form-hint">
          مقایسه پس از حذف فاصله‌های ابتدا و انتها و با حساسیت دقیق به حروف
          بزرگ/کوچک انجام می‌شود.
        </p>
      </header>

      <article className="surface-card study-card stack">
        <div className="study-card-section">
          <div className="flashcard-side-label">سوال</div>
          <p className="study-card-text">{currentQuestion.question}</p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="stack-sm">
          <div className="form-field">
            <label htmlFor="written-quiz-answer" className="form-label">
              پاسخ شما
            </label>
            <input
              ref={inputRef}
              id="written-quiz-answer"
              type="text"
              className="input"
              placeholder="پاسخ دقیق را تایپ کنید..."
              value={typedAnswer}
              disabled={evaluation !== null}
              onChange={(event) => setTypedAnswer(event.target.value)}
            />
          </div>

          {evaluation === null && (
            <div className="form-actions">
              <button type="submit" className="btn btn-primary btn-lg">
                بررسی پاسخ
              </button>
            </div>
          )}
        </form>

        {evaluation !== null && (
          <div className="stack-sm study-answer-box" role="status">
            <div
              className={
                evaluation.isCorrect ? 'success-state' : 'error-state'
              }
            >
              {evaluation.isCorrect
                ? 'پاسخ شما درست بود!'
                : 'پاسخ شما با پاسخ صحیح مطابقت نداشت.'}
            </div>

            <div className="flashcard-content">
              <div>
                <div className="flashcard-side-label">پاسخ شما</div>
                <p
                  className={
                    evaluation.isCorrect
                      ? 'flashcard-side-text quiz-answer-correct'
                      : 'flashcard-side-text quiz-answer-wrong'
                  }
                >
                  {evaluation.userAnswer.length > 0
                    ? evaluation.userAnswer
                    : '(بدون پاسخ)'}
                </p>
              </div>
              <div>
                <div className="flashcard-side-label">پاسخ مورد انتظار</div>
                <p className="flashcard-side-text quiz-answer-correct">
                  {evaluation.correctAnswer}
                </p>
              </div>
            </div>

            <div className="form-actions">
              <button
                ref={nextBtnRef}
                type="button"
                className="btn btn-primary btn-lg"
                onClick={handleNext}
              >
                {isLastQuestion ? 'مشاهده نتیجه آزمون' : 'سوال بعدی'}
              </button>
            </div>
          </div>
        )}
      </article>
    </section>
  );
}
