import type { ClozeFlashcard } from '../types/index.ts';
import { createInitialCardSchedule } from './leitner.ts';

export const CLOZE_OPEN = '[[';
export const CLOZE_CLOSE = ']]';
export const CLOZE_MASK = '[...]';

export interface ClozeBlank {
  /** Zero-based position among blanks, left to right. */
  index: number;
  /** Exact raw text between [[ and ]] (internal whitespace preserved). */
  text: string;
  /** Offset of the opening [[ in the source. */
  start: number;
  /** Offset just after the closing ]] in the source. */
  end: number;
}

export interface ParsedCloze {
  source: string;
  blanks: ClozeBlank[];
}

export type ClozeResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/**
 * Deterministic single-pass parser. Single brackets are plain text;
 * only the two-character tokens [[ and ]] are significant.
 */
export function parseClozeText(source: string): ClozeResult<ParsedCloze> {
  if (source.trim().length === 0) {
    return { ok: false, error: 'متن کارت جای خالی نمی‌تواند خالی باشد.' };
  }

  const blanks: ClozeBlank[] = [];
  let openAt = -1;
  let i = 0;

  while (i < source.length) {
    if (source.startsWith(CLOZE_OPEN, i)) {
      if (openAt !== -1) {
        return {
          ok: false,
          error: `جای خالی تودرتو مجاز نیست (نزدیک کاراکتر ${i + 1}).`,
        };
      }
      openAt = i;
      i += CLOZE_OPEN.length;
      continue;
    }

    if (source.startsWith(CLOZE_CLOSE, i)) {
      if (openAt === -1) {
        return {
          ok: false,
          error: `علامت «]]» بدون «[[» متناظر آمده است (نزدیک کاراکتر ${i + 1}).`,
        };
      }
      const text = source.slice(openAt + CLOZE_OPEN.length, i);
      if (text.trim().length === 0) {
        return {
          ok: false,
          error: `جای خالی «[[]]» نمی‌تواند خالی یا فقط فاصله باشد (نزدیک کاراکتر ${openAt + 1}).`,
        };
      }
      blanks.push({
        index: blanks.length,
        text,
        start: openAt,
        end: i + CLOZE_CLOSE.length,
      });
      openAt = -1;
      i += CLOZE_CLOSE.length;
      continue;
    }

    i += 1;
  }

  if (openAt !== -1) {
    return {
      ok: false,
      error: `علامت «[[» بسته نشده است (نزدیک کاراکتر ${openAt + 1}).`,
    };
  }

  if (blanks.length === 0) {
    return {
      ok: false,
      error: 'متن باید دست‌کم یک جای خالی مانند [[پاسخ]] داشته باشد.',
    };
  }

  return { ok: true, value: { source, blanks } };
}

/** Question text: the target blank is masked, all other blanks stay readable. */
export function buildClozeQuestion(
  parsed: ParsedCloze,
  targetIndex: number,
): string {
  let result = '';
  let cursor = 0;
  for (const blank of parsed.blanks) {
    result += parsed.source.slice(cursor, blank.start);
    result += blank.index === targetIndex ? CLOZE_MASK : blank.text;
    cursor = blank.end;
  }
  result += parsed.source.slice(cursor);
  return result.trim();
}

export function buildClozeAnswer(blank: ClozeBlank): string {
  return blank.text.trim();
}

/** True when the card's metadata agrees with its own source text. */
export function isClozeMetadataConsistent(
  card: Pick<ClozeFlashcard, 'clozeSourceText' | 'clozeIndex' | 'clozeText'>,
): boolean {
  const parsed = parseClozeText(card.clozeSourceText);
  if (!parsed.ok) {
    return false;
  }
  return parsed.value.blanks[card.clozeIndex]?.text === card.clozeText;
}

export interface ReconcileClozeGroupInput {
  sourceText: string;
  deckId: string;
  clozeGroupId: string;
  /** Current cards of this group (empty when creating a new group). */
  existingCards: readonly ClozeFlashcard[];
  createId: () => string;
  now: number;
}

export interface ReconcileClozeGroupOutput {
  /** New card list for the group, ordered by clozeIndex. */
  cards: ClozeFlashcard[];
  keptIds: string[];
  createdIds: string[];
  removedIds: string[];
}

/**
 * Builds the card set for a cloze group from raw text, reusing existing cards
 * whose exact clozeText still appears. Duplicate texts consume old cards left
 * to right, each at most once. Matched cards keep id, createdAt, box and
 * nextReviewAt; new or changed blanks start in box 1 and are due immediately.
 */
export function reconcileClozeGroup(
  input: ReconcileClozeGroupInput,
): ClozeResult<ReconcileClozeGroupOutput> {
  const parsed = parseClozeText(input.sourceText);
  if (!parsed.ok) {
    return parsed;
  }

  const unmatched = [...input.existingCards].sort(
    (a, b) => a.clozeIndex - b.clozeIndex,
  );
  const cards: ClozeFlashcard[] = [];
  const keptIds: string[] = [];
  const createdIds: string[] = [];

  for (const blank of parsed.value.blanks) {
    const question = buildClozeQuestion(parsed.value, blank.index);
    const answer = buildClozeAnswer(blank);
    const matchAt = unmatched.findIndex((card) => card.clozeText === blank.text);

    if (matchAt !== -1) {
      const [previous] = unmatched.splice(matchAt, 1);
      if (previous) {
        cards.push({
          ...previous,
          deckId: input.deckId,
          question,
          answer,
          clozeGroupId: input.clozeGroupId,
          clozeSourceText: input.sourceText,
          clozeIndex: blank.index,
          clozeText: blank.text,
          updatedAt: input.now,
        });
        keptIds.push(previous.id);
        continue;
      }
    }

    const schedule = createInitialCardSchedule(input.now);
    const id = input.createId();
    cards.push({
      kind: 'cloze',
      id,
      deckId: input.deckId,
      question,
      answer,
      box: schedule.box,
      nextReviewAt: schedule.nextReviewAt,
      createdAt: input.now,
      updatedAt: input.now,
      clozeGroupId: input.clozeGroupId,
      clozeSourceText: input.sourceText,
      clozeIndex: blank.index,
      clozeText: blank.text,
    });
    createdIds.push(id);
  }

  return {
    ok: true,
    value: {
      cards,
      keptIds,
      createdIds,
      removedIds: unmatched.map((card) => card.id),
    },
  };
}
