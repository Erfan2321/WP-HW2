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

function uniqueBlankContexts(parsed: ParsedCloze): Map<string, number | null> {
  const owners = new Map<string, number | null>();
  for (const blank of parsed.blanks) {
    const left = parsed.source.slice(parsed.blanks[blank.index - 1]?.end ?? 0, blank.start);
    const right = parsed.source.slice(blank.end, parsed.blanks[blank.index + 1]?.start);
    const before = left.match(/[\p{L}\p{M}\p{N}]+(?=[^\p{L}\p{M}\p{N}]*$)/u)?.[0];
    const after = right.match(/[\p{L}\p{M}\p{N}]+/u)?.[0];
    for (const [side, word] of [['before', before], ['after', after]]) {
      if (!word) continue;
      const key = JSON.stringify([blank.text, side, word]);
      owners.set(key, owners.has(key) ? null : blank.index);
    }
  }
  return owners;
}

function matchUnchangedBlanks(
  previous: ParsedCloze,
  next: ParsedCloze,
): Map<number, number> {
  const matches = new Map<number, number>();
  const previousContexts = uniqueBlankContexts(previous);
  const candidates = new Map<number, Set<number>>();
  const reverseCandidates = new Map<number, Set<number>>();
  for (const [context, nextIndex] of uniqueBlankContexts(next)) {
    const oldIndex = previousContexts.get(context);
    if (nextIndex === null || oldIndex === undefined || oldIndex === null) continue;
    const oldMatches = candidates.get(nextIndex) ?? new Set<number>();
    oldMatches.add(oldIndex);
    candidates.set(nextIndex, oldMatches);
    const newMatches = reverseCandidates.get(oldIndex) ?? new Set<number>();
    newMatches.add(nextIndex);
    reverseCandidates.set(oldIndex, newMatches);
  }
  for (const [nextIndex, oldMatches] of candidates) {
    const [oldIndex] = oldMatches;
    if (oldMatches.size === 1 && oldIndex !== undefined && reverseCandidates.get(oldIndex)?.size === 1) {
      matches.set(nextIndex, oldIndex);
    }
  }

  const limit = Math.min(previous.source.length, next.source.length);
  let prefix = 0;
  while (prefix < limit && previous.source[prefix] === next.source[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < limit - prefix &&
    previous.source[previous.source.length - 1 - suffix] ===
      next.source[next.source.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const offset = next.source.length - previous.source.length;
  const previousByStart = new Map(previous.blanks.map((blank) => [blank.start, blank]));
  const used = new Set(matches.values());
  for (const blank of next.blanks) {
    if (matches.has(blank.index)) continue;
    const oldStart = blank.end <= prefix
      ? blank.start
      : blank.start >= next.source.length - suffix
        ? blank.start - offset
        : null;
    const old = oldStart === null ? undefined : previousByStart.get(oldStart);
    if (old?.text === blank.text && !used.has(old.index)) {
      matches.set(blank.index, old.index);
      used.add(old.index);
    }
  }
  return matches;
}

/**
 * Builds the card set for a cloze group from raw text, reusing existing cards
 * whose exact clozeText still appears. Unchanged source ranges disambiguate
 * repeated answers before the remaining occurrences are matched left to right.
 * Matched cards keep id, createdAt, box and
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
  const previous = unmatched[0] && parseClozeText(unmatched[0].clozeSourceText);
  const matches = previous?.ok ? matchUnchangedBlanks(previous.value, parsed.value) : new Map<number, number>();
  const reserved = new Set(matches.values());
  const cards: ClozeFlashcard[] = [];
  const keptIds: string[] = [];
  const createdIds: string[] = [];

  for (const blank of parsed.value.blanks) {
    const question = buildClozeQuestion(parsed.value, blank.index);
    const answer = buildClozeAnswer(blank);
    const previousIndex = matches.get(blank.index);
    const matchAt = unmatched.findIndex((card) =>
      card.clozeText === blank.text &&
      (previousIndex === undefined ? !reserved.has(card.clozeIndex) : card.clozeIndex === previousIndex),
    );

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
