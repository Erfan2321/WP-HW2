import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAppState } from '../context/useAppState';
import { useReviewClock } from '../hooks/useReviewClock';
import { getDeckStats } from '../core/leitner';
import type { Deck } from '../types';

export function DecksPage() {
  const { decks, flashcards, activeSession, createDeck, updateDeck, deleteDeck } =
    useAppState();

  const now = useReviewClock(flashcards);
  const [newDeckName, setNewDeckName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingDeckId, setEditingDeckId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [deckToDelete, setDeckToDelete] = useState<Deck | null>(null);


  const handleCreateSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = createDeck(newDeckName);
    if (!result.ok) {
      setCreateError(result.error);
      return;
    }
    setNewDeckName('');
    setCreateError(null);
  };

  const startEditing = (deck: Deck) => {
    setEditingDeckId(deck.id);
    setEditingName(deck.name);
    setEditError(null);
  };

  const cancelEditing = () => {
    setEditingDeckId(null);
    setEditingName('');
    setEditError(null);
  };

  const handleEditSubmit = (event: FormEvent<HTMLFormElement>, deckId: string) => {
    event.preventDefault();
    const result = updateDeck(deckId, editingName);
    if (!result.ok) {
      setEditError(result.error);
      return;
    }
    cancelEditing();
  };

  const handleConfirmDelete = () => {
    if (!deckToDelete) {
      return;
    }
    deleteDeck(deckToDelete.id);
    if (editingDeckId === deckToDelete.id) {
      cancelEditing();
    }
    setDeckToDelete(null);
  };

  return (
    <section className="container stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">مجموعه‌ها</h1>
          <p className="page-subtitle">
            مجموعه‌های فلش‌کارت خود را بسازید، ویرایش کنید و مرور را شروع کنید.
          </p>
        </div>
      </header>

      <div className="surface-card">
        <form onSubmit={handleCreateSubmit} noValidate className="stack-sm">
          <label htmlFor="new-deck-name" className="form-label">
            افزودن مجموعه جدید
          </label>
          <div className="form-row">
            <div className="form-field">
              <input
                id="new-deck-name"
                type="text"
                className="input"
                placeholder="مثلاً: لغات انگلیسی، مفاهیم React ..."
                value={newDeckName}
                onChange={(event) => {
                  setNewDeckName(event.target.value);
                  if (createError) {
                    setCreateError(null);
                  }
                }}
              />
              {createError && (
                <p className="form-error" role="alert">
                  {createError}
                </p>
              )}
            </div>
            <button type="submit" className="btn btn-primary">
              ایجاد مجموعه
            </button>
          </div>
        </form>
      </div>

      {decks.length === 0 ? (
        <div className="empty-state">
          <h2 className="empty-state-title">هنوز مجموعه‌ای ساخته نشده است</h2>
          <p className="empty-state-text">
            برای شروع یادگیری، اولین مجموعه فلش‌کارت خود را از فرم بالا بسازید.
          </p>
        </div>
      ) : (
        <div className="decks-grid">
          {decks.map((deck) => {
            const stats = getDeckStats(flashcards, deck.id, now);
            const isEditing = editingDeckId === deck.id;
            const hasActiveSession =
              activeSession?.status === 'in-progress' &&
              activeSession.deckId === deck.id;

            return (
              <article key={deck.id} className="deck-card">
                {isEditing ? (
                  <form
                    onSubmit={(event) => handleEditSubmit(event, deck.id)}
                    noValidate
                    className="stack-sm"
                  >
                    <label
                      htmlFor={`edit-deck-${deck.id}`}
                      className="form-label"
                    >
                      ویرایش نام مجموعه
                    </label>
                    <input
                      id={`edit-deck-${deck.id}`}
                      type="text"
                      className="input"
                      value={editingName}
                      onChange={(event) => {
                        setEditingName(event.target.value);
                        if (editError) {
                          setEditError(null);
                        }
                      }}
                      autoFocus
                    />
                    {editError && (
                      <p className="form-error" role="alert">
                        {editError}
                      </p>
                    )}
                    <div className="form-actions">
                      <button type="submit" className="btn btn-primary btn-sm">
                        ذخیره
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
                  <div className="deck-card-header">
                    <h2 className="deck-card-title">{deck.name}</h2>
                    {hasActiveSession && (
                      <span className="badge badge-warning">جلسه نیمه‌تمام</span>
                    )}
                  </div>
                )}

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

                <div className="deck-card-actions">
                  <Link
                    to={`/study/${deck.id}`}
                    className="btn btn-primary btn-sm"
                  >
                    {hasActiveSession ? 'ادامه مطالعه' : 'شروع مطالعه'}
                  </Link>
                  <Link
                    to={`/quiz/${deck.id}`}
                    className="btn btn-secondary btn-sm"
                  >
                    آزمون نوشتاری
                  </Link>
                  <Link
                    to={`/decks/${deck.id}`}
                    className="btn btn-secondary btn-sm"
                  >
                    کارت‌ها
                  </Link>
                  {!isEditing && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => startEditing(deck)}
                    >
                      ویرایش
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger-soft btn-sm"
                    onClick={() => setDeckToDelete(deck)}
                  >
                    حذف
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={deckToDelete !== null}
        title="حذف مجموعه"
        description={
          deckToDelete
            ? `آیا از حذف مجموعه «${deckToDelete.name}» مطمئن هستید؟ با حذف این مجموعه، تمام کارت‌ها و جلسه مطالعه نیمه‌تمام مرتبط با آن نیز برای همیشه حذف می‌شوند.`
            : ''
        }
        confirmLabel="بله، حذف شود"
        cancelLabel="انصراف"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeckToDelete(null)}
      />
    </section>
  );
}
