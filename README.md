# جعبه لایتنر (Leitner Box)

اپلیکیشن سمت کاربر برای مرور فلش‌کارت با سیستم لایتنر (React + TypeScript + `LocalStorage`).

## مستندات پروژه
- [PRD.md](./PRD.md) — شرح کارکرد، معیارهای اتمام (DoD) و محدوده پروژه
- [AGENTS.md](./AGENTS.md) — قوانین معماری، پشته فنی و نکات پیاده‌سازی

## نحوه اجرا
```bash
pnpm install
pnpm dev
```

سایر دستورات:
- `pnpm typecheck` — بررسی خطاهای تایپ TypeScript بدون تولید خروجی بیلد
- `pnpm build` — بررسی تایپ‌ها و ساخت نسخه نهایی در `dist/`

## وابستگی‌های نصب‌شده
- `react-router-dom` — مدیریت ناوبری سمت کاربر بین ۵ صفحه اصلی و مسیر fallback