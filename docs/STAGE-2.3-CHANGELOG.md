# مرحله ۲.۳ — مدیریت کارکنان و آرایشگران

## APIهای افزوده‌شده
- `GET /api/management/salons/:salonId/employees` فهرست کارکنان سالن
- `POST /api/management/salons/:salonId/employees` افزودن حساب کاربری فعال با نقش `barber` به شعبه سالن
- `PATCH /api/management/salons/:salonId/employees/:employeeId` ویرایش پروفایل و شعبه
- `PATCH /api/management/salons/:salonId/employees/:employeeId/status` فعال/غیرفعال‌سازی پروفایل
- `GET /api/management/salons/:salonId/employees/:employeeId/services` مشاهده خدمات و تعرفه‌های آرایشگر
- `PUT /api/management/salons/:salonId/employees/:employeeId/services` ثبت/به‌روزرسانی گروهی خدمات، قیمت و مدت
- `GET /api/management/salons/:salonId/employees/:employeeId/working-hours` مشاهده برنامه هفتگی
- `PUT /api/management/salons/:salonId/employees/:employeeId/working-hours` ذخیره برنامه هفت روز هفته

## کنترل‌ها
- همه مسیرها فقط برای نقش‌های مجاز مدیریت و مالکیت سالن اجرا می‌شوند.
- حساب کاربری باید از قبل وجود داشته، فعال و دارای نقش `barber` باشد؛ ایجاد حساب و ارسال دعوت هنوز در این مرحله پیاده‌سازی نشده است.
- شعبه و خدمات باید متعلق به همان سالن باشند.
- قیمت و مدت خدمت در جدول `employee_services` و مستقل برای هر آرایشگر نگهداری می‌شود.
- تغییرات مهم در `audit_logs` ثبت می‌شوند.
- برنامه هفتگی باید شامل دقیقاً هفت روز بدون تکرار باشد.

## محدودیت شناخته‌شده
این مرحله API سمت سرور را فراهم می‌کند؛ رابط گرافیکی مدیریت کارکنان هنوز ساخته نشده و اتصال واقعی PostgreSQL باید در محیط نصب‌شده آزمایش شود.
