(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const calendar = window.NobatinoCalendar;
  const els = {
    intro: $('#introSection'), gender: $('#genderSection'), highlights: $('#homeHighlights'), booking: $('#bookingSection'),
    success: $('#successScreen'), stepContent: $('#stepContent'), stepTitle: $('#bookingTitle'),
    bookingKicker: $('#bookingKicker'), panelEyebrow: $('#panelEyebrow'), continue: $('#continueButton'),
    actionHint: $('#actionHint'), previous: $('#previousButton'), indicators: $$('[data-step-indicator]'), summaryEmpty: $('#summaryEmpty'),
    summaryDetails: $('#summaryDetails'), summarySalon: $('#summarySalon'), summaryEmployee: $('#summaryEmployee'),
    summaryCount: $('#summaryCount'), summaryServices: $('#summaryServices'), summaryDuration: $('#summaryDuration'),
    summaryTotal: $('#summaryTotal'), summaryTime: $('#summaryTime'), toast: $('#toastRegion'),
    helpDialog: $('#helpDialog'), successTicket: $('#successTicket')
  };

  const DEMO = {
    male: [{
      id: 'demo-m-salon', name: 'آرایشگاه آوان', gender: 'male', description: 'تجربه‌ای حرفه‌ای برای آراستگی و پیرایش آقایان.',
      branches: [{ id: 'demo-m-branch', name: 'شعبه ولیعصر', address: 'تهران، خیابان ولیعصر', city: 'تهران' }],
      employees: [
        { id: 'demo-m-ali', displayName: 'علی رضایی', bio: 'متخصص اصلاح مو و فرم‌دهی ریش', serviceIds: ['m-cut','m-beard','m-wash','m-clean'] },
        { id: 'demo-m-reza', displayName: 'رضا محمدی', bio: 'متخصص استایل و مراقبت مو', serviceIds: ['m-cut','m-wash','m-massage'] }
      ],
      services: [
        { id:'m-cut', name:'اصلاح مو', description:'اصلاح و فرم‌دهی متناسب با چهره', priceToman:250000, durationMinutes:30, providerCount:2, icon:'✂' },
        { id:'m-beard', name:'اصلاح ریش', description:'اصلاح، خط‌گیری و مرتب‌سازی ریش', priceToman:120000, durationMinutes:20, providerCount:1, icon:'⌁' },
        { id:'m-wash', name:'شست‌وشوی مو', description:'شست‌وشو و رسیدگی به مو', priceToman:80000, durationMinutes:15, providerCount:2, icon:'◌' },
        { id:'m-clean', name:'پاکسازی پوست', description:'پاکسازی و مراقبت پایه پوست', priceToman:350000, durationMinutes:45, providerCount:1, icon:'✧' },
        { id:'m-massage', name:'ماساژ سر', description:'ماساژ آرامش‌بخش سر و گردن', priceToman:180000, durationMinutes:20, providerCount:1, icon:'☼' }
      ],
      prices: {
        'demo-m-ali': {'m-cut':250000,'m-beard':120000,'m-wash':80000,'m-clean':350000},
        'demo-m-reza': {'m-cut':280000,'m-wash':90000,'m-massage':180000}
      }
    }],
    female: [{
      id: 'demo-f-salon', name: 'سالن زیبایی آوید', gender: 'female', description: 'فضایی آرام برای خدمات تخصصی زیبایی و مراقبت.',
      branches: [{ id: 'demo-f-branch', name: 'شعبه مرکزی', address: 'تهران، بلوار میرداماد', city: 'تهران' }],
      employees: [
        { id: 'demo-f-sara', displayName: 'سارا احمدی', bio: 'متخصص کوتاهی و براشینگ', serviceIds: ['f-cut','f-brush','f-clean'] },
        { id: 'demo-f-nilo', displayName: 'نیلوفر کریمی', bio: 'متخصص رنگ و خدمات زیبایی', serviceIds: ['f-cut','f-color','f-nails','f-makeup'] }
      ],
      services: [
        { id:'f-cut', name:'کوتاهی مو', description:'کوتاهی و فرم‌دهی متناسب با چهره', priceToman:450000, durationMinutes:45, providerCount:2, icon:'✂' },
        { id:'f-brush', name:'براشینگ', description:'حالت‌دهی و براشینگ مو', priceToman:300000, durationMinutes:30, providerCount:1, icon:'✧' },
        { id:'f-clean', name:'پاکسازی پوست', description:'پاکسازی و آبرسانی پوست', priceToman:650000, durationMinutes:60, providerCount:1, icon:'◌' },
        { id:'f-color', name:'رنگ مو', description:'رنگ و ترکیب رنگ متناسب با سلیقه', priceToman:1800000, durationMinutes:120, providerCount:1, icon:'◈' },
        { id:'f-nails', name:'مانیکور', description:'رسیدگی و فرم‌دهی ناخن', priceToman:420000, durationMinutes:45, providerCount:1, icon:'❀' },
        { id:'f-makeup', name:'میکاپ', description:'میکاپ حرفه‌ای و متناسب با چهره', priceToman:2200000, durationMinutes:90, providerCount:1, icon:'✦' }
      ],
      prices: {
        'demo-f-sara': {'f-cut':450000,'f-brush':300000,'f-clean':650000},
        'demo-f-nilo': {'f-cut':500000,'f-color':1800000,'f-nails':420000,'f-makeup':2200000}
      }
    }]
  };

  const CUSTOMER_CONTACT_KEY = 'nobatino.customer.contact.v1';
  function readSavedCustomerContact() {
    try {
      const saved = JSON.parse(localStorage.getItem(CUSTOMER_CONTACT_KEY) || 'null');
      return saved && typeof saved.name === 'string' && typeof saved.phone === 'string'
        ? { name: saved.name, phone: saved.phone, note: '' }
        : { name: '', phone: '', note: '' };
    } catch { return { name: '', phone: '', note: '' }; }
  }
  function saveCustomerContact() {
    if (state.customer.forOther) return;
    state.customer.savedName = state.customer.name;
    state.customer.savedPhone = state.customer.phone;
    try { localStorage.setItem(CUSTOMER_CONTACT_KEY, JSON.stringify({ name: state.customer.name, phone: state.customer.phone })); }
    catch { /* Storage may be disabled; the appointment is still stored server-side. */ }
  }
  function parseToman(value) {
    const normalized = String(value ?? '')
      .replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))
      .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
      .replace(/[٬,،\s]/g, '')
      .trim();
    if (!/^\d+$/.test(normalized)) return null;
    const amount = Number(normalized);
    return Number.isSafeInteger(amount) ? amount : null;
  }

  const initialCustomerContact = readSavedCustomerContact();
  const state = {
    mode: 'unknown', gender: null, step: 1, salons: [], salon: null, branch: null,
    services: [], selectedServiceIds: [], employees: [], employee: null,
    date: null, slots: [], slot: null, customer: {
      ...initialCustomerContact,
      savedName: initialCustomerContact.name,
      savedPhone: initialCustomerContact.phone,
      accountId: null,
      accountName: '',
      accountPhone: '',
      forOther: false
    },
    finalPriceToman: '', customerProfileLoaded: false, loading: false, lastAppointment: null
  };

  const stepTitles = {
    1: ['انتخاب سالن', 'سالن و شعبه موردنظرت را انتخاب کن'],
    2: ['انتخاب خدمات', 'می‌توانی چند خدمت را هم‌زمان انتخاب کنی'],
    3: ['انتخاب آرایشگر', 'متخصص موردنظرت را انتخاب کن'],
    4: ['انتخاب زمان', 'روز و ساعت آزاد را متناسب با زمان خدمات انتخاب کن'],
    5: ['اطلاعات و تأیید', 'اطلاعاتت را بررسی کن و درخواست را بفرست']
  };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  }
  function formatToman(value) {
    const number = Number(value || 0);
    return `${new Intl.NumberFormat('fa-IR').format(number)} تومان`;
  }
  function formatNumber(value) { return new Intl.NumberFormat('fa-IR').format(Number(value || 0)); }
  function formatDuration(minutes) {
    const hours = Math.floor(minutes / 60), mins = minutes % 60;
    if (hours && mins) return `${formatNumber(hours)} ساعت و ${formatNumber(mins)} دقیقه`;
    if (hours) return `${formatNumber(hours)} ساعت`;
    return `${formatNumber(mins)} دقیقه`;
  }
  function tehranDate(offsetDays = 0) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const date = new Date(Date.UTC(Number(map.year), Number(map.month)-1, Number(map.day) + offsetDays));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
  }
  function jalaliDate(isoDate) {
    if (!isoDate) return '—';
    const date = new Date(`${isoDate}T12:00:00+03:30`);
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone:'Asia/Tehran', year:'numeric', month:'long', day:'numeric' }).format(date);
  }
  function localDateTimeLabel(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    const day = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone:'Asia/Tehran', year:'numeric', month:'long', day:'numeric' }).format(date);
    const time = new Intl.DateTimeFormat('fa-IR', { timeZone:'Asia/Tehran', hour:'2-digit', minute:'2-digit', hour12:false }).format(date);
    return `${day}، ساعت ${time}`;
  }
  function toast(message, type = '') {
    const item = document.createElement('div');
    item.className = `toast ${type}`;
    item.textContent = message;
    els.toast.append(item);
    window.setTimeout(() => item.remove(), 3600);
  }
  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const payload = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload?.error?.message || 'ارتباط با سامانه برقرار نشد.');
      error.status = response.status;
      throw error;
    }
    state.mode = 'live';
    return payload;
  }
  async function loadCustomerIdentity() {
    if (state.customerProfileLoaded) return;
    const saved = readSavedCustomerContact();
    if (!state.customer.name && saved.name) state.customer.name = saved.name;
    if (!state.customer.phone && saved.phone) state.customer.phone = saved.phone;
    try {
      const result = await api('/auth/me');
      if (result.user?.role === 'customer') {
        state.customer.accountName = result.user.fullName || '';
        state.customer.accountPhone = result.user.phone || '';
        state.customer.accountId = result.user.id;
        if (!state.customer.forOther) {
          state.customer.name = state.customer.accountName || state.customer.name;
          state.customer.phone = state.customer.accountPhone || state.customer.phone;
        }
      }
    } catch { /* Guest booking remains available; use the last contact saved on this device. */ }
    state.customerProfileLoaded = true;
  }

  function useDemoMode() {
    state.mode = 'demo';
  }
  function currentDemoSalon() {
    return (DEMO[state.gender] || [])[0] || null;
  }
  function getSelectedServices() {
    return state.services.filter((service) => state.selectedServiceIds.includes(service.id));
  }
  function selectedDuration() {
    return getSelectedServices().reduce((sum, item) => sum + Number(item.durationMinutes || 0), 0);
  }
  function selectedTotal() {
    return getSelectedServices().reduce((sum, item) => sum + Number(item.priceToman || 0), 0);
  }
  function hasValidPrice() {
    const selected = getSelectedServices();
    return selected.length > 0 && selected.every((item) => Number.isFinite(Number(item.priceToman)) && item.priceToman !== null);
  }
  function showSection(section) {
    [els.intro, els.gender, els.highlights, els.booking, els.success].forEach((item) => item?.classList.add('hidden'));
    if (section === els.intro) {
      [els.intro, els.gender, els.highlights].forEach((item) => item?.classList.remove('hidden'));
    } else { section.classList.remove('hidden'); }
  }
  function updateStepper() {
    els.indicators.forEach((element) => {
      const step = Number(element.dataset.stepIndicator);
      element.classList.toggle('active', step === state.step);
      element.classList.toggle('done', step < state.step);
    });
  }
  function updateSummary() {
    const selected = getSelectedServices();
    const hasSummary = Boolean(state.salon || selected.length || state.employee);
    els.summaryEmpty.classList.toggle('hidden', hasSummary);
    els.summaryDetails.classList.toggle('hidden', !hasSummary);
    els.summarySalon.textContent = state.salon?.name || 'هنوز انتخاب نشده';
    els.summaryEmployee.textContent = state.employee?.displayName || 'هنوز انتخاب نشده';
    els.summaryCount.textContent = `${formatNumber(selected.length)} خدمت`;
    els.summaryServices.innerHTML = selected.map((service, index) => {
      const servicePrice = state.employee
        ? (service.priceToman == null ? 'قیمت نامشخص' : formatToman(service.priceToman))
        : (service.priceToman == null ? 'تعرفه ثبت نشده' : `${formatToman(service.priceToman)} <small>تعرفه پایه</small>`);
      return `<div class="summary-service"><span class="summary-service-index">${formatNumber(index + 1)}</span><span class="summary-service-name">${escapeHtml(service.name)}</span><strong>${servicePrice}</strong></div>`;
    }).join('');
    els.summaryDuration.textContent = selected.length ? (state.employee ? formatDuration(selectedDuration()) : 'پس از انتخاب آرایشگر') : '—';
    const enteredFinalPrice = parseToman(state.finalPriceToman);
    const hasEnteredFinalPrice = state.employee && hasValidPrice() && Number.isSafeInteger(enteredFinalPrice) && enteredFinalPrice > 0;
    const serviceTotal = state.employee && hasValidPrice() ? selectedTotal() : null;
    const invoiceTotal = hasEnteredFinalPrice ? enteredFinalPrice : serviceTotal;
    els.summaryTotal.innerHTML = invoiceTotal !== null
      ? `${formatNumber(invoiceTotal)} <small>تومان</small>`
      : selected.length ? 'پس از انتخاب آرایشگر' : '—';
    const adjustmentRow = $('#summaryAdjustment');
    const adjustmentLabel = $('#summaryAdjustmentLabel');
    const adjustmentValue = $('#summaryAdjustmentValue');
    if (adjustmentRow && adjustmentLabel && adjustmentValue && hasEnteredFinalPrice && serviceTotal !== null && enteredFinalPrice !== serviceTotal) {
      const delta = enteredFinalPrice - serviceTotal;
      adjustmentRow.classList.remove('hidden');
      adjustmentLabel.textContent = delta < 0 ? 'تخفیف / تعدیل' : 'تعدیل مبلغ نهایی';
      adjustmentValue.textContent = `${delta < 0 ? '−' : '+'}${formatNumber(Math.abs(delta))} تومان`;
    } else if (adjustmentRow) adjustmentRow.classList.add('hidden');
    const printEstimate = $('#printBookingEstimate');
    if (printEstimate) printEstimate.disabled = selected.length === 0;
    const invoiceStatus = $('#summaryInvoiceStatus');
    if (invoiceStatus) invoiceStatus.textContent = hasEnteredFinalPrice ? 'مبلغ نهایی ثبت شد' : 'پیش‌نمایش · غیرنهایی';
    const summaryChip = $('#summaryLiveChip');
    if (summaryChip) {
      summaryChip.textContent = selected.length ? `${formatNumber(selected.length)} خدمت انتخاب‌شده` : (state.salon ? 'سالن انتخاب شد' : 'در انتظار انتخاب');
      summaryChip.classList.toggle('has-selection', selected.length > 0);
    }
    const priceNote = $('#summaryPriceNote');
    if (priceNote) {
      priceNote.textContent = hasEnteredFinalPrice
        ? 'مبلغ نهایی واردشده در فرم، مبنای صورتحساب رزرو است.'
        : state.employee && hasValidPrice()
          ? 'تعرفه‌های آرایشگر انتخاب‌شده نمایش داده شده‌اند؛ مبلغ نهایی در مرحله آخر ثبت می‌شود.'
          : selected.length ? 'مبالغ خدمات، تعرفه پایه‌اند؛ تعرفه دقیق پس از انتخاب آرایشگر مشخص می‌شود.' : 'پس از انتخاب خدمات، ریز صورتحساب اینجا نمایش داده می‌شود.';
    }
    if (state.slot) {
      els.summaryTime.textContent = `زمان انتخابی: ${localDateTimeLabel(state.slot.startsAt)}`;
      els.summaryTime.classList.remove('hidden');
    } else {
      els.summaryTime.classList.add('hidden');
      els.summaryTime.textContent = '';
    }
  }
  function setContinue(enabled, hint = '') {
    els.continue.disabled = !enabled || state.loading;
    els.actionHint.textContent = hint;
    els.continue.innerHTML = state.step === 5
      ? 'تأیید و ارسال درخواست <span>✓</span>'
      : 'ادامه <span>←</span>';
    els.previous.classList.toggle('hidden', state.step === 1);
  }
  function renderStepHeader() {
    const info = stepTitles[state.step];
    els.booking.dataset.bookingStep = String(state.step);
    els.booking.classList.toggle('is-services-step', state.step === 2);
    els.stepTitle.textContent = info[0];
    els.bookingKicker.textContent = state.gender === 'female' ? 'رزرو سالن زیبایی زنانه' : 'رزرو آرایشگاه مردانه';
    els.panelEyebrow.textContent = info[1];
    updateStepper();
  }
  function setContent(html) { els.stepContent.innerHTML = html; }
  function showLoading(message = 'در حال دریافت اطلاعات') {
    setContent(`<div class="loading-state">${escapeHtml(message)} <span class="loading-pulse"></span><span class="loading-pulse"></span><span class="loading-pulse"></span></div>`);
    setContinue(false, 'لطفاً چند لحظه صبر کن.');
  }
  function setStep(step) {
    state.step = step;
    renderStepHeader();
    updateSummary();
    if (step === 1) renderSalons();
    if (step === 2) renderServices();
    if (step === 3) renderEmployees();
    if (step === 4) renderTimeSelection();
    if (step === 5) renderConfirmation();
    window.scrollTo({ top: els.booking.offsetTop - 14, behavior: 'smooth' });
  }

  async function chooseGender(gender) {
    state.gender = gender;
    state.salon = null; state.branch = null; state.services = []; state.selectedServiceIds = [];
    state.employees = []; state.employee = null; state.date = tehranDate(1); state.jalaliMonth = null; state.slots = []; state.slot = null;
    state.customer.note = '';
    showSection(els.booking);
    setStep(1);
    showLoading('در حال پیدا کردن سالن‌ها');
    try {
      const result = await api(`/public/salons?type=${encodeURIComponent(gender)}`);
      state.salons = result.salons || [];
    } catch (error) {
      if (error.status) {
        state.salons = [];
        toast(error.message, 'error');
      } else {
        useDemoMode();
        state.salons = DEMO[gender] || [];
        toast('نسخه پیش‌نمایش فعال است؛ درخواست‌ها در پایگاه داده ذخیره نمی‌شوند.', '');
      }
    }
    renderSalons();
  }

  function renderSalons(filter = '') {
    renderStepHeader();
    const normalized = filter.trim().toLocaleLowerCase('fa-IR');
    const salons = state.salons.filter((salon) => !normalized || `${salon.name} ${salon.description || ''}`.toLocaleLowerCase('fa-IR').includes(normalized));
    const cards = salons.map((salon) => {
      const selected = state.salon?.id === salon.id;
      const branchCount = salon.branches?.length || 0;
      const address = salon.branches?.[0]?.address || salon.branches?.[0]?.city || 'اطلاعات شعبه';
      return `<button class="option-card ${selected ? 'selected' : ''}" type="button" data-salon-id="${escapeHtml(salon.id)}">
        <span class="option-avatar salon">${state.gender === 'female' ? '✿' : '✦'}</span>
        <span class="option-meta"><strong>${escapeHtml(salon.name)}</strong><small>${escapeHtml(address)}</small><em>${formatNumber(branchCount)} شعبه فعال</em></span>
        <span class="check-mark">✓</span>
      </button>`;
    }).join('');
    const branchOptions = state.salon?.branches?.map((branch) => `<option value="${escapeHtml(branch.id)}" ${state.branch?.id === branch.id ? 'selected' : ''}>${escapeHtml(branch.name)} — ${escapeHtml(branch.city || '')}</option>`).join('') || '';
    setContent(`<h3 class="content-heading">سالن موردعلاقه‌ات را پیدا کن</h3><p class="content-subheading">از بین سالن‌های فعال، گزینه مناسب خودت را انتخاب کن.</p>
      <div class="search-field"><svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg><input id="salonSearch" type="search" placeholder="جست‌وجوی نام سالن یا نشانی" autocomplete="off" /></div>
      <div class="option-grid" id="salonOptions">${cards || '<div class="empty-state">سالن فعالی برای این دسته پیدا نشد.</div>'}</div>
      ${state.salon && state.salon.branches?.length > 1 ? `<div class="branch-row"><label for="branchSelect">انتخاب شعبه</label><select id="branchSelect">${branchOptions}</select></div>` : ''}`);
    const search = $('#salonSearch');
    if (search) search.addEventListener('input', (event) => renderSalons(event.target.value));
    $$('.option-card[data-salon-id]').forEach((card) => card.addEventListener('click', () => {
      state.salon = state.salons.find((item) => item.id === card.dataset.salonId) || null;
      state.branch = state.salon?.branches?.[0] || null;
      renderSalons($('#salonSearch')?.value || '');
      updateSummary();
      setContinue(Boolean(state.salon && state.branch), 'با انتخاب سالن و شعبه، خدمات نمایش داده می‌شود.');
    }));
    $('#branchSelect')?.addEventListener('change', (event) => {
      state.branch = state.salon?.branches?.find((item) => item.id === event.target.value) || null;
      updateSummary(); setContinue(Boolean(state.branch), 'شعبه انتخاب شد.');
    });
    setContinue(Boolean(state.salon && state.branch), 'برای ادامه یک سالن انتخاب کن.');
  }

  async function loadServices() {
    if (!state.salon || !state.branch) return;
    try {
      const result = await api(`/public/salons/${state.salon.id}/services?branchId=${encodeURIComponent(state.branch.id)}`);
      state.services = (result.services || []).map((service) => ({ ...service, icon: '✦' }));
    } catch (error) {
      if (error.status) {
        state.services = [];
        toast(error.message, 'error');
      } else {
        useDemoMode();
        state.services = currentDemoSalon()?.services || [];
      }
    }
    state.selectedServiceIds = state.selectedServiceIds.filter((id) => state.services.some((service) => service.id === id));
  }

  async function renderServices() {
    renderStepHeader();
    showLoading('در حال دریافت فهرست خدمات و تعرفه‌ها');
    await loadServices();

    const selectedIds = new Set(state.selectedServiceIds);
    const groups = new Map();
    state.services.forEach((service) => {
      const category = service.categoryName || 'سایر خدمات';
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(service);
    });
    const categories = [...groups.keys()];
    const categoryFilters = ['همه خدمات', ...categories];

    setContent(`<div class="service-screen">
      <header class="service-intro">
        <div class="service-intro-copy">
          <span class="section-overline">انتخاب خدمات</span>
          <h3 class="content-heading">خدمات موردنظر</h3>
        </div>
        <div class="service-intro-mark" aria-hidden="true">✦</div>
      </header>

      <div class="service-toolbar">
        <label class="service-search" for="serviceSearch">
          <span aria-hidden="true">⌕</span>
          <input id="serviceSearch" type="search" autocomplete="off" placeholder="جست‌وجو در خدمات؛ مثلاً کوتاهی، رنگ یا پاکسازی" />
          <kbd>جست‌وجو</kbd>
        </label>
        <div class="service-filter-heading"><strong>دسته‌بندی</strong></div>
        <div class="service-filter-row" role="group" aria-label="فیلتر دسته‌بندی خدمات">
          ${categoryFilters.map((category, index) => `<button class="service-filter ${index === 0 ? 'active' : ''}" type="button" data-service-filter="${index === 0 ? 'all' : escapeHtml(category)}" aria-pressed="${index === 0 ? 'true' : 'false'}">${escapeHtml(category)}</button>`).join('')}
        </div>
      </div>

      <div class="service-selection-bar" id="serviceSelectionBar">
        <div class="selection-count-wrap"><span class="selection-check">✓</span><div><strong id="selectedServiceCount">${formatNumber(state.selectedServiceIds.length)} خدمت انتخاب شده</strong><small id="selectedServiceDuration">${state.selectedServiceIds.length ? formatDuration(selectedDuration()) : ''}</small></div></div>
        <button class="clear-services-button" id="clearServiceSelection" type="button" ${state.selectedServiceIds.length ? '' : 'disabled'}>پاک کردن انتخاب‌ها</button>
      </div>

      <div class="service-list" id="serviceList">
        ${[...groups.entries()].map(([category, services]) => `<section class="service-category" data-service-category="${escapeHtml(category)}">
          <div class="service-category-head"><div><span class="category-marker"></span><h4 class="service-category-title">${escapeHtml(category)}</h4></div></div>
          <div class="service-category-grid">${services.map((service) => `<button class="service-card ${selectedIds.has(service.id) ? 'selected' : ''}" type="button" data-service-id="${escapeHtml(service.id)}" data-category="${escapeHtml(category)}" aria-pressed="${selectedIds.has(service.id) ? 'true' : 'false'}">
            <span class="service-info"><strong>${escapeHtml(service.name)}</strong>
              <span class="service-meta"><b>${service.priceToman == null ? '— تومان' : formatToman(service.priceToman)}</b><small>${formatDuration(service.durationMinutes || 0)}</small></span>
            </span><span class="service-check" aria-hidden="true">✓</span>
          </button>`).join('')}</div>
        </section>`).join('') || '<div class="empty-state">برای این سالن هنوز خدمتی ثبت نشده است.</div>'}
      </div>
      <div class="service-no-results hidden" id="serviceNoResults"><span>⌕</span><strong>خدمتی پیدا نشد</strong><small>عبارت جست‌وجو یا دسته‌بندی را تغییر بده.</small></div>
    </div>`);

    const searchInput = $('#serviceSearch');
    const filterButtons = $$('.service-filter');
    let activeCategory = 'all';
    const normalizeText = (value) => String(value || '').toLocaleLowerCase('fa').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim();
    const applyServiceFilters = () => {
      const query = normalizeText(searchInput?.value);
      let visibleCount = 0;
      $$('.service-card').forEach((card) => {
        const categoryMatch = activeCategory === 'all' || card.dataset.category === activeCategory;
        const textMatch = !query || normalizeText(card.textContent).includes(query);
        const visible = categoryMatch && textMatch;
        card.classList.toggle('filtered-out', !visible);
        if (visible) visibleCount += 1;
      });
      $$('.service-category').forEach((section) => {
        const hasVisible = Boolean($('.service-card:not(.filtered-out)', section));
        section.classList.toggle('filtered-out', !hasVisible);
      });
      $('#serviceNoResults')?.classList.toggle('hidden', visibleCount > 0);
    };
    filterButtons.forEach((button) => button.addEventListener('click', () => {
      activeCategory = button.dataset.serviceFilter;
      filterButtons.forEach((item) => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      applyServiceFilters();
    }));
    searchInput?.addEventListener('input', applyServiceFilters);

    const updateSelectionBar = () => {
      const count = state.selectedServiceIds.length;
      const countNode = $('#selectedServiceCount');
      const durationNode = $('#selectedServiceDuration');
      if (countNode) countNode.textContent = `${formatNumber(count)} خدمت انتخاب شده`;
      if (durationNode) durationNode.textContent = count ? formatDuration(selectedDuration()) : '';
      const clearButton = $('#clearServiceSelection');
      if (clearButton) clearButton.disabled = count === 0;
    };

    $$('.service-card').forEach((card) => card.addEventListener('click', () => {
      const id = card.dataset.serviceId;
      if (state.selectedServiceIds.includes(id)) state.selectedServiceIds = state.selectedServiceIds.filter((item) => item !== id);
      else if (state.selectedServiceIds.length < 10) state.selectedServiceIds.push(id);
      else toast('حداکثر ۱۰ خدمت را می‌توان در یک نوبت انتخاب کرد.', 'error');
      const selected = state.selectedServiceIds.includes(id);
      card.classList.toggle('selected', selected);
      card.setAttribute('aria-pressed', String(selected));
      const check = $('.service-check', card); if (check) check.textContent = selected ? '✓' : '';
      updateSummary();
      updateSelectionBar();
      setContinue(state.selectedServiceIds.length > 0, 'می‌توانی چند خدمت را انتخاب کنی.');
    }));

    $('#clearServiceSelection')?.addEventListener('click', () => {
      state.selectedServiceIds = [];
      $$('.service-card').forEach((card) => {
        card.classList.remove('selected');
        card.setAttribute('aria-pressed', 'false');
        const check = $('.service-check', card); if (check) check.textContent = '';
      });
      updateSummary();
      updateSelectionBar();
      setContinue(false, 'حداقل یک خدمت را انتخاب کن.');
    });

    updateSummary();
    updateSelectionBar();
    setContinue(state.selectedServiceIds.length > 0, 'می‌توانی چند خدمت را انتخاب کنی.');
  }

  async function loadEmployees() {
    try {
      const query = new URLSearchParams({ branchId: state.branch.id, serviceIds: state.selectedServiceIds.join(',') });
      const result = await api(`/public/salons/${state.salon.id}/employees?${query}`);
      state.employees = result.employees || [];
    } catch (error) {
      if (error.status) {
        state.employees = [];
        toast(error.message, 'error');
      } else {
        useDemoMode();
        state.employees = (currentDemoSalon()?.employees || []).filter((employee) => state.selectedServiceIds.every((id) => employee.serviceIds.includes(id)));
      }
    }
  }

  async function loadEmployeePrices() {
    if (state.mode === 'demo') {
      const demo = currentDemoSalon();
      const prices = demo?.prices?.[state.employee.id] || {};
      state.services = state.services.map((service) => ({
        ...service,
        priceToman: prices[service.id] ?? (state.employee.serviceIds?.includes(service.id) ? service.priceToman : null)
      }));
      return;
    }
    try {
      const query = new URLSearchParams({ branchId: state.branch.id, employeeId: state.employee.id });
      const result = await api(`/public/salons/${state.salon.id}/services?${query}`);
      const specific = new Map((result.services || []).map((service) => [service.id, service]));
      state.services = state.services.map((service) => ({ ...service, ...(specific.get(service.id) || {}) }));
    } catch (error) {
      toast(error.message || 'تعرفه آرایشگر دریافت نشد.', 'error');
    }
  }

  async function renderEmployees() {
    renderStepHeader();
    showLoading('در حال بررسی آرایشگرهای ارائه‌دهنده خدمات انتخابی');
    await loadEmployees();
    setContent(`<h3 class="content-heading">چه کسی خدماتت را انجام دهد؟</h3><p class="content-subheading">فقط آرایشگرهایی نمایش داده می‌شوند که تمام خدمات انتخابی را ارائه می‌کنند.</p>
      <div class="employee-grid">${state.employees.map((employee) => `<button class="employee-card ${state.employee?.id === employee.id ? 'selected' : ''}" type="button" data-employee-id="${escapeHtml(employee.id)}">
        <span class="employee-avatar">${escapeHtml((employee.displayName || 'ن').trim().slice(0,1))}</span><span class="employee-meta"><strong>${escapeHtml(employee.displayName)}</strong><small>${escapeHtml(employee.bio || 'متخصص خدمات زیبایی')}</small></span><span class="check-mark">✓</span>
      </button>`).join('') || '<div class="empty-state">برای ترکیب خدمات انتخاب‌شده، آرایشگر فعالی پیدا نشد. به مرحله قبل برگرد و خدمات دیگری انتخاب کن.</div>'}</div>
      `);
    $$('.employee-card').forEach((card) => card.addEventListener('click', async () => {
      state.employee = state.employees.find((employee) => employee.id === card.dataset.employeeId) || null;
      await loadEmployeePrices();
      state.finalPriceToman = hasValidPrice() ? selectedTotal() : '';
      updateSummary();
      renderEmployeesSelectionOnly();
      setContinue(Boolean(state.employee && hasValidPrice()), 'آرایشگر انتخاب شد؛ برای مشاهده زمان‌های آزاد ادامه بده.');
    }));
    updateSummary();
    setContinue(Boolean(state.employee && hasValidPrice()), 'یک آرایشگر انتخاب کن.');
  }
  function renderEmployeesSelectionOnly() {
    $$('.employee-card').forEach((card) => {
      const selected = card.dataset.employeeId === state.employee?.id;
      card.classList.toggle('selected', selected);
      const check = $('.check-mark', card); if (check) check.textContent = selected ? '✓' : '';
    });
  }

  async function loadSlots() {
    if (!state.employee || !state.date || !state.selectedServiceIds.length) return;
    state.slots = []; state.slot = null;
    if (state.mode === 'demo') {
      for (let hour = 9; hour < 19; hour += 1) {
        for (const minute of [0, 30]) {
          const endMinutes = hour * 60 + minute + selectedDuration();
          const slotDate = new Date(`${state.date}T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:00+03:30`);
          const end = new Date(slotDate.getTime() + selectedDuration() * 60000);
          if (slotDate.getTime() > Date.now() + 30 * 60000 && endMinutes <= 19 * 60) {
            state.slots.push({ startsAt: slotDate.toISOString(), endsAt: end.toISOString(), label: `${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}` });
          }
        }
      }
      return;
    }
    try {
      const query = new URLSearchParams({ employeeId: state.employee.id, date: state.date, serviceIds: state.selectedServiceIds.join(',') });
      const result = await api(`/public/availability?${query}`);
      state.slots = result.slots || [];
    } catch (error) {
      toast(error.message || 'ساعت‌های آزاد دریافت نشد.', 'error');
    }
  }

  async function renderTimeSelection() {
    renderStepHeader();
    if (!state.employee || !hasValidPrice()) {
      setContent('<div class="empty-state">ابتدا آرایشگر را انتخاب کن تا قیمت دقیق و ساعت‌های آزاد نمایش داده شود.</div>');
      setContinue(false, 'برای ادامه، آرایشگر باید انتخاب شده باشد.');
      return;
    }
    state.date = state.date || tehranDate(1);
    showLoading('در حال بررسی تقویم کاری و زمان‌های آزاد');
    await loadSlots();
    drawTimeSelection();
  }
  function drawTimeSelection() {
    const currentParts = calendar.parts(state.date || tehranDate(1));
    state.jalaliMonth = state.jalaliMonth || { year: currentParts.year, month: currentParts.month };
    renderJalaliCalendar();
    renderSlotPanel();
  }
  function renderJalaliCalendar() {
    const { year, month } = state.jalaliMonth;
    const daysInMonth = calendar.monthDays(year, month);
    const firstDate = calendar.toIso(year, month, 1);
    const offset = calendar.weekdayIndex(firstDate);
    const today = tehranDate(0);
    const selected = state.date;
    const weekdayNames = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
    const cells = [];
    for (let empty = 0; empty < offset; empty += 1) cells.push('<span class="calendar-blank" aria-hidden="true"></span>');
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = calendar.toIso(year, month, day);
      const isPast = !iso || iso < today;
      const isSelected = iso === selected;
      cells.push(`<button class="calendar-day ${isSelected ? 'selected' : ''}" type="button" data-jalali-date="${iso || ''}" ${isPast ? 'disabled' : ''} aria-pressed="${isSelected ? 'true' : 'false'}">${formatNumber(day)}</button>`);
    }
    setContent(`<h3 class="content-heading">زمان مناسب خودت را انتخاب کن</h3><p class="content-subheading">مجموع زمان خدمات ${formatDuration(selectedDuration())} است؛ فقط زمان‌هایی نمایش داده می‌شوند که برای تمام مدت آزاد باشند.</p>
      <div class="date-time-grid">
        <div class="date-box jalali-calendar">
          <div class="calendar-head">
            <button type="button" class="calendar-nav" id="previousJalaliMonth" aria-label="ماه قبل">‹</button>
            <strong>${calendar.monthTitle(year, month)}</strong>
            <button type="button" class="calendar-nav" id="nextJalaliMonth" aria-label="ماه بعد">›</button>
          </div>
          <div class="calendar-grid calendar-weekdays">${weekdayNames.map((day) => `<span>${day}</span>`).join('')}</div>
          <div class="calendar-grid calendar-days">${cells.join('')}</div>
          <div class="jalali-preview">${selected ? `تاریخ انتخابی: ${escapeHtml(jalaliDate(selected))}` : 'یک روز را انتخاب کن.'}</div>
        </div>
        <div class="slot-panel" id="slotPanel">
          <div class="slot-title"><span>ساعت‌های آزاد</span><small>${formatNumber(state.slots.length)} زمان قابل رزرو</small></div>
          <div class="slot-grid">${state.slots.map((slot) => `<button class="slot-button ${state.slot?.startsAt === slot.startsAt ? 'selected' : ''}" type="button" data-slot="${escapeHtml(slot.startsAt)}">${escapeHtml(slot.label)}</button>`).join('') || '<div class="slot-empty">برای این روز زمان آزادی پیدا نشد؛ روز دیگری را انتخاب کن.</div>'}</div>
        </div>
      </div>
      <div class="info-banner"><span>i</span><div>تقویم شمسی است. زمان‌های آزاد با برنامه کاری، مرخصی‌ها و نوبت‌های ثبت‌شده هماهنگ می‌شوند و هنگام ثبت نهایی دوباره در سرور بررسی خواهند شد.</div></div>`);
    $('#previousJalaliMonth').addEventListener('click', () => changeJalaliMonth(-1));
    $('#nextJalaliMonth').addEventListener('click', () => changeJalaliMonth(1));
    $$('.calendar-day:not(:disabled)').forEach((button) => button.addEventListener('click', async () => {
      state.date = button.dataset.jalaliDate;
      state.slot = null;
      state.slots = [];
      renderJalaliCalendar();
      const panel = $('#slotPanel');
      if (panel) panel.querySelector('.slot-grid').innerHTML = '<div class="slot-empty">در حال بررسی زمان‌ها…</div>';
      await loadSlots();
      renderSlotPanel();
      updateSummary();
      setContinue(false, 'یک ساعت آزاد انتخاب کن.');
    }));
    bindSlotButtons();
    updateSummary();
    setContinue(Boolean(state.slot), 'یک ساعت آزاد را انتخاب کن.');
  }
  function changeJalaliMonth(delta) {
    state.jalaliMonth = calendar.nextMonth(state.jalaliMonth.year, state.jalaliMonth.month, delta);
    renderJalaliCalendar();
  }
  function renderSlotPanel() {
    const panel = $('#slotPanel');
    if (!panel) return;
    panel.innerHTML = `<div class="slot-title"><span>ساعت‌های آزاد</span><small>${formatNumber(state.slots.length)} زمان قابل رزرو</small></div><div class="slot-grid">${state.slots.map((slot) => `<button class="slot-button ${state.slot?.startsAt === slot.startsAt ? 'selected' : ''}" type="button" data-slot="${escapeHtml(slot.startsAt)}">${escapeHtml(slot.label)}</button>`).join('') || '<div class="slot-empty">برای این روز زمان آزادی پیدا نشد؛ روز دیگری را انتخاب کن.</div>'}</div>`;
    bindSlotButtons();
  }
  function bindSlotButtons() {
    $$('.slot-button').forEach((button) => button.addEventListener('click', () => {
      state.slot = state.slots.find((slot) => slot.startsAt === button.dataset.slot) || null;
      $$('.slot-button').forEach((item) => item.classList.toggle('selected', item === button));
      updateSummary(); setContinue(Boolean(state.slot), 'زمان انتخاب شد.');
    }));
  }

  async function renderConfirmation() {
    renderStepHeader();
    showLoading('در حال آماده‌سازی فرم رزرو');
    await loadCustomerIdentity();
    if (state.finalPriceToman === '' && hasValidPrice()) state.finalPriceToman = selectedTotal();
    const selected = getSelectedServices();
    setContent(`<div class="confirmation-screen confirmation-screen-premium">
      <header class="confirmation-intro confirmation-intro-premium">
        <span class="confirmation-step-icon">✓</span>
        <div class="confirmation-intro-copy"><span class="section-overline">مرحله پایانی · ثبت درخواست</span><h3 class="content-heading">رزروت را نهایی کن</h3><p class="content-subheading">اطلاعات تماس را وارد کن و جزئیات انتخاب‌شده را پیش از ثبت، یک‌بار مرور کن.</p></div>
        <span class="confirmation-secure-chip"><span>◇</span> ثبت امن اطلاعات</span>
      </header>

      <div class="confirmation-grid confirmation-grid-premium">
        <section class="customer-form-card customer-form-card-premium" aria-labelledby="customerFormTitle">
          <div class="form-card-heading form-card-heading-premium"><span class="form-card-icon">♙</span><div><h4 id="customerFormTitle">اطلاعات مشتری</h4><small>برای ارتباط و هماهنگی نوبت</small></div><span class="required-fields-note">* فیلدهای الزامی</span></div>
          <div class="customer-form-welcome"><span class="customer-form-avatar">ن</span><div><strong>${state.customer.forOther ? 'اطلاعات گیرنده نوبت' : (state.customer.accountId ? 'اطلاعات حساب مشتری' : (state.customer.name || state.customer.phone ? 'اطلاعات ذخیره‌شده مشتری' : 'اطلاعات مشتری'))}</strong><small>${state.customer.forOther ? 'نوبت با اطلاعات شخصی که معرفی می‌کنی ثبت می‌شود.' : (state.customer.accountId ? 'اطلاعات از حساب کاربری بارگذاری شده است.' : 'پس از ثبت نوبت، برای رزرو بعدی روی همین دستگاه ذخیره می‌شود.')}</small></div></div>
          <label class="recipient-mode-card" for="bookingForOther">
            <input id="bookingForOther" type="checkbox" ${state.customer.forOther ? 'checked' : ''} />
            <span class="recipient-mode-copy"><strong>این نوبت را برای شخص دیگری رزرو می‌کنم</strong><small>با فعال‌کردن این گزینه، اطلاعات گیرنده را وارد کن.</small></span>
            <span class="recipient-mode-toggle" aria-hidden="true"></span>
          </label>
          <div class="form-grid form-grid-premium">
            <div class="form-field form-field-premium"><label for="customerName">نام و نام خانوادگی نوبت‌گیرنده <em>*</em></label><div class="form-input-wrap"><span aria-hidden="true">♙</span><input id="customerName" type="text" autocomplete="name" maxlength="120" placeholder="مثلاً نگار محمدی" value="${escapeHtml(state.customer.name)}" ${state.customer.accountId && !state.customer.forOther ? 'readonly' : ''} required aria-required="true" /></div><small class="field-hint">${state.customer.accountId && !state.customer.forOther ? 'برای تغییر گیرنده، گزینه رزرو برای شخص دیگر را فعال کن.' : 'نام فردی که قرار است از خدمات استفاده کند.'}</small></div>
            <div class="form-field form-field-premium"><label for="customerPhone">شماره تماس نوبت‌گیرنده <em>*</em></label><div class="form-input-wrap"><span aria-hidden="true">☎</span><input id="customerPhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" placeholder="۰۹۱۲۱۲۳۴۵۶۷" value="${escapeHtml(state.customer.phone)}" ${state.customer.accountId && !state.customer.forOther ? 'readonly' : ''} required aria-required="true" /></div><small class="field-hint">شماره‌ای که سالن برای هماهنگی نوبت با آن تماس می‌گیرد.</small></div>
            <div class="form-field full form-field-premium"><label for="customerNote">توضیحات برای سالن <span>اختیاری</span></label><textarea id="customerNote" maxlength="1000" placeholder="مثلاً مدل یا سبک دلخواه، حساسیت خاص یا توضیحی که بهتر است آرایشگر بداند…">${escapeHtml(state.customer.note)}</textarea><small class="field-hint">هر نکته‌ای که به ارائه بهتر خدمات کمک می‌کند.</small></div>
          </div>
          <div class="form-privacy-note form-privacy-note-premium"><span>◇</span><small><strong>حریم خصوصی تو مهم است.</strong> اطلاعات تماس فقط برای پیگیری و هماهنگی همین درخواست رزرو استفاده می‌شود.</small></div>
          <div class="form-submit-hint"><span>✓</span><div><strong>یک مرحله تا ثبت درخواست</strong><small>پس از ارسال، درخواست برای بررسی به سالن فرستاده می‌شود.</small></div></div>
        </section>

        <aside class="review-card booking-review-card booking-review-card-premium" aria-labelledby="bookingReviewTitle">
          <div class="review-card-heading review-card-heading-premium"><span class="review-card-icon">▤</span><div><h4 id="bookingReviewTitle">جزئیات نوبت شما</h4><small>خلاصه کامل انتخاب‌ها</small></div><span class="review-ready-chip">آماده ثبت</span></div>
          <div class="review-overview-grid">
            <div class="review-overview-cell"><small>نوع سالن</small><strong>${state.gender === 'female' ? 'سالن زیبایی زنانه' : 'آرایشگاه مردانه'}</strong></div>
            <div class="review-overview-cell"><small>شعبه</small><strong>${escapeHtml(state.branch?.name || '—')}</strong></div>
            <div class="review-overview-cell"><small>سالن</small><strong>${escapeHtml(state.salon?.name || '—')}</strong></div>
            <div class="review-overview-cell"><small>آرایشگر</small><strong>${escapeHtml(state.employee?.displayName || '—')}</strong><button type="button" data-edit-booking-step="3">تغییر آرایشگر</button></div>
          </div>
          <div class="review-section-heading"><strong>خدمات انتخابی</strong><button type="button" data-edit-booking-step="2">ویرایش خدمات</button></div>
          <div class="review-services review-services-premium">${selected.map((service,index) => `<div class="review-service review-service-premium"><span class="review-service-index">${formatNumber(index+1)}</span><span class="review-service-name">${escapeHtml(service.name)}<small>${formatDuration(service.durationMinutes)}</small></span><strong>${formatToman(service.priceToman)}</strong></div>`).join('')}</div>
          <div class="review-time-card"><div><small>تاریخ و ساعت نوبت</small><strong>${escapeHtml(localDateTimeLabel(state.slot?.startsAt))}</strong></div><button type="button" data-edit-booking-step="4">تغییر زمان</button></div>
          <div class="review-total review-total-premium final-price-total"><span><b>مبلغ نهایی</b><small>مدت کل خدمات: ${formatDuration(selectedDuration())}</small></span><label class="final-price-control" for="finalPriceToman"><input id="finalPriceToman" type="text" inputmode="numeric" autocomplete="off" required aria-required="true" placeholder="مبلغ را وارد کنید" value="${Number.isSafeInteger(state.finalPriceToman) && state.finalPriceToman > 0 ? formatNumber(state.finalPriceToman) : ''}" /><em>تومان</em></label></div>
          <div class="review-final-note review-final-note-premium"><span>i</span><div>درخواست پس از ارسال برای آرایشگر فرستاده می‌شود و با تأیید او قطعی خواهد شد.</div></div>
        </aside>
      </div>
    </div>`);
    const validate = () => {
      state.customer.name = $('#customerName')?.value.trim() || '';
      state.customer.phone = $('#customerPhone')?.value.trim() || '';
      state.customer.note = $('#customerNote')?.value.trim() || '';
      state.finalPriceToman = parseToman($('#finalPriceToman')?.value);
      const phone = state.customer.phone.replace(/[۰-۹]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)).replace(/[٠-٩]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit));
      const priceValid = Number.isSafeInteger(state.finalPriceToman) && state.finalPriceToman > 0 && state.finalPriceToman <= 1000000000;
      const valid = state.customer.name.length >= 2 && /^\+?[0-9]{10,15}$/.test(phone) && Boolean(state.slot) && hasValidPrice() && priceValid;
      $('#customerName')?.classList.toggle('field-invalid', state.customer.name.length > 0 && state.customer.name.length < 2);
      $('#customerPhone')?.classList.toggle('field-invalid', state.customer.phone.length > 0 && !/^\+?[0-9]{10,15}$/.test(phone));
      $('#finalPriceToman')?.classList.toggle('field-invalid', !priceValid);
      updateSummary();
      if (!priceValid) {
        if (els.summaryTotal) els.summaryTotal.innerHTML = 'در انتظار مبلغ نهایی';
        const invoiceStatus = $('#summaryInvoiceStatus');
        if (invoiceStatus) invoiceStatus.textContent = 'مبلغ نهایی وارد نشده';
        const priceNote = $('#summaryPriceNote');
        if (priceNote) priceNote.textContent = 'برای ثبت درخواست، مبلغ نهایی را در فرم وارد کنید.';
        const adjustment = $('#summaryAdjustment');
        if (adjustment) adjustment.classList.add('hidden');
      }
      setContinue(valid, valid ? 'اطلاعات آماده ثبت است.' : (!priceValid ? 'مبلغ نهایی را وارد کن.' : 'نام و شماره تماس معتبر را وارد کن.'));
    };
    $('#bookingForOther')?.addEventListener('change', (event) => {
      state.customer.forOther = Boolean(event.target.checked);
      const nameInput = $('#customerName');
      const phoneInput = $('#customerPhone');
      if (state.customer.forOther) {
        if (nameInput) nameInput.value = '';
        if (phoneInput) phoneInput.value = '';
      } else {
        if (nameInput) nameInput.value = state.customer.accountId
          ? state.customer.accountName
          : state.customer.savedName;
        if (phoneInput) phoneInput.value = state.customer.accountId
          ? state.customer.accountPhone
          : state.customer.savedPhone;
      }
      [nameInput, phoneInput].forEach((input) => {
        if (!input) return;
        input.readOnly = Boolean(state.customer.accountId && !state.customer.forOther);
        input.classList.remove('field-invalid');
      });
      const welcomeTitle = $('.customer-form-welcome strong');
      const welcomeNote = $('.customer-form-welcome small');
      const nameHint = $('#customerName')?.closest('.form-field')?.querySelector('.field-hint');
      const phoneHint = $('#customerPhone')?.closest('.form-field')?.querySelector('.field-hint');
      if (welcomeTitle) welcomeTitle.textContent = state.customer.forOther ? 'اطلاعات گیرنده نوبت' : (state.customer.accountId ? 'اطلاعات حساب مشتری' : (state.customer.savedName || state.customer.savedPhone ? 'اطلاعات ذخیره‌شده مشتری' : 'اطلاعات مشتری'));
      if (welcomeNote) welcomeNote.textContent = state.customer.forOther ? 'نوبت با اطلاعات شخصی که معرفی می‌کنی ثبت می‌شود.' : (state.customer.accountId ? 'اطلاعات از حساب کاربری بارگذاری شده است.' : 'پس از ثبت نوبت، برای رزرو بعدی روی همین دستگاه ذخیره می‌شود.');
      if (nameHint) nameHint.textContent = state.customer.forOther ? 'نام فردی که قرار است از خدمات استفاده کند.' : (state.customer.accountId ? 'نام از حساب کاربری شما دریافت شده است.' : 'نامی که سالن با آن صدایت می‌کند.');
      if (phoneHint) phoneHint.textContent = state.customer.forOther ? 'شماره تماس فردی که سالن باید با او هماهنگ کند.' : (state.customer.accountId ? 'شماره از حساب کاربری شما دریافت شده است.' : 'شماره‌ای که در دسترس هستی.');
      validate();
    });
    ['customerName','customerPhone','customerNote','finalPriceToman'].forEach((id) => $(`#${id}`)?.addEventListener('input', validate));
    $$('[data-edit-booking-step]').forEach(button => button.addEventListener('click', () => setStep(Number(button.dataset.editBookingStep))));
    validate();
  }
  async function submitAppointment() {
    if (state.loading) return;
    state.loading = true;
    setContinue(false, 'در حال ارسال درخواست…');
    els.continue.innerHTML = 'در حال ارسال…';
    const payload = {
      salonId: state.salon.id,
      branchId: state.branch.id,
      employeeId: state.employee.id,
      serviceIds: state.selectedServiceIds,
      startsAt: state.slot.startsAt,
      customerName: state.customer.name,
      customerPhone: state.customer.phone,
      bookForOther: Boolean(state.customer.forOther),
      finalPriceToman: parseToman(state.finalPriceToman),
      note: state.customer.note
    };
    try {
      if (state.mode === 'demo') throw new Error('DEMO_MODE');
      const result = await api('/appointments', { method:'POST', body: JSON.stringify(payload) });
      state.lastAppointment = result.appointment;
      saveCustomerContact();
      renderSuccess(false);
    } catch (error) {
      if (error.message === 'DEMO_MODE' || state.mode === 'demo') {
        state.lastAppointment = { id: `DEMO-${Math.random().toString(36).slice(2,8).toUpperCase()}`, status:'pending', startsAt:state.slot.startsAt, totalToman:parseToman(state.finalPriceToman) };
        saveCustomerContact();
        renderSuccess(true);
      } else {
        toast(error.message || 'ثبت درخواست انجام نشد. لطفاً دوباره تلاش کن.', 'error');
        setContinue(true, 'می‌توانی دوباره درخواست را ارسال کنی.');
      }
    } finally {
      state.loading = false;
      if (!els.success.classList.contains('hidden')) els.continue.disabled = true;
    }
  }
  function renderSuccess(isDemo) {
    const appointment = state.lastAppointment;
    els.successTicket.innerHTML = `<div class="success-ticket-brand"><img src="/assets/logo.svg" alt="لوگوی نوبتینو"><span><strong>نوبتینو</strong><small>رسید ثبت درخواست نوبت</small></span><b>RESERVATION</b></div><div class="success-ticket-lines"><div>کد پیگیری: <strong>${escapeHtml(appointment.id)}</strong></div><div>نوبت‌گیرنده: <strong>${escapeHtml(state.customer.name)}</strong></div><div>شماره تماس: <strong>${escapeHtml(state.customer.phone)}</strong></div><div>سالن: <strong>${escapeHtml(state.salon.name)}</strong></div><div>آرایشگر: <strong>${escapeHtml(state.employee.displayName)}</strong></div><div>زمان: <strong>${escapeHtml(localDateTimeLabel(appointment.startsAt))}</strong></div><div>مبلغ نهایی: <strong>${formatToman(appointment.totalToman)}</strong></div></div>${isDemo ? '<div class="success-ticket-note is-demo">این فقط ثبت آزمایشی در مرورگر است و در پایگاه داده ذخیره نشده است.</div>' : '<div class="success-ticket-note">درخواست در سرور ثبت شد و در انتظار تأیید آرایشگر است.</div>'}`;
    const profileButton = $('#myAppointmentsButton');
    const profileNote = $('#successProfileNote');
    if (!isDemo && state.customer.accountId && appointment.customerAccountLinked) {
      profileButton.href = `/customer.html?appointment=${encodeURIComponent(appointment.id)}`;
      profileButton.textContent = 'مشاهده نوبت در پروفایل من';
      profileButton.classList.remove('hidden');
      profileNote.textContent = 'درخواست در حساب شما ذخیره شد؛ در حال انتقال به داشبورد نوبت‌ها…';
    } else if (!isDemo && state.customer.accountId && state.customer.forOther) {
      profileButton.href = '/customer.html';
      profileButton.textContent = 'بازگشت به حساب خودم';
      profileButton.classList.remove('hidden');
      profileNote.textContent = 'این نوبت برای شخص دیگری ثبت شده و برای حفظ حریم خصوصی در فهرست نوبت‌های حساب فعلی نمایش داده نمی‌شود.';
    } else if (!isDemo) {
      profileButton.href = '/customer.html';
      profileButton.textContent = 'ورود به حساب مشتری';
      profileButton.classList.remove('hidden');
      profileNote.textContent = 'این رزرو بدون ورود به حساب ثبت شده و به پروفایل متصل نیست. برای ثبت نوبت در پروفایل، پیش از رزرو وارد حساب مشتری شوید.';
    } else {
      profileButton.classList.add('hidden');
      profileNote.textContent = 'این ثبت آزمایشی به حساب کاربری متصل نمی‌شود.';
    }
    showSection(els.success);
    window.scrollTo({ top:0, behavior:'smooth' });
    if (!isDemo && state.customer.accountId && appointment.customerAccountLinked) {
      const target = profileButton.href;
      window.setTimeout(() => {
        if (!els.success.classList.contains('hidden')) window.location.assign(target);
      }, 1800);
    }
  }

  els.previous.addEventListener('click', () => {
    if (state.step > 1) {
      if (state.step === 3) { state.employee = null; state.slot = null; }
      if (state.step === 4) state.slot = null;
      setStep(state.step - 1);
    }
  });

  $('#printBookingEstimate')?.addEventListener('click', () => window.print());

  els.continue.addEventListener('click', async () => {
    if (state.step === 1 && state.salon && state.branch) {
      state.services = []; state.selectedServiceIds = []; state.employee = null; state.slot = null;
      setStep(2); return;
    }
    if (state.step === 2 && state.selectedServiceIds.length) {
      state.employee = null; state.slot = null; setStep(3); return;
    }
    if (state.step === 3 && state.employee && hasValidPrice()) { state.slot = null; setStep(4); return; }
    if (state.step === 4 && state.slot) { setStep(5); return; }
    if (state.step === 5) await submitAppointment();
  });
  $('#backToGender').addEventListener('click', () => {
    state.gender = null; state.salon = null; state.branch = null; state.services = []; state.selectedServiceIds = []; state.employee = null; state.slot = null;
    showSection(els.intro); els.gender.classList.remove('hidden'); window.scrollTo({ top:0, behavior:'smooth' }); updateSummary();
  });
  $$('[data-gender]').forEach((button) => button.addEventListener('click', () => chooseGender(button.dataset.gender)));
  $('#helpButton').addEventListener('click', () => els.helpDialog.showModal());
  $('#closeHelp').addEventListener('click', () => els.helpDialog.close());
  $('#newBookingButton').addEventListener('click', () => {
    state.gender = null; state.salon = null; state.branch = null; state.services = []; state.selectedServiceIds = []; state.employees = []; state.employee = null; state.slot = null; state.lastAppointment = null;
    state.customer.forOther = false;
    state.customer.name = state.customer.accountId ? state.customer.accountName : state.customer.savedName;
    state.customer.phone = state.customer.accountId ? state.customer.accountPhone : state.customer.savedPhone;
    state.customer.note = '';
    updateSummary(); showSection(els.intro); window.scrollTo({ top:0, behavior:'smooth' });
  });

  // The initial customer landing page intentionally contains only the two salon types.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  updateSummary();
})();
