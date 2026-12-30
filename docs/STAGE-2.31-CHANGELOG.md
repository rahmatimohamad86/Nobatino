# مرحله ۲.۳۱ — پرداخت زرین‌پال و صفحه آغازین

- سرویس مرکزی زرین‌پال REST API v4 برای پرداخت نوبت و اشتراک اضافه شد.
- آدرس API و صفحه StartPay از منطق Routeها جدا و قابل تنظیم شدند.
- خطاهای شبکه/مهلت پاسخ به‌عنوان وضعیت موقت مدیریت می‌شوند؛ پرداخت در وضعیت مبهم، بدون Verify موفق به paid تبدیل نمی‌شود.
- پرداخت‌های در انتظار با Authority ذخیره‌شده قابل ازسرگیری هستند.
- برای پرداخت‌های نوبت، اطلاعات تماس ثبت‌شده مشتری به‌صورت metadata اختیاری ارسال می‌شود.
- مانده قابل پرداخت در پروفایل پس از کسر مبالغ paid و pending نمایش داده می‌شود و دکمه ادامه پرداخت برای تراکنش pending اضافه شد.
- callback موفق به پروفایل مشتری و همان نوبت هدایت می‌شود.
- صفحه نتیجه پرداخت با طراحی هماهنگ با آبی کاربنی و سبز یشمی به‌روزرسانی شد.
- صفحه اول با CTA شروع رزرو، تصاویر زنانه/مردانه، کارت‌های ویترینی و توضیح سه گام رزرو بازطراحی شد.
- بخش مزیت‌های صفحه آغازین هنگام ورود به جریان رزرو مخفی می‌شود.
- پایگاه داده تغییر ساختاری جدیدی ندارد.


### Final hardening and homepage polish

- Appointment payment attempts older than 30 minutes are excluded from the customer's pending balance when the appointment list is loaded.
- Production callback URLs now require a public HTTPS `APP_ORIGIN`; sandbox continues to permit localhost.
- Subscription payment requests lock their payment row while requesting and saving the gateway authority, avoiding duplicate authorities caused by rapid repeated clicks.
- Gateway response codes are normalized to numbers before validation.
- Homepage hero now includes a glass booking-flow preview and more expressive carbon-blue / jade salon selection cards.
- Service worker cache updated to `nobatino-shell-v16`.
