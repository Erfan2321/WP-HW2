import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAppState } from '../context/AppStateContext';
import { getDeckStats, isCardDue } from '../core/leitner';
import type { Flashcard } from '../types';
import { formatReviewDateTime } from '../utils/formatDate';

export function DeckCardsPage() {
  const { deckId } = useParams();
  const {
    decks,
    flashcards,
    createBasicCard,
    updateFlashcard,
    deleteFlashcard,
  } = useAppState();

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState('');
  const [editAnswer, setEditAnswer] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [cardToDelete, setCardToDelete] = useState<Flashcard | null>(null);

  const deck = deckId ? decks.find((item) => item.id === deckId) : undefined;

  if (!deck) {
    return (
      <section className="container stack">
        <div className="error-state" role="alert">
          مجموعه مورد نظر پیدا نشد یا ممکن است حذف شده باشد.
        </div>
        <div>
          <Link to="/" className="btn btn-primary">
            بازگشت به مجموعه‌ها
          </Link>
        </div>
      </section>
    );
  }

  const now = Date.now();
  const stats = getDeckStats(flashcards, deck.id, now);
  const deckCards = flashcards.filter((card) => card.deckId === deck.id);

  const handleCreateSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = createBasicCard(deck.id, question, answer);
    if (!result.ok) {
      setCreateError(result.error);
      return;
    }
    setQuestion('');
    setAnswer('');
    setCreateError(null);
  };

  const startEditing = (card: Flashcard) => {
    setEditingCardId(card.id);
    setEditQuestion(card.question);
    setEditAnswer(card.answer);
    setEditError(null);
  };

  const cancelEditing = () => {
    setEditingCardId(null);
    setEditQuestion('');
    setEditAnswer('');
    setEditError(null);
  };

  const handleEditSubmit = (event: FormEvent<HTMLFormElement>, cardId: string) => {
    event.preventDefault();
    const result = updateFlashcard(cardId, editQuestion, editAnswer);
    if (!result.ok) {
      setEditError(result.error);
      return;
    }
    cancelEditing();
  };

  const handleConfirmDelete = () => {
    if (!cardToDelete) {
      return;
    }
    deleteFlashcard(cardToDelete.id);
    if (editingCardId === cardToDelete.id) {
      cancelEditing();
    }
    setCardToDelete(null);
  };

  return (
    <section className="container stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">{deck.name}</h1>
          <div className="deck-stats">
            <span className="badge badge-neutral">
              کل کارت‌ها: {stats.totalCards}
            </span>
            <span
              className={
                stats.dueCards > 0
                  ? 'badge badge-primary'
                  : 'badge badge-success'
              }
            >
              آماده مرور: {stats.dueCards}
            </span>
          </div>
        </div>
        <div className="page-actions">
          <Link to="/" className="btn btn-secondary">
            بازگشت به مجموعه‌ها
          </Link>
          <Link to={`/study/${deck.id}`} className="btn btn-primary">
            شروع مطالعه
          </Link>
        </div>
      </header>

      <div className="surface-card">
        <form onSubmit={handleCreateSubmit} noValidate className="stack">
          <h2 className="deck-card-title">افزودن فلش‌کارت جدید</h2>
          <div className="form-row">
            <div className="form-field">
              <label htmlFor="new-card-question" className="form-label">
                سوال
              </label>
              <textarea
                id="new-card-question"
                className="textarea"
                placeholder="متن سوال یا مفهوم مورد نظر را وارد کنید..."
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value);
                  if (createError) {
                    setCreateError(null);
                  }
                }}
              />
            </div>
            <div className="form-field">
              <label htmlFor="new-card-answer" className="form-label">
                پاسخ
              </label>
              <textarea
                id="new-card-answer"
                className="textarea"
                placeholder="پاسخ صحیح را وارد کنید..."
                value={answer}
                onChange={(event) => {
                  setAnswer(event.target.value);
                  if (createError) {
                    setCreateError(null);
                  }
                }}
              />
            </div>
          </div>

          {createError && (
            <p className="form-error" role="alert">
              {createError}
            </p>
          )}

          <div className="form-actions">
            <button type="submit" className="btn btn-primary">
              افزودن کارت
            </button>
          </div>
        </form>
      </div>

      {deckCards.length === 0 ? (
        <div className="empty-state">
          <h2 className="empty-state-title">کارتی در این مجموعه وجود ندارد</h2>
          <p className="empty-state-text">
            اولین فلش‌کارت این مجموعه را از فرم بالا اضافه کنید؛ کارت جدید بلافاصله
            در جعبه ۱ آماده مرور خواهد بود.
          </p>
        </div>
      ) : (
        <div className="cards-list">
          {deckCards.map((card) => {
            const due = isCardDue(card, now);
            const isEditing = editingCardId === card.id;

            return (
              <article key={card.id} className="flashcard-item">
                <div className="flashcard-meta">
                  <div className="flashcard-badges">
                    <span className="badge badge-neutral">جعبه {card.box}</span>
                    {due ? (
                      <span className="badge badge-primary">آماده مرور</span>
                    ) : (
                      <span className="badge badge-success">
                        مرور بعدی: {formatReviewDateTime(card.nextReviewAt)}
                      </span>
                    )}
                  </div>
                  {!isEditing && (
                    <div className="form-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => startEditing(card)}
                      >
                        ویرایش
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-soft btn-sm"
                        onClick={() => setCardToDelete(card)}
                      >
                        حذف
                      </button>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <form
                    onSubmit={(event) => handleEditSubmit(event, card.id)}
                    noValidate
                    className="stack-sm"
                  >
                    <div className="form-row">
                      <div className="form-field">
                        <label
                          htmlFor={`edit-q-${card.id}`}
                          className="form-label"
                        >
                          سوال
                        </label>
                        <textarea
                          id={`edit-q-${card.id}`}
                          className="textarea"
                          value={editQuestion}
                          onChange={(event) => {
                            setEditQuestion(event.target.value);
                            if (editError) {
                              setEditError(null);
                            }
                          }}
                        />
                      </div>
                      <div className="form-field">
                        <label
                          htmlFor={`edit-a-${card.id}`}
                          className="form-label"
                        >
                          پاسخ
                        </label>
                        <textarea
                          id={`edit-a-${card.id}`}
                          className="textarea"
                          value={editAnswer}
                          onChange={(event) => {
                            setEditAnswer(event.target.value);
                            if (editError) {
                              setEditError(null);
                            }
                          }}
                        />
                      </div>
                    </div>
                    {editError && (
                      <p className="form-error" role="alert">
                        {editError}
                      </p>
                    )}
                    <div className="form-actions">
                      <button type="submit" className="btn btn-primary btn-sm">
                        ذخیره تغییرات
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={cancelEditing}
                      >
                        انصراف
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flashcard-content">
                    <div>
                      <div className="flashcard-side-label">سوال</div>
                      <p className="flashcard-side-text">{card.question}</p>
                    </div>
                    <div>
                      <div className="flashcard-side-label">پاسخ</div>
                      <p className="flashcard-side-text">{card.answer}</p>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={cardToDelete !== null}
        title="حذف فلش‌کارت"
        description="آیا از حذف این فلش‌کارت مطمئن هستید؟ این عمل قابل بازگشت نیست."
        confirmLabel="بله، حذف شود"
        cancelLabel="انصراف"
        onConfirm={handleConfirmDelete}
        onCancel={() => setCardToDelete(null)}
      />
    </section>
  );
}
