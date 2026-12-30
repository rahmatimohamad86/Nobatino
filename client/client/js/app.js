(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const calendar = window.NobatinoCalendar;
  const els = {
    intro: $('#introSection'), gender: $('#genderSection'), booking: $('#bookingSection'),
    success: $('#successScreen'), stepContent: $('#stepContent'), stepTitle: $('#bookingTitle'),
    bookingKicker: $('#bookingKicker'), panelEyebrow: $('#panelEyebrow'), continue: $('#continueButton'),
    actionHint: $('#actionHint'), previous: $('#previousButton'), indicators: $$('[data-step-indicator]'), summaryEmpty: $('#summaryEmpty'),
    summaryDetails: $('#summaryDetails'), summarySalon: $('#summarySalon'), summaryEmployee: $('#summaryEmployee'),
    summaryCount: $('#summaryCount'), summaryServices: $('#summaryServices'), summaryDuration: $('#summaryDuration'),
    summaryTotal: $('#summaryTotal'), summaryTime: $('#summaryTime'), toast: $('#toastRegion'),
    helpDialog: $('#helpDialog'), successTicket: $('#successTicket')
  };

  const state = {
    mode: 'unknown', gender: null, step: 1, salons: [], salon: null, branch: null,
    services: [], selectedServiceIds: [], employees: [], employee: null,
    date: null, slots: [], slot: null, customer: { name: '', phone: '', note: '' },
    loading: false, lastAppointment: null, authUser: null,
    locations: { provinces: [], cities: [], downloaded: false, loaded: false }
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
  function getSelectedServices() {
    return state.services.filter((service) => state.selectedServiceIds.includes(service.id));
  }
  function selectedDuration() {
    return getSelectedServices().reduce((sum, item) => sum + Number(item.durationMinutes || 0), 0);
  }
  function selectedTotal() {
    return getSelectedServices().reduce((sum, item) => sum + Number(item.priceMinToman ?? item.priceToman ?? 0), 0);
  }
  function selectedTotalMax() {
    return getSelectedServices().reduce((sum, item) => sum + Number(item.priceMaxToman ?? item.priceMinToman ?? item.priceToman ?? 0), 0);
  }
  function hasConsultationPrice() { return getSelectedServices().some((item) => item.priceMode === 'consultation'); }
  function hasApproximatePrice() { return getSelectedServices().some((item) => item.priceMode === 'approximate'); }
  function hasValidPrice() {
    const selected = getSelectedServices();
    return selected.length > 0 && selected.every((item) =>
      item.priceMode === 'consultation' ||
      (['fixed', 'approximate', 'provider_range'].includes(item.priceMode) && Number.isSafeInteger(Number(item.priceMinToman ?? item.priceToman)) && Number(item.priceMinToman ?? item.priceToman) > 0)
    );
  }
  function servicePriceLabel(service, withMode = true) {
    if (service.priceMode === 'consultation') return 'قیمت پس از مشاوره اعلام می‌شود';
    const min = Number(service.priceMinToman ?? service.priceToman ?? 0);
    const max = Number(service.priceMaxToman ?? min);
    if (service.priceMode === 'fixed') return formatToman(min);
    if (service.priceMode === 'provider_range') return `${formatToman(min)} تا ${formatToman(max)} · بسته به آرایشگر`;
    if (service.priceMode === 'approximate' && min === max) return `${formatToman(min)} · تقریبی`;
    if (min === max) return formatToman(min);
    return `${formatToman(min)} تا ${formatToman(max)}${withMode ? ' · قیمت‌ها تقریبی هستند' : ''}`;
  }
  function selectedTotalLabel() {
    if (hasConsultationPrice()) return 'مبلغ نهایی پس از مشاوره اعلام می‌شود';
    if (hasApproximatePrice()) return `${formatToman(selectedTotal())} تا ${formatToman(selectedTotalMax())} · قیمت تقریبی`;
    if (getSelectedServices().some((item) => item.priceMode === 'provider_range')) return `${formatToman(selectedTotal())} تا ${formatToman(selectedTotalMax())} · بسته به آرایشگر`;
    return formatToman(selectedTotal());
  }
  function showSection(section) {
    [els.intro, els.gender, els.booking, els.success].forEach((item) => item.classList.add('hidden'));
    section.classList.remove('hidden');
  }
  // Always restore both the intro and the gender choices when returning home.
  // showSection() intentionally hides every section, including genderSection.
  function showLanding() {
    showSection(els.intro);
    els.gender.classList.remove('hidden');
    updateSummary();
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    els.summaryServices.innerHTML = selected.map((service) => `<div class="summary-service"><span>${escapeHtml(service.name)}</span><strong>${service.priceMode ? servicePriceLabel(service, false) : (service.priceToman == null ? 'قیمت پس از انتخاب آرایشگر' : `از ${formatToman(service.priceToman)}`)}</strong></div>`).join('');
    els.summaryDuration.textContent = selected.length ? (state.employee ? formatDuration(selectedDuration()) : 'پس از انتخاب آرایشگر') : '—';
    els.summaryTotal.innerHTML = `${state.employee && hasValidPrice() ? selectedTotalLabel() : selected.length ? 'پس از انتخاب آرایشگر' : '—'}`;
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

  async function loadLocationCatalog() {
    if (state.locations.loaded) return;
    state.locations.loaded = true;
    try {
      const [provinceResponse, cityResponse] = await Promise.all([
        fetch('/data/iran-provinces.json', { cache: 'no-cache' }),
        fetch('/data/iran-cities.json', { cache: 'no-cache' })
      ]);
      if (provinceResponse.ok) {
        const provinceData = await provinceResponse.json();
        state.locations.provinces = Array.isArray(provinceData.provinces) ? provinceData.provinces : [];
      }
      if (cityResponse.ok) {
        const cityData = await cityResponse.json();
        state.locations.cities = Array.isArray(cityData.cities) ? cityData.cities : [];
        state.locations.downloaded = Boolean(cityData.downloaded && state.locations.cities.length > 0);
      }
    } catch (_error) {
      state.locations.downloaded = false;
    }
  }

  async function chooseGender(gender) {
    await loadLocationCatalog();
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
      state.salons = [];
      state.mode = 'live';
      toast(error.message || 'ارتباط با سرور برقرار نشد. دوباره تلاش کنید.', 'error');
    }
    renderSalons();
  }

  function safeImageUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
    try {
      const parsed = new URL(raw, window.location.origin);
      return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : '';
    } catch { return ''; }
  }

  function renderSalons(filter = '', resetCity = false) {
    renderStepHeader();
    const normalized = filter.trim().toLocaleLowerCase('fa-IR');
    const currentProvince = $('#salonProvinceFilter')?.value || '';
    const currentCity = resetCity ? '' : ($('#salonCityFilter')?.value || '');
    const branchProvinces = [...new Set(state.salons.flatMap((salon) => (salon.branches || []).map((branch) => branch.province).filter(Boolean)))].sort((a, b) => a.localeCompare(b, 'fa'));
    const allProvinces = state.locations.provinces.length
      ? state.locations.provinces.map((province) => province.name)
      : branchProvinces;
    const selectedProvinceRecord = state.locations.provinces.find((province) => province.name === currentProvince);
    const catalogueCities = state.locations.downloaded && currentProvince
      ? state.locations.cities.filter((city) => city.provinceId === selectedProvinceRecord?.id).map((city) => city.name)
      : [];
    const branchCities = [...new Set(state.salons.flatMap((salon) => (salon.branches || [])
      .filter((branch) => !currentProvince || branch.province === currentProvince)
      .map((branch) => branch.city).filter(Boolean)))].sort((a, b) => a.localeCompare(b, 'fa'));
    const allCities = catalogueCities.length ? catalogueCities : branchCities;
    const salons = state.salons.filter((salon) => {
      const searchable = `${salon.name} ${salon.description || ''} ${(salon.branches || []).map((branch) => `${branch.name} ${branch.address || ''} ${branch.province || ''} ${branch.city || ''}`).join(' ')}`.toLocaleLowerCase('fa-IR');
      const provinceMatch = !currentProvince || (salon.branches || []).some((branch) => branch.province === currentProvince);
      const cityMatch = !currentCity || (salon.branches || []).some((branch) => branch.city === currentCity && (!currentProvince || branch.province === currentProvince));
      return provinceMatch && cityMatch && (!normalized || searchable.includes(normalized));
    });
    const cards = salons.map((salon) => {
      const selected = state.salon?.id === salon.id;
      const branches = salon.branches || [];
      const branchCount = branches.length;
      const firstBranch = branches[0] || {};
      const bookingReady = branches.some((branch) => branch.isBookingReady);
      const activeServiceCount = Number(salon.activeServiceCount || 0);
      const address = [firstBranch.province, firstBranch.city, firstBranch.address].filter(Boolean).join('، ') || 'نشانی شعبه پس از انتخاب نمایش داده می‌شود';
      const cover = safeImageUrl(salon.coverUrl);
      const logo = safeImageUrl(salon.logoUrl);
      const image = cover
        ? `<img class="salon-cover-img" src="${escapeHtml(cover)}" alt="تصویر ${escapeHtml(salon.name)}" loading="lazy">`
        : `<span class="salon-cover-art ${state.gender === 'female' ? 'female' : 'male'}"><i>${state.gender === 'female' ? '✿' : '✦'}</i><b>${state.gender === 'female' ? 'BEAUTY STUDIO' : 'BARBER STUDIO'}</b></span>`;
      return `<button class="salon-directory-card ${selected ? 'selected' : ''}" type="button" data-salon-id="${escapeHtml(salon.id)}" aria-pressed="${selected ? 'true' : 'false'}">
        <span class="salon-directory-cover">${image}<span class="salon-type-pill">${state.gender === 'female' ? 'سالن زیبایی زنانه' : 'آرایشگاه مردانه'}</span>${logo ? `<span class="salon-logo-frame"><img src="${escapeHtml(logo)}" alt="لوگوی ${escapeHtml(salon.name)}" loading="lazy"></span>` : `<span class="salon-logo-frame salon-logo-fallback">${state.gender === 'female' ? '✿' : '✦'}</span>`}<span class="salon-branch-count">${formatNumber(branchCount)} شعبه فعال</span></span>
        <span class="salon-directory-info"><span class="salon-card-kicker">${bookingReady ? 'آماده دریافت درخواست رزرو' : 'ثبت‌شده در نوبتینو'}</span><strong>${escapeHtml(salon.name)}</strong><small>${escapeHtml(salon.description || 'برای مشاهده خدمات، تعرفه‌ها و زمان‌های آزاد انتخاب کنید.')}</small><span class="salon-location-line"><span>⌖</span>${escapeHtml(address)}</span><span class="salon-readiness-pill ${bookingReady ? 'ready' : 'setup'}">${bookingReady ? 'آماده رزرو' : `${formatNumber(activeServiceCount)} خدمت ثبت‌شده · تکمیل اتصال آرایشگر/تعرفه`}</span><span class="salon-card-action">${selected ? 'این سالن انتخاب شده است' : 'مشاهده سالن و خدمات'}<b>←</b></span></span>
      </button>`;
    }).join('');
    const branchOptions = state.salon?.branches?.map((branch) => `<option value="${escapeHtml(branch.id)}" ${state.branch?.id === branch.id ? 'selected' : ''}>${escapeHtml(branch.name)} — ${escapeHtml([branch.province, branch.city].filter(Boolean).join('، '))}</option>`).join('') || '';
    const provinceOptions = allProvinces.map((province) => `<option value="${escapeHtml(province)}" ${currentProvince === province ? 'selected' : ''}>${escapeHtml(province)}</option>`).join('');
    const cityPlaceholder = currentProvince ? 'همه شهرهای استان' : 'ابتدا استان را انتخاب کن';
    const cityOptions = allCities.map((city) => `<option value="${escapeHtml(city)}" ${currentCity === city ? 'selected' : ''}>${escapeHtml(city)}</option>`).join('');
    const locationHint = state.locations.downloaded
      ? `فهرست ${formatNumber(state.locations.cities.length)} شهر ایران آماده است.`
      : 'فهرست کامل شهرها هنوز دریافت نشده؛ در ترمینال پروژه یک‌بار npm run locations:download را اجرا کن.';
    setContent(`<div class="salon-discovery-hero"><span class="salon-discovery-kicker">${state.gender === 'female' ? 'WOMEN’S BEAUTY' : 'MEN’S GROOMING'} · نوبتینو</span><h3 class="content-heading">سالن مناسب خودت را پیدا کن</h3><p class="content-subheading">اطلاعات سالن، شعبه و خدمات را بررسی کن؛ سپس زمان مناسب را انتخاب کن.</p><div class="salon-discovery-highlights"><span>✓ سالن‌های منتشرشده</span><span>✓ خدمات و تعرفه شفاف</span><span>✓ درخواست رزرو آنلاین</span></div></div>
      <div class="salon-directory-toolbar"><div class="salon-directory-count"><strong>${formatNumber(salons.length)}</strong><span>سالن ثبت‌شده و منتشرشده</span></div><div class="salon-directory-filters"><label class="search-field"><svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg><input id="salonSearch" type="search" value="${escapeHtml(filter)}" placeholder="جست‌وجوی نام سالن، شهر یا نشانی" autocomplete="off" /></label><select id="salonProvinceFilter" aria-label="فیلتر استان"><option value="">همه استان‌ها</option>${provinceOptions}</select><select id="salonCityFilter" aria-label="فیلتر شهر" ${currentProvince ? '' : 'disabled'}><option value="">${cityPlaceholder}</option>${cityOptions}</select></div></div>
      ${state.locations.downloaded ? `<p class="location-catalog-hint">${locationHint}</p>` : `<p class="location-catalog-hint pending">${locationHint}</p>`}
      <div class="salon-directory-grid" id="salonOptions">${cards || `<div class="salon-empty-state"><span>⌕</span><strong>${state.salons.length ? 'سالن موردنظر پیدا نشد' : 'هنوز سالنی منتشر نشده است'}</strong><small>${state.salons.length ? 'عبارت جست‌وجو یا فیلتر شهر را تغییر بده.' : 'پس از ثبت و انتشار سالن توسط مدیر، سالن اینجا نمایش داده می‌شود.'}</small></div>`}</div>
      ${state.salon && state.salon.branches?.length > 1 ? `<div class="branch-row"><label for="branchSelect">انتخاب شعبه</label><select id="branchSelect">${branchOptions}</select></div>` : ''}`);
    const search = $('#salonSearch');
    if (search) search.addEventListener('input', (event) => {
      const province = $('#salonProvinceFilter')?.value || '';
      const city = $('#salonCityFilter')?.value || '';
      renderSalons(event.target.value);
      if ($('#salonProvinceFilter')) $('#salonProvinceFilter').value = province;
      if ($('#salonCityFilter')) $('#salonCityFilter').value = city;
    });
    $('#salonProvinceFilter')?.addEventListener('change', () => renderSalons($('#salonSearch')?.value || '', true));
    $('#salonCityFilter')?.addEventListener('change', () => renderSalons($('#salonSearch')?.value || ''));
    $$('.salon-directory-card[data-salon-id]').forEach((card) => card.addEventListener('click', () => {
      state.salon = state.salons.find((item) => item.id === card.dataset.salonId) || null;
      state.branch = state.salon?.branches?.[0] || null;
      const query = $('#salonSearch')?.value || '';
      renderSalons(query);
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
      state.services = [];
      toast(error.message || 'فهرست خدمات از سرور دریافت نشد.', 'error');
    }
    state.selectedServiceIds = state.selectedServiceIds.filter((id) => state.services.some((service) => service.id === id));
  }

  async function renderServices() {
    renderStepHeader();
    showLoading('در حال دریافت کاتالوگ کامل خدمات سالن');
    await loadServices();
    const selectedIds = new Set(state.selectedServiceIds);
    const categories = [...new Set(state.services.map((service) => service.categoryName || 'سایر خدمات'))];
    const bookableCount = state.services.filter((service) => Number(service.providerCount || 0) > 0).length;
    setContent(`<div class="service-catalog-heading">
        <div><span class="step-kicker">SERVICE MENU · ${state.gender === 'female' ? 'WOMEN' : 'MEN'}</span><h3 class="content-heading">خدمات ${state.gender === 'female' ? 'سالن زیبایی زنانه' : 'آرایشگاه مردانه'}</h3><p class="content-subheading">همه خدمات ثبت‌شده این سالن را ببین؛ می‌توانی چند خدمت را انتخاب کنی و در مرحله بعد آرایشگر ارائه‌دهنده را مشخص کنی.</p></div>
        <div class="service-catalog-count"><strong>${formatNumber(state.services.length)}</strong><span>خدمت در کاتالوگ</span><small>${formatNumber(bookableCount)} قابل رزرو</small></div>
      </div>
      <div class="service-catalog-toolbar"><label class="service-search-field"><span>⌕</span><input id="serviceSearch" type="search" placeholder="جستجوی نام خدمت، مثل کوتاهی، فید، ناخن..." autocomplete="off"></label><select id="serviceCategoryFilter" aria-label="دسته‌بندی خدمات"><option value="">همه دسته‌بندی‌ها</option>${categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join('')}</select></div>
      <div class="service-catalog-status"><span>✓ ${formatNumber(bookableCount)} خدمت دارای آرایشگر و تعرفه</span><span>◷ ${formatNumber(state.services.length - bookableCount)} خدمت در انتظار تخصیص آرایشگر</span></div>
      <div class="service-list" id="serviceCatalogGroups"></div>
      <div class="info-banner"><span>i</span><div>قیمت‌های پیشنهادی برای اطلاع اولیه هستند و با برچسب «قیمت‌ها تقریبی هستند» نمایش داده می‌شوند. خدمات در انتظار تخصیص نیز در فهرست مشخص‌اند؛ مدیر باید آن‌ها را به آرایشگر همان شعبه اختصاص دهد. مبلغ نهایی پیش از شروع خدمت به تأیید شما می‌رسد.</div></div>`);

    const drawGroups = () => {
      const query = String($('#serviceSearch')?.value || '').trim().toLocaleLowerCase('fa-IR');
      const categoryFilter = $('#serviceCategoryFilter')?.value || '';
      const filtered = state.services.filter((service) => {
        const category = service.categoryName || 'سایر خدمات';
        const searchable = `${service.name} ${service.description || ''} ${category}`.toLocaleLowerCase('fa-IR');
        return (!query || searchable.includes(query)) && (!categoryFilter || category === categoryFilter);
      });
      const groups = new Map();
      filtered.forEach((service) => {
        const key = service.categoryName || 'سایر خدمات';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(service);
      });
      $('#serviceCatalogGroups').innerHTML = [...groups.entries()].map(([category, services]) => `<section class="service-category"><div class="service-category-head"><h4 class="service-category-title">${escapeHtml(category)}</h4><span>${formatNumber(services.length)} خدمت</span></div><div class="service-category-grid">${services.map((service) => {
        const assigned = Number(service.providerCount || 0) > 0;
        return `<button class="service-card ${selectedIds.has(service.id) ? 'selected' : ''} ${assigned ? '' : 'unavailable'}" type="button" data-service-id="${escapeHtml(service.id)}" ${assigned ? '' : 'disabled'}>
          <span class="service-icon">${escapeHtml(service.icon || '✦')}</span><span class="service-info"><strong>${escapeHtml(service.name)}</strong><small>${escapeHtml(service.description || 'خدمات تخصصی سالن')}</small><b>${service.priceMode === 'consultation' ? 'پس از مشاوره' : service.priceMinToman != null ? servicePriceLabel(service) : 'قیمت پس از انتخاب آرایشگر'} <small> · ${formatDuration(service.durationMinutes || 0)}</small>${service.priceMode === 'approximate' ? '<em class="approximate-price-note">قیمت‌ها تقریبی هستند</em>' : service.priceMode === 'provider_range' ? '<em class="provider-range-note">بازه قیمت به آرایشگر انتخابی بستگی دارد</em>' : ''}${!assigned ? '<em class="service-unavailable">در انتظار اختصاص به آرایشگر</em>' : `<em class="service-provider-count">${formatNumber(service.providerCount)} آرایشگر ارائه‌دهنده</em>`}</b></span><span class="service-check">${selectedIds.has(service.id) ? '✓' : ''}</span>
        </button>`;
      }).join('')}</div></section>`).join('') || `<div class="empty-state">${state.services.length ? 'خدمتی با این جستجو پیدا نشد؛ عبارت یا دسته‌بندی را تغییر بده.' : 'هنوز خدمتی در کاتالوگ این سالن ثبت نشده است.'}</div>`;
      $$('.service-card[data-service-id]').forEach((card) => card.addEventListener('click', () => {
        const id = card.dataset.serviceId;
        if (state.selectedServiceIds.includes(id)) state.selectedServiceIds = state.selectedServiceIds.filter((item) => item !== id);
        else if (state.selectedServiceIds.length < 10) state.selectedServiceIds.push(id);
        else toast('حداکثر ۱۰ خدمت را می‌توان در یک نوبت انتخاب کرد.', 'error');
        selectedIds.clear(); state.selectedServiceIds.forEach((item) => selectedIds.add(item));
        card.classList.toggle('selected', selectedIds.has(id));
        const check = $('.service-check', card); if (check) check.textContent = selectedIds.has(id) ? '✓' : '';
        updateSummary();
        setContinue(state.selectedServiceIds.length > 0, 'حداقل یک خدمت را انتخاب کن.');
      }));
    };
    $('#serviceSearch').addEventListener('input', drawGroups);
    $('#serviceCategoryFilter').addEventListener('change', drawGroups);
    drawGroups();
    updateSummary();
    setContinue(state.selectedServiceIds.length > 0, 'می‌توانی چند خدمت را انتخاب کنی.');
  }

  async function loadEmployees() {
    try {
      const query = new URLSearchParams({ branchId: state.branch.id, serviceIds: state.selectedServiceIds.join(',') });
      const result = await api(`/public/salons/${state.salon.id}/employees?${query}`);
      state.employees = result.employees || [];
    } catch (error) {
      state.employees = [];
      toast(error.message || 'فهرست آرایشگران از سرور دریافت نشد.', 'error');
    }
  }

  async function loadEmployeePrices() {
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
      <div class="info-banner"><span>i</span><div>قیمت و مدت خدمات بر اساس تعرفه همین آرایشگر محاسبه می‌شود.</div></div>`);
    $$('.employee-card').forEach((card) => card.addEventListener('click', async () => {
      state.employee = state.employees.find((employee) => employee.id === card.dataset.employeeId) || null;
      await loadEmployeePrices();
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

  function renderConfirmation() {
    renderStepHeader();
    const selected = getSelectedServices();
    setContent(`<h3 class="content-heading">اطلاعات حساب و خلاصه رزرو</h3><p class="content-subheading">نام و شماره تماس از پروفایل شما خوانده می‌شود؛ برای تغییر آن‌ها به داشبورد مشتری بروید.</p>
      <div class="account-booking-details">
        <div><span>نام و نام خانوادگی</span><strong>${escapeHtml(state.customer.name || '')}</strong></div>
        <div><span>شماره تماس</span><strong>${escapeHtml(state.customer.phone || '')}</strong></div>
      </div>
      <div class="form-grid"><div class="form-field full"><label for="customerNote">توضیحات (اختیاری)</label><textarea id="customerNote" maxlength="1000" placeholder="توضیحی که بهتر است آرایشگر قبل از نوبت بداند…">${escapeHtml(state.customer.note)}</textarea></div></div>
      <div class="review-card" style="margin-top:16px">
        <div class="review-row"><span>نوع سالن و شعبه</span><strong>${state.gender === 'female' ? 'سالن زیبایی زنانه' : 'آرایشگاه مردانه'} · ${escapeHtml(state.branch?.name || '')}</strong></div>
        <div class="review-row"><span>سالن</span><strong>${escapeHtml(state.salon?.name || '')}</strong></div>
        <div class="review-row"><span>آرایشگر</span><strong>${escapeHtml(state.employee?.displayName || '')}</strong></div>
        <div class="review-services">${selected.map((service) => `<div class="review-service"><span>${escapeHtml(service.name)} · ${formatDuration(service.durationMinutes)}</span><strong>${servicePriceLabel(service)}</strong></div>`).join('')}</div>
        <div class="review-row"><span>تاریخ و ساعت</span><strong>${escapeHtml(localDateTimeLabel(state.slot?.startsAt))}</strong></div>
        <div class="review-total"><span>${hasConsultationPrice()?'مبلغ پس از مشاوره':hasApproximatePrice()?'مجموع تقریبی':'مبلغ خدمات'} · ${formatDuration(selectedDuration())}</span><strong>${selectedTotalLabel()}</strong></div>
      </div>
      <div class="info-banner"><span>✓</span><div>با ارسال درخواست، نوبت هنوز قطعی نیست. قیمت‌های تقریبی قطعی نیستند؛ آرایشگر مبلغ نهایی را پیش از شروع خدمت اعلام می‌کند و باید آن را تأیید کنید. وضعیت درخواست در داشبورد مشتری نمایش داده می‌شود.</div></div>`);
    const validate = () => {
      state.customer.note = $('#customerNote')?.value.trim() || '';
      const valid = state.customer.name.length >= 2 && /^\+?[0-9۰-۹٠-٩]{10,15}$/.test(state.customer.phone) && Boolean(state.slot) && hasValidPrice() && Boolean(state.authUser?.gender);
      setContinue(valid, valid ? 'همه اطلاعات آماده است.' : 'پروفایل مشتری یا زمان رزرو کامل نیست.');
    };
    $('#customerNote').addEventListener('input', validate);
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
      note: state.customer.note
    };
    try {
      if (state.mode !== 'live' || !state.authUser?.id) throw new Error('برای ثبت نوبت واقعی ابتدا وارد حساب مشتری شوید.');
      const result = await api('/appointments', { method:'POST', body: JSON.stringify(payload) });
      state.lastAppointment = result.appointment;
      renderSuccess(false);
    } catch (error) {
      toast(error.message || 'ثبت درخواست انجام نشد. لطفاً دوباره تلاش کن.', 'error');
      setContinue(true, 'می‌توانی دوباره درخواست را ارسال کنی.');
    } finally {
      state.loading = false;
      if (!els.success.classList.contains('hidden')) els.continue.disabled = true;
    }
  }
  function renderSuccess(isDemo) {
    const appointment = state.lastAppointment;
    els.successTicket.innerHTML = `<div>کد پیگیری: <strong>${escapeHtml(appointment.id)}</strong></div><div>سالن: <strong>${escapeHtml(state.salon.name)}</strong></div><div>آرایشگر: <strong>${escapeHtml(state.employee.displayName)}</strong></div><div>زمان: <strong>${escapeHtml(localDateTimeLabel(appointment.startsAt))}</strong></div><div>مبلغ: <strong>${formatToman(appointment.totalToman)}</strong></div>${isDemo ? '<div style="margin-top:8px;color:#a4774d">این فقط ثبت آزمایشی در مرورگر است و در پایگاه داده ذخیره نشده است.</div>' : '<div style="margin-top:8px;color:#258e7d">درخواست در سرور ثبت شد و در انتظار تأیید آرایشگر است.</div>'}`;
    showSection(els.success);
    window.scrollTo({ top:0, behavior:'smooth' });
  }

  els.previous.addEventListener('click', () => {
    if (state.step > 1) {
      if (state.step === 3) { state.employee = null; state.slot = null; }
      if (state.step === 4) state.slot = null;
      setStep(state.step - 1);
    }
  });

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
    state.gender = null; state.salon = null; state.branch = null; state.services = []; state.selectedServiceIds = [];
    state.employees = []; state.employee = null; state.date = null; state.slots = []; state.slot = null;
    state.customer.note = '';
    showLanding();
  });
  async function loadCustomerSession() {
    if (state.authUser) return state.authUser;
    const result = await api('/auth/me');
    if (result.user?.role !== 'customer') throw new Error('CUSTOMER_LOGIN_REQUIRED');
    state.authUser = result.user;
    state.customer.name = result.user.fullName || '';
    state.customer.phone = result.user.phone || '';
    return state.authUser;
  }

  async function handleGenderSelection(gender) {
    let user;
    try { user = await loadCustomerSession(); }
    catch (_error) {
      window.location.assign('/customer.html?next=booking');
      return;
    }
    if (!user.gender) {
      window.location.assign('/customer.html?completeProfile=1');
      return;
    }
    if (user.gender !== gender) {
      toast('نوع سالن بر اساس جنسیت ثبت‌شده در پروفایل انتخاب می‌شود.', 'error');
      return;
    }
    await chooseGender(gender);
  }

  $$('[data-gender]').forEach((button) => button.addEventListener('click', () => handleGenderSelection(button.dataset.gender)));
  $('#helpButton').addEventListener('click', () => els.helpDialog.showModal());
  $('#closeHelp').addEventListener('click', () => els.helpDialog.close());
  $('#newBookingButton').addEventListener('click', () => {
    state.gender = null; state.salon = null; state.branch = null; state.services = []; state.selectedServiceIds = [];
    state.employees = []; state.employee = null; state.date = null; state.slots = []; state.slot = null;
    state.customer.note = '';
    state.lastAppointment = null;
    showLanding();
  });

  // The initial landing is public, but starting a booking requires a customer account.
  async function initializeCustomerContext() {
    const startBooking = new URLSearchParams(window.location.search).get('startBooking') === '1';
    try {
      const user = await loadCustomerSession();
      if (user.gender) $$('[data-gender]').forEach(button => button.classList.toggle('hidden', button.dataset.gender !== user.gender));
      if (startBooking) {
        if (!user.gender) window.location.assign('/customer.html?completeProfile=1');
        else await chooseGender(user.gender);
      }
    } catch (_error) {
      if (startBooking) window.location.assign('/customer.html?next=booking');
    }
  }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  showLanding();
  initializeCustomerContext();
})();
