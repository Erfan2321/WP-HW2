import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ExportPayload } from '../types/index.ts';
import {
  createBackupFileName,
  createExportPayload,
  parseBackupJson,
  serializeExportPayload,
  validateExportPayload,
} from './index.ts';

const NOW = 1_700_000_000_000;

function makePayload(): ExportPayload {
  return {
    schemaVersion: 1,
    exportedAt: NOW,
    decks: [
      { id: 'd1', name: 'جغرافیا', createdAt: NOW, updatedAt: NOW },
      { id: 'd2', name: 'English', createdAt: NOW, updatedAt: NOW },
    ],
    flashcards: [
      {
        kind: 'basic',
        id: 'b1',
        deckId: 'd2',
        question: 'Resilient',
        answer: 'تاب‌آور',
        box: 3,
        nextReviewAt: NOW + 1000,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        kind: 'cloze',
        id: 'c1',
        deckId: 'd1',
        question: 'پایتخت ایران [...] و پایتخت فرانسه پاریس است',
        answer: 'تهران',
        box: 2,
        nextReviewAt: NOW + 2000,
        createdAt: NOW,
        updatedAt: NOW,
        clozeGroupId: 'g1',
        clozeSourceText: 'پایتخت ایران [[تهران]] و پایتخت فرانسه [[پاریس]] است',
        clozeIndex: 0,
        clozeText: 'تهران',
      },
      {
        kind: 'cloze',
        id: 'c2',
        deckId: 'd1',
        question: 'پایتخت ایران تهران و پایتخت فرانسه [...] است',
        answer: 'پاریس',
        box: 1,
        nextReviewAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
        clozeGroupId: 'g1',
        clozeSourceText: 'پایتخت ایران [[تهران]] و پایتخت فرانسه [[پاریس]] است',
        clozeIndex: 1,
        clozeText: 'پاریس',
      },
    ],
  };
}

function expectReject(raw: unknown, pattern?: RegExp): void {
  const result = validateExportPayload(raw);
  assert.equal(result.ok, false);
  if (!result.ok && pattern) {
    assert.match(result.error, pattern);
  }
}

describe('JSON backup export/import validation', () => {
  it('round-trips a valid Basic + Cloze payload', () => {
    const payload = createExportPayload(makePayload(), NOW + 5);
    assert.equal(payload.exportedAt, NOW + 5);
    const parsed = parseBackupJson(serializeExportPayload(payload));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.deepEqual(parsed.data, payload);
  });

  it('accepts an empty backup with two empty arrays', () => {
    const result = validateExportPayload({
      schemaVersion: 1,
      exportedAt: NOW,
      decks: [],
      flashcards: [],
    });
    assert.equal(result.ok, true);
  });

  it('strips unknown fields from imported objects', () => {
    const payload = makePayload();
    const raw = {
      ...payload,
      decks: payload.decks.map((d) => ({ ...d, extra: 1 })),
    };
    const result = validateExportPayload(raw);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.data.decks, payload.decks);
  });

  it('rejects malformed JSON and invalid roots', () => {
    assert.equal(parseBackupJson('{"decks": [').ok, false);
    assert.equal(parseBackupJson('   ').ok, false);
    for (const root of [null, [], 'x', 1]) {
      expectReject(root);
    }
    expectReject({ ...makePayload(), decks: {} }, /decks/);
    expectReject({ ...makePayload(), flashcards: null }, /flashcards/);
  });

  it('rejects unknown schema versions', () => {
    expectReject({ ...makePayload(), schemaVersion: 2 }, /نسخه/);
    expectReject({ ...makePayload(), schemaVersion: '1' }, /نسخه/);
    const invalid = parseBackupJson('{"schemaVersion":{"toString":null}}');
    assert.equal(invalid.ok, false);
  });

  it('rejects deck identifiers that would break their dynamic routes', () => {
    const payload = makePayload();
    assert.ok(payload.decks[0]);
    expectReject({ ...payload, decks: [{ ...payload.decks[0], id: 'path/test' }] }, /مسیر/);
  });

  it('rejects duplicate deck ids and normalized duplicate names', () => {
    const p = makePayload();
    expectReject(
      { ...p, decks: [...p.decks, { ...p.decks[0], name: 'Other' }] },
      /تکراری/,
    );
    expectReject(
      {
        ...p,
        decks: [
          ...p.decks,
          { id: 'd3', name: '  english ', createdAt: NOW, updatedAt: NOW },
        ],
      },
      /تکراری/,
    );
  });

  it('rejects duplicate card ids and orphan cards', () => {
    const p = makePayload();
    const [basic] = p.flashcards;
    assert.ok(basic);
    expectReject({ ...p, flashcards: [...p.flashcards, basic] }, /تکراری/);
    expectReject(
      { ...p, flashcards: [{ ...basic, deckId: 'missing' }] },
      /ناموجود/,
    );
  });

  it('rejects invalid boxes, timestamps and kinds', () => {
    const p = makePayload();
    const [basic] = p.flashcards;
    assert.ok(basic);
    for (const bad of [
      { ...basic, box: 0 },
      { ...basic, box: 6 },
      { ...basic, box: '2' },
      { ...basic, nextReviewAt: Number.NaN },
      { ...basic, nextReviewAt: 1e20 },
      { ...basic, createdAt: -1 },
      { ...basic, kind: 'image' },
      { ...basic, question: '  ' },
    ]) {
      expectReject({ ...p, flashcards: [bad] });
    }
    expectReject({ ...p, exportedAt: 'yesterday' }, /exportedAt/);
  });

  it('rejects inconsistent cloze metadata', () => {
    const p = makePayload();
    const [basic, c1, c2] = p.flashcards;
    assert.ok(basic && c1 && c2 && c1.kind === 'cloze' && c2.kind === 'cloze');
    expectReject({ ...p, flashcards: [basic, c1] }, /همه/);
    expectReject({ ...p, flashcards: [basic, { ...c1, answer: 'نادرست' }, c2] }, /پاسخ/);
    expectReject({ ...p, flashcards: [basic, { ...c1, question: 'بدون ماسک' }, c2] }, /سؤال/);
    // index/text mismatch with source
    expectReject({ ...p, flashcards: [{ ...c1, clozeText: 'پاریس' }] });
    // index out of range
    expectReject({ ...p, flashcards: [{ ...c1, clozeIndex: 5 }] });
    // malformed source
    expectReject({ ...p, flashcards: [{ ...c1, clozeSourceText: '[[تهران' }] });
    // duplicate index within a group
    expectReject({ ...p, flashcards: [c1, { ...c2, clozeIndex: 0, clozeText: 'تهران' }] });
    // group spread across decks
    expectReject({ ...p, flashcards: [c1, { ...c2, deckId: 'd2' }] });
    // group with different sources
    expectReject({
      ...p,
      flashcards: [
        c1,
        { ...c2, clozeSourceText: 'دیگر [[x]] و [[پاریس]]' },
      ],
    });
  });

  it('builds a dated backup file name', () => {
    assert.equal(createBackupFileName(NOW), 'leitner-backup-2023-11-14.json');
  });
});
