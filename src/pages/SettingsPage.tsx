import { useRef, useState, type ChangeEvent } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAppState } from '../context/AppStateContext';
import { LEITNER_INTERVALS } from '../core/leitner';
import {
  createBackupFileName,
  createExportPayload,
  parseBackupJson,
  serializeExportPayload,
} from '../storage';
import {
  LEITNER_BOXES,
  type ExportPayload,
  type ReviewIntervalUnit,
} from '../types';

const INTERVAL_MODE_OPTIONS: ReadonlyArray<{
  value: ReviewIntervalUnit;
  title: string;
  description: string;
}> = [
  {
    value: 'days',
    title: 'حالت عادی (بر حسب روز)',
    description: 'فواصل استاندارد جعبه لایتنر: ۱، ۲، ۴، ۸ و ۱۶ روز.',
  },
  {
    value: 'minutes',
    title: 'حالت آزمایشی (بر حسب دقیقه)',
    description:
      'تبدیل واحد روز به دقیقه (۱، ۲، ۴، ۸ و ۱۶ دقیقه) برای تست سریع زمان‌بندی مرور.',
  },
];

interface PendingImport {
  fileName: string;
  payload: ExportPayload;
}

type BackupFeedback =
  | { type: 'success'; message: string }
  | { type: 'error'; message: string };

export function SettingsPage() {
  const {
    decks,
    flashcards,
    activeSession,
    settings,
    updateSettings,
    importBackupDataset,
  } = useAppState();
  const unitLabel = settings.intervalUnit === 'minutes' ? 'دقیقه' : 'روز';

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const readRequestIdRef = useRef(0);

  const [isReadingFile, setIsReadingFile] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<BackupFeedback | null>(
    null,
  );

  const hasInProgressSession =
    activeSession !== null && activeSession.status === 'in-progress';

  const handleExport = () => {
    try {
      const now = Date.now();
      const payload = createExportPayload({ decks, flashcards }, now);
      const serialized = serializeExportPayload(payload);
      const fileName = createBackupFileName(now);

      const blob = new Blob([serialized], {
        type: 'application/json;charset=utf-8',
      });
      const objectUrl = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = fileName;
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } finally {
        window.setTimeout(() => {
          URL.revokeObjectURL(objectUrl);
        }, 0);
      }

      setBackupFeedback({
        type: 'success',
        message: `فایل پشتیبان «${fileName}» شامل ${payload.decks.length} مجموعه و ${payload.flashcards.length} کارت دریافت شد.`,
      });
    } catch {
      setBackupFeedback({
        type: 'error',
        message: 'در ساخت یا دانلود فایل پشتیبان خطایی رخ داد.',
      });
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Reset input value immediately so selecting the exact same file again triggers onChange.
    input.value = '';

    if (!file) {
      return;
    }

    const requestId = readRequestIdRef.current + 1;
    readRequestIdRef.current = requestId;
    setIsReadingFile(true);
    setPendingImport(null);
    setBackupFeedback(null);

    let text: string;
    try {
      text = await file.text();
    } catch {
      if (readRequestIdRef.current !== requestId) {
        return;
      }
      setIsReadingFile(false);
      setBackupFeedback({
        type: 'error',
        message:
          'خواندن فایل انتخاب‌شده ممکن نشد. دسترسی فایل را بررسی کنید و دوباره تلاش کنید.',
      });
      return;
    }

    if (readRequestIdRef.current !== requestId) {
      return;
    }

    setIsReadingFile(false);
    const validation = parseBackupJson(text);
    if (!validation.ok) {
      setBackupFeedback({
        type: 'error',
        message: `فایل پشتیبان نامعتبر است و داده‌های فعلی بدون تغییر باقی ماندند: ${validation.error}`,
      });
      return;
    }

    setPendingImport({
      fileName: file.name,
      payload: validation.data,
    });
  };

  const handleConfirmImport = () => {
    if (!pendingImport) {
      return;
    }
    const { fileName, payload } = pendingImport;
    const result = importBackupDataset(payload);
    setPendingImport(null);

    if (!result.ok) {
      setBackupFeedback({
        type: 'error',
        message: `ذخیرهٔ فایل پشتیبان ناموفق بود و داده‌های قبلی حفظ شدند: ${result.error}`,
      });
      return;
    }

    setBackupFeedback({
      type: 'success',
      message: `پشتیبان «${fileName}» با موفقیت وارد شد (${payload.decks.length} مجموعه و ${payload.flashcards.length} کارت). تنظیمات فعلی حفظ شد.`,
    });
  };

  const handleCancelImport = () => {
    setPendingImport(null);
  };

  const buildConfirmDescription = (pending: PendingImport): string => {
    const parts = [
      `فایل «${pending.fileName}» شامل ${pending.payload.decks.length} مجموعه و ${pending.payload.flashcards.length} کارت است.`,
      `با تأیید، داده‌های فعلی (${decks.length} مجموعه و ${flashcards.length} کارت) به‌طور کامل جایگزین می‌شوند.`,
      'تنظیمات فعلی برنامه (واحد روز/دقیقه) حفظ خواهد شد.',
    ];
    if (hasInProgressSession) {
      parts.push(
        'توجه: جلسهٔ مطالعهٔ نیمه‌تمام فعلی نیز با جایگزینی داده‌ها پاک می‌شود.',
      );
    }
    return parts.join(' ');
  };

  return (
    <section className="container stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">تنظیمات</h1>
          <p className="page-subtitle">
            تنظیم واحد زمان‌بندی جعبه‌های لایتنر و مدیریت پشتیبان‌گیری JSON.
          </p>
        </div>
      </header>

      <div className="surface-card stack">
        <div>
          <h2 className="deck-card-title">حالت زمان‌بندی مرور</h2>
          <p className="page-subtitle">
            تغییرات بلافاصله در حافظه محلی ذخیره می‌شوند و روی مرورهای بعدی اعمال
            خواهند شد.
          </p>
        </div>

        <div
          className="settings-options"
          role="radiogroup"
          aria-label="واحد زمان‌بندی مرور"
        >
          {INTERVAL_MODE_OPTIONS.map((option) => {
            const isSelected = settings.intervalUnit === option.value;
            return (
              <label
                key={option.value}
                className={
                  isSelected ? 'setting-option selected' : 'setting-option'
                }
              >
                <input
                  type="radio"
                  name="intervalUnit"
                  value={option.value}
                  checked={isSelected}
                  onChange={() => updateSettings({ intervalUnit: option.value })}
                />
                <span>
                  <span className="setting-option-title">{option.title}</span>
                  <span className="setting-option-desc">
                    {option.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="surface-card stack">
        <div>
          <h2 className="deck-card-title">پشتیبان‌گیری و بازیابی (JSON)</h2>
          <p className="page-subtitle">
            خروجی شامل همهٔ مجموعه‌ها و فلش‌کارت‌ها (عادی و جای خالی همراه با
            وضعیت جعبه و زمان مرور) است. اطلاعات جلسه و تنظیمات وارد فایل
            پشتیبان نمی‌شوند.
          </p>
        </div>

        <div className="backup-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleExport}
          >
            دریافت فایل پشتیبان (JSON)
          </button>

          <div className="backup-import-control">
            <label htmlFor="backup-import-input" className="sr-only">
              انتخاب فایل پشتیبان JSON برای وارد کردن
            </label>
            <input
              ref={fileInputRef}
              id="backup-import-input"
              type="file"
              accept=".json,application/json"
              className="sr-only"
              disabled={isReadingFile}
              onChange={(event) => {
                void handleFileChange(event);
              }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isReadingFile}
              onClick={() => fileInputRef.current?.click()}
            >
              {isReadingFile
                ? 'در حال خواندن فایل...'
                : 'وارد کردن فایل پشتیبان (JSON)'}
            </button>
          </div>
        </div>

        {isReadingFile && (
          <p className="form-hint" role="status" aria-live="polite">
            در حال خواندن و اعتبارسنجی فایل انتخاب‌شده...
          </p>
        )}

        {backupFeedback && (
          <div
            className={
              backupFeedback.type === 'error'
                ? 'error-state backup-feedback'
                : 'success-state backup-feedback'
            }
            role={backupFeedback.type === 'error' ? 'alert' : 'status'}
          >
            {backupFeedback.message}
          </div>
        )}
      </div>

      <div className="surface-card stack">
        <div className="deck-card-header">
          <div>
            <h2 className="deck-card-title">جدول فواصل مرور فعال</h2>
            <p className="page-subtitle">
              واحد فعلی:{' '}
              <strong>
                {settings.intervalUnit === 'minutes'
                  ? 'دقیقه‌ای (آزمایشی)'
                  : 'روزانه (عادی)'}
              </strong>
            </p>
          </div>
          <span
            className={
              settings.intervalUnit === 'minutes'
                ? 'badge badge-warning'
                : 'badge badge-primary'
            }
          >
            {settings.intervalUnit === 'minutes' ? 'حالت آزمایشی' : 'حالت عادی'}
          </span>
        </div>

        <div className="table-scroll">
          <table className="intervals-table">
            <thead>
              <tr>
                <th>شماره جعبه</th>
                <th>فاصله تا مرور بعدی</th>
                <th>قانون پاسخ درست</th>
                <th>قانون پاسخ غلط</th>
              </tr>
            </thead>
            <tbody>
              {LEITNER_BOXES.map((box) => (
                <tr key={box}>
                  <td>جعبه {box}</td>
                  <td>
                    <strong>
                      {LEITNER_INTERVALS[box]} {unitLabel}
                    </strong>
                  </td>
                  <td>
                    {box < 5 ? `انتقال به جعبه ${box + 1}` : 'ماندن در جعبه ۵'}
                  </td>
                  <td>بازگشت به جعبه ۱</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={pendingImport !== null}
        title="تأیید جایگزینی داده‌ها با فایل پشتیبان"
        description={
          pendingImport ? buildConfirmDescription(pendingImport) : ''
        }
        confirmLabel="بله، داده‌ها جایگزین شوند"
        cancelLabel="انصراف"
        danger={true}
        onConfirm={handleConfirmImport}
        onCancel={handleCancelImport}
      />
    </section>
  );
}
