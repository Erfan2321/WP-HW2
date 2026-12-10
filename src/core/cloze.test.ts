import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ClozeFlashcard } from '../types/index.ts';
import {
  buildClozeQuestion,
  isClozeMetadataConsistent,
  parseClozeText,
  reconcileClozeGroup,
} from './cloze.ts';

const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function idFactory(prefix = 'new'): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function createGroup(source: string, now = NOW): ClozeFlashcard[] {
  const result = reconcileClozeGroup({
    sourceText: source,
    deckId: 'd1',
    clozeGroupId: 'g1',
    existingCards: [],
    createId: idFactory('c'),
    now,
  });
  if (!result.ok) throw new Error(result.error);
  return result.value.cards;
}

describe('parseClozeText', () => {
  it('parses Persian multi-blank text and preserves raw inner whitespace', () => {
    const parsed = parseClozeText('پایتخت ایران [[ تهران ]] و\nپایتخت فرانسه [[پاریس]] است');
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.deepEqual(
      parsed.value.blanks.map((b) => [b.index, b.text]),
      [
        [0, ' تهران '],
        [1, 'پاریس'],
      ],
    );
  });

  it('keeps single brackets as plain text', () => {
    const parsed = parseClozeText('array[0] is [[first]] and a] b[ c');
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.blanks.length, 1);
    assert.equal(parsed.value.blanks[0]?.text, 'first');
  });

  it('rejects malformed syntax with Persian errors', () => {
    const invalid = [
      'پایتخت [[تهران است', // unclosed
      'پایتخت تهران]] است', // closing without opening
      'خالی [[]] است', // empty
      'فاصله [[   ]] است', // whitespace only
      'تودرتو [[a [[b]] c]]', // nested
      'بدون جای خالی', // zero blanks
      '   ', // empty text
    ];
    for (const text of invalid) {
      const parsed = parseClozeText(text);
      assert.equal(parsed.ok, false, `should reject: ${text}`);
      if (!parsed.ok) {
        assert.match(parsed.error, /[\u0600-\u06FF]/);
      }
    }
  });
});

describe('cloze card generation', () => {
  it('creates exactly two independent cards for the reference sentence', () => {
    const cards = createGroup('پایتخت ایران [[تهران]] و پایتخت فرانسه [[پاریس]] است');
    assert.equal(cards.length, 2);
    assert.deepEqual(
      cards.map((c) => [c.question, c.answer, c.clozeIndex, c.clozeText]),
      [
        ['پایتخت ایران [...] و پایتخت فرانسه پاریس است', 'تهران', 0, 'تهران'],
        ['پایتخت ایران تهران و پایتخت فرانسه [...] است', 'پاریس', 1, 'پاریس'],
      ],
    );
    assert.notEqual(cards[0]?.id, cards[1]?.id);
    for (const card of cards) {
      assert.equal(card.kind, 'cloze');
      assert.equal(card.box, 1);
      assert.equal(card.nextReviewAt, NOW);
      assert.equal(card.clozeGroupId, 'g1');
      assert.ok(isClozeMetadataConsistent(card));
    }
  });

  it('builds questions with only the target blank masked', () => {
    const parsed = parseClozeText('[[A]] then [[B]] then [[C]]');
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(buildClozeQuestion(parsed.value, 1), 'A then [...] then C');
  });
});

describe('reconcileClozeGroup (schedule-preserving edits)', () => {
  it('preserves id/box/nextReviewAt for promoted cards across insert, move and delete', () => {
    const original = createGroup('[[سیب]] قرمز، [[موز]] زرد و [[انگور]] بنفش است.');
    const [apple, banana, grape] = original;
    assert.ok(apple && banana && grape);

    // Simulate review progress: apple promoted to box 3, banana to box 2.
    const reviewed: ClozeFlashcard[] = [
      { ...apple, box: 3, nextReviewAt: NOW + 4 * DAY },
      { ...banana, box: 2, nextReviewAt: NOW + 2 * DAY },
      grape,
    ];

    const later = NOW + 1000;
    // Move apple to the end, remove banana, insert a new blank, reword the sentence.
    const result = reconcileClozeGroup({
      sourceText: '[[انگور]] بنفش است، [[پرتقال]] نارنجی است و [[سیب]] هم قرمز.',
      deckId: 'd1',
      clozeGroupId: 'g1',
      existingCards: reviewed,
      createId: idFactory(),
      now: later,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const { cards, keptIds, createdIds, removedIds } = result.value;

    assert.equal(cards.length, 3);
    const [grapeNext, orange, appleNext] = cards;
    assert.ok(grapeNext && orange && appleNext);

    assert.equal(appleNext.id, apple.id);
    assert.equal(appleNext.box, 3);
    assert.equal(appleNext.nextReviewAt, NOW + 4 * DAY);
    assert.equal(appleNext.createdAt, NOW);
    assert.equal(appleNext.clozeIndex, 2);
    assert.equal(appleNext.question, 'انگور بنفش است، پرتقال نارنجی است و [...] هم قرمز.');

    assert.equal(grapeNext.id, grape.id);
    assert.equal(grapeNext.box, 1);
    assert.equal(grapeNext.clozeIndex, 0);

    assert.equal(orange.id, 'new-1');
    assert.equal(orange.box, 1);
    assert.equal(orange.nextReviewAt, later);
    assert.equal(orange.createdAt, later);

    assert.deepEqual(keptIds.sort(), [apple.id, grape.id].sort());
    assert.deepEqual(createdIds, ['new-1']);
    assert.deepEqual(removedIds, [banana.id]);
    for (const card of cards) {
      assert.ok(isClozeMetadataConsistent(card));
    }
  });

  it('treats changed blank content as a new card', () => {
    const [card] = createGroup('پایتخت ایران [[تهران]] است');
    assert.ok(card);
    const result = reconcileClozeGroup({
      sourceText: 'پایتخت ایران [[تهران ]] است',
      deckId: 'd1',
      clozeGroupId: 'g1',
      existingCards: [{ ...card, box: 4 }],
      createId: idFactory(),
      now: NOW + 5,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.value.cards[0]?.id, 'new-1');
    assert.equal(result.value.cards[0]?.box, 1);
    assert.deepEqual(result.value.removedIds, [card.id]);
  });

  it('consumes duplicate texts left to right, each old card at most once', () => {
    const [first, second] = createGroup('[[x]] و [[x]]');
    assert.ok(first && second);
    const existing = [
      { ...first, box: 2 as const },
      { ...second, box: 5 as const },
    ];

    const result = reconcileClozeGroup({
      sourceText: '[[x]] و [[y]] و [[x]] و [[x]]',
      deckId: 'd1',
      clozeGroupId: 'g1',
      existingCards: existing,
      createId: idFactory(),
      now: NOW + 1,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const ids = result.value.cards.map((c) => c.id);
    const boxes = result.value.cards.map((c) => c.box);
    assert.deepEqual(ids, [first.id, 'new-1', second.id, 'new-2']);
    assert.deepEqual(boxes, [2, 1, 5, 1]);
    assert.deepEqual(result.value.removedIds, []);
  });

  it('returns an error and no cards for invalid edits', () => {
    const cards = createGroup('[[a]] b');
    const result = reconcileClozeGroup({
      sourceText: 'بدون جای خالی',
      deckId: 'd1',
      clozeGroupId: 'g1',
      existingCards: cards,
      createId: idFactory(),
      now: NOW,
    });
    assert.equal(result.ok, false);
  });

  it('keeps the remaining occurrence when an earlier identical answer is removed', () => {
    const [first, second] = createGroup('الف [[x]]، ب [[x]]');
    assert.ok(first && second);
    const result = reconcileClozeGroup({
      sourceText: 'ب [[x]]',
      deckId: 'd1',
      clozeGroupId: 'g1',
      existingCards: [{ ...first, box: 4 }, { ...second, box: 2, nextReviewAt: NOW + 100 }],
      createId: idFactory(),
      now: NOW + 1,
    });
    assert.ok(result.ok);
    assert.equal(result.value.cards[0]?.id, second.id);
    assert.equal(result.value.cards[0]?.box, 2);
    assert.equal(result.value.cards[0]?.nextReviewAt, NOW + 100);
    assert.deepEqual(result.value.removedIds, [first.id]);
  });

  it('keeps distinct schedules when labeled blanks with the same answer trade places', () => {
    const [first, second] = createGroup('الف [[x]]، ب [[x]]');
    assert.ok(first && second);
    const result = reconcileClozeGroup({
      sourceText: 'ب [[x]]، الف [[x]]',
      deckId: 'd1',
      clozeGroupId: 'g1',
      existingCards: [{ ...first, box: 4 }, { ...second, box: 2 }],
      createId: idFactory(),
      now: NOW + 1,
    });
    assert.ok(result.ok);
    assert.deepEqual(result.value.cards.map(({ id, box }) => [id, box]), [
      [second.id, 2],
      [first.id, 4],
    ]);
  });
});
