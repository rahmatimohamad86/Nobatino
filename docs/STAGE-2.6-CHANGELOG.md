# مرحله ۲.۶ — پنل مشتری

## افزوده‌شده
- صفحه `client/customer.html` برای ورود و ثبت‌نام مشتری
- نمایش اطلاعات حساب و تاریخچه نوبت‌های متصل به حساب
- نمایش وضعیت، زمان، سالن، آرایشگر، خدمات و مبلغ هر نوبت
- لغو درخواست فقط در وضعیت `pending` و فقط برای مالک همان حساب؛ نوبت باید در آینده باشد
- ثبت رویداد لغو در `audit_logs`
- لینک «حساب من» در صفحه اصلی

## محدودیت‌های باقی‌مانده
- نوبت مهمان به حساب کاربری متصل نمی‌شود؛ چون هنگام رزرو بدون ورود، `customer_user_id` خالی است.
- بازیابی رمز عبور و تأیید شماره/ایمیل هنوز پیاده‌سازی نشده است.
- لغو نوبت تأییدشده از پنل مشتری عمداً فعال نیست و باید سیاست لغو سالن تعریف شود.
- اتصال واقعی PostgreSQL و آزمون گردش end-to-end در محیط واقعی باقی است.

## Stage 2.7 — Booking engine hardening
- Added per-employee PostgreSQL transaction advisory locking before availability validation during booking creation.
- Retained the PostgreSQL GiST exclusion constraint on active (`pending`, `confirmed`) appointments as the final concurrent-overlap guarantee.
- Added customer rescheduling for future pending appointments only. New times are validated against the employee's weekly schedule, time off, existing appointments, and service duration; original service and price snapshots remain unchanged.
- Added audit logging for customer rescheduling and localized conflict responses for PostgreSQL exclusion violations.
- Cancellation policy remains intentionally conservative: customers can cancel only future pending requests; confirmed appointments are not silently cancelled through this endpoint.
- Live PostgreSQL integration/concurrency tests still require a configured database and were not claimed as executed in this build.
