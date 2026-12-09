import { useAppState } from '../context/AppStateContext';
import { LEITNER_INTERVALS } from '../core/leitner';
import { LEITNER_BOXES, type ReviewIntervalUnit } from '../types';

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

export function SettingsPage() {
  const { settings, updateSettings } = useAppState();
  const unitLabel = settings.intervalUnit === 'minutes' ? 'دقیقه' : 'روز';

  return (
    <section className="container stack">
      <header className="page-header">
        <div>
          <h1 className="page-title">تنظیمات</h1>
          <p className="page-subtitle">
            تنظیم واحد زمان‌بندی جعبه‌های لایتنر برای مرور عادی یا آزمایشی.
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
                <td>{box < 5 ? `انتقال به جعبه ${box + 1}` : 'ماندن در جعبه ۵'}</td>
                <td>بازگشت به جعبه ۱</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
