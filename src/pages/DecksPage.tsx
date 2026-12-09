export function DecksPage() {
  return (
    <section className="container">
      <header className="page-header">
        <h1 className="page-title">مجموعه‌ها</h1>
        <p className="page-subtitle">مدیریت دسته‌بندی فلش‌کارت‌ها</p>
      </header>
      <div className="empty-state">
        <h2 className="empty-state-title">هنوز مجموعه‌ای ساخته نشده است</h2>
        <p className="empty-state-text">
          در فازهای بعدی امکان ساخت و مدیریت مجموعه‌ها در این بخش قرار می‌گیرد.
        </p>
      </div>
    </section>
  );
}
