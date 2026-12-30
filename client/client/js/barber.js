(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const state = {
    tab: 'overview', dashboard: null, appointments: [], hours: [], leave: [], services: [],
    customers: [], selectedCustomer: null, report: null, reportPeriod: 'month'
  };
  const days = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
  const content = $('#barberContent');
  const statusLabels = {
    pending: 'در انتظار تأیید', confirmed: 'تأییدشده', rejected: 'ردشده',
    cancelled: 'لغوشده', completed: 'انجام‌شده', no_show: 'عدم مراجعه'
  };
  const number = (value) => Number(value || 0).toLocaleString('fa-IR');

  async function api(path, options = {}) {
    const response = await fetch('/api/barber' + path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || 'خطا در ارتباط با سرور');
    return data;
  }

  function esc(value = '') {
    return String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function toast(message) {
    const element = document.createElement('div');
    element.className = 'toast';
    element.textContent = message;
    $('#barberToast').append(element);
    setTimeout(() => element.remove(), 3000);
  }

  function panel(title, subtitle, body) {
    content.innerHTML = `<section class="glass-panel manager-panel barber-panel"><h2>${title}</h2><p class="muted">${subtitle || ''}</p>${body}</section>`;
  }

  function date(value) {
    try {
      return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
    } catch {
      return '—';
    }
  }

  function dateOnly(value) {
    try {
      return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(new Date(value));
    } catch {
      return '—';
    }
  }

  async function load() {
    const [dashboard, appointments, hours, leave, services] = await Promise.all([
      api('/dashboard'), api('/appointments'), api('/working-hours'), api('/time-off'), api('/services')
    ]);
    state.dashboard = dashboard;
    state.appointments = appointments.appointments || [];
    state.hours = hours.workingHours || [];
    state.leave = leave.timeOff || [];
    state.services = services.services || [];
    $('#barberName').textContent = dashboard.employee?.displayName || 'آرایشگر';
  }

  async function render() {
    content.innerHTML = '<section class="glass-panel manager-panel">در حال بارگذاری...</section>';
    try {
      await load();
      const views = { overview, appointments, hours, leave, services, customers, reports };
      await views[state.tab]();
    } catch (error) {
      panel('خطا در دریافت اطلاعات', esc(error.message), '<a class="primary-button" href="/">بازگشت به صفحه اصلی</a>');
    }
  }

  function overview() {
    const stats = state.dashboard.stats || {};
    const pending = state.appointments.filter((appointment) => appointment.status === 'pending').length;
    panel(
      `سلام ${esc(state.dashboard.employee.displayName)}`,
      `محل فعالیت: ${esc(state.dashboard.employee.salonName || '')} · ${esc(state.dashboard.employee.branchName || '')} · ${esc([state.dashboard.employee.province,state.dashboard.employee.city].filter(Boolean).join('، '))}`,
      `<section class="barber-workplace-card glass-panel"><div><span class="step-kicker">MY SALON & BRANCH</span><h3>${esc(state.dashboard.employee.salonName||'سالن')}</h3><p>${esc(state.dashboard.employee.branchName||'شعبه ثبت نشده')} · ${esc([state.dashboard.employee.province,state.dashboard.employee.city].filter(Boolean).join('، '))}</p><small>${esc(state.dashboard.employee.address||'')} ${state.dashboard.employee.salonPhone?`· ${esc(state.dashboard.employee.salonPhone)}`:''}</small></div><span class="barber-workplace-badge">${state.dashboard.employee.salonGender==='female'?'سالن زیبایی زنانه':'آرایشگاه مردانه'}</span></section><div class="manager-grid barber-metric-grid">
        <div class="metric">درخواست‌های در انتظار<strong>${number(stats.pending_count ?? pending)}</strong></div>
        <div class="metric">نوبت‌های امروز<strong>${number(stats.today_count)}</strong></div>
        <div class="metric">نوبت‌های انجام‌شده<strong>${number(stats.completed_count)}</strong></div>
        <div class="metric">خدمات فعال من<strong>${number(state.services.filter((service) => service.isActive).length)}</strong></div>
      </div>
      <div class="barber-shortcuts">
        <button class="secondary-button" data-jump="appointments">مشاهده نوبت‌ها</button>
        <button class="secondary-button" data-jump="customers">سوابق مشتریان</button>
        <button class="secondary-button" data-jump="reports">گزارش عملکرد</button>
        <button class="secondary-button" data-jump="hours">تنظیم ساعات کاری</button>
      </div>`
    );
    $$('[data-jump]').forEach((button) => { button.onclick = () => switchTab(button.dataset.jump); });
  }

  function appointments() {
    const rows = state.appointments.map((appointment) => `
      <article class="barber-appointment">
        <div>
          <strong>${esc(appointment.customerName || 'مشتری')}</strong>
          <small>${date(appointment.startsAt)} تا ${date(appointment.endsAt)}</small>
          <small>${number(appointment.totalToman)} تومان · ${esc((appointment.services || []).map((service) => service.name).join('، '))}</small>
          <small>${esc(appointment.customerPhone || '')} · وضعیت: ${statusLabels[appointment.status] || esc(appointment.status)}</small>
          ${appointment.pricingRequiresConfirmation ? `<small class="price-confirmation-state">${appointment.priceConfirmationStatus==='awaiting_customer'?'مبلغ نهایی ارسال شده و منتظر تأیید مشتری است.':appointment.priceConfirmationStatus==='confirmed'?'مبلغ نهایی توسط مشتری تأیید شده است.':'این نوبت نیازمند اعلام و تأیید مبلغ نهایی است.'}</small>` : ''}
          ${appointment.note ? `<small>یادداشت: ${esc(appointment.note)}</small>` : ''}
          ${appointment.pricingRequiresConfirmation && appointment.status==='confirmed' && appointment.priceConfirmationStatus!=='confirmed' ? `<form class="barber-quote-form" data-price-quote="${appointment.id}"><label>مبلغ نهایی (تومان)<input name="finalTotalToman" type="number" min="${Number(appointment.totalToman)||1}" max="1000000000" step="1000" value="${Number(appointment.finalTotalToman || appointment.totalToman || 0)}" required></label><label>توضیح برای مشتری<input name="note" maxlength="500" placeholder="مثلاً پس از بررسی حجم و جنس مو"></label><button class="primary-button" type="submit">ارسال مبلغ برای تأیید مشتری</button></form>` : ''}
          ${appointment.customerPhone ? `<button class="barber-link-button" data-customer-phone="${esc(appointment.customerPhone)}">مشاهده سوابق این مشتری</button>` : ''}
        </div>
        <div class="barber-actions">
          ${appointment.status === 'pending' ? `<button class="approve" data-decision="approve" data-id="${appointment.id}">تأیید</button><button class="reject" data-decision="reject" data-id="${appointment.id}">رد</button>` : ''}
          ${appointment.status === 'confirmed' ? `<button class="approve" data-complete="${appointment.id}">ثبت انجام نوبت</button><button data-noshow="${appointment.id}">عدم مراجعه</button>` : ''}
        </div>
      </article>`).join('');

    panel('مدیریت نوبت‌ها', 'درخواست‌ها را تعیین تکلیف کن و پس از پایان خدمت، نتیجه را ثبت کن.',
      `<div class="manager-list">${rows || '<div class="barber-empty">نوبتی برای نمایش وجود ندارد.</div>'}</div>`);

    $$('[data-price-quote]').forEach((form) => {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = new FormData(form);
        const finalTotalToman = Number(values.get('finalTotalToman'));
        const note = String(values.get('note') || '').trim();
        if (!Number.isSafeInteger(finalTotalToman) || finalTotalToman < 1) { toast('مبلغ نهایی معتبر نیست.'); return; }
        const button=form.querySelector('[type=submit]');button.disabled=true;
        try {
          await api(`/appointments/${form.dataset.priceQuote}/price-quote`, { method:'POST', body:JSON.stringify({ finalTotalToman, note }) });
          toast('مبلغ نهایی برای تأیید مشتری ارسال شد.');
          await render();
        } catch(error) { toast(error.message); button.disabled=false; }
      });
    });
    $$('[data-decision]').forEach((button) => {
      button.onclick = async () => {
        let reason = '';
        if (button.dataset.decision === 'reject') {
          const entered = prompt('دلیل رد درخواست (اختیاری):');
          if (entered === null) return;
          reason = entered;
        }
        try {
          await api(`/appointments/${button.dataset.id}/decision`, {
            method: 'POST', body: JSON.stringify({ decision: button.dataset.decision, reason })
          });
          toast('وضعیت نوبت ثبت شد');
          render();
        } catch (error) { toast(error.message); }
      };
    });
    $$('[data-complete]').forEach((button) => {
      button.onclick = async () => {
        try {
          await api(`/appointments/${button.dataset.complete}/complete`, { method: 'POST', body: '{}' });
          toast('نوبت انجام‌شده ثبت شد');
          render();
        } catch (error) { toast(error.message); }
      };
    });
    $$('[data-noshow]').forEach((button) => {
      button.onclick = async () => {
        if (!confirm('عدم مراجعه مشتری ثبت شود؟')) return;
        try {
          await api(`/appointments/${button.dataset.noshow}/no-show`, { method: 'POST', body: '{}' });
          toast('عدم مراجعه ثبت شد');
          render();
        } catch (error) { toast(error.message); }
      };
    });
    $$('[data-customer-phone]').forEach((button) => {
      button.onclick = () => openCustomerHistory(button.dataset.customerPhone);
    });
  }

  function hours() {
    const byDay = new Map(state.hours.map((item) => [item.dayOfWeek, item]));
    const html = Array.from({ length: 7 }, (_, index) => {
      const value = byDay.get(index) || { startTime: '09:00', endTime: '17:00', isWorking: index !== 5 };
      return `<div class="barber-day"><strong>${days[index]}</strong>
        <label>شروع<input type="time" name="start-${index}" value="${value.startTime}" required></label>
        <label>پایان<input type="time" name="end-${index}" value="${value.endTime}" required></label>
        <label><input type="checkbox" name="work-${index}" ${value.isWorking ? 'checked' : ''}> روز کاری</label></div>`;
    }).join('');
    panel('برنامه هفتگی', 'ساعات حضور برای هر روز هفته را مشخص کن.',
      `<form id="hoursForm" class="manager-list">${html}<button class="primary-button">ذخیره برنامه هفتگی</button></form>`);
    $('#hoursForm').onsubmit = async (event) => {
      event.preventDefault();
      const form = new FormData(event.target);
      const daysPayload = Array.from({ length: 7 }, (_, index) => ({
        dayOfWeek: index, startTime: form.get(`start-${index}`), endTime: form.get(`end-${index}`),
        isWorking: form.has(`work-${index}`)
      }));
      try {
        await api('/working-hours', { method: 'PUT', body: JSON.stringify({ days: daysPayload }) });
        toast('برنامه هفتگی ذخیره شد');
        render();
      } catch (error) { toast(error.message); }
    };
  }

  function leave() {
    const rows = state.leave.map((item) => `
      <div class="manager-item"><div><strong>${date(item.starts_at)} تا ${date(item.ends_at)}</strong>
        <small>${esc(item.reason || 'بدون توضیح')}</small></div>
        <button data-delete-leave="${item.id}" class="danger">لغو مرخصی</button></div>`).join('');
    panel('مرخصی و عدم حضور', 'مرخصی آینده را ثبت کن. فقط مرخصی‌هایی که هنوز شروع نشده‌اند قابل لغو هستند.',
      `<form id="leaveForm" class="barber-form">
        <label>شروع<input name="startsAt" type="datetime-local" required></label>
        <label>پایان<input name="endsAt" type="datetime-local" required></label>
        <label>دلیل<textarea name="reason" maxlength="250"></textarea></label>
        <button class="primary-button">ثبت مرخصی</button></form>
        <div class="manager-list">${rows || '<div class="barber-empty">مرخصی ثبت‌شده‌ای وجود ندارد.</div>'}</div>`);
    $('#leaveForm').onsubmit = async (event) => {
      event.preventDefault();
      const form = new FormData(event.target);
      const startsAt = new Date(form.get('startsAt')).toISOString();
      const endsAt = new Date(form.get('endsAt')).toISOString();
      try {
        await api('/time-off', { method: 'POST', body: JSON.stringify({ startsAt, endsAt, reason: form.get('reason') }) });
        toast('مرخصی ثبت شد');
        render();
      } catch (error) { toast(error.message); }
    };
    $$('[data-delete-leave]').forEach((button) => {
      button.onclick = async () => {
        if (!confirm('این مرخصی لغو شود؟')) return;
        try { await api(`/time-off/${button.dataset.deleteLeave}`, { method: 'DELETE' }); render(); }
        catch (error) { toast(error.message); }
      };
    });
  }

  function services() {
    const moneyLabel = (service) => {
      if (service.priceMode === 'consultation') return 'قیمت پس از مشاوره اعلام می‌شود';
      if (service.priceMode === 'fixed') return `${number(service.priceToman)} تومان · ثابت`;
      return `${number(service.priceToman)} تا ${number(service.priceMaxToman ?? service.priceToman)} تومان · قیمت تقریبی`;
    };
    const rows = state.services.map((service) => `
      <article class="barber-price-card glass-panel">
        <div class="barber-price-card-head"><div><strong>${esc(service.name)}</strong><small>${number(service.durationMinutes)} دقیقه · ${service.isActive ? 'فعال' : 'غیرفعال'}</small></div>
          <span class="price-mode-pill ${service.priceMode==='consultation'?'consultation':service.priceMode==='approximate'?'approximate':'fixed'}">${service.priceMode==='consultation'?'پس از مشاوره':service.priceMode==='approximate'?'تقریبی':'ثابت'}</span></div>
        <div class="barber-current-price">${moneyLabel(service)}</div>
        <form class="barber-price-form" data-price-form="${service.id}">
          <label>نحوه اعلام قیمت<select name="priceMode"><option value="fixed" ${service.priceMode==='fixed'?'selected':''}>قیمت ثابت</option><option value="approximate" ${service.priceMode==='approximate'?'selected':''}>بازه قیمت تقریبی</option><option value="consultation" ${service.priceMode==='consultation'?'selected':''}>پس از مشاوره</option></select></label>
          <div class="barber-price-fields" data-price-fields>
            <label data-min-wrap>از (تومان)<input name="priceMinToman" type="number" min="1" max="1000000000" step="1000" value="${service.priceMode==='consultation'?'':Number(service.priceToman||0)}" placeholder="مثلاً ۳۰۰۰۰۰"></label>
            <label data-max-wrap>تا (تومان)<input name="priceMaxToman" type="number" min="1" max="1000000000" step="1000" value="${service.priceMode==='consultation'?'':Number(service.priceMaxToman ?? service.priceToman ?? 0)}" placeholder="مثلاً ۴۵۰۰۰۰"></label>
          </div>
          <p class="barber-price-help">${service.priceMode==='approximate'?'قیمت‌ها تقریبی هستند و مبلغ نهایی پیش از شروع خدمت با مشتری هماهنگ می‌شود.':service.priceMode==='consultation'?'مبلغ پس از بررسی و مشاوره حضوری به مشتری اعلام می‌شود.':'مبلغ ثابت این خدمت به مشتری نمایش داده می‌شود.'}</p>
          <div class="manager-form-actions"><button class="primary-button" type="submit">ذخیره تعرفه</button>${service.isActive && service.priceMode!=='consultation' ? `<button class="danger-button" type="button" data-clear-barber-price="${service.id}">حذف مبلغ و اعلام پس از مشاوره</button>` : ''}</div>
        </form>
      </article>`).join('');
    panel('خدمات و تعرفه‌های من', `سالن: ${esc(state.dashboard.employee?.salonName||'')} · شعبه: ${esc(state.dashboard.employee?.branchName||'')}. مدیر سالن خدمات را به تو اختصاص می‌دهد؛ تو هم می‌توانی تعرفه اختصاصی خودت را تغییر بدهی.`,
      `<div class="info-banner"><span>!</span><div><strong>قیمت‌ها تقریبی هستند</strong><br>در خدمات متغیر، بازه قیمت را وارد کن. مبلغ نهایی را پیش از شروع خدمت به مشتری اعلام و تأیید بگیر.</div></div><div class="barber-price-grid">${rows || '<div class="barber-empty">خدمتی به حساب شما اختصاص داده نشده است.</div>'}</div>`);
    $$('[data-clear-barber-price]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!confirm('مبلغ عددی این خدمت حذف شود؟ خدمت برای مشتری با وضعیت «قیمت پس از مشاوره» باقی می‌ماند.')) return;
        button.disabled = true;
        try {
          await api(`/services/${button.dataset.clearBarberPrice}/price`, { method: 'DELETE' });
          toast('مبلغ حذف شد؛ خدمت همچنان با وضعیت پس از مشاوره فعال است.');
          await render();
        } catch (error) { toast(error.message); button.disabled = false; }
      });
    });
    $$('[data-price-form]').forEach((form) => {
      const mode = form.elements.priceMode;
      const minWrap = $('[data-min-wrap]', form);
      const maxWrap = $('[data-max-wrap]', form);
      const minInput = form.elements.priceMinToman;
      const maxInput = form.elements.priceMaxToman;
      const sync = () => {
        minWrap.hidden = mode.value === 'consultation';
        maxWrap.hidden = mode.value !== 'approximate';
        minInput.required = mode.value !== 'consultation';
        maxInput.required = mode.value === 'approximate';
      };
      mode.addEventListener('change', sync); sync();
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const parseToman = (value) => Number(String(value || '').replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[٬,،\s]/g, ''));
        const priceMode = mode.value;
        const priceMinToman = priceMode === 'consultation' ? 0 : parseToman(minInput.value);
        const priceMaxToman = priceMode === 'consultation' ? null : priceMode === 'fixed' ? priceMinToman : parseToman(maxInput.value);
        if (priceMode !== 'consultation' && (!Number.isSafeInteger(priceMinToman) || priceMinToman < 1)) { toast('مبلغ شروع را به‌صورت عدد معتبر وارد کن.'); return; }
        if (priceMode === 'approximate' && (!Number.isSafeInteger(priceMaxToman) || priceMaxToman < priceMinToman)) { toast('مبلغ «تا» باید معتبر و بیشتر یا مساوی مبلغ «از» باشد.'); return; }
        const button=form.querySelector('[type=submit]');button.disabled=true;
        try {
          await api(`/services/${form.dataset.priceForm}/price`, { method: 'PATCH', body: JSON.stringify({ priceMode, priceMinToman, priceMaxToman }) });
          toast('تعرفه خدمت ذخیره شد.');
          await render();
        } catch (error) { toast(error.message); button.disabled=false; }
      });
    });
  }

  async function loadCustomers(query = '') {
    const suffix = query ? `?q=${encodeURIComponent(query)}` : '';
    const data = await api('/customers' + suffix);
    state.customers = data.customers || [];
  }

  async function customers() {
    await loadCustomers();
    const rows = state.customers.map((customer) => `
      <article class="barber-customer-card">
        <div><strong>${esc(customer.name)}</strong><small>${esc(customer.phone)}</small>
          <small>${number(customer.appointmentsCount)} نوبت · ${number(customer.completedCount)} خدمت انجام‌شده</small>
          <small>آخرین مراجعه: ${date(customer.lastVisitAt)}</small></div>
        <div class="barber-customer-meta"><strong>${number(customer.completedValueToman)} تومان</strong><small>ارزش خدمات انجام‌شده</small>
          <button class="secondary-button" data-open-customer="${esc(customer.phone)}">مشاهده سوابق</button></div>
      </article>`).join('');
    panel('مشتریان من', 'فقط مشتریانی نمایش داده می‌شوند که برای شما در همین شعبه نوبت ثبت کرده‌اند.',
      `<form id="customerSearch" class="barber-search"><input name="q" type="search" maxlength="80" placeholder="جستجو با نام یا شماره تماس"><button class="primary-button">جستجو</button></form>
       <div class="barber-customer-list">${rows || '<div class="barber-empty">مشتری‌ای برای نمایش وجود ندارد.</div>'}</div>`);
    $('#customerSearch').onsubmit = async (event) => {
      event.preventDefault();
      try {
        const form = new FormData(event.currentTarget);
        await loadCustomers(String(form.get('q') || '').trim());
        customersFromState();
      } catch (error) { toast(error.message); }
    };
    $$('[data-open-customer]').forEach((button) => {
      button.onclick = () => openCustomerHistory(button.dataset.openCustomer);
    });
  }

  function customersFromState() {
    const form = $('#customerSearch');
    const query = form?.querySelector('input[name="q"]')?.value || '';
    const rows = state.customers.map((customer) => `
      <article class="barber-customer-card"><div><strong>${esc(customer.name)}</strong><small>${esc(customer.phone)}</small>
        <small>${number(customer.appointmentsCount)} نوبت · ${number(customer.completedCount)} خدمت انجام‌شده</small>
        <small>آخرین مراجعه: ${date(customer.lastVisitAt)}</small></div>
        <div class="barber-customer-meta"><strong>${number(customer.completedValueToman)} تومان</strong><small>ارزش خدمات انجام‌شده</small>
        <button class="secondary-button" data-open-customer="${esc(customer.phone)}">مشاهده سوابق</button></div></article>`).join('');
    const list = content.querySelector('.barber-customer-list');
    if (list) list.innerHTML = rows || '<div class="barber-empty">مشتری‌ای برای این جستجو پیدا نشد.</div>';
    $$('[data-open-customer]').forEach((button) => {
      button.onclick = () => openCustomerHistory(button.dataset.openCustomer);
    });
    if (form && query) form.querySelector('input[name="q"]').value = query;
  }

  async function openCustomerHistory(phone) {
    try {
      const data = await api(`/customers/${encodeURIComponent(phone)}/history`);
      state.selectedCustomer = data;
      renderCustomerHistory();
    } catch (error) { toast(error.message); }
  }

  function renderCustomerHistory() {
    const data = state.selectedCustomer;
    if (!data) return customers();
    const customer = data.customer;
    const rows = data.appointments.map((appointment) => `
      <article class="barber-history-card">
        <div class="barber-history-heading"><strong>${date(appointment.startsAt)}</strong>
          <span class="barber-status status-${appointment.status}">${statusLabels[appointment.status] || esc(appointment.status)}</span></div>
        <p>${esc((appointment.services || []).map((service) => `${service.name} (${number(service.priceToman)} تومان)`).join('، '))}</p>
        <div class="barber-history-values"><span>مبلغ نوبت: <b>${number(appointment.totalToman)} تومان</b></span>
          <span>پرداخت ثبت‌شده: <b>${number(appointment.paidToman)} تومان</b></span>
          ${appointment.refundedToman ? `<span>بازپرداخت: <b>${number(appointment.refundedToman)} تومان</b></span>` : ''}</div>
        ${appointment.note ? `<small>یادداشت: ${esc(appointment.note)}</small>` : ''}
      </article>`).join('');
    panel(`سوابق ${esc(customer.name)}`, `${esc(customer.phone)} · ${number(customer.appointmentsCount)} نوبت ثبت‌شده`,
      `<button class="barber-link-button" id="backToCustomers">بازگشت به فهرست مشتریان</button>
       <div class="manager-list">${rows || '<div class="barber-empty">سابقه‌ای وجود ندارد.</div>'}</div>`);
    $('#backToCustomers').onclick = () => { state.selectedCustomer = null; customers(); };
  }

  async function reports() {
    const report = await api(`/reports/performance?period=${encodeURIComponent(state.reportPeriod)}`);
    state.report = report;
    const summary = report.summary;
    const serviceRows = report.services.map((service) => `
      <div class="barber-report-service"><div><strong>${esc(service.name)}</strong>
        <small>${number(service.appointmentCount)} نوبت · ${number(service.durationMinutes)} دقیقه</small></div>
        <b>${number(service.serviceValueToman)} تومان</b></div>`).join('');
    const periodLabel = { today: 'امروز', week: '۷ روز اخیر', month: 'ماه جاری', all: 'تمام دوره' }[report.period];
    panel('گزارش عملکرد من', `خلاصه نوبت‌ها و پرداخت‌های ثبت‌شده · ${periodLabel}`,
      `<form id="reportFilter" class="barber-search"><label>بازه گزارش<select name="period" id="reportPeriod">
        <option value="today" ${report.period === 'today' ? 'selected' : ''}>امروز</option>
        <option value="week" ${report.period === 'week' ? 'selected' : ''}>۷ روز اخیر</option>
        <option value="month" ${report.period === 'month' ? 'selected' : ''}>ماه جاری</option>
        <option value="all" ${report.period === 'all' ? 'selected' : ''}>تمام دوره</option>
      </select></label><button class="primary-button">اعمال بازه</button></form>
      <div class="manager-grid barber-report-grid">
        <div class="metric">نوبت‌های انجام‌شده<strong>${number(summary.completedCount)}</strong></div>
        <div class="metric">درخواست‌های در انتظار<strong>${number(summary.pendingCount)}</strong></div>
        <div class="metric">ارزش خدمات انجام‌شده<strong>${number(summary.completedValueToman)} <small>تومان</small></strong></div>
        <div class="metric">پرداخت‌های ثبت‌شده<strong>${number(summary.netRecordedPaymentsToman)} <small>تومان</small></strong></div>
        <div class="metric">میانگین مبلغ هر نوبت<strong>${number(summary.averageTicketToman)} <small>تومان</small></strong></div>
        <div class="metric">بازپرداخت ثبت‌شده<strong>${number(summary.refundedToman)} <small>تومان</small></strong></div>
      </div>
      <p class="barber-report-note">ارزش خدمات و مبالغ وصول‌شده بر اساس اطلاعات نوبت و پرداخت ثبت‌شده‌اند؛ این ارقام حقوق یا پورسانت خالص آرایشگر نیستند.</p>
      <h3 class="barber-section-heading">عملکرد به تفکیک خدمت</h3>
      <div class="barber-report-services">${serviceRows || '<div class="barber-empty">در این بازه خدمت تکمیل‌شده‌ای ثبت نشده است.</div>'}</div>`);
    $('#reportFilter').onsubmit = (event) => {
      event.preventDefault();
      state.reportPeriod = $('#reportPeriod').value;
      reports().catch((error) => panel('خطا در گزارش', esc(error.message), '<button class="secondary-button" id="retryReport">تلاش دوباره</button>'));
    };
  }

  function switchTab(tab) {
    state.tab = tab;
    state.selectedCustomer = null;
    $$('[data-tab]').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    render();
  }

  $$('[data-tab]').forEach((button) => { button.onclick = () => switchTab(button.dataset.tab); });
  $('#logout').onclick = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
      location.href = '/';
    } catch { toast('خروج انجام نشد'); }
  };
  render();
})();
