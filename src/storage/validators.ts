import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_TIMED_MODE_SECONDS,
  type AppSettings,
  type BasicFlashcard,
  type ClozeFlashcard,
  type Deck,
  type Flashcard,
  type LeitnerBox,
  type PersistedAppState,
  type ReviewIntervalUnit,
  type StudyCardPhase,
  type StudyMode,
  type StudySession,
  type StudySessionStats,
  type StudySessionStatus,
} from '../types/index.ts';
import { isClozeMetadataConsistent } from '../core/cloze.ts';
import { normalizeDeckName } from '../core/stateMutations.ts';

/** Largest absolute millisecond value a JS Date can represent. */
export const MAX_DATE_MS = 8.64e15;

export interface SanitizeResult {
  state: PersistedAppState;
  recoveredFromCorruption: boolean;
  warnings: string[];
}

export function createDefaultSettings(): AppSettings {
  return {
    intervalUnit: 'days',
    timedModeSeconds: DEFAULT_TIMED_MODE_SECONDS,
  };
}

export function createDefaultAppState(): PersistedAppState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    decks: [],
    flashcards: [],
    activeSession: null,
    settings: createDefaultSettings(),
  };
}

export const DEFAULT_APP_STATE: Readonly<PersistedAppState> =
  createDefaultAppState();

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Non-negative, finite and representable by Date (safe for Intl formatters). */
export function isValidTimestamp(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= MAX_DATE_MS;
}

export function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export function isLeitnerBox(value: unknown): value is LeitnerBox {
  return (
    value === 1 || value === 2 || value === 3 || value === 4 || value === 5
  );
}

export function isReviewIntervalUnit(
  value: unknown,
): value is ReviewIntervalUnit {
  return value === 'days' || value === 'minutes';
}

export function isStudyMode(value: unknown): value is StudyMode {
  return value === 'normal' || value === 'timed';
}

export function isStudyCardPhase(value: unknown): value is StudyCardPhase {
  return value === 'question' || value === 'answer';
}

export function isStudySessionStatus(
  value: unknown,
): value is StudySessionStatus {
  return (
    value === 'in-progress' ||
    value === 'completed' ||
    value === 'ended-early'
  );
}

export function isValidDeck(value: unknown): value is Deck {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isNonEmptyString(value['id']) &&
    isNonEmptyString(value['name']) &&
    isValidTimestamp(value['createdAt']) &&
    isValidTimestamp(value['updatedAt'])
  );
}

function hasValidFlashcardBase(value: Record<string, unknown>): boolean {
  return (
    isNonEmptyString(value['id']) &&
    isNonEmptyString(value['deckId']) &&
    isNonEmptyString(value['question']) &&
    isNonEmptyString(value['answer']) &&
    isLeitnerBox(value['box']) &&
    isValidTimestamp(value['nextReviewAt']) &&
    isValidTimestamp(value['createdAt']) &&
    isValidTimestamp(value['updatedAt'])
  );
}

export function isValidBasicFlashcard(value: unknown): value is BasicFlashcard {
  if (!isRecord(value)) {
    return false;
  }
  return value['kind'] === 'basic' && hasValidFlashcardBase(value);
}

export function isValidClozeFlashcard(value: unknown): value is ClozeFlashcard {
  if (!isRecord(value)) {
    return false;
  }
  const clozeSourceText = value['clozeSourceText'];
  const clozeIndex = value['clozeIndex'];
  const clozeText = value['clozeText'];
  return (
    value['kind'] === 'cloze' &&
    hasValidFlashcardBase(value) &&
    isNonEmptyString(value['clozeGroupId']) &&
    isNonEmptyString(clozeSourceText) &&
    isNonNegativeInteger(clozeIndex) &&
    isNonEmptyString(clozeText) &&
    isClozeMetadataConsistent({ clozeSourceText, clozeIndex, clozeText })
  );
}

/** Returns the stored version if it is a well-formed but unsupported version. */
export function getUnsupportedSchemaVersion(raw: unknown): number | null {
  if (!isRecord(raw)) {
    return null;
  }
  const version = raw['schemaVersion'];
  return isPositiveInteger(version) && version !== CURRENT_SCHEMA_VERSION
    ? version
    : null;
}

function makeUniqueDeckName(name: string, taken: ReadonlySet<string>): string {
  let suffix = 2;
  let candidate = `${name} (${suffix})`;
  while (taken.has(normalizeDeckName(candidate))) {
    suffix += 1;
    candidate = `${name} (${suffix})`;
  }
  return candidate;
}

export function isValidFlashcard(value: unknown): value is Flashcard {
  return isValidBasicFlashcard(value) || isValidClozeFlashcard(value);
}

function isValidStudySessionStats(value: unknown): value is StudySessionStats {
  if (!isRecord(value)) {
    return false;
  }

  const totalCards = value['totalCards'];
  const answeredCount = value['answeredCount'];
  const correctCount = value['correctCount'];
  const wrongCount = value['wrongCount'];
  const boxChangedCount = value['boxChangedCount'];
  const timedOutCount = value['timedOutCount'];

  if (
    !isNonNegativeInteger(totalCards) ||
    !isNonNegativeInteger(answeredCount) ||
    !isNonNegativeInteger(correctCount) ||
    !isNonNegativeInteger(wrongCount) ||
    !isNonNegativeInteger(boxChangedCount) ||
    !isNonNegativeInteger(timedOutCount)
  ) {
    return false;
  }

  return (
    correctCount + wrongCount === answeredCount &&
    answeredCount <= totalCards &&
    boxChangedCount <= answeredCount &&
    timedOutCount <= wrongCount
  );
}

function sanitizeSettings(
  raw: unknown,
  warnings: string[],
): AppSettings {
  const defaults = createDefaultSettings();
  if (!isRecord(raw)) {
    warnings.push('تنظیمات نامعتبر بود و به مقدار پیش‌فرض بازگردانده شد.');
    return defaults;
  }

  let corrupted = false;
  const intervalUnit = isReviewIntervalUnit(raw['intervalUnit'])
    ? raw['intervalUnit']
    : ((corrupted = true), defaults.intervalUnit);

  const timedModeSeconds = isPositiveInteger(raw['timedModeSeconds'])
    ? raw['timedModeSeconds']
    : ((corrupted = true), defaults.timedModeSeconds);

  if (corrupted) {
    warnings.push('بخشی از تنظیمات نامعتبر بود و اصلاح شد.');
  }

  return {
    intervalUnit,
    timedModeSeconds,
  };
}

function sanitizeDecks(
  raw: unknown,
  warnings: string[],
): { decks: Deck[]; validDeckIds: Set<string> } {
  if (!Array.isArray(raw)) {
    warnings.push('فهرست مجموعه‌ها معتبر نبود و بازنشانی شد.');
    return { decks: [], validDeckIds: new Set<string>() };
  }

  const decks: Deck[] = [];
  const validDeckIds = new Set<string>();
  const takenNames = new Set<string>();
  let droppedCount = 0;
  let renamedCount = 0;

  for (const item of raw) {
    if (!isValidDeck(item) || validDeckIds.has(item.id)) {
      droppedCount += 1;
      continue;
    }
    let name = item.name.trim();
    if (takenNames.has(normalizeDeckName(name))) {
      name = makeUniqueDeckName(name, takenNames);
      renamedCount += 1;
    }
    takenNames.add(normalizeDeckName(name));
    validDeckIds.add(item.id);
    decks.push({
      id: item.id,
      name,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  if (droppedCount > 0) {
    warnings.push(`${droppedCount} مجموعه نامعتبر یا تکراری حذف شد.`);
  }
  if (renamedCount > 0) {
    warnings.push(`نام ${renamedCount} مجموعهٔ تکراری با پسوند شماره‌دار اصلاح شد.`);
  }

  return { decks, validDeckIds };
}

function sanitizeFlashcards(
  raw: unknown,
  validDeckIds: ReadonlySet<string>,
  warnings: string[],
): { flashcards: Flashcard[]; deckCardIds: Map<string, Set<string>> } {
  if (!Array.isArray(raw)) {
    warnings.push('فهرست فلش‌کارت‌ها معتبر نبود و بازنشانی شد.');
    return { flashcards: [], deckCardIds: new Map<string, Set<string>>() };
  }

  const flashcards: Flashcard[] = [];
  const seenCardIds = new Set<string>();
  const deckCardIds = new Map<string, Set<string>>();
  const clozeGroups = new Map<string, ClozeGroupFacts>();
  let droppedCount = 0;

  for (const item of raw) {
    if (
      !isValidFlashcard(item) ||
      !validDeckIds.has(item.deckId) ||
      seenCardIds.has(item.id) ||
      (item.kind === 'cloze' && !acceptClozeIntoGroup(item, clozeGroups))
    ) {
      droppedCount += 1;
      continue;
    }

    seenCardIds.add(item.id);
    const existingSet = deckCardIds.get(item.deckId);
    if (existingSet) {
      existingSet.add(item.id);
    } else {
      deckCardIds.set(item.deckId, new Set<string>([item.id]));
    }

    if (item.kind === 'basic') {
      flashcards.push({
        kind: 'basic',
        id: item.id,
        deckId: item.deckId,
        question: item.question,
        answer: item.answer,
        box: item.box,
        nextReviewAt: item.nextReviewAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      });
    } else {
      flashcards.push({
        kind: 'cloze',
        id: item.id,
        deckId: item.deckId,
        question: item.question,
        answer: item.answer,
        box: item.box,
        nextReviewAt: item.nextReviewAt,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        clozeGroupId: item.clozeGroupId,
        clozeSourceText: item.clozeSourceText,
        clozeIndex: item.clozeIndex,
        clozeText: item.clozeText,
      });
    }
  }

  if (droppedCount > 0) {
    warnings.push(`${droppedCount} کارت خراب، یتیم یا تکراری حذف شد.`);
  }

  return { flashcards, deckCardIds };
}

export interface ClozeGroupFacts {
  deckId: string;
  sourceText: string;
  indices: Set<number>;
}

/**
 * Group-level cloze checks shared by recovery and backup validation:
 * one deck and one source text per group, and unique indices.
 * Returns an error message, or null when the card fits (and records it).
 */
export function checkClozeGroupMembership(
  card: Pick<ClozeFlashcard, 'deckId' | 'clozeGroupId' | 'clozeSourceText' | 'clozeIndex'>,
  groups: Map<string, ClozeGroupFacts>,
): string | null {
  const group = groups.get(card.clozeGroupId);
  if (!group) {
    groups.set(card.clozeGroupId, {
      deckId: card.deckId,
      sourceText: card.clozeSourceText,
      indices: new Set<number>([card.clozeIndex]),
    });
    return null;
  }
  if (group.deckId !== card.deckId) {
    return 'کارت‌های یک گروه جای خالی در مجموعه‌های متفاوت هستند.';
  }
  if (group.sourceText !== card.clozeSourceText) {
    return 'کارت‌های یک گروه جای خالی متن منبع متفاوت دارند.';
  }
  if (group.indices.has(card.clozeIndex)) {
    return 'شمارهٔ جای خالی در گروه تکراری است.';
  }
  group.indices.add(card.clozeIndex);
  return null;
}

function acceptClozeIntoGroup(
  card: ClozeFlashcard,
  groups: Map<string, ClozeGroupFacts>,
): boolean {
  return checkClozeGroupMembership(card, groups) === null;
}

function sanitizeActiveSession(
  raw: unknown,
  validDeckIds: ReadonlySet<string>,
  deckCardIds: ReadonlyMap<string, ReadonlySet<string>>,
  existingCardIds: ReadonlySet<string>,
  warnings: string[],
): StudySession | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  if (!isRecord(raw)) {
    warnings.push('جلسه مطالعه نیمه‌تمام نامعتبر بود و پاک شد.');
    return null;
  }

  const id = raw['id'];
  const deckId = raw['deckId'];
  const mode = raw['mode'];
  const cardIdsRaw = raw['cardIds'];
  const currentIndex = raw['currentIndex'];
  const phase = raw['phase'];
  const status = raw['status'];
  const startedAt = raw['startedAt'];
  const finishedAt = raw['finishedAt'];
  const stats = raw['stats'];

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(deckId) ||
    !validDeckIds.has(deckId) ||
    !isStudyMode(mode) ||
    !Array.isArray(cardIdsRaw) ||
    cardIdsRaw.length === 0 ||
    !isNonNegativeInteger(currentIndex) ||
    !isStudyCardPhase(phase) ||
    !isStudySessionStatus(status) ||
    !isValidTimestamp(startedAt) ||
    !(finishedAt === null || isValidTimestamp(finishedAt)) ||
    !isValidStudySessionStats(stats)
  ) {
    warnings.push('جلسه مطالعه نیمه‌تمام نامعتبر بود و پاک شد.');
    return null;
  }

  const allowedCards = deckCardIds.get(deckId);
  const cardIds: string[] = [];
  const seenSessionCards = new Set<string>();
  for (const [index, cardId] of cardIdsRaw.entries()) {
    if (
      !isNonEmptyString(cardId) ||
      seenSessionCards.has(cardId) ||
      (!allowedCards?.has(cardId) && (index >= currentIndex || existingCardIds.has(cardId)))
    ) {
      warnings.push('کارت‌های جلسه مطالعه نیمه‌تمام نامعتبر بودند و جلسه پاک شد.');
      return null;
    }
    seenSessionCards.add(cardId);
    cardIds.push(cardId);
  }

  const statusValid =
    status === 'in-progress'
      ? currentIndex < cardIds.length && finishedAt === null
      : status === 'completed'
        ? currentIndex === cardIds.length &&
          finishedAt !== null &&
          finishedAt >= startedAt
        : currentIndex <= cardIds.length &&
          finishedAt !== null &&
          finishedAt >= startedAt;

  const statsConsistent =
    stats.totalCards === cardIds.length &&
    stats.answeredCount === currentIndex &&
    (mode === 'timed' || stats.timedOutCount === 0);

  if (!statusValid || !statsConsistent) {
    warnings.push('شاخص، وضعیت یا آمار جلسه مطالعه نیمه‌تمام نامعتبر بود و جلسه پاک شد.');
    return null;
  }

  return {
    id,
    deckId,
    mode,
    cardIds,
    currentIndex,
    phase,
    status,
    startedAt,
    finishedAt,
    stats: {
      totalCards: stats.totalCards,
      answeredCount: stats.answeredCount,
      correctCount: stats.correctCount,
      wrongCount: stats.wrongCount,
      boxChangedCount: stats.boxChangedCount,
      timedOutCount: stats.timedOutCount,
    },
  };
}

export function sanitizeAppState(raw: unknown): SanitizeResult {
  if (!isRecord(raw)) {
    return {
      state: createDefaultAppState(),
      recoveredFromCorruption: true,
      warnings: ['ساختار ذخیره شده نامعتبر بود و وضعیت پیش‌فرض بازیابی شد.'],
    };
  }

  const warnings: string[] = [];
  const schemaVersion = isPositiveInteger(raw['schemaVersion'])
    ? raw['schemaVersion']
    : (warnings.push('نسخه ساختار داده نامعتبر بود و تنظیم شد.'),
      CURRENT_SCHEMA_VERSION);

  const { decks, validDeckIds } = sanitizeDecks(raw['decks'], warnings);
  const { flashcards, deckCardIds } = sanitizeFlashcards(
    raw['flashcards'],
    validDeckIds,
    warnings,
  );
  const activeSession = sanitizeActiveSession(
    raw['activeSession'],
    validDeckIds,
    deckCardIds,
    new Set(flashcards.map((card) => card.id)),
    warnings,
  );
  const settings = sanitizeSettings(raw['settings'], warnings);

  return {
    state: {
      schemaVersion,
      decks,
      flashcards,
      activeSession,
      settings,
    },
    recoveredFromCorruption: warnings.length > 0,
    warnings,
  };
}
