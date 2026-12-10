import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { useAppState } from '../context/useAppState';
import type { StudyAnswerOutcome } from '../core/studySession';
import {
  getCardCycleKey,
  getTimerSnapshot,
  type StudyTimerSnapshot,
} from '../core/studyTimer';
import {
  DEFAULT_TIMED_MODE_SECONDS,
  type Deck,
  type Flashcard,
  type ReviewRating,
  type StudySession,
} from '../types';

export interface StudySessionActiveProps {
  deck: Deck;
  session: StudySession;
  card: Flashcard;
}

type PendingRetryAction =
  | { kind: 'reveal' }
  | { kind: 'answer'; outcome: StudyAnswerOutcome; deadlineMs?: number }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'end-early' };

interface StudyActionError {
  cycleKey: string;
  message: string;
  retry: PendingRetryAction;
}

const INITIAL_TIMER_SNAPSHOT: StudyTimerSnapshot = {
  remainingMs: DEFAULT_TIMED_MODE_SECONDS * 1000,
  remainingSeconds: DEFAULT_TIMED_MODE_SECONDS,
  isWarning: false,
  isExpired: false,
};

export function StudySessionActive({
  deck,
  session,
  card,
}: StudySessionActiveProps) {
  const {
    revealStudyAnswer,
    submitStudyAnswer,
    endStudySessionEarly,
    canUndoStudy,
    canRedoStudy,
    undoStudyAnswer,
    redoStudyAnswer,
    getOrCreateCardDeadline,
    getCardDeadline,
    pruneCardDeadlines,
    continueHiddenCardTimer,
  } = useAppState();

  const isTimed = session.mode === 'timed';
  const cycleKey = getCardCycleKey(session.id, card.id, session.currentIndex);

  const [timerState, setTimerState] = useState<{
    cycleKey: string;
    snapshot: StudyTimerSnapshot;
  }>({
    cycleKey,
    snapshot: INITIAL_TIMER_SNAPSHOT,
  });
  const [actionError, setActionError] = useState<StudyActionError | null>(null);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Guards against duplicate submission (double-click, timeout+click race)
  // and prevents auto-retry loops when LocalStorage persistence fails.
  const lockedCycleRef = useRef<string | null>(null);
  const warningAnnouncedCycleRef = useRef<string | null>(null);
  const revealBtnRef = useRef<HTMLButtonElement | null>(null);
  const knownBtnRef = useRef<HTMLButtonElement | null>(null);

  const activeError =
    actionError && actionError.cycleKey === cycleKey ? actionError : null;
  const activeTimer =
    timerState.cycleKey === cycleKey
      ? timerState.snapshot
      : INITIAL_TIMER_SNAPSHOT;

  // Unlock interaction whenever the active card cycle or answered count changes
  // (critical when returning to a previously answered card via Undo).
  useEffect(() => {
    lockedCycleRef.current = null;
  }, [cycleKey, session.stats.answeredCount]);

  // Move keyboard focus smoothly on card advance or answer reveal.
  useEffect(() => {
    if (confirmEndOpen) {
      return;
    }
    if (session.phase === 'question') {
      revealBtnRef.current?.focus();
    } else {
      knownBtnRef.current?.focus();
    }
  }, [cycleKey, session.phase, confirmEndOpen]);

  const executeTimeout = useCallback(
    (deadlineMs: number, now: number) => {
      if (lockedCycleRef.current === cycleKey) {
        return;
      }
      lockedCycleRef.current = cycleKey;

      const result = submitStudyAnswer({
        sessionId: session.id,
        cardId: card.id,
        outcome: { kind: 'timeout' },
        now,
        deadlineMs,
      });

      if (!result.ok) {
        setActionError({
          cycleKey,
          message: result.error,
          retry: { kind: 'answer', outcome: { kind: 'timeout' }, deadlineMs },
        });
        return;
      }

      setActionError(null);
      setLiveAnnouncement(
        'مهلت پاسخ به کارت به پایان رسید و به‌عنوان بلد نبودم ثبت شد.',
      );
    },
    [card.id, cycleKey, session.id, submitStudyAnswer],
  );

  // Wall-clock 15s countdown in Timed Mode.
  // Keyed ONLY on [isTimed, cycleKey] so Reveal or StrictMode re-runs never reset deadline.
  useEffect(() => {
    pruneCardDeadlines(isTimed ? cycleKey : null);
    if (!isTimed) {
      return;
    }

    const deadlineMs = getOrCreateCardDeadline(
      cycleKey,
      DEFAULT_TIMED_MODE_SECONDS,
    );
    let intervalId: number | null = null;

    const tick = () => {
      const now = Date.now();
      const snapshot = getTimerSnapshot(deadlineMs, now);
      setTimerState({ cycleKey, snapshot });

      if (
        snapshot.isWarning &&
        !snapshot.isExpired &&
        warningAnnouncedCycleRef.current !== cycleKey
      ) {
        warningAnnouncedCycleRef.current = cycleKey;
        setLiveAnnouncement(
          'هشدار: تنها ۵ ثانیه تا پایان مهلت پاسخ به این کارت باقی مانده است.',
        );
      }

      if (snapshot.isExpired) {
        if (intervalId !== null) {
          window.clearInterval(intervalId);
          intervalId = null;
        }
        executeTimeout(deadlineMs, now);
      }
    };

    tick();
    if (lockedCycleRef.current !== cycleKey) {
      intervalId = window.setInterval(tick, 100);
    }

    const handleVisibilityOrFocus = () => {
      tick();
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      continueHiddenCardTimer(session.id, card.id, cycleKey);
    };
  }, [
    card.id,
    continueHiddenCardTimer,
    cycleKey,
    executeTimeout,
    getOrCreateCardDeadline,
    isTimed,
    pruneCardDeadlines,
    session.id,
  ]);

  const handleReveal = () => {
    if (lockedCycleRef.current === cycleKey) {
      return;
    }
    const now = Date.now();
    if (isTimed) {
      const deadlineMs = getCardDeadline(cycleKey);
      if (deadlineMs !== undefined && now >= deadlineMs) {
        executeTimeout(deadlineMs, now);
        return;
      }
    }

    const result = revealStudyAnswer(session.id, card.id);
    if (!result.ok) {
      setActionError({
        cycleKey,
        message: result.error,
        retry: { kind: 'reveal' },
      });
      return;
    }
    setActionError(null);
    setLiveAnnouncement('پاسخ کارت نمایش داده شد.');
  };

  const handleRate = (rating: ReviewRating) => {
    if (lockedCycleRef.current === cycleKey) {
      return;
    }
    lockedCycleRef.current = cycleKey;

    const now = Date.now();
    const deadlineMs = isTimed ? getCardDeadline(cycleKey) : undefined;
    const deadlinePassed =
      isTimed && deadlineMs !== undefined && now >= deadlineMs;

    const outcome: StudyAnswerOutcome = deadlinePassed
      ? { kind: 'timeout' }
      : { kind: 'manual', rating };

    const result = submitStudyAnswer({
      sessionId: session.id,
      cardId: card.id,
      outcome,
      now,
      deadlineMs,
    });

    if (!result.ok) {
      setActionError({
        cycleKey,
        message: result.error,
        retry: { kind: 'answer', outcome, deadlineMs },
      });
      return;
    }

    setActionError(null);
    if (result.value.timedOut) {
      setLiveAnnouncement(
        'مهلت پاسخ به پایان رسیده بود و کارت به‌عنوان بلد نبودم ثبت شد.',
      );
    }
  };

  const handleUndo = () => {
    if (isTimed || !canUndoStudy) {
      return;
    }
    lockedCycleRef.current = null;
    const result = undoStudyAnswer(session.id);
    if (!result.ok) {
      setActionError({
        cycleKey,
        message: result.error,
        retry: { kind: 'undo' },
      });
      return;
    }
    setActionError(null);
    setLiveAnnouncement('پاسخ قبلی بازگردانی شد.');
  };

  const handleRedo = () => {
    if (isTimed || !canRedoStudy) {
      return;
    }
    lockedCycleRef.current = null;
    const result = redoStudyAnswer(session.id);
    if (!result.ok) {
      setActionError({
        cycleKey,
        message: result.error,
        retry: { kind: 'redo' },
      });
      return;
    }
    setActionError(null);
    setLiveAnnouncement('پاسخ بازگردانی‌شده دوباره اعمال شد.');
  };

  const handleEndEarlyConfirm = () => {
    setConfirmEndOpen(false);
    const result = endStudySessionEarly(session.id);
    if (!result.ok) {
      setActionError({
        cycleKey,
        message: result.error,
        retry: { kind: 'end-early' },
      });
      return;
    }
    setActionError(null);
  };

  const handleRetry = () => {
    if (!activeError) {
      return;
    }
    const { retry } = activeError;

    if (retry.kind === 'reveal') {
      const result = revealStudyAnswer(session.id, card.id);
      if (!result.ok) {
        setActionError({ cycleKey, message: result.error, retry });
        return;
      }
      setActionError(null);
      return;
    }

    if (retry.kind === 'undo') {
      const result = undoStudyAnswer(session.id);
      if (!result.ok) {
        setActionError({ cycleKey, message: result.error, retry });
        return;
      }
      setActionError(null);
      return;
    }

    if (retry.kind === 'redo') {
      const result = redoStudyAnswer(session.id);
      if (!result.ok) {
        setActionError({ cycleKey, message: result.error, retry });
        return;
      }
      setActionError(null);
      return;
    }

    if (retry.kind === 'end-early') {
      const result = endStudySessionEarly(session.id);
      if (!result.ok) {
        setActionError({ cycleKey, message: result.error, retry });
        return;
      }
      setActionError(null);
      return;
    }

    const now = Date.now();
    const result = submitStudyAnswer({
      sessionId: session.id,
      cardId: card.id,
      outcome: retry.outcome,
      now,
      deadlineMs: retry.deadlineMs,
    });

    if (!result.ok) {
      setActionError({ cycleKey, message: result.error, retry });
      return;
    }
    setActionError(null);
  };

  const totalCards = session.stats.totalCards;
  const currentCardNumber = session.currentIndex + 1;
  const progressPercent =
    totalCards > 0
      ? Math.round((session.stats.answeredCount / totalCards) * 100)
      : 0;
  const timerPercent = Math.max(
    0,
    Math.min(
      100,
      (activeTimer.remainingMs / (DEFAULT_TIMED_MODE_SECONDS * 1000)) * 100,
    ),
  );
  const actionsDisabled = activeError !== null;

  return (
    <section className="container study-shell stack">
      <div className="sr-only" aria-live="assertive" role="status">
        {liveAnnouncement}
      </div>

      <header className="study-hud surface-card">
        <div className="study-hud-top">
          <div>
            <h1 className="study-deck-title">{deck.name}</h1>
            <div className="study-hud-badges">
              <span className="badge badge-primary">
                کارت {currentCardNumber} از {totalCards}
              </span>
              <span className="badge badge-success">
                درست: {session.stats.correctCount}
              </span>
              <span className="badge badge-error">
                غلط: {session.stats.wrongCount}
              </span>
              <span className="badge badge-neutral">
                {isTimed ? 'حالت زمان‌دار (۱۵ ثانیه)' : 'حالت عادی'}
              </span>
            </div>
          </div>
          <div className="form-actions">
            {!isTimed && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!canUndoStudy || actionsDisabled}
                  onClick={handleUndo}
                >
                  بازگشت (Undo)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!canRedoStudy || actionsDisabled}
                  onClick={handleRedo}
                >
                  انجام مجدد (Redo)
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setConfirmEndOpen(true)}
            >
              پایان زودهنگام
            </button>
          </div>
        </div>

        <div
          className="study-progress-track"
          role="progressbar"
          aria-label="پیشرفت جلسه مطالعه"
          aria-valuenow={session.stats.answeredCount}
          aria-valuemin={0}
          aria-valuemax={totalCards}
        >
          <div
            className="study-progress-fill"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {isTimed && (
          <div
            className={
              activeTimer.isWarning
                ? 'study-timer study-timer-warning'
                : 'study-timer'
            }
          >
            <div className="study-timer-row">
              <span className="study-timer-label">
                {activeTimer.isWarning
                  ? 'هشدار: زمان در حال اتمام است!'
                  : 'زمان باقی‌مانده'}
              </span>
              <span className="study-timer-value" dir="ltr">
                {activeTimer.remainingSeconds}s
              </span>
            </div>
            <div className="study-timer-track" aria-hidden="true">
              <div
                className="study-timer-fill"
                style={{ width: `${timerPercent}%` }}
              />
            </div>
          </div>
        )}
      </header>

      {activeError && (
        <div className="error-state study-save-error" role="alert">
          <p className="study-save-error-text">{activeError.message}</p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleRetry}
          >
            تلاش مجدد
          </button>
        </div>
      )}

      <article className="surface-card study-card stack">
        <div className="flashcard-badges">
          <span className="badge badge-neutral">جعبه {card.box}</span>
          {card.kind === 'cloze' && (
            <span className="badge badge-warning">
              جای خالی {card.clozeIndex + 1}
            </span>
          )}
        </div>

        <div className="study-card-section">
          <div className="flashcard-side-label">سوال</div>
          <p className="study-card-text">{card.question}</p>
        </div>

        {session.phase === 'answer' ? (
          <div className="study-card-section study-answer-box">
            <div className="flashcard-side-label">پاسخ</div>
            <p className="study-card-text">{card.answer}</p>
          </div>
        ) : (
          <div className="study-actions">
            <button
              ref={revealBtnRef}
              type="button"
              className="btn btn-primary btn-lg"
              disabled={actionsDisabled}
              onClick={handleReveal}
            >
              نمایش پاسخ
            </button>
          </div>
        )}

        {session.phase === 'answer' && (
          <div className="study-actions">
            <button
              ref={knownBtnRef}
              type="button"
              className="btn btn-success btn-lg"
              disabled={actionsDisabled}
              onClick={() => handleRate('known')}
            >
              بلد بودم
            </button>
            <button
              type="button"
              className="btn btn-danger btn-lg"
              disabled={actionsDisabled}
              onClick={() => handleRate('unknown')}
            >
              بلد نبودم
            </button>
          </div>
        )}
      </article>

      <ConfirmDialog
        open={confirmEndOpen}
        title="پایان زودهنگام جلسه مطالعه"
        description="پاسخ‌هایی که تا الان ثبت کرده‌اید ذخیره شده‌اند و کارت‌های پاسخ‌داده‌نشده کاملاً بدون تغییر باقی می‌مانند. آیا می‌خواهید جلسه را الان تمام کنید؟"
        confirmLabel="بله، پایان جلسه"
        cancelLabel="ادامه مطالعه"
        danger={false}
        onConfirm={handleEndEarlyConfirm}
        onCancel={() => setConfirmEndOpen(false)}
      />
    </section>
  );
}
