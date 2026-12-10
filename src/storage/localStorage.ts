import type { PersistedAppState } from '../types/index.ts';
import {
  createDefaultAppState,
  getUnsupportedSchemaVersion,
  sanitizeAppState,
} from './validators.ts';

export const APP_STORAGE_KEY = 'leitner-box:app-state:v1' as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LoadAppStateResult {
  state: PersistedAppState;
  recoveredFromCorruption: boolean;
  warnings: string[];
  storageError: string | null;
  /**
   * True when stored data must not be overwritten (e.g. it was written by an
   * unsupported schema version). Callers must skip saveAppState while set.
   */
  persistenceBlocked: boolean;
  storedValue: string | null;
}

export type SaveAppStateResult =
  | { ok: true; storedValue: string }
  | { ok: false; error: string; conflict?: true };

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    const candidate = globalThis.localStorage;
    if (!candidate) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'خطای ناشناخته در دسترسی به حافظه محلی مرورگر.';
}

export function loadAppState(storage?: StorageLike | null): LoadAppStateResult {
  const targetStorage = storage === undefined ? getBrowserStorage() : storage;

  if (!targetStorage) {
    return {
      state: createDefaultAppState(),
      recoveredFromCorruption: false,
      warnings: [],
      storageError: 'دسترسی به حافظه محلی (LocalStorage) در دسترس نیست.',
      persistenceBlocked: false,
      storedValue: null,
    };
  }

  let rawText: string | null;
  try {
    rawText = targetStorage.getItem(APP_STORAGE_KEY);
  } catch (error) {
    return {
      state: createDefaultAppState(),
      recoveredFromCorruption: false,
      warnings: [],
      storageError: `خطا در خواندن از حافظه محلی: ${getErrorMessage(error)}`,
      // Data we could not read must not be overwritten by an empty state.
      persistenceBlocked: true,
      storedValue: null,
    };
  }

  if (rawText === null || rawText.trim().length === 0) {
    return {
      state: createDefaultAppState(),
      recoveredFromCorruption: false,
      warnings: [],
      storageError: null,
      persistenceBlocked: false,
      storedValue: rawText,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      state: createDefaultAppState(),
      recoveredFromCorruption: true,
      warnings: ['داده ذخیره‌شده JSON معتبر نبود و به وضعیت پیش‌فرض بازیابی شد.'],
      storageError: null,
      persistenceBlocked: false,
      storedValue: rawText,
    };
  }

  const unsupportedVersion = getUnsupportedSchemaVersion(parsed);
  if (unsupportedVersion !== null) {
    return {
      state: createDefaultAppState(),
      recoveredFromCorruption: false,
      warnings: [],
      storageError: `دادهٔ ذخیره‌شده مربوط به نسخهٔ پشتیبانی‌نشدهٔ ${unsupportedVersion} است. برای حفظ داده، امکان ثبت تغییرات در این نسخه وجود ندارد.`,
      persistenceBlocked: true,
      storedValue: rawText,
    };
  }

  const sanitized = sanitizeAppState(parsed);
  return {
    state: sanitized.state,
    recoveredFromCorruption: sanitized.recoveredFromCorruption,
    warnings: sanitized.warnings,
    storageError: null,
    persistenceBlocked: false,
    storedValue: rawText,
  };
}

export function saveAppState(
  state: PersistedAppState,
  storage?: StorageLike | null,
  expectedStoredValue?: string | null,
): SaveAppStateResult {
  const targetStorage = storage === undefined ? getBrowserStorage() : storage;

  if (!targetStorage) {
    return {
      ok: false,
      error: 'دسترسی به حافظه محلی (LocalStorage) در دسترس نیست.',
    };
  }

  try {
    if (
      expectedStoredValue !== undefined &&
      targetStorage.getItem(APP_STORAGE_KEY) !== expectedStoredValue
    ) {
      return {
        ok: false,
        conflict: true,
        error: 'داده‌ها در تب دیگری تغییر کرده‌اند. وضعیت جدید بارگذاری شد؛ اقدام را دوباره انجام دهید.',
      };
    }
    const serialized = JSON.stringify(state);
    targetStorage.setItem(APP_STORAGE_KEY, serialized);
    return { ok: true, storedValue: serialized };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === 'QuotaExceededError' ||
        error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
    ) {
      return {
        ok: false,
        error: 'فضای حافظه محلی مرورگر پر شده است و امکان ذخیره وجود ندارد.',
      };
    }

    return {
      ok: false,
      error: `خطا در ذخیره داده‌ها: ${getErrorMessage(error)}`,
    };
  }
}
