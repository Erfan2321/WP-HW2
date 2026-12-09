import type { Deck } from './deck.ts';
import type { Flashcard } from './flashcard.ts';
import type { StudySession } from './session.ts';
import type { AppSettings } from './settings.ts';

export const CURRENT_SCHEMA_VERSION = 1 as const;

export interface PersistedAppState {
  schemaVersion: number;
  decks: Deck[];
  flashcards: Flashcard[];
  activeSession: StudySession | null;
  settings: AppSettings;
}

export interface ExportPayload {
  schemaVersion: number;
  exportedAt: number;
  decks: Deck[];
  flashcards: Flashcard[];
}

export type ImportValidationResult =
  | { ok: true; data: ExportPayload }
  | { ok: false; error: string };
