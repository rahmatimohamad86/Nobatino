(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const state = { user: null, appointments: [], notifications: [], view: 'overview' };
  const statusText = {
    pending: 'در انتظار تأیید', confirmed: 'تأیید شده', rejected: 'رد شده',
    cancelled: 'لغو شده', completed: 'انجام شده', no_show: 'عدم مراجعه'
  };
  const statusLabels = { paid: 'پرداخت موفق', pending: 'در انتظار پرداخت', failed: 'ناموفق', refunded: 'بازپرداخت‌شده' };
  const money = value => `${new Intl.NumberFormat('fa-IR').format(Number(value || 0))} تومان`;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const dateLabel = value => new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Tehran'
  }).format(new Date(value));
  const genderLabel = gender => gender === 'female' ? 'زن' : gender === 'male' ? 'مرد' : 'ثبت نشده';

  async function api(url, options = {}) {
    const response = await fetch(`/api${url}`, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || 'ارتباط با سامانه برقرار نشد.');
    return body;
  }

  function setMessage(element, text, success = false) {
    element.textContent = text;
    element.classList.toggle('success', success);
  }

  function showAuth(tab = 'login') {
    $('#authPanel').classList.remove('hidden');
    $('#dashboardPanel').classList.add('hidden');
    $$('[data-auth-tab]').forEach(button => button.classList.toggle('active', button.dataset.authTab === tab));
    $('#loginForm').classList.toggle('hidden', tab !== 'login');
    $('#registerForm').classList.toggle('hidden', tab !== 'register');
    setMessage($('#authMessage'), '');
  }

  function showView(view) {
    state.view = view;
    $$('[data-panel]').forEach(panel => panel.classList.toggle('hidden', panel.dataset.panel !== view));
    $$('[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  }

  function splitAppointments() {
    const now = Date.now();
    const finalStatuses = new Set(['rejected', 'cancelled', 'completed', 'no_show']);
    const upcoming = state.appointments.filter(item => !finalStatuses.has(item.status) && new Date(item.startsAt).getTime() >= now);
    const history = state.appointments.filter(item => finalStatuses.has(item.status) || new Date(item.startsAt).getTime() < now);
    return { upcoming, history };
  }

  function paymentStatus(status) { return statusLabels[status] || status || 'نامشخص'; }

  function renderAppointmentCard(item) {
    const services = (item.services || []).map(service => {
      const min = Number(service.priceToman || 0);
      if (service.priceMode === 'consultation') return `${esc(service.name)} (پس از مشاوره)`;
      if (service.priceMode === 'approximate') return `${esc(service.name)} (${money(min)} تا ${money(service.priceMaxToman ?? min)} · تقریبی)`;
      return `${esc(service.name)} (${money(min)})`;
    }).join('، ');
    const canCancel = item.status === 'pending' && new Date(item.startsAt) > new Date();
    const priceAwaiting = item.pricingRequiresConfirmation && item.priceConfirmationStatus === 'awaiting_customer';
    const canPay = Number(item.remainingToman) > 0 && !['cancelled', 'rejected'].includes(item.status)
      && (!item.pricingRequiresConfirmation || item.priceConfirmationStatus === 'confirmed');
    let priceSummary = `مبلغ کل: ${money(item.totalToman)}`;
    if (item.pricingRequiresConfirmation && item.priceConfirmationStatus === 'not_set') {
      priceSummary = item.hasConsultationPrice
        ? 'قیمت تقریبی است؛ مبلغ نهایی پس از مشاوره اعلام می‌شود.'
        : `برآورد اولیه: ${money(item.totalToman)} تا ${money(item.estimatedMaxToman ?? item.totalToman)} · قیمت‌ها تقریبی هستند`;
    } else if (priceAwaiting) {
      priceSummary = `مبلغ نهایی پیشنهادی آرایشگر: ${money(item.finalTotalToman)}`;
    } else if (item.priceConfirmationStatus === 'confirmed') {
      priceSummary = `مبلغ نهایی تأییدشده: ${money(item.totalToman)}`;
    }
    return `<article class="appointment-card" data-appointment-card="${esc(item.id)}">
      <div class="appointment-card-head"><strong>${esc(item.salonName)}</strong><span class="appointment-status ${esc(item.status)}">${statusText[item.status] || esc(item.status)}</span></div>
      <div class="appointment-meta">
        <span>تاریخ: ${esc(dateLabel(item.startsAt))}</span><span>آرایشگر: ${esc(item.employeeName)}</span>
        <span>${priceSummary}</span><span>پرداخت‌شده: ${money(item.paidToman)}</span>
        <span>مانده: ${money(item.remainingToman)}</span><span>کد پیگیری: ${esc(item.id.slice(0, 8).toUpperCase())}</span>
      </div>
      ${priceAwaiting ? `<div class="customer-price-confirmation"><strong>لطفاً مبلغ را بررسی کن</strong><p>${item.finalPriceNote ? esc(item.finalPriceNote) : 'مبلغ نهایی قبل از شروع خدمت از طرف آرایشگر اعلام شده است.'}</p><div><button type="button" class="primary-button" data-price-decision="confirm" data-id="${esc(item.id)}">تأیید مبلغ</button><button type="button" class="secondary-button" data-price-decision="reject" data-id="${esc(item.id)}">نپذیرفتن و لغو نوبت</button></div></div>` : ''}
      <div class="appointment-services">${services || 'خدمات ثبت‌شده'}</div>
      <div class="appointment-actions customer-payment-actions">
        <button type="button" data-receipt-id="${esc(item.id)}">رسید و جزئیات</button>
        ${item.invoice ? `<button type="button" data-invoice-id="${esc(item.id)}">فاکتور ${esc(item.invoice.number)}</button>` : ''}
        ${canPay ? `<button type="button" class="pay-button" data-pay-id="${esc(item.id)}" data-remaining="${Number(item.remainingToman)}">پرداخت / بیعانه</button>` : ''}
        ${canCancel ? `<button type="button" data-cancel-id="${esc(item.id)}">لغو درخواست</button>` : ''}
      </div>
    </article>`;
  }

  function renderEmpty(container, text) {
    container.innerHTML = `<div class="empty-state">${esc(text)}</div>`;
  }

  function renderReceiptsAndPayments() {
    const invoices = state.appointments.filter(item => item.invoice);
    const invoiceBox = $('#customerInvoices');
    invoiceBox.innerHTML = invoices.length ? invoices.map(item => `
      <article class="invoice-card">
        <div><strong>${esc(item.invoice.number)}</strong><small>${esc(item.salonName)} · ${esc(dateLabel(item.invoice.issuedAt))}</small></div>
        <b>${money(item.totalToman)}</b>
        <button type="button" data-receipt-id="${esc(item.id)}">مشاهده رسید</button>
      </article>`).join('') : '<div class="empty-state">هنوز فاکتور رسمی برای نوبت‌های شما صادر نشده است.</div>';

    const payments = state.appointments.flatMap(item => (item.payments || []).map(payment => ({ ...payment, salonName: item.salonName, appointmentId: item.id })));
    const paymentBox = $('#customerPayments');
    paymentBox.innerHTML = payments.length ? payments.map(payment => `
      <article class="payment-row"><div><strong>${paymentStatus(payment.status)}</strong><small>${esc(payment.salonName)} · ${esc(dateLabel(payment.createdAt))}</small></div>
      <b>${money(payment.amountToman)}</b><small>${payment.reference ? `کد پیگیری: ${esc(payment.reference)}` : 'بدون کد پیگیری'}</small></article>`).join('') : '<div class="empty-state">هنوز تراکنشی برای حساب شما ثبت نشده است.</div>';
  }

  function renderNotifications() {
    const list = $('#customerNotifications');
    const unread = state.notifications.filter(item => item.status !== 'read').length;
    $('#unreadCount').textContent = new Intl.NumberFormat('fa-IR').format(unread);
    $('#unreadCount').classList.toggle('hidden', unread === 0);
    if (!state.notifications.length) {
      renderEmpty(list, 'اعلان جدیدی برای حساب شما ثبت نشده است. وضعیت درخواست‌ها در همین بخش به‌روزرسانی می‌شود.');
      return;
    }
    list.innerHTML = state.notifications.map(item => `
      <article class="notification-card ${item.status === 'read' ? 'read' : 'unread'}">
        <div><strong>${esc(item.title)}</strong><small>${esc(dateLabel(item.createdAt))}</small><p>${esc(item.body)}</p></div>
        ${item.status !== 'read' ? `<button type="button" data-read-notification="${esc(item.id)}">خواندم</button>` : '<span class="read-label">خوانده‌شده</span>'}
      </article>`).join('');
  }

  function renderDashboard() {
    const { upcoming, history } = splitAppointments();
    $('#customerName').textContent = state.user.fullName;
    $('#customerContact').textContent = `${state.user.phone}${state.user.email ? ` · ${state.user.email}` : ''}`;
    $('#customerGenderChip').textContent = `جنسیت: ${genderLabel(state.user.gender)}`;
    $('#upcomingCount').textContent = new Intl.NumberFormat('fa-IR').format(upcoming.length);
    $('#completedCount').textContent = new Intl.NumberFormat('fa-IR').format(state.appointments.filter(item => item.status === 'completed').length);
    const paidTotal = state.appointments.reduce((sum, item) => sum + Number(item.paidToman || 0), 0);
    $('#paidTotal').textContent = money(paidTotal);
    $('#overviewAppointments').innerHTML = upcoming.length
      ? upcoming.slice(0, 3).map(renderAppointmentCard).join('')
      : '<div class="empty-state">نوبت آینده‌ای ندارید. می‌توانید از همین‌جا نوبت جدید رزرو کنید.</div>';
    $('#upcomingAppointments').innerHTML = upcoming.length ? upcoming.map(renderAppointmentCard).join('') : '<div class="empty-state">نوبت آینده‌ای ثبت نشده است.</div>';
    $('#historyAppointments').innerHTML = history.length ? history.map(renderAppointmentCard).join('') : '<div class="empty-state">هنوز سابقه‌ای برای نمایش وجود ندارد.</div>';
    renderReceiptsAndPayments();
    renderNotifications();
  }

  async function loadDashboard() {
    const [appointmentsResult, notificationsResult] = await Promise.all([
      api('/appointments/mine'), api('/customer/notifications')
    ]);
    state.appointments = appointmentsResult.appointments || [];
    state.notifications = notificationsResult.notifications || [];
    renderDashboard();
  }

  function renderReceipt(item) {
    const payments = (item.payments || []).map(payment => `<div><span>${esc(paymentStatus(payment.status))} · ${esc(dateLabel(payment.createdAt))}</span><strong>${money(payment.amountToman)}</strong><small>${payment.reference ? `کد پیگیری: ${esc(payment.reference)}` : 'بدون کد پیگیری'}</small></div>`).join('');
    const panel = document.createElement('section');
    panel.className = 'receipt-panel';
    panel.innerHTML = `<div class="receipt-head"><div><span class="step-kicker">صورتحساب نوبت</span><h3>رسید نوبت</h3></div><button type="button" class="secondary-button" data-print-receipt>چاپ رسید</button></div>
      <div class="receipt-grid"><span>کد نوبت</span><strong>${esc(item.id.slice(0,8).toUpperCase())}</strong><span>سالن</span><strong>${esc(item.salonName)}</strong><span>آرایشگر</span><strong>${esc(item.employeeName)}</strong><span>زمان</span><strong>${esc(dateLabel(item.startsAt))}</strong><span>مبلغ کل</span><strong>${money(item.totalToman)}</strong><span>پرداخت موفق</span><strong>${money(item.paidToman)}</strong><span>مانده</span><strong>${money(item.remainingToman)}</strong></div>
      <h4>خدمات</h4><p>${(item.services || []).map(service => `${esc(service.name)} (${money(service.priceToman)})`).join('، ') || '—'}</p><h4>سوابق پرداخت</h4>${payments ? `<div class="receipt-payments">${payments}</div>` : '<p class="empty-state">پرداختی ثبت نشده است.</p>'}`;
    panel.querySelector('[data-print-receipt]').addEventListener('click', () => window.print());
    const current = $('.receipt-panel');
    current?.remove();
    document.querySelector(`[data-panel="${state.view}"]`)?.append(panel);
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function handleAppointmentAction(event) {
    const receiptButton = event.target.closest('[data-receipt-id]');
    const invoiceButton = event.target.closest('[data-invoice-id]');
    const payButton = event.target.closest('[data-pay-id]');
    const cancelButton = event.target.closest('[data-cancel-id]');
    const priceDecisionButton = event.target.closest('[data-price-decision]');
    if (priceDecisionButton) {
      const accepted = priceDecisionButton.dataset.priceDecision === 'confirm';
      if (!confirm(accepted ? 'مبلغ نهایی اعلام‌شده را تأیید می‌کنی؟' : 'با نپذیرفتن مبلغ، درخواست نوبت لغو می‌شود. ادامه می‌دهی؟')) return;
      priceDecisionButton.disabled = true;
      try {
        await api(`/appointments/${priceDecisionButton.dataset.id}/price-decision`, { method:'POST', body:JSON.stringify({ decision: accepted ? 'confirm' : 'reject' }) });
        await loadDashboard();
      } catch(error) { alert(error.message); priceDecisionButton.disabled = false; }
      return;
    }
    if (receiptButton || invoiceButton) {
      const id = (receiptButton || invoiceButton).dataset.receiptId || (receiptButton || invoiceButton).dataset.invoiceId;
      const item = state.appointments.find(value => value.id === id);
      if (item) renderReceipt(item);
      return;
    }
    if (payButton) {
      const remaining = Number(payButton.dataset.remaining);
      const raw = prompt(`مبلغ پرداخت به تومان را وارد کنید.\nمانده قابل پرداخت: ${new Intl.NumberFormat('fa-IR').format(remaining)}`, String(remaining));
      if (raw === null) return;
      const amount = Number(String(raw).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٬,\s]/g, ''));
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > remaining) { alert('مبلغ باید عدد صحیح، بیشتر از صفر و حداکثر برابر مانده باشد.'); return; }
      payButton.disabled = true;
      try {
        const result = await api(`/appointments/${payButton.dataset.payId}/payments/zarinpal/request`, { method: 'POST', body: JSON.stringify({ amountToman: amount }) });
        window.location.assign(result.paymentUrl);
      } catch (error) { alert(error.message); payButton.disabled = false; }
      return;
    }
    if (cancelButton) {
      if (!confirm('درخواست لغو این نوبت ثبت شود؟')) return;
      cancelButton.disabled = true;
      try { await api(`/appointments/${cancelButton.dataset.cancelId}/cancel`, { method: 'POST', body: '{}' }); await loadDashboard(); }
      catch (error) { alert(error.message); cancelButton.disabled = false; }
    }
  }

  function bindDashboardActions() {
    $('#dashboardPanel').addEventListener('click', event => { handleAppointmentAction(event).catch(error => alert(error.message)); });
    $('#customerNotifications').addEventListener('click', async event => {
      const button = event.target.closest('[data-read-notification]');
      if (!button) return;
      button.disabled = true;
      try { await api(`/customer/notifications/${button.dataset.readNotification}/read`, { method: 'PATCH', body: '{}' }); await loadDashboard(); }
      catch (error) { alert(error.message); button.disabled = false; }
    });
  }

  async function openAccount() {
    let user;
    try {
      const result = await api('/auth/me');
      user = result.user;
      if (user.role !== 'customer') throw new Error('این بخش مخصوص حساب مشتری است.');
    } catch (error) {
      showAuth('login');
      if (error.message === 'این بخش مخصوص حساب مشتری است.') setMessage($('#authMessage'), error.message);
      return;
    }
    state.user = user;
    $('#profileForm').elements.fullName.value = user.fullName || '';
    $('#profileForm').elements.phone.value = user.phone || '';
    $('#profileForm').elements.email.value = user.email || '';
    $('#profileForm').elements.gender.value = user.gender || '';
    $('#authPanel').classList.add('hidden');
    $('#dashboardPanel').classList.remove('hidden');
    try { await loadDashboard(); }
    catch (error) {
      $('#overviewAppointments').innerHTML = `<div class="empty-state">دریافت اطلاعات داشبورد ناموفق بود: ${esc(error.message)}</div>`;
      showView('overview');
    }
    if (new URLSearchParams(window.location.search).get('completeProfile') === '1' || !user.gender) showView('profile');
  }

  $('#loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const signedIn = await api('/auth/login', { method: 'POST', body: JSON.stringify(data) });
      const role = signedIn.user?.role;
      const roleDestinations = { owner: '/owner-subscriptions.html', salon_manager: '/manager.html', barber: '/barber.html' };
      if (roleDestinations[role]) { window.location.assign(roleDestinations[role]); return; }
      await openAccount();
    } catch (error) { setMessage($('#authMessage'), error.message); }
  });

  $('#registerForm').addEventListener('submit', async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (!['male', 'female'].includes(data.gender)) { setMessage($('#authMessage'), 'لطفاً جنسیت خود را انتخاب کنید.'); return; }
    try {
      await api('/auth/register', { method: 'POST', body: JSON.stringify(data) });
      await openAccount();
      showView('overview');
    } catch (error) { setMessage($('#authMessage'), error.message); }
  });

  $('#profileForm').addEventListener('submit', async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const message = $('#profileMessage');
    try {
      const result = await api('/auth/me', { method: 'PATCH', body: JSON.stringify(data) });
      state.user = result.user;
      renderDashboard();
      setMessage(message, 'اطلاعات پروفایل ذخیره شد.', true);
    } catch (error) { setMessage(message, error.message); }
  });

  $$('[data-auth-tab]').forEach(button => button.addEventListener('click', () => showAuth(button.dataset.authTab)));
  $$('[data-view]').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));
  $$('[data-go-view]').forEach(button => button.addEventListener('click', () => showView(button.dataset.goView)));
  $('#refreshButton').addEventListener('click', () => loadDashboard().catch(error => alert(error.message)));
  $('#readAllNotifications').addEventListener('click', async () => {
    try { await api('/customer/notifications/read-all', { method: 'POST', body: '{}' }); await loadDashboard(); }
    catch (error) { alert(error.message); }
  });
  $('#logoutButton').addEventListener('click', async () => {
    try { await api('/auth/logout', { method: 'POST', body: '{}' }); }
    finally { state.user = null; showAuth('login'); }
  });

  bindDashboardActions();
  openAccount();
})();
