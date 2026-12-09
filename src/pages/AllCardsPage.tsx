export function AllCardsPage() {
  return (
    <section className="container">
      <header className="page-header">
        <h1 className="page-title">همه کارت‌ها</h1>
        <p className="page-subtitle">جست‌وجو، فیلتر و ورود/خروج JSON</p>
      </header>
      <div className="empty-state">
        <h2 className="empty-state-title">فهرست کارت‌ها خالی است</h2>
        <p className="empty-state-text">
          جست‌وجو، فیلتر وضعیت مرور و مدیریت فایل JSON در فازهای بعدی اضافه می‌شود.
        </p>
      </div>
    </section>
  );
}
