import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAppState } from '../context/useAppState';
import { useReviewClock } from '../hooks/useReviewClock';
import { getDeckStats, isCardDue } from '../core/leitner';
import { getClozeGroupCards } from '../core/stateMutations';
import type { Flashcard, FlashcardKind } from '../types';
import { formatReviewDateTime } from '../utils/formatDate';

const CLOZE_EXAMPLE = 'پایتخت ایران [[تهران]] و پایتخت فرانسه [[پاریس]] است';

const KIND_OPTIONS: ReadonlyArray<{
  value: FlashcardKind;
  title: string;
  description: string;
}> = [
  { value: 'basic', title: 'عادی', description: 'یک سوال و یک پاسخ' },
  {
    value: 'cloze',
    title: 'جای خالی',
    description: 'هر [[...]] یک کارت مستقل می‌سازد',
  },
];

type EditTarget =
  | { kind: 'basic'; cardId: string }
  | { kind: 'cloze'; cardId: string; groupId: string };

type DeleteTarget =
  | { kind: 'basic'; cardId: string }
  | { kind: 'cloze'; groupId: string; count: number };

function ClozeHint() {
  return (
    <p className="form-hint">
      هر بخش داخل <bdi>[[...]]</bdi> یک جای خالی است. مثال:{' '}
      <bdi>{CLOZE_EXAMPLE}</bdi>
    </p>
  );
}

export function DeckCardsPage() {
  const { deckId } = useParams();
  const {
    decks,
    flashcards,
    createBasicCard,
    updateFlashcard,
    deleteFlashcard,
    createClozeCards,
    updateClozeGroup,
    deleteClozeGroup,
  } = useAppState();

  const now = useReviewClock(flashcards);
  const [newKind, setNewKind] = useState<FlashcardKind>('basic');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [clozeSource, setClozeSource] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [editQuestion, setEditQuestion] = useState('');
  const [editAnswer, setEditAnswer] = useState('');
  const [editClozeSource, setEditClozeSource] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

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

  const stats = getDeckStats(flashcards, deck.id, now);
  const deckCards = flashcards.filter((card) => card.deckId === deck.id);

  const clearCreateError = () => {
    if (createError) {
      setCreateError(null);
    }
  };

  const clearEditError = () => {
    if (editError) {
      setEditError(null);
    }
  };

  const handleCreateSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newKind === 'cloze') {
      const result = createClozeCards(deck.id, clozeSource);
      if (!result.ok) {
        setCreateError(result.error);
        return;
      }
      setClozeSource('');
    } else {
      const result = createBasicCard(deck.id, question, answer);
      if (!result.ok) {
        setCreateError(result.error);
        return;
      }
      setQuestion('');
      setAnswer('');
    }
    setCreateError(null);
  };

  const startEditing = (card: Flashcard) => {
    setEditError(null);
    if (card.kind === 'cloze') {
      setEditing({ kind: 'cloze', cardId: card.id, groupId: card.clozeGroupId });
      setEditClozeSource(card.clozeSourceText);
      return;
    }
    setEditing({ kind: 'basic', cardId: card.id });
    setEditQuestion(card.question);
    setEditAnswer(card.answer);
  };

  const cancelEditing = () => {
    setEditing(null);
    setEditQuestion('');
    setEditAnswer('');
    setEditClozeSource('');
    setEditError(null);
  };

  const handleEditSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) {
      return;
    }
    const result =
      editing.kind === 'cloze'
        ? updateClozeGroup(editing.groupId, editClozeSource)
        : updateFlashcard(editing.cardId, editQuestion, editAnswer);
    if (!result.ok) {
      setEditError(result.error);
      return;
    }
    cancelEditing();
  };

  const requestDelete = (card: Flashcard) => {
    if (card.kind === 'cloze') {
      setDeleteTarget({
        kind: 'cloze',
        groupId: card.clozeGroupId,
        count: getClozeGroupCards(flashcards, card.clozeGroupId).length,
      });
      return;
    }
    setDeleteTarget({ kind: 'basic', cardId: card.id });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) {
      return;
    }
    if (deleteTarget.kind === 'cloze') {
      deleteClozeGroup(deleteTarget.groupId);
      if (editing?.kind === 'cloze' && editing.groupId === deleteTarget.groupId) {
        cancelEditing();
      }
    } else {
      deleteFlashcard(deleteTarget.cardId);
      if (editing?.cardId === deleteTarget.cardId) {
        cancelEditing();
      }
    }
    setDeleteTarget(null);
  };

  const renderEditForm = (card: Flashcard) => (
    <form onSubmit={handleEditSubmit} noValidate className="stack-sm">
      {card.kind === 'cloze' ? (
        <div className="form-field">
          <label htmlFor={`edit-cloze-${card.id}`} className="form-label">
            متن گروه جای خالی
          </label>
          <textarea
            id={`edit-cloze-${card.id}`}
            className="textarea"
            value={editClozeSource}
            onChange={(event) => {
              setEditClozeSource(event.target.value);
              clearEditError();
            }}
          />
          <p className="form-hint">
            جای خالی‌های بدون تغییر، جعبه و زمان مرور خود را حفظ می‌کنند؛ جای
            خالی جدید یا تغییرکرده از جعبه ۱ شروع می‌شود.
          </p>
        </div>
      ) : (
        <div className="form-row">
          <div className="form-field">
            <label htmlFor={`edit-q-${card.id}`} className="form-label">
              سوال
            </label>
            <textarea
              id={`edit-q-${card.id}`}
              className="textarea"
              value={editQuestion}
              onChange={(event) => {
                setEditQuestion(event.target.value);
                clearEditError();
              }}
            />
          </div>
          <div className="form-field">
            <label htmlFor={`edit-a-${card.id}`} className="form-label">
              پاسخ
            </label>
            <textarea
              id={`edit-a-${card.id}`}
              className="textarea"
              value={editAnswer}
              onChange={(event) => {
                setEditAnswer(event.target.value);
                clearEditError();
              }}
            />
          </div>
        </div>
      )}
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
  );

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
          <Link to={`/quiz/${deck.id}`} className="btn btn-secondary">
            آزمون نوشتاری
          </Link>
          <Link to={`/study/${deck.id}`} className="btn btn-primary">
            شروع مطالعه
          </Link>
        </div>
      </header>

      <div className="surface-card">
        <form onSubmit={handleCreateSubmit} noValidate className="stack">
          <h2 className="deck-card-title">افزودن فلش‌کارت جدید</h2>

          <fieldset className="settings-options kind-options">
            <legend className="form-label">نوع کارت</legend>
            {KIND_OPTIONS.map((option) => {
              const isSelected = newKind === option.value;
              return (
                <label
                  key={option.value}
                  className={
                    isSelected ? 'setting-option selected' : 'setting-option'
                  }
                >
                  <input
                    type="radio"
                    name="newCardKind"
                    value={option.value}
                    checked={isSelected}
                    onChange={() => {
                      setNewKind(option.value);
                      setCreateError(null);
                    }}
                  />
                  <span>
                    <span className="setting-option-title">{option.title}</span>
                    <span className="setting-option-desc">
                      {option.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          {newKind === 'cloze' ? (
            <div className="form-field">
              <label htmlFor="new-card-cloze" className="form-label">
                متن با جای خالی
              </label>
              <textarea
                id="new-card-cloze"
                className="textarea"
                placeholder={CLOZE_EXAMPLE}
                value={clozeSource}
                onChange={(event) => {
                  setClozeSource(event.target.value);
                  clearCreateError();
                }}
              />
              <ClozeHint />
            </div>
          ) : (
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
                    clearCreateError();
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
                    clearCreateError();
                  }}
                />
              </div>
            </div>
          )}

          {createError && (
            <p className="form-error" role="alert">
              {createError}
            </p>
          )}

          <div className="form-actions">
            <button type="submit" className="btn btn-primary">
              {newKind === 'cloze' ? 'ساخت کارت‌های جای خالی' : 'افزودن کارت'}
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
            const isEditing = editing?.cardId === card.id;
            const isCloze = card.kind === 'cloze';

            return (
              <article key={card.id} className="flashcard-item">
                <div className="flashcard-meta">
                  <div className="flashcard-badges">
                    {isCloze && (
                      <span className="badge badge-warning">
                        جای خالی {card.clozeIndex + 1}
                      </span>
                    )}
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
                        {isCloze ? 'ویرایش متن گروه' : 'ویرایش'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-soft btn-sm"
                        onClick={() => requestDelete(card)}
                      >
                        {isCloze ? 'حذف گروه جای خالی' : 'حذف'}
                      </button>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  renderEditForm(card)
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
        open={deleteTarget !== null}
        title={
          deleteTarget?.kind === 'cloze' ? 'حذف گروه جای خالی' : 'حذف فلش‌کارت'
        }
        description={
          deleteTarget?.kind === 'cloze'
            ? `این گروه شامل ${deleteTarget.count} کارت است و همهٔ آن‌ها همراه با سابقهٔ مرورشان حذف می‌شوند. این عمل قابل بازگشت نیست.`
            : 'آیا از حذف این فلش‌کارت مطمئن هستید؟ این عمل قابل بازگشت نیست.'
        }
        confirmLabel={
          deleteTarget?.kind === 'cloze'
            ? `بله، ${deleteTarget.count} کارت حذف شود`
            : 'بله، حذف شود'
        }
        cancelLabel="انصراف"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
