import { Link, useParams } from 'react-router-dom';

export function DeckCardsPage() {
  const { deckId } = useParams();

  return (
    <section className="container">
      <header className="page-header">
        <h1 className="page-title">فلش‌کارت‌های مجموعه</h1>
        <p className="page-subtitle">شناسه مجموعه: {deckId ?? 'نامشخص'}</p>
      </header>
      <div className="empty-state">
        <h2 className="empty-state-title">کارتی در این مجموعه وجود ندارد</h2>
        <p className="empty-state-text">
          امکان افزودن و ویرایش کارت‌های عادی و جای خالی در فازهای بعدی اضافه می‌شود.
        </p>
        <Link to="/" className="btn btn-primary">
          بازگشت به مجموعه‌ها
        </Link>
      </div>
    </section>
  );
}
