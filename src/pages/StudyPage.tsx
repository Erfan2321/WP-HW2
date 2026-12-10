import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StudySessionActive } from '../components/StudySessionActive';
import { StudySessionSummaryView } from '../components/StudySessionSummaryView';
import { useAppState } from '../context/AppStateContext';
import { getDeckStats } from '../core/leitner';
import {
  getCurrentSessionCard,
  getDeckStudyAvailability,
} from '../core/studySession';
import { DEFAULT_TIMED_MODE_SECONDS, type StudyMode } from '../types';
import { formatReviewDateTime } from '../utils/formatDate';

const MODE_OPTIONS: ReadonlyArray<{
  value: StudyMode;
  title: string;
  description: string;
}> = [
  {
    value: 'normal',
    title: 'مطالعهٔ عادی',
    description: 'مرور بدون محدودیت زمانی برای تمرکز کامل روی هر کارت',
  },
  {
    value: 'timed',
    title: `مطالعهٔ زمان‌دار (${DEFAULT_TIMED_MODE_SECONDS} ثانیه)`,
    description:
      'مهلت ۱۵ ثانیه‌ای برای هر کارت با هشدار ۵ ثانیهٔ پایانی و ثبت خودکار غلط در صورت اتمام زمان',
  },
];

export function StudyPage() {
  const { deckId } = useParams();
  const {
    state,
    decks,
    flashcards,
    activeSession,
    settings,
    startStudySession,
    endStudySessionEarly,
    clearTerminalStudySession,
  } = useAppState();

  const [selectedMode, setSelectedMode] = useState<StudyMode>('normal');
  const [startError, setStartError] = useState<string | null>(null);
  const [confirmEndConflictOpen, setConfirmEndConflictOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const inProgressSession =
    activeSession && activeSession.status === 'in-progress'
      ? activeSession
      : null;

  const currentDeckAvailability = deckId
    ? getDeckStudyAvailability(state, deckId, nowTick)
    : null;

  // Keep waiting screens live without requiring a browser reload when a card becomes due.
  const waitingNearestReviewAt =
    currentDeckAvailability?.kind === 'no-due-cards'
      ? currentDeckAvailability.nearestReviewAt
      : null;

  useEffect(() => {
    const refreshNow = () => setNowTick(Date.now());
    document.addEventListener('visibilitychange', refreshNow);
    window.addEventListener('focus', refreshNow);

    let timeoutId: number | null = null;
    if (waitingNearestReviewAt !== null) {
      const remaining = waitingNearestReviewAt - Date.now();
      const delay = Math.max(250, Math.min(remaining + 50, 30_000));
      timeoutId = window.setTimeout(refreshNow, delay);
    } else if (!deckId) {
      // Refresh due counts on the /study hub periodically so minute-mode decks update live.
      timeoutId = window.setTimeout(refreshNow, 15_000);
    }

    return () => {
      document.removeEventListener('visibilitychange', refreshNow);
      window.removeEventListener('focus', refreshNow);
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [deckId, waitingNearestReviewAt, nowTick]);

  const handleEndInProgress = () => {
    setConfirmEndConflictOpen(false);
    if (!inProgressSession) {
      return;
    }
    const result = endStudySessionEarly(inProgressSession.id);
    if (!result.ok) {
      setStartError(result.error);
      return;
    }
    setStartError(null);
    setNowTick(Date.now());
  };

  const handleDismissSummary = () => {
    clearTerminalStudySession();
    setNowTick(Date.now());
  };

  // Route: /study (entry hub with active session resume & deck picker)
  if (!deckId) {
    const activeDeck = inProgressSession
      ? decks.find((item) => item.id === inProgressSession.deckId)
      : undefined;

    return (
      <section className="container stack">
        <header className="page-header">
          <div>
            <h1 className="page-title">جلسه مطالعه</h1>
            <p className="page-subtitle">
              مجموعه‌ای را برای شروع مرور انتخاب کنید یا جلسهٔ نیمه‌تمام خود را
              ادامه دهید.
            </p>
          </div>
          <span
            className={
              settings.intervalUnit === 'minutes'
                ? 'badge badge-warning'
                : 'badge badge-neutral'
            }
          >
            {settings.intervalUnit === 'minutes'
              ? 'حالت آزمایشی (دقیقه‌ای)'
              : 'حالت عادی (روزانه)'}
          </span>
        </header>

        {startError && (
          <div className="error-state" role="alert">
            {startError}
          </div>
        )}

        {inProgressSession && activeDeck && (
          <div className="surface-card study-resume-banner stack-sm">
            <div className="deck-card-header">
              <div>
                <h2 className="deck-card-title">
                  جلسه نیمه‌تمام: {activeDeck.name}
                </h2>
                <p className="page-subtitle">
                  کارت {inProgressSession.currentIndex + 1} از{' '}
                  {inProgressSession.stats.totalCards} ·{' '}
                  {inProgressSession.mode === 'timed'
                    ? 'زمان‌دار (۱۵ ثانیه)'
                    : 'عادی'}{' '}
                  · درست: {inProgressSession.stats.correctCount} · غلط:{' '}
                  {inProgressSession.stats.wrongCount}
                </p>
              </div>
              <span className="badge badge-warning">در حال انجام</span>
            </div>
            <div className="form-actions">
              <Link
                to={`/study/${activeDeck.id}`}
                className="btn btn-primary btn-sm"
              >
                ادامه جلسه مطالعه
              </Link>
              <button
                type="button"
                className="btn btn-danger-soft btn-sm"
                onClick={() => setConfirmEndConflictOpen(true)}
              >
                پایان زودهنگام جلسه
              </button>
            </div>
          </div>
        )}

        {decks.length === 0 ? (
          <div className="empty-state">
            <h2 className="empty-state-title">هیچ مجموعه‌ای وجود ندارد</h2>
            <p className="empty-state-text">
              ابتدا یک مجموعه بسازید و چند فلش‌کارت به آن اضافه کنید.
            </p>
            <Link to="/" className="btn btn-primary">
              رفتن به مجموعه‌ها
            </Link>
          </div>
        ) : (
          <div className="decks-grid">
            {decks.map((deck) => {
              const stats = getDeckStats(flashcards, deck.id, nowTick);
              const isDeckActive = inProgressSession?.deckId === deck.id;

              return (
                <article key={deck.id} className="deck-card">
                  <div className="deck-card-header">
                    <h2 className="deck-card-title">{deck.name}</h2>
                    {isDeckActive && (
                      <span className="badge badge-warning">جلسه نیمه‌تمام</span>
                    )}
                  </div>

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

                  {stats.totalCards > 0 &&
                    stats.dueCards === 0 &&
                    stats.nearestReviewAt !== null && (
                      <p className="form-hint">
                        نزدیک‌ترین مرور بعدی:{' '}
                        {formatReviewDateTime(stats.nearestReviewAt)}
                      </p>
                    )}

                  <div className="deck-card-actions">
                    <Link
                      to={`/study/${deck.id}`}
                      className="btn btn-primary btn-sm"
                    >
                      {isDeckActive ? 'ادامه مطالعه' : 'ورود به مطالعه'}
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
                      مدیریت کارت‌ها
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <ConfirmDialog
          open={confirmEndConflictOpen}
          title="پایان زودهنگام جلسه مطالعه"
          description="پاسخ‌های ثبت‌شدهٔ تا اینجا حفظ می‌شوند و کارت‌های پاسخ‌داده‌نشده بدون تغییر باقی می‌مانند. آیا مایل به پایان جلسهٔ فعلی هستید؟"
          confirmLabel="بله، پایان جلسه"
          cancelLabel="انصراف"
          danger={false}
          onConfirm={handleEndInProgress}
          onCancel={() => setConfirmEndConflictOpen(false)}
        />
      </section>
    );
  }

  // Route: /study/:deckId — Missing deck
  if (!currentDeckAvailability || currentDeckAvailability.kind === 'missing-deck') {
    return (
      <section className="container stack">
        <div className="error-state" role="alert">
          مجموعه مورد نظر برای مطالعه پیدا نشد یا ممکن است حذف شده باشد.
        </div>
        <div className="form-actions">
          <Link to="/study" className="btn btn-primary">
            انتخاب مجموعه برای مطالعه
          </Link>
          <Link to="/" className="btn btn-secondary">
            بازگشت به مجموعه‌ها
          </Link>
        </div>
      </section>
    );
  }

  const { deck } = currentDeckAvailability;

  // Active in-progress session belongs to THIS deck -> Focused study screen
  if (inProgressSession && inProgressSession.deckId === deck.id) {
    const currentCard = getCurrentSessionCard(state);
    if (currentCard) {
      return (
        <StudySessionActive
          deck={deck}
          session={inProgressSession}
          card={currentCard}
        />
      );
    }
  }

  // Active in-progress session belongs to ANOTHER deck -> Single active session guard
  if (inProgressSession && inProgressSession.deckId !== deck.id) {
    const otherDeck = decks.find((item) => item.id === inProgressSession.deckId);

    return (
      <section className="container study-shell stack">
        <header className="page-header">
          <div>
            <h1 className="page-title">مطالعهٔ «{deck.name}»</h1>
            <p className="page-subtitle">
              در هر لحظه تنها یک جلسهٔ مطالعهٔ نیمه‌تمام می‌تواند فعال باشد.
            </p>
          </div>
        </header>

        <div className="surface-card stack">
          <h2 className="deck-card-title">
            جلسهٔ نیمه‌تمامی در مجموعهٔ «{otherDeck?.name ?? 'نامشخص'}» باز است
          </h2>
          <p className="empty-state-text">
            پیشرفت فعلی: کارت {inProgressSession.currentIndex + 1} از{' '}
            {inProgressSession.stats.totalCards} (
            {inProgressSession.mode === 'timed' ? 'حالت زمان‌دار' : 'حالت عادی'}
            ). برای شروع مطالعهٔ «{deck.name}»، ابتدا جلسهٔ فعلی را ادامه دهید
            یا به‌صورت صریح پایان دهید.
          </p>

          {startError && (
            <p className="form-error" role="alert">
              {startError}
            </p>
          )}

          <div className="form-actions">
            {otherDeck && (
              <Link
                to={`/study/${otherDeck.id}`}
                className="btn btn-primary"
              >
                ادامه جلسه «{otherDeck.name}»
              </Link>
            )}
            <button
              type="button"
              className="btn btn-danger-soft"
              onClick={() => setConfirmEndConflictOpen(true)}
            >
              پایان زودهنگام جلسه فعلی
            </button>
            <Link to="/study" className="btn btn-secondary">
              بازگشت به فهرست مطالعه
            </Link>
          </div>
        </div>

        <ConfirmDialog
          open={confirmEndConflictOpen}
          title="پایان زودهنگام جلسه فعلی"
          description="پاسخ‌های ثبت‌شده در جلسهٔ فعلی حفظ می‌شوند و کارت‌های پاسخ‌داده‌نشده بدون تغییر می‌مانند. پس از آن می‌توانید مطالعهٔ مجموعهٔ جدید را شروع کنید."
          confirmLabel="بله، پایان جلسه فعلی"
          cancelLabel="انصراف"
          danger={false}
          onConfirm={handleEndInProgress}
          onCancel={() => setConfirmEndConflictOpen(false)}
        />
      </section>
    );
  }

  // Terminal session summary for THIS deck (survives reload until user dismisses or starts anew)
  if (
    activeSession &&
    activeSession.status !== 'in-progress' &&
    activeSession.deckId === deck.id
  ) {
    return (
      <StudySessionSummaryView
        deck={deck}
        session={activeSession}
        onDismiss={handleDismissSummary}
      />
    );
  }

  // Empty deck state
  if (currentDeckAvailability.kind === 'empty-deck') {
    return (
      <section className="container study-shell stack">
        <header className="page-header">
          <h1 className="page-title">مطالعهٔ «{deck.name}»</h1>
          <Link to="/study" className="btn btn-secondary">
            فهرست مطالعه
          </Link>
        </header>
        <div className="empty-state">
          <h2 className="empty-state-title">این مجموعه هیچ کارتی ندارد</h2>
          <p className="empty-state-text">
            برای شروع جلسهٔ مطالعه، ابتدا دست‌کم یک فلش‌کارت عادی یا جای خالی به
            این مجموعه اضافه کنید.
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

  // No due cards state (with live upcoming nearest review timestamp)
  if (currentDeckAvailability.kind === 'no-due-cards') {
    return (
      <section className="container study-shell stack">
        <header className="page-header">
          <div>
            <h1 className="page-title">مطالعهٔ «{deck.name}»</h1>
            <div className="deck-stats">
              <span className="badge badge-neutral">
                کل کارت‌ها: {currentDeckAvailability.totalCards}
              </span>
              <span className="badge badge-success">آماده مرور: ۰</span>
            </div>
          </div>
          <Link to="/study" className="btn btn-secondary">
            فهرست مطالعه
          </Link>
        </header>

        <div className="empty-state stack-sm">
          <h2 className="empty-state-title">
            در حال حاضر کارتی برای مرور سررسید نشده است
          </h2>
          {currentDeckAvailability.nearestReviewAt !== null ? (
            <p className="empty-state-text">
              نزدیک‌ترین زمان مرور بعدی:{' '}
              <strong>
                {formatReviewDateTime(currentDeckAvailability.nearestReviewAt)}
              </strong>
            </p>
          ) : (
            <p className="empty-state-text">
              همهٔ کارت‌های این مجموعه مرور شده‌اند.
            </p>
          )}
          <div className="form-actions" style={{ justifyContent: 'center' }}>
            <Link to={`/quiz/${deck.id}`} className="btn btn-secondary">
              آزمون نوشتاری تمرینی
            </Link>
            <Link to={`/decks/${deck.id}`} className="btn btn-secondary">
              مشاهده کارت‌های مجموعه
            </Link>
            <Link to="/" className="btn btn-primary">
              بازگشت به مجموعه‌ها
            </Link>
          </div>
        </div>
      </section>
    );
  }

  // Ready to start session!
  const handleStart = () => {
    const result = startStudySession(deck.id, selectedMode);
    if (!result.ok) {
      setStartError(result.error);
      return;
    }
    setStartError(null);
  };

  return (
    <section className="container study-shell stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">مطالعهٔ «{deck.name}»</h1>
          <div className="deck-stats">
            <span className="badge badge-neutral">
              کل کارت‌ها: {currentDeckAvailability.totalCards}
            </span>
            <span className="badge badge-primary">
              آماده مرور: {currentDeckAvailability.dueCount}
            </span>
            <span
              className={
                settings.intervalUnit === 'minutes'
                  ? 'badge badge-warning'
                  : 'badge badge-neutral'
              }
            >
              {settings.intervalUnit === 'minutes'
                ? 'فواصل آزمایشی (دقیقه‌ای)'
                : 'فواصل عادی (روزانه)'}
            </span>
          </div>
        </div>
        <div className="page-actions">
          <Link to={`/quiz/${deck.id}`} className="btn btn-secondary">
            آزمون نوشتاری
          </Link>
          <Link to={`/decks/${deck.id}`} className="btn btn-secondary">
            کارت‌های مجموعه
          </Link>
          <Link to="/study" className="btn btn-secondary">
            فهرست مطالعه
          </Link>
        </div>
      </header>

      <div className="surface-card stack">
        <fieldset className="settings-options kind-options">
          <legend className="form-label">حالت مطالعه را انتخاب کنید</legend>
          {MODE_OPTIONS.map((option) => {
            const isSelected = selectedMode === option.value;
            return (
              <label
                key={option.value}
                className={
                  isSelected ? 'setting-option selected' : 'setting-option'
                }
              >
                <input
                  type="radio"
                  name="studyMode"
                  value={option.value}
                  checked={isSelected}
                  onChange={() => {
                    setSelectedMode(option.value);
                    setStartError(null);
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

        {startError && (
          <p className="form-error" role="alert">
            {startError}
          </p>
        )}

        <div className="form-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={handleStart}
          >
            شروع جلسه مطالعه ({currentDeckAvailability.dueCount} کارت)
          </button>
        </div>
      </div>
    </section>
  );
}
