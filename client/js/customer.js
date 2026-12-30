(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const authPanel = $('#authPanel'), appointmentsPanel = $('#appointmentsPanel');
  let allAppointments = [];
  let activePaymentFilter = 'all';
  let searchTerm = '';

  const message = (text, success = false) => {
    const el = $('#authMessage');
    el.textContent = text;
    el.classList.toggle('success', success);
  };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = value => `${new Intl.NumberFormat('fa-IR').format(Number(value || 0))} تومان`;
  const number = value => new Intl.NumberFormat('fa-IR').format(Number(value || 0));
  const dateLabel = value => new Intl.DateTimeFormat('fa-IR-u-ca-persian', {dateStyle:'long',timeStyle:'short',timeZone:'Asia/Tehran'}).format(new Date(value));
  const dateOnly = value => new Intl.DateTimeFormat('fa-IR-u-ca-persian', {weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Tehran'}).format(new Date(value));
  const timeOnly = value => new Intl.DateTimeFormat('fa-IR', {hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tehran'}).format(new Date(value));
  const statusText = {pending:'در انتظار تأیید سالن',confirmed:'نوبت تأیید شده',rejected:'درخواست رد شده',cancelled:'نوبت لغو شده',completed:'خدمت انجام شده',no_show:'عدم مراجعه'};
  const paymentText = {paid:'تسویه کامل',unpaid:'پرداخت نشده',partial:'پرداخت ناقص',processing:'در انتظار تأیید درگاه'};
  const paymentIcons = {paid:'✓',unpaid:'!',partial:'◐',processing:'◷'};

  async function api(url, options = {}) {
    const response = await fetch(`/api${url}`, {credentials:'same-origin',headers:{'Content-Type':'application/json'},...options});
    const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || 'ارتباط با سامانه برقرار نشد.');
    return body;
  }

  function showAuth(tab = 'login') {
    authPanel.classList.remove('hidden');
    appointmentsPanel.classList.add('hidden');
    $$('[data-auth-tab]').forEach(button => button.classList.toggle('active', button.dataset.authTab === tab));
    $('#loginForm').classList.toggle('hidden', tab !== 'login');
    $('#registerForm').classList.toggle('hidden', tab !== 'register');
    message('');
  }

  function getPaymentState(item) {
    if (['paid','unpaid','partial','processing'].includes(item.paymentState)) return item.paymentState;
    const total = Math.max(0, Number(item.totalToman || 0));
    const paid = Math.max(0, Number(item.paidToman || 0));
    const pending = Math.max(0, Number(item.pendingToman || 0));
    if (total > 0 && paid >= total) return 'paid';
    if (pending > 0) return 'processing';
    if (paid > 0) return 'partial';
    return 'unpaid';
  }

  function getOutstanding(item) {
    if (Number.isFinite(Number(item.outstandingToman))) return Math.max(0, Number(item.outstandingToman));
    return Math.max(0, Number(item.totalToman || 0) - Number(item.paidToman || 0));
  }

  function renderCustomerSpotlight(appointments) {
    const host = $('#customerNextAppointment');
    if (!host) return;
    const now = Date.now();
    const next = appointments
      .filter(item => new Date(item.startsAt).getTime() >= now && !['cancelled','rejected','completed','no_show'].includes(item.status))
      .sort((a,b) => new Date(a.startsAt)-new Date(b.startsAt))[0];
    if (!next) {
      host.innerHTML = `<div class="customer-next-ticket-empty"><span>✧</span><b>برای تجربه بعدی آماده‌ای؟</b><small>هنوز نوبت آینده‌ای ثبت نشده است. اولین قرار خودت را انتخاب کن.</small><a href="/" class="customer-next-cta">شروع رزرو <i>←</i></a></div>`;
      return;
    }
    const state = getPaymentState(next);
    const services = (next.services||[]).map(item=>item.name).filter(Boolean).slice(0,3);
    const paid = Number(next.paidToman||0), total = Number(next.totalToman||0);
    host.innerHTML = `<div class="customer-next-ticket-top"><span>نزدیک‌ترین نوبت شما</span><b class="customer-next-state ${state}">${paymentText[state]}</b></div>
      <div class="customer-next-ticket-body"><div class="customer-next-date"><strong>${esc(new Intl.DateTimeFormat('fa-IR-u-ca-persian',{day:'numeric',month:'long',timeZone:'Asia/Tehran'}).format(new Date(next.startsAt)))}</strong><small>${esc(new Intl.DateTimeFormat('fa-IR-u-ca-persian',{weekday:'long',timeZone:'Asia/Tehran'}).format(new Date(next.startsAt)))}</small></div>
      <div class="customer-next-detail"><b>${esc(next.salonName||'سالن انتخابی')}</b><span>${esc(next.branchName||'')} · ${esc(next.employeeName||'آرایشگر')}</span><small>${esc(services.join('، ')||'خدمات ثبت‌شده')}</small></div></div>
      <div class="customer-next-ticket-bottom"><div><small>ساعت حضور</small><strong>${esc(timeOnly(next.startsAt))}</strong></div><div><small>مبلغ نوبت</small><strong>${money(total)}</strong></div><div><small>پرداخت موفق</small><strong>${money(paid)}</strong></div></div>
      <a href="#appointmentList" class="customer-next-open">جزئیات و فاکتور نوبت <i>←</i></a>`;
  }

  function renderCustomerActivity(appointments) {
    const host = $('#customerActivityFeed');
    if (!host) return;
    const rows = appointments.flatMap(item => (item.payments||[]).map(payment => ({...payment, salonName:item.salonName, appointmentId:item.id})))
      .sort((a,b)=>new Date(b.paidAt||b.createdAt||0)-new Date(a.paidAt||a.createdAt||0)).slice(0,5);
    const labels = {paid:'پرداخت موفق',pending:'در انتظار تأیید',failed:'پرداخت ناموفق',refunded:'بازپرداخت'};
    const symbols = {paid:'✓',pending:'◷',failed:'!',refunded:'↩'};
    if (!rows.length) {
      host.innerHTML = `<div class="customer-activity-empty"><span>✧</span><b>هنوز تراکنشی ثبت نشده است</b><small>پس از ثبت اولین نوبت یا پرداخت، تاریخچه فعالیت اینجا نمایش داده می‌شود.</small></div>`;
      return;
    }
    host.innerHTML = rows.map(row=>`<div class="customer-activity-row activity-${esc(row.status)}"><span class="customer-activity-symbol">${symbols[row.status]||'•'}</span><div><b>${labels[row.status]||'رویداد پرداخت'}</b><small>${esc(row.salonName||'نوبتینو')} · ${esc(dateLabel(row.paidAt||row.createdAt))}</small></div><strong>${money(row.amountToman)}</strong></div>`).join('');
  }

  function renderSummary(appointments) {
    const now = Date.now();
    const upcoming = appointments.filter(item => new Date(item.startsAt).getTime() >= now && !['cancelled','rejected','completed','no_show'].includes(item.status)).length;
    const paidAmount = appointments.reduce((sum, item) => sum + Math.max(0, Number(item.paidToman || 0)), 0);
    const dueAmount = appointments.reduce((sum, item) => sum + getOutstanding(item), 0);
    const settledCount = appointments.filter(item => getPaymentState(item) === 'paid').length;
    $('#customerSummary').innerHTML = `
      <article class="customer-summary-card summary-total"><span>▦</span><small>همه نوبت‌ها</small><strong>${number(appointments.length)}</strong><em>تعداد رزروهای ثبت‌شده</em></article>
      <article class="customer-summary-card summary-upcoming"><span>◷</span><small>نوبت‌های پیش‌رو</small><strong>${number(upcoming)}</strong><em>قرارهای آینده شما</em></article>
      <article class="customer-summary-card summary-paid"><span>✓</span><small>مجموع پرداخت موفق</small><strong>${money(paidAmount)}</strong><em>${number(settledCount)} نوبت تسویه‌شده</em></article>
      <article class="customer-summary-card summary-due"><span>◈</span><small>مانده کل حساب</small><strong>${money(dueAmount)}</strong><em>شامل پرداخت‌های در انتظار تأیید</em></article>`;
    renderCustomerSpotlight(appointments);
    renderCustomerActivity(appointments);
    const counts = {
      all: appointments.length,
      paid: appointments.filter(item => getPaymentState(item) === 'paid').length,
      unpaid: appointments.filter(item => getPaymentState(item) === 'unpaid').length,
      partial: appointments.filter(item => getPaymentState(item) === 'partial').length,
      processing: appointments.filter(item => getPaymentState(item) === 'processing').length
    };
    Object.entries(counts).forEach(([key, count]) => {
      const target = $(`[data-filter-count="${key}"]`);
      if (target) target.textContent = number(count);
    });
  }

  function renderReceipt(item) {
    if (!item) return;
    const panel = $('#receiptPanel');
    panel.classList.remove('hidden');
    const serviceRows = (item.services || []).map(service => `<tr><td>${esc(service.name)}</td><td>${money(service.priceToman)}</td></tr>`).join('');
    const payments = item.payments || [];
    const remaining = Math.max(0, Number(item.remainingToman ?? (Number(item.totalToman || 0) - Number(item.paidToman || 0) - Number(item.pendingToman || 0))));
    panel.innerHTML = `
      <div class="receipt-head"><div class="receipt-brand-lockup"><img src="/assets/logo.svg" alt="لوگوی نوبتینو"><span><strong>نوبتینو</strong><small>زیبایی، دقیق سرِ وقت</small></span></div><div class="receipt-document-title"><span class="step-kicker">CUSTOMER INVOICE</span><h3>صورتحساب نوبت</h3><small>شناسه نوبت: <bdi>${esc(item.id.slice(0,8).toUpperCase())}</bdi></small></div><div class="receipt-actions"><button type="button" class="secondary-button" id="printReceipt">چاپ فاکتور</button><button type="button" class="receipt-close" id="closeReceipt" aria-label="بستن">×</button></div></div>
      <div class="receipt-parties"><div><small>سالن و شعبه</small><strong>${esc(item.salonName)}</strong><span>${esc(item.branchName || '—')}</span></div><div><small>آرایشگر</small><strong>${esc(item.employeeName || '—')}</strong><span>${esc(dateLabel(item.startsAt))}</span></div><div><small>نام مشتری</small><strong>${esc(item.customerName || '—')}</strong><span>${esc(item.customerPhone || '—')}</span></div></div>
      <div class="receipt-table-wrap"><table class="receipt-line-table"><thead><tr><th>شرح خدمت</th><th>مبلغ</th></tr></thead><tbody>${serviceRows || '<tr><td>خدمات ثبت‌شده</td><td>—</td></tr>'}</tbody></table></div>
      <div class="receipt-totals"><div><span>مبلغ کل</span><strong>${money(item.totalToman)}</strong></div><div><span>پرداخت موفق</span><strong class="receipt-paid">${money(item.paidToman)}</strong></div>${Number(item.pendingToman || 0) > 0 ? `<div><span>در انتظار تأیید درگاه</span><strong>${money(item.pendingToman)}</strong></div>` : ''}<div class="receipt-total-due"><span>مانده قابل پرداخت</span><strong>${money(remaining)}</strong></div></div>
      <h4>سوابق تراکنش‌ها</h4>${payments.length ? `<div class="receipt-payments">${payments.map(pay => `<div><span>${esc(({paid:'پرداخت موفق',pending:'در انتظار تأیید',failed:'ناموفق'})[pay.status] || pay.status)} · ${esc(dateLabel(pay.paidAt || pay.createdAt))}</span><strong>${money(pay.amountToman)}</strong><small>${pay.reference ? `کد پیگیری: ${esc(pay.reference)}` : 'کد پیگیری پس از تأیید درگاه ثبت می‌شود.'}</small></div>`).join('')}</div>` : '<p class="empty-state">برای این نوبت هنوز تراکنشی ثبت نشده است.</p>'}
      <p class="receipt-footnote">این صورتحساب بر اساس اطلاعات ثبت‌شده در سامانه نوبتینو صادر شده است.</p>`;
    $('#printReceipt').addEventListener('click', () => window.print());
    $('#closeReceipt').addEventListener('click', () => panel.classList.add('hidden'));
    panel.scrollIntoView({behavior:'smooth',block:'nearest'});
  }

  function appointmentMatchesSearch(item) {
    if (!searchTerm) return true;
    const services = (item.services || []).map(service => service.name).join(' ');
    const haystack = [item.salonName,item.branchName,item.employeeName,services,item.id].join(' ').toLocaleLowerCase('fa');
    return haystack.includes(searchTerm);
  }

  function appointmentCard(item) {
    const paymentState = getPaymentState(item);
    const total = Math.max(0, Number(item.totalToman || 0));
    const paid = Math.max(0, Number(item.paidToman || 0));
    const pending = Math.max(0, Number(item.pendingToman || 0));
    const remaining = Math.max(0, Number(item.remainingToman ?? (total - paid - pending)));
    const outstanding = getOutstanding(item);
    const paidPercent = Math.min(100, Math.max(0, Number(item.paidPercent ?? (total ? Math.round((paid / total) * 100) : 0))));
    const isPayable = !['cancelled','rejected'].includes(item.status) && outstanding > 0;
    const serviceMarkup = (item.services || []).map(service => `<span class="booking-service-chip"><b>${esc(service.name)}</b><small>${money(service.priceToman)}</small></span>`).join('');
    const pendingPayAction = pending > 0 && isPayable
      ? `<button type="button" class="pay-button" data-pay-id="${esc(item.id)}" data-pay-amount="${pending}" data-resume-payment="true">ادامه پرداخت درگاه · ${money(pending)}</button>` : '';
    const remainingPayAction = remaining > 0 && isPayable
      ? `<button type="button" class="pay-button" data-pay-id="${esc(item.id)}" data-remaining="${remaining}">${paid > 0 ? 'پرداخت مانده' : 'پرداخت نوبت'} · ${money(remaining)}</button>` : '';
    const cancelAction = item.status === 'pending' && new Date(item.startsAt) > new Date()
      ? `<button type="button" class="cancel-booking-button" data-cancel-id="${esc(item.id)}">لغو درخواست</button>` : '';
    const appointmentStatus = statusText[item.status] || item.status || 'ثبت‌شده';
    return `<article class="appointment-card customer-booking-card payment-${paymentState}" data-appointment-id="${esc(item.id)}" data-payment-state="${paymentState}">
      <div class="booking-card-topline"><div class="booking-salon-mark" aria-hidden="true">ن</div><div class="booking-salon-title"><span>رزرو در نوبتینو</span><h3>${esc(item.salonName)}</h3><small>${esc(item.branchName || 'شعبه ثبت‌نشده')} <i>•</i> ${esc(item.employeeName || 'آرایشگر ثبت‌نشده')}</small></div><div class="booking-card-badges"><span class="appointment-status ${esc(item.status)}">${esc(appointmentStatus)}</span><span class="customer-payment-badge ${paymentState}"><i>${paymentIcons[paymentState]}</i>${paymentText[paymentState]}</span></div></div>
      <div class="booking-date-ribbon"><div class="booking-date-icon" aria-hidden="true">▦</div><div><small>زمان نوبت</small><strong>${esc(dateOnly(item.startsAt))}</strong><span>${esc(timeOnly(item.startsAt))} <i>تا</i> ${esc(timeOnly(item.endsAt))}</span></div><div class="booking-code"><small>کد نوبت</small><bdi>${esc(item.id.slice(0,8).toUpperCase())}</bdi></div></div>
      <div class="booking-services-list">${serviceMarkup || '<span class="booking-service-chip"><b>جزئیات خدمت در دسترس نیست</b></span>'}</div>
      ${item.customerNote ? `<div class="appointment-customer-note">یادداشت شما: ${esc(item.customerNote)}</div>` : ''}
      <div class="booking-financial-box"><div class="booking-financial-heading"><strong>خلاصه مالی نوبت</strong><span>${number(paidPercent)}٪ پرداخت موفق</span></div><div class="booking-payment-progress" role="progressbar" aria-label="درصد پرداخت موفق" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${paidPercent}"><span style="width:${paidPercent}%"></span></div><div class="booking-financial-values"><div><small>مبلغ کل</small><strong>${money(total)}</strong></div><div><small>پرداخت موفق</small><strong class="is-paid">${money(paid)}</strong></div><div><small>${pending > 0 ? 'در انتظار درگاه' : 'مانده قابل پرداخت'}</small><strong class="is-due">${money(pending > 0 ? pending : remaining)}</strong></div></div>${pending > 0 && remaining > 0 ? `<div class="booking-pending-note">علاوه بر مبلغ در انتظار تأیید، ${money(remaining)} نیز از مانده حساب باقی است.</div>` : ''}</div>
      <div class="appointment-actions customer-payment-actions"><button type="button" class="invoice-button" data-receipt-id="${esc(item.id)}">مشاهده فاکتور</button>${pendingPayAction}${remainingPayAction}${cancelAction}</div>
    </article>`;
  }

  function renderAppointments() {
    const list = $('#appointmentList');
    const filtered = allAppointments.filter(item => {
      const state = getPaymentState(item);
      return (activePaymentFilter === 'all' || state === activePaymentFilter) && appointmentMatchesSearch(item);
    });
    $$('#appointmentFilters [data-payment-filter]').forEach(button => button.classList.toggle('active', button.dataset.paymentFilter === activePaymentFilter));
    const filterLabel = ({all:'همه نوبت‌ها',paid:'نوبت‌های تسویه‌شده',unpaid:'نوبت‌های پرداخت‌نشده',partial:'نوبت‌های دارای پرداخت ناقص',processing:'پرداخت‌های در انتظار تأیید درگاه'})[activePaymentFilter];
    $('#appointmentResultCount').textContent = `${filterLabel} · ${number(filtered.length)} مورد`;
    if (!filtered.length) {
      const noAppointments = allAppointments.length === 0;
      list.innerHTML = `<div class="customer-empty-state"><span>${noAppointments ? '✦' : '⌕'}</span><strong>${noAppointments ? 'هنوز نوبتی ثبت نشده است' : 'موردی در این بخش پیدا نشد'}</strong><p>${noAppointments ? 'اولین نوبت خود را ثبت کنید تا جزئیات رزرو و پرداخت اینجا نمایش داده شود.' : (searchTerm ? 'عبارت جست‌وجو را تغییر دهید یا فیلتر دیگری انتخاب کنید.' : 'در این دسته‌بندی موردی برای نمایش وجود ندارد.')}</p>${noAppointments ? '<a href="/" class="primary-button">رزرو اولین نوبت</a>' : ''}</div>`;
      return;
    }
    list.innerHTML = filtered.map(appointmentCard).join('');
    $$('[data-receipt-id]').forEach(button => button.addEventListener('click', () => renderReceipt(allAppointments.find(item => item.id === button.dataset.receiptId))));
    $$('[data-pay-id]').forEach(button => button.addEventListener('click', async () => {
      const remainingAmount = Number(button.dataset.remaining || button.dataset.payAmount || 0);
      const isResume = button.dataset.resumePayment === 'true';
      const raw = isResume ? String(remainingAmount) : prompt(`مبلغ پرداخت به تومان را وارد کنید.\nمانده قابل پرداخت: ${new Intl.NumberFormat('fa-IR').format(remainingAmount)}`, String(remainingAmount));
      if (raw === null) return;
      const amount = Number(String(raw).replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)).replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit)).replace(/[٬,\s]/g,''));
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > remainingAmount) { alert('مبلغ باید عدد صحیح، بیشتر از صفر و حداکثر برابر مبلغ قابل پرداخت باشد.'); return; }
      button.disabled = true;
      try {
        const result = await api(`/appointments/${button.dataset.payId}/payments/zarinpal/request`, {method:'POST',body:JSON.stringify({amountToman:amount})});
        window.location.assign(result.paymentUrl);
      } catch (error) { alert(error.message); button.disabled = false; }
    }));
    $$('[data-cancel-id]').forEach(button => button.addEventListener('click', async () => {
      if (!confirm('درخواست لغو این نوبت ثبت شود؟')) return;
      button.disabled = true;
      try { await api(`/appointments/${button.dataset.cancelId}/cancel`, {method:'POST',body:'{}'}); await loadAppointments(); }
      catch (error) { alert(error.message); button.disabled = false; }
    }));
  }

  async function loadAppointments() {
    const data = await api('/appointments/mine');
    $('#receiptPanel').classList.add('hidden');
    allAppointments = (data.appointments || []).slice().sort((a,b) => {
      const now = Date.now();
      const aFuture = new Date(a.startsAt).getTime() >= now && !['cancelled','rejected','completed','no_show'].includes(a.status);
      const bFuture = new Date(b.startsAt).getTime() >= now && !['cancelled','rejected','completed','no_show'].includes(b.status);
      if (aFuture !== bFuture) return aFuture ? -1 : 1;
      return aFuture ? new Date(a.startsAt) - new Date(b.startsAt) : new Date(b.startsAt) - new Date(a.startsAt);
    });
    renderSummary(allAppointments);
    renderAppointments();
  }

  async function openAccount() {
    let user;
    try { ({user} = await api('/auth/me')); }
    catch (error) { showAuth('login'); message(error.message || 'برای مشاهده پروفایل وارد حساب شوید.'); return; }
    const roleDestinations = {owner:'/owner-subscriptions.html',salon_manager:'/manager.html',barber:'/barber.html'};
    if (roleDestinations[user.role]) { window.location.replace(roleDestinations[user.role]); return; }
    if (user.role !== 'customer') { showAuth('login'); message('این حساب به پنل مشتری دسترسی ندارد.'); return; }
    $('#customerName').textContent = user.fullName;
    $('#customerAvatar').textContent = String(user.fullName || 'ن').trim().charAt(0) || 'ن';
    $('#customerContact').textContent = [user.username,user.email || user.phone].filter(Boolean).join(' · ');
    $('.customer-intro')?.classList.add('hidden');
    authPanel.classList.add('hidden');
    appointmentsPanel.classList.remove('hidden');
    try {
      await loadAppointments();
      const targetAppointment = new URLSearchParams(window.location.search).get('appointment');
      if (targetAppointment) {
        const card = [...document.querySelectorAll('[data-appointment-id]')].find(item => item.dataset.appointmentId === targetAppointment);
        if (card) { card.classList.add('appointment-card-highlight'); window.setTimeout(() => card.scrollIntoView({behavior:'smooth',block:'center'}),120); }
        else {
          const info = document.createElement('div');
          info.className = 'account-inline-note';
          info.textContent = 'این نوبت با حساب فعلی پیوند نشده است. برای نمایش نوبت‌های بعدی، هنگام رزرو با همین حساب وارد باشید.';
          $('#appointmentList').prepend(info);
        }
      }
    } catch (error) {
      $('#appointmentList').innerHTML = `<div class="empty-state account-load-error">${esc(error.message)}<button type="button" id="retryAppointments">تلاش دوباره</button></div>`;
      $('#retryAppointments')?.addEventListener('click', () => loadAppointments().catch(() => {}));
    }
  }

  $('#loginForm').addEventListener('submit', async event => {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    try { await api('/auth/login',{method:'POST',body:JSON.stringify(data)}); await openAccount(); }
    catch (error) { message(error.message); }
  });
  $('#registerForm').addEventListener('submit', async event => {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    try { await api('/auth/register',{method:'POST',body:JSON.stringify(data)}); await openAccount(); }
    catch (error) { message(error.message); }
  });
  $$('[data-auth-tab]').forEach(button => button.addEventListener('click', () => showAuth(button.dataset.authTab)));
  $('#logoutButton').addEventListener('click', async () => { try { await api('/auth/logout',{method:'POST',body:'{}'}); } finally { showAuth('login'); } });
  $('#refreshButton').addEventListener('click', () => loadAppointments().catch(error => alert(error.message)));
  $$('[data-payment-filter]').forEach(button => button.addEventListener('click', () => { activePaymentFilter = button.dataset.paymentFilter; renderAppointments(); }));
  $$('[data-customer-shortcut]').forEach(button => button.addEventListener('click', () => { activePaymentFilter = button.dataset.customerShortcut === 'all' ? 'all' : 'unpaid'; renderAppointments(); $('#appointmentList').scrollIntoView({behavior:'smooth',block:'start'}); }));
  $('#appointmentSearch').addEventListener('input', event => { searchTerm = event.target.value.trim().toLocaleLowerCase('fa'); renderAppointments(); });
  openAccount();
})();
