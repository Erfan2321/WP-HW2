import { useEffect, useState } from 'react';
import { getNextCardDueTransitionAt } from '../core/cardFilter';
import type { Flashcard } from '../types';

export function useReviewClock(cards: readonly Flashcard[]): number {
  const [now, setNow] = useState(Date.now);
  const nextReviewAt = getNextCardDueTransitionAt(cards, now);

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    const timer = nextReviewAt === null
      ? undefined
      : window.setTimeout(refresh, Math.max(0, Math.min(nextReviewAt - Date.now(), 2_147_483_647)));

    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.clearTimeout(timer);
    };
  }, [nextReviewAt, now]);

  return now;
}
