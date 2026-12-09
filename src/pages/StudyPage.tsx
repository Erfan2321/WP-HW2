import { Link, useParams } from 'react-router-dom';

export function StudyPage() {
  const { deckId } = useParams();

  return (
    <section className="container">
      <header className="page-header">
        <h1 className="page-title">جلسه مطالعه</h1>
        <p className="page-subtitle">
          {deckId ? `مرور مجموعه: ${deckId}` : 'مرور کارت‌های سررسید شده'}
        </p>
      </header>
      <div className="empty-state">
        <h2 className="empty-state-title">جلسه مطالعه‌ای آماده نیست</h2>
        <p className="empty-state-text">
          منطق مرور لایتنر، حالت زمان‌دار و ثبت پاسخ در فازهای بعدی پیاده‌سازی می‌شود.
        </p>
        <Link to="/" className="btn btn-primary">
          مشاهده مجموعه‌ها
        </Link>
      </div>
    </section>
  );
}
