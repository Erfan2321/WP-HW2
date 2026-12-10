import {
  CURRENT_SCHEMA_VERSION,
  type Deck,
  type ExportPayload,
  type Flashcard,
  type ImportValidationResult,
  type PersistedAppState,
} from '../types/index.ts';
import { normalizeDeckName } from '../core/stateMutations.ts';
import { buildClozeAnswer, buildClozeQuestion, parseClozeText } from '../core/cloze.ts';
import {
  checkClozeGroupMembership,
  isRecord,
  isValidBasicFlashcard,
  isValidClozeFlashcard,
  isValidDeck,
  isValidTimestamp,
  type ClozeGroupFacts,
} from './validators.ts';

/**
 * Pure JSON backup helpers. Nothing here touches React, the DOM, app state or
 * LocalStorage: callers decide what to do with the validated payload.
 */

export function createExportPayload(
  state: Pick<PersistedAppState, 'decks' | 'flashcards'>,
  now: number = Date.now(),
): ExportPayload {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: now,
    decks: state.decks.map(copyDeck),
    flashcards: state.flashcards.map(copyFlashcard),
  };
}

export function serializeExportPayload(payload: ExportPayload): string {
  return JSON.stringify(payload, null, 2);
}

export function createBackupFileName(now: number = Date.now()): string {
  const date = new Date(now).toISOString().slice(0, 10);
  return `leitner-backup-${date}.json`;
}

/** Parses backup file text and validates it strictly. Never throws. */
export function parseBackupJson(text: string): ImportValidationResult {
  if (text.trim().length === 0) {
    return { ok: false, error: 'فایل پشتیبان خالی است.' };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'فایل انتخاب‌شده JSON معتبر نیست.' };
  }
  return validateExportPayload(raw);
}

function fail(error: string): ImportValidationResult {
  return { ok: false, error };
}

/**
 * Strict validation: the first problem rejects the whole payload. Unlike the
 * LocalStorage sanitizer, nothing is repaired or dropped.
 */
export function validateExportPayload(raw: unknown): ImportValidationResult {
  if (!isRecord(raw)) {
    return fail('ساختار ریشهٔ فایل پشتیبان باید یک شیء JSON باشد.');
  }

  const version = raw['schemaVersion'];
  if (version !== CURRENT_SCHEMA_VERSION) {
    return fail(
      `نسخهٔ فایل پشتیبان معتبر یا پشتیبانی‌شده نیست؛ نسخهٔ قابل قبول ${CURRENT_SCHEMA_VERSION} است.`,
    );
  }

  const exportedAt = raw['exportedAt'];
  if (!isValidTimestamp(exportedAt)) {
    return fail('زمان تهیهٔ فایل پشتیبان (exportedAt) نامعتبر است.');
  }

  const rawDecks = raw['decks'];
  const rawCards = raw['flashcards'];
  if (!Array.isArray(rawDecks)) {
    return fail('فیلد decks باید آرایه باشد.');
  }
  if (!Array.isArray(rawCards)) {
    return fail('فیلد flashcards باید آرایه باشد.');
  }

  const decks: Deck[] = [];
  const deckIds = new Set<string>();
  const deckNames = new Set<string>();
  for (const [i, item] of rawDecks.entries()) {
    const label = `مجموعهٔ شمارهٔ ${i + 1}`;
    if (!isValidDeck(item)) {
      return fail(`${label}: فیلدهای الزامی یا زمان‌ها نامعتبرند.`);
    }
    if (!/^[\p{L}\p{N}_-]+$/u.test(item.id)) {
      return fail(`${label}: شناسه برای مسیر مجموعه معتبر نیست.`);
    }
    if (deckIds.has(item.id)) {
      return fail(`${label}: شناسهٔ «${item.id}» تکراری است.`);
    }
    const normalized = normalizeDeckName(item.name);
    if (deckNames.has(normalized)) {
      return fail(`${label}: نام «${item.name.trim()}» تکراری است.`);
    }
    deckIds.add(item.id);
    deckNames.add(normalized);
    decks.push(copyDeck(item));
  }

  const flashcards: Flashcard[] = [];
  const cardIds = new Set<string>();
  const clozeGroups = new Map<string, ClozeGroupFacts>();
  const parsedGroups = new Map<string, ReturnType<typeof parseClozeText>>();
  for (const [i, item] of rawCards.entries()) {
    const label = `کارت شمارهٔ ${i + 1}`;
    const kind = isRecord(item) ? item['kind'] : undefined;
    let card: Flashcard;
    if (kind === 'basic') {
      if (!isValidBasicFlashcard(item)) {
        return fail(`${label}: فیلدهای الزامی، جعبه یا زمان‌ها نامعتبرند.`);
      }
      card = item;
    } else if (kind === 'cloze') {
      if (!isValidClozeFlashcard(item)) {
        return fail(
          `${label}: فیلدها یا metadata جای خالی با متن منبع سازگار نیست.`,
        );
      }
      card = item;
    } else {
      return fail(`${label}: نوع کارت باید basic یا cloze باشد.`);
    }

    if (cardIds.has(card.id)) {
      return fail(`${label}: شناسهٔ «${card.id}» تکراری است.`);
    }
    if (!deckIds.has(card.deckId)) {
      return fail(`${label}: به مجموعهٔ ناموجود «${card.deckId}» اشاره می‌کند.`);
    }
    if (card.kind === 'cloze') {
      const groupError = checkClozeGroupMembership(card, clozeGroups);
      if (groupError) {
        return fail(`${label}: ${groupError}`);
      }
      const parsed = parsedGroups.get(card.clozeGroupId) ?? parseClozeText(card.clozeSourceText);
      parsedGroups.set(card.clozeGroupId, parsed);
      if (!parsed.ok) {
        return fail(`${label}: متن منبع جای خالی نامعتبر است.`);
      }
      const blank = parsed.value.blanks[card.clozeIndex];
      if (
        !blank ||
        card.answer !== buildClozeAnswer(blank) ||
        card.question !== buildClozeQuestion(parsed.value, blank.index)
      ) {
        return fail(`${label}: سؤال یا پاسخ کارت با متن منبع جای خالی سازگار نیست.`);
      }
    }
    cardIds.add(card.id);
    flashcards.push(copyFlashcard(card));
  }

  for (const [groupId, parsed] of parsedGroups) {
    if (parsed.ok && clozeGroups.get(groupId)?.indices.size !== parsed.value.blanks.length) {
      return fail(`گروه جای خالی «${groupId}» برای همهٔ جای خالی‌ها کارت ندارد.`);
    }
  }

  return {
    ok: true,
    data: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt,
      decks,
      flashcards,
    },
  };
}

function copyDeck(deck: Deck): Deck {
  return {
    id: deck.id,
    name: deck.name,
    createdAt: deck.createdAt,
    updatedAt: deck.updatedAt,
  };
}

/** Copies only known fields so unknown keys never leak into app state. */
function copyFlashcard(card: Flashcard): Flashcard {
  const base = {
    id: card.id,
    deckId: card.deckId,
    question: card.question,
    answer: card.answer,
    box: card.box,
    nextReviewAt: card.nextReviewAt,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
  if (card.kind === 'basic') {
    return { kind: 'basic', ...base };
  }
  return {
    kind: 'cloze',
    ...base,
    clozeGroupId: card.clozeGroupId,
    clozeSourceText: card.clozeSourceText,
    clozeIndex: card.clozeIndex,
    clozeText: card.clozeText,
  };
}
