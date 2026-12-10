import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAppState } from '../context/AppStateContext';
import {
  filterFlashcards,
  getNextCardDueTransitionAt,
} from '../core/cardFilter';
import { isCardDue } from '../core/leitner';
import type { ReviewFilterStatus } from '../types';
import { formatReviewDateTime } from '../utils/formatDate';

const STATUS_OPTIONS: ReadonlyArray<{
  value: ReviewFilterStatus;
  label: string;
}> = [
  { value: 'all', label: 'همه' },
  { value: 'due', label: 'سررسید شده' },
  { value: 'not-due', label: 'سررسید نشده' },
];

export function AllCardsPage() {
  const { decks, flashcards } = useAppState();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ReviewFilterStatus>('all');
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Automatically re-evaluate due/not-due badges and filter results without reload
  // as soon as any card crosses its nextReviewAt boundary or the tab regains focus.
  const nextTransitionAt = useMemo(
    () => getNextCardDueTransitionAt(flashcards, nowTick),
    [flashcards, nowTick],
  );

  useEffect(() => {
    const refreshNow = () => setNowTick(Date.now());
    document.addEventListener('visibilitychange', refreshNow);
    window.addEventListener('focus', refreshNow);

    let timeoutId: number | null = null;
    if (nextTransitionAt !== null) {
      const remaining = nextTransitionAt - Date.now();
      const delay = Math.max(250, Math.min(remaining + 50, 30_000));
      timeoutId = window.setTimeout(refreshNow, delay);
    }

    return () => {
      document.removeEventListener('visibilitychange', refreshNow);
      window.removeEventListener('focus', refreshNow);
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [nextTransitionAt, nowTick]);

  const deckNamesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const deck of decks) {
      map.set(deck.id, deck.name);
    }
    return map;
  }, [decks]);

  const filteredCards = useMemo(
    () => filterFlashcards(flashcards, { query, status }, nowTick),
    [flashcards, query, status, nowTick],
  );

  const dueTotalCount = useMemo(
    () => flashcards.filter((card) => isCardDue(card, nowTick)).length,
    [flashcards, nowTick],
  );

  const hasActiveFilters = query.trim().length > 0 || status !== 'all';

  const handleResetFilters = () => {
    setQuery('');
    setStatus('all');
  };

  return (
    <section className="container stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">همه کارت‌ها</h1>
          <p className="page-subtitle">
            جست‌وجوی زنده در سوال و پاسخ و فیلتر وضعیت مرور بدون تغییر دادن
            فهرست اصلی کارت‌ها.
          </p>
        </div>
        <div className="deck-stats">
          <span className="badge badge-neutral">
            کل کارت‌ها: {flashcards.length}
          </span>
          <span
            className={
              dueTotalCount > 0 ? 'badge badge-primary' : 'badge badge-success'
            }
          >
            سررسید شده: {dueTotalCount}
          </span>
        </div>
      </header>

      <div className="surface-card stack-sm">
        <div className="filter-bar">
          <div className="form-field">
            <label htmlFor="all-cards-search" className="form-label">
              جست‌وجو در سوال یا پاسخ
            </label>
            <input
              id="all-cards-search"
              type="search"
              className="input"
              placeholder="متن فارسی یا انگلیسی (بدون حساسیت به حروف بزرگ/کوچک)..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query.length > 0) {
                  setQuery('');
                }
              }}
            />
          </div>

          <fieldset className="status-filter-group">
            <legend className="form-label">وضعیت سررسید</legend>
            <div className="status-filter-buttons" role="radiogroup">
              {STATUS_OPTIONS.map((option) => {
                const selected = status === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={
                      selected
                        ? 'btn btn-primary btn-sm'
                        : 'btn btn-secondary btn-sm'
                    }
                    onClick={() => setStatus(option.value)}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>

        <div className="filter-summary-row">
          <span className="form-hint">
            نمایش {filteredCards.length} از {flashcards.length} کارت
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleResetFilters}
            >
              پاک کردن فیلترها
            </button>
          )}
        </div>
      </div>

      {flashcards.length === 0 ? (
        <div className="empty-state stack-sm">
          <h2 className="empty-state-title">هنوز کارتی ثبت نشده است</h2>
          <p className="empty-state-text">
            برای شروع، وارد بخش مجموعه‌ها شوید و اولین فلش‌کارت خود را بسازید.
          </p>
          <div className="form-actions" style={{ justifyContent: 'center' }}>
            <Link to="/" className="btn btn-primary">
              رفتن به مجموعه‌ها
            </Link>
          </div>
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="empty-state stack-sm">
          <h2 className="empty-state-title">
            نتیجه‌ای مطابق جست‌وجو و فیلتر شما پیدا نشد
          </h2>
          <p className="empty-state-text">
            عبارت جست‌وجو را تغییر دهید یا فیلتر وضعیت مرور را پاک کنید.
          </p>
          <div className="form-actions" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleResetFilters}
            >
              پاک کردن فیلترها
            </button>
          </div>
        </div>
      ) : (
        <div className="cards-list">
          {filteredCards.map((card) => {
            const due = isCardDue(card, nowTick);
            const deckName = deckNamesById.get(card.deckId) ?? 'مجموعه ناشناس';

            return (
              <article key={card.id} className="flashcard-item">
                <div className="flashcard-meta">
                  <div className="flashcard-badges">
                    <Link
                      to={`/decks/${card.deckId}`}
                      className="badge badge-deck-link"
                    >
                      {deckName}
                    </Link>
                    {card.kind === 'cloze' && (
                      <span className="badge badge-warning">
                        جای خالی {card.clozeIndex + 1}
                      </span>
                    )}
                    <span className="badge badge-neutral">جعبه {card.box}</span>
                    {due ? (
                      <span className="badge badge-primary">سررسید شده</span>
                    ) : (
                      <span className="badge badge-success">سررسید نشده</span>
                    )}
                  </div>
                  <span className="form-hint">
                    موعد مرور: {formatReviewDateTime(card.nextReviewAt)}
                  </span>
                </div>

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
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
