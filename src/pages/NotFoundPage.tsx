import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <section className="container">
      <div className="empty-state">
        <h1 className="empty-state-title">صفحه مورد نظر یافت نشد</h1>
        <p className="empty-state-text">
          آدرس واردشده وجود ندارد یا جابه‌جا شده است.
        </p>
        <Link to="/" className="btn btn-primary">
          بازگشت به مجموعه‌ها
        </Link>
      </div>
    </section>
  );
}
