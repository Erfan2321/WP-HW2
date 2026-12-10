import { useNavigate } from 'react-router-dom';
import { calculateStudySessionSummary } from '../core/studySession';
import type { Deck, StudySession } from '../types';
import { formatDuration } from '../utils/formatDate';

export interface StudySessionSummaryViewProps {
  deck: Deck;
  session: StudySession;
  onDismiss: () => void;
}

export function StudySessionSummaryView({
  deck,
  session,
  onDismiss,
}: StudySessionSummaryViewProps) {
  const navigate = useNavigate();
  const summary = calculateStudySessionSummary(session);
  const isEndedEarly = session.status === 'ended-early';
  const unansweredCount = Math.max(
    0,
    session.stats.totalCards - session.stats.answeredCount,
  );

  const handleBackToDeck = () => {
    onDismiss();
    navigate(`/decks/${deck.id}`);
  };

  const handleBackToDecks = () => {
    onDismiss();
    navigate('/');
  };

  const handleStartAgain = () => {
    onDismiss();
  };

  return (
    <section className="container study-shell stack">
      <div className="surface-card stack">
        <header className="study-summary-header">
          <span
            className={
              isEndedEarly ? 'badge badge-warning' : 'badge badge-success'
            }
          >
            {isEndedEarly ? 'پایان زودهنگام' : 'تکمیل‌شده'}
          </span>
          <h1 className="page-title">
            {isEndedEarly
              ? `پایان زودهنگام جلسه «${deck.name}»`
              : `نتیجهٔ جلسهٔ مطالعه «${deck.name}»`}
          </h1>
          <p className="page-subtitle">
            {isEndedEarly
              ? `از ${session.stats.totalCards} کارت، ${session.stats.answeredCount} کارت مرور شد و ${unansweredCount} کارت باقی‌مانده بدون تغییر حفظ شدند.`
              : `هر ${session.stats.totalCards} کارت سررسید شده در این جلسه مرور شدند.`}
          </p>
        </header>

        <dl className="summary-grid">
          <div className="summary-metric">
            <dt className="summary-metric-label">پاسخ درست</dt>
            <dd className="summary-metric-value summary-value-success">
              {summary.correctCount}
            </dd>
          </div>
          <div className="summary-metric">
            <dt className="summary-metric-label">پاسخ غلط</dt>
            <dd className="summary-metric-value summary-value-error">
              {summary.wrongCount}
            </dd>
          </div>
          <div className="summary-metric">
            <dt className="summary-metric-label">درصد موفقیت</dt>
            <dd className="summary-metric-value">{summary.successRate}٪</dd>
          </div>
          <div className="summary-metric">
            <dt className="summary-metric-label">مدت جلسه</dt>
            <dd className="summary-metric-value">
              {formatDuration(summary.durationMs)}
            </dd>
          </div>
          <div className="summary-metric">
            <dt className="summary-metric-label">تعداد تغییر جعبه</dt>
            <dd className="summary-metric-value">{summary.boxChangedCount}</dd>
          </div>
          {summary.mode === 'timed' && (
            <div className="summary-metric">
              <dt className="summary-metric-label">تعداد اتمام زمان</dt>
              <dd className="summary-metric-value summary-value-warning">
                {summary.timedOutCount}
              </dd>
            </div>
          )}
        </dl>

        <div className="form-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleStartAgain}
          >
            بررسی وضعیت و مرور مجدد
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleBackToDeck}
          >
            بازگشت به کارت‌های مجموعه
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleBackToDecks}
          >
            بازگشت به مجموعه‌ها
          </button>
        </div>
      </div>
    </section>
  );
}
