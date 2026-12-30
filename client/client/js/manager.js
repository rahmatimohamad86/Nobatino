(() => {
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const state={user:null,salons:[],salon:null,branches:[],services:[],employees:[],availableBarbers:[],tab:'overview',customers:[],appointments:[],locations:{provinces:[],cities:[],downloaded:false}};
const content=$('#managerContent');
async function api(path,options={}){
  const r=await fetch('/api'+path,{credentials:'same-origin',headers:{'Content-Type':'application/json',...(options.headers||{})},...options});
  const data=r.status===204?{}:await r.json().catch(()=>({}));
  if(!r.ok){
    const message=data?.error?.message||data?.message||(typeof data?.error==='string'?data.error:'خطا در ارتباط با سرور');
    const details=Array.isArray(data?.error?.details)?data.error.details.map(x=>x.message).filter(Boolean).join('، '):'';
    const error=new Error(details?`${message} (${details})`:message);
    error.status=r.status; error.code=data?.error?.code||data?.code||null;
    throw error;
  }
  return data;
}

async function loadLocationCatalog(){
  try{
    const p=await fetch('/data/iran-provinces.json',{cache:'no-cache'});
    if(p.ok){const data=await p.json();state.locations.provinces=Array.isArray(data.provinces)?data.provinces:[];}
  }catch{}
  try{
    const c=await fetch('/data/iran-cities.json',{cache:'no-cache'});
    if(c.ok){const data=await c.json();state.locations.cities=Array.isArray(data.cities)?data.cities:[];state.locations.downloaded=Boolean(data.downloaded&&data.cities.length);}
  }catch{}
}
function locationFields(groupId='salonLocation'){
  const provinces=state.locations.provinces;
  const initialProvince=provinces[0]?.name||'';
  const cityList=state.locations.cities.filter(x=>x.provinceId===provinces[0]?.id);
  const cityControl=state.locations.downloaded
    ? `<select name="city" data-location-city required><option value="">ابتدا شهر را انتخاب کن</option>${cityList.map(x=>`<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>`
    : `<input name="city" data-location-city type="text" required minlength="2" maxlength="100" placeholder="نام شهر را وارد کن">`;
  return `<div class="location-fields" id="${groupId}" data-location-group>
    <label>استان<select name="province" data-location-province required><option value="">انتخاب استان</option>${provinces.map(p=>`<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('')}</select></label>
    <label>شهر${cityControl}</label>
    ${state.locations.downloaded?'':'<p class="location-data-hint">برای فعال‌شدن فهرست همه شهرها، یک‌بار دستور <code>npm run locations:download</code> را اجرا کن. تا آن زمان نام شهر را دستی وارد کن.</p>'}
  </div>`;
}
function bindLocationFields(rootElement=document){
  rootElement.querySelectorAll('[data-location-group]').forEach(group=>{
    const province=group.querySelector('[data-location-province]');
    const city=group.querySelector('[data-location-city]');
    if(!province||!city||!state.locations.downloaded)return;
    const update=()=>{
      const selected=state.locations.provinces.find(p=>p.name===province.value);
      const options=state.locations.cities.filter(x=>x.provinceId===selected?.id);
      city.innerHTML=`<option value="">انتخاب شهر</option>${options.map(x=>`<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}`;
    };
    province.addEventListener('change',update);
  });
}

function toast(m){const el=document.createElement('div');el.className='toast';el.textContent=m;$('#managerToast').append(el);setTimeout(()=>el.remove(),3000)}
function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function panel(title,sub,body){content.innerHTML=`<section class="glass-panel manager-panel"><h2>${title}</h2><p class="muted">${sub||''}</p>${body}</section>`}
async function init(){try{const me=await api('/auth/me');state.user=me.user;$('#managerName').textContent=me.user.fullName||'مدیر سالن';await loadLocationCatalog();await loadSalons()}catch(e){content.innerHTML=`<section class="glass-panel manager-panel"><h2>ورود به پنل مدیریت</h2><p class="muted">${esc(e.message)}؛ ابتدا با حساب مدیر سالن یا مالک وارد شوید.</p><a class="primary-button" href="/">رفتن به صفحه اصلی</a></section>`}}
async function loadSalons(preferredSalonId=null){
  const d=await api('/management/salons');
  state.salons=d.salons||[];
  const canRegister=['owner','salon_manager'].includes(state.user?.role);
  $('#registerSalonButton').hidden=!canRegister;
  $('#salonSelect').innerHTML=state.salons.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')||'<option value="">هنوز سالنی ثبت نشده</option>';
  if(state.salons.length){
    state.salon=state.salons.find(s=>s.id===preferredSalonId)||state.salons[0];
    $('#salonSelect').value=state.salon.id;
    await render();
  } else if(canRegister) {
    state.salon=null;
    renderCreateSalon();
  } else {
    panel('سالن به حساب کاربری متصل نیست','برای ثبت و مدیریت سالن باید با حساب مدیر سالن وارد شوید.','<a class="secondary-button" href="/">بازگشت</a>');
  }
}
function renderCreateSalon(){
  const hasExisting=state.salons.length>0;
  panel(hasExisting?'ثبت سالن جدید':'ثبت اولین سالن','ثبت سالن بر عهده مدیر/صاحب همان سالن است. پس از ثبت، کاتالوگ خدمات پیشنهادی کامل زنانه یا مردانه به‌صورت خودکار اضافه می‌شود؛ سپس آرایشگرها را متصل و قیمت‌ها را بازبینی کن.',
    `<form id="createSalon" class="manager-form salon-registration-form">
      <label>نام سالن<input name="name" placeholder="مثلاً سالن زیبایی آوا" required minlength="2" maxlength="160"></label>
      <label>نوع سالن<select name="gender" required><option value="male">آرایشگاه مردانه</option><option value="female">سالن زیبایی زنانه</option></select></label>
      <label>شماره تماس<input name="phone" type="tel" placeholder="شماره تماس سالن" maxlength="20"></label>
      <label>توضیحات<input name="description" placeholder="توضیحات کوتاه درباره سالن" maxlength="4000"></label>
      <label>تصویر یا لوگوی سالن (نشانی تصویر)<input name="logoUrl" type="url" placeholder="https://..."></label>
      <label>تصویر کاور سالن (نشانی تصویر)<input name="coverUrl" type="url" placeholder="https://..."></label>
      <label>نام شعبه اصلی<input name="branchName" placeholder="مثلاً شعبه مرکزی" required minlength="2" maxlength="120"></label>
      ${locationFields('salonRegistrationLocation')}
      <label class="salon-address-field">نشانی کامل<input name="address" placeholder="استان، شهر، خیابان، پلاک" required minlength="5" maxlength="2000"></label>
      <label class="publish-toggle"><input type="checkbox" name="isPublished"> انتشار سالن پس از تکمیل خدمات و تعرفه‌ها</label>
      <p class="salon-publish-hint">پیشنهاد می‌شود ابتدا سالن، شعبه، خدمات، آرایشگر و تعرفه را کامل کنی؛ سپس سالن را برای مشتریان منتشر کن. انتشار زودتر از تکمیل، توسط سرور مسدود می‌شود.</p>
      <div class="salon-registration-actions"><button class="primary-button" type="submit">ثبت سالن و شعبه اصلی</button>${hasExisting?'<button class="secondary-button" type="button" id="cancelSalonRegistration">انصراف</button>':''}</div>
    </form>`);
  bindLocationFields($('#createSalon'));
  $('#createSalon').onsubmit=async e=>{
    e.preventDefault();
    const button=e.submitter||e.target.querySelector('[type=submit]');
    button.disabled=true;
    try{
      const formData=Object.fromEntries(new FormData(e.target));
      for(const key of ['logoUrl','coverUrl']) if(!String(formData[key]||'').trim()) formData[key]=null;
      const result=await api('/management/salons',{method:'POST',body:JSON.stringify({...formData,isPublished:e.target.elements.isPublished.checked})});
      if(!result.salon?.id||!result.branch?.id) throw new Error('پاسخ ثبت سالن کامل نیست؛ صفحه را تازه‌سازی کن و فهرست سالن‌ها را بررسی کن.');
      toast(`سالن و شعبه ذخیره شد؛ ${Number(result.catalog?.servicesAdded||0)} خدمت پیشنهادی به کاتالوگ اضافه شد. ${result.catalog?.servicesAssignedToSoleBarber ? `${result.catalog.servicesAssignedToSoleBarber} خدمت هم به آرایشگر یگانه با قیمت تقریبی متصل شد.` : 'اکنون آرایشگرها را متصل و خدمات قابل ارائه را اختصاص بده.'}`);
      await loadSalons(result.salon.id);
    }catch(x){toast(x.message);button.disabled=false;}
  };
  $('#cancelSalonRegistration')?.addEventListener('click',()=>{
    state.salon=state.salons[0]||null;
    if(state.salon){$('#salonSelect').value=state.salon.id;render();}
  });
}
async function loadData(){if(!state.salon)return;const id=state.salon.id;const [b,s,e,a]=await Promise.all([api(`/management/salons/${id}/branches`),api(`/management/salons/${id}/services`),api(`/management/salons/${id}/employees`),api(`/management/salons/${id}/available-barbers`)]);state.branches=b.branches||[];state.services=s.services||[];state.employees=e.employees||[];state.availableBarbers=a.accounts||[]}
async function render(){if(!state.salon)return renderCreateSalon();content.innerHTML='<section class="glass-panel manager-panel">در حال بارگذاری اطلاعات سالن...</section>';try{await loadData();if(state.tab==='overview')await overview();if(state.tab==='branches')branches();if(state.tab==='services')services();if(state.tab==='employees')employees();if(state.tab==='appointments')await appointments();if(state.tab==='customers')await customers();if(state.tab==='access')await accessControl();if(state.tab==='subscriptions')await subscriptions()}catch(e){panel('خطا در دریافت اطلاعات',e.message,'<p class="muted">اتصال سرور و دسترسی حساب را بررسی کن.</p>')}}
async function overview(){
  const active=state.employees.filter(x=>x.isActive).length;
  let readiness;
  try{readiness=await api(`/management/salons/${state.salon.id}/readiness`)}
  catch(error){throw new Error(`وضعیت آماده‌سازی سالن دریافت نشد: ${error.message}`)}
  const checks=(readiness.checks||[]).map(item=>`<div class="readiness-check ${item.done?'done':'pending'}"><span class="readiness-mark">${item.done?'✓':'!'}</span><span>${esc(item.label)}</span><strong>${item.done?'تکمیل':'باقی‌مانده'}</strong></div>`).join('');
  const actions=`<div class="manager-grid onboarding-actions"><button class="secondary-button" data-jump="branches">۱. مدیریت شعب</button><button class="secondary-button" data-jump="services">۲. ثبت خدمات</button><button class="secondary-button" data-jump="employees">۳. آرایشگرها را متصل کن و قیمت را تنظیم کن</button></div>`;
  const publishHint=readiness.canPublish?'همه پیش‌نیازها کامل‌اند؛ می‌توانی سالن را برای مشتریان منتشر کنی.':`برای انتشار، این موارد باقی مانده است: ${(readiness.blockers||[]).map(esc).join('، ')}`;
  panel(`سلام ${esc(state.user?.fullName||'مدیر')}`,'مرکز مدیریت سالن؛ ابتدا اطلاعات و تیم را کامل کن، سپس سالن را در فهرست مشتریان منتشر کن.',
    `<div class="manager-grid manager-kpi-grid">
      <div class="metric">شعب فعال<strong>${state.branches.filter(x=>x.isActive).length}</strong></div>
      <div class="metric">کل شعب<strong>${state.branches.length}</strong></div>
      <div class="metric">آرایشگران فعال<strong>${active}</strong></div>
      <div class="metric">خدمات تعریف‌شده<strong>${state.services.length}</strong></div>
    </div>
    <section class="glass-panel salon-readiness-panel"><div class="readiness-heading"><div><span class="step-kicker">SALON LAUNCH CHECKLIST</span><h3>آمادگی سالن برای نمایش به مشتری</h3><p class="muted">تا همه مراحل ضروری تکمیل نشوند، سالن در فهرست عمومی منتشر نمی‌شود.</p></div><span class="readiness-status ${readiness.canPublish?'ready':'setup'}">${readiness.canPublish?'آماده انتشار':'در حال تکمیل'}</span></div>
      <div class="readiness-counts"><div><strong>${readiness.counts.activeBranches}</strong><small>شعب فعال</small></div><div><strong>${readiness.counts.activeServices}</strong><small>خدمات فعال</small></div><div><strong>${readiness.counts.activeEmployees}</strong><small>آرایشگر فعال</small></div><div><strong>${readiness.counts.bookableServices}</strong><small>خدمات قابل رزرو</small></div></div>
      <div class="readiness-list">${checks}</div>${actions}
      <div class="publication-control glass-panel"><div><strong>نمایش در فهرست مشتریان</strong><small>${esc(publishHint)}</small></div><button type="button" class="${state.salon.isPublished?'secondary-button':'primary-button'}" id="toggleSalonPublication" ${!state.salon.isPublished&&!readiness.canPublish?'disabled title="ابتدا مراحل آماده‌سازی را تکمیل کن"':''}>${state.salon.isPublished?'غیرفعال‌کردن نمایش':'انتشار سالن برای مشتریان'}</button></div>
    </section>
    <div class="manager-form-actions salon-lifecycle-actions">
      <button type="button" class="secondary-button" id="toggleSalonStatus">${state.salon.isActive?'غیرفعال‌کردن سالن':'فعال‌سازی سالن'}</button>
      <button type="button" class="danger-button" id="archiveSalon">بایگانی / حذف سالن</button>
    </div>
    <section class="manager-subpanel"><h3>اطلاعات اصلی سالن</h3><form id="salonProfileForm" class="manager-form salon-profile-form">
      <label>نام سالن<input name="name" value="${esc(state.salon.name)}" required minlength="2" maxlength="160"></label>
      <label>شماره تماس<input name="phone" value="${esc(state.salon.phone||'')}" maxlength="20"></label>
      <label class="wide-field">توضیحات سالن<textarea name="description" rows="3" maxlength="4000">${esc(state.salon.description||'')}</textarea></label>
      <label>نشانی لوگو<input name="logoUrl" type="url" value="${esc(state.salon.logoUrl||'')}" placeholder="https://..."></label>
      <label>نشانی تصویر کاور<input name="coverUrl" type="url" value="${esc(state.salon.coverUrl||'')}" placeholder="https://..."></label>
      <button class="primary-button" type="submit">ذخیره اطلاعات سالن</button>
    </form></section>
    <section class="manager-subpanel"><h3>شعب فعال</h3><div class="manager-list">${state.branches.map(b=>`<article class="manager-item"><div><strong>${esc(b.name)}</strong><small>${esc([b.province,b.city].filter(Boolean).join('، '))} · ${esc(b.address)}</small></div><span class="status-pill ${b.isActive?'':'off'}">${b.isActive?'فعال':'غیرفعال'}</span></article>`).join('')||'<div class="empty-state">هنوز شعبه‌ای ثبت نشده است.</div>'}</div></section>
    <div class="manager-panel"><h2>اقدام‌های سریع</h2>${actions}</div>`);
  $$('[data-jump]').forEach(b=>b.onclick=()=>switchTab(b.dataset.jump));
  $('#salonProfileForm')?.addEventListener('submit',async e=>{
    e.preventDefault();
    const data=Object.fromEntries(new FormData(e.target));
    for(const key of ['logoUrl','coverUrl']) if(!String(data[key]||'').trim()) data[key]=null;
    try{await api(`/management/salons/${state.salon.id}`,{method:'PATCH',body:JSON.stringify(data)});toast('اطلاعات سالن ذخیره شد.');await loadSalons(state.salon.id)}catch(error){toast(error.message)}
  });
  $('#toggleSalonPublication')?.addEventListener('click',async()=>{try{const isPublished=!state.salon.isPublished;await api(`/management/salons/${state.salon.id}/publication`,{method:'PATCH',body:JSON.stringify({isPublished})});toast(isPublished?'سالن پس از تکمیل پیش‌نیازها در فهرست مشتریان منتشر شد.':'نمایش سالن برای مشتریان غیرفعال شد.');await loadSalons(state.salon.id)}catch(e){toast(e.message)}});
  $('#toggleSalonStatus')?.addEventListener('click',async()=>{try{const isActive=!state.salon.isActive;await api(`/management/salons/${state.salon.id}/status`,{method:'PATCH',body:JSON.stringify({isActive})});toast(isActive?'سالن فعال شد.':'سالن غیرفعال شد و از فهرست مشتریان خارج شد.');await loadSalons(state.salon.id)}catch(e){toast(e.message)}});
  $('#archiveSalon')?.addEventListener('click',async()=>{if(!window.confirm(`سالن «${state.salon.name}» از فهرست مشتریان خارج و بایگانی شود؟ سوابق قبلی حذف نمی‌شوند.`))return;try{await api(`/management/salons/${state.salon.id}`,{method:'DELETE'});toast('سالن بایگانی شد؛ سوابق آن حفظ شده‌اند.');await loadSalons(state.salon.id)}catch(e){toast(e.message)}});
}

function branches(){
  panel('مدیریت شعب','برای هر شعبه نشانی و شهر مستقل ثبت کن. فقط شعب فعال در فهرست مشتریان و فرایند رزرو نمایش داده می‌شوند.',
    `<form id="branchForm" class="manager-form branch-create-form"><label>نام شعبه<input name="name" placeholder="مثلاً شعبه تجریش" required></label>${locationFields('branchLocation')}<label class="wide-field">نشانی کامل<input name="address" placeholder="خیابان، کوچه، پلاک، واحد" required></label><button class="primary-button">ثبت شعبه جدید</button></form>
    <div class="branch-management-grid">${state.branches.map(b=>`<article class="branch-management-card glass-panel"><div class="branch-card-head"><div><span class="step-kicker">SALON BRANCH</span><h3>${esc(b.name)}</h3></div><span class="status-pill ${b.isActive?'':'off'}">${b.isActive?'فعال':'غیرفعال'}</span></div><p>${esc([b.province,b.city].filter(Boolean).join('، '))}</p><p>${esc(b.address)}</p><details class="branch-edit-details"><summary>ویرایش اطلاعات شعبه</summary><form class="manager-form" data-branch-edit="${b.id}"><label>نام<input name="name" value="${esc(b.name)}" required></label><label>استان<input name="province" value="${esc(b.province||'')}" required></label><label>شهر<input name="city" value="${esc(b.city)}" required></label><label class="wide-field">نشانی<input name="address" value="${esc(b.address)}" required></label><button class="primary-button">ذخیره تغییرات</button></form></details><div class="manager-form-actions"><button class="${b.isActive?'secondary-button':'primary-button'}" data-branch-status="${b.id}" data-active="${!b.isActive}">${b.isActive?'غیرفعال‌کردن شعبه':'فعال‌سازی شعبه'}</button><button type="button" class="danger-button" data-branch-delete="${b.id}">بایگانی شعبه</button></div></article>`).join('')||'<div class="empty-state">هنوز شعبه‌ای ثبت نشده است.</div>'}</div>`);
  bindLocationFields($('#branchForm'));
  $('#branchForm').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{await api(`/management/salons/${state.salon.id}/branches`,{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});toast('شعبه ثبت شد و در اطلاعات سالن قرار گرفت.');await render()}catch(x){toast(x.message);button.disabled=false}};
  $$('[data-branch-edit]').forEach(form=>form.onsubmit=async e=>{e.preventDefault();try{await api(`/management/salons/${state.salon.id}/branches/${form.dataset.branchEdit}`,{method:'PATCH',body:JSON.stringify(Object.fromEntries(new FormData(form)))});toast('اطلاعات شعبه به‌روزرسانی شد.');await render()}catch(error){toast(error.message)}});
  $$('[data-branch-status]').forEach(b=>b.onclick=async()=>{try{await api(`/management/salons/${state.salon.id}/branches/${b.dataset.branchStatus}/status`,{method:'PATCH',body:JSON.stringify({isActive:b.dataset.active==='true'})});toast('وضعیت شعبه تغییر کرد.');render()}catch(x){toast(x.message)}})
  $$('[data-branch-delete]').forEach(b=>b.onclick=async()=>{const item=b.closest('.branch-management-card');const name=item?.querySelector('h3')?.textContent||'این شعبه';if(!confirm(`شعبه «${name}» بایگانی شود؟ سوابق نوبت‌های قبلی حفظ می‌شوند.`))return;try{await api(`/management/salons/${state.salon.id}/branches/${b.dataset.branchDelete}`,{method:'DELETE'});toast('شعبه بایگانی شد.');await render()}catch(error){toast(error.message)}});
}
function services(){
  const gender=state.salon.gender;
  const genderLabel=gender==='female'?'زنانه':'مردانه';
  panel('کاتالوگ خدمات سالن',`خدمات پیشنهادی ${genderLabel} را به فهرست سالن اضافه کن یا خدمت اختصاصی بساز. مدیر سالن نام خدمت، دسته و مدت را مدیریت می‌کند؛ قیمت فقط در پنل هر آرایشگر تنظیم می‌شود.`,
    `<section class="catalog-import-hero glass-panel">
      <div><strong>کاتالوگ آماده ${genderLabel}</strong><small>خدمات دسته‌بندی‌شده همراه با بازه قیمت پیشنهادی اولیه؛ آرایشگر قبل از نمایش به مشتری قیمت را بازبینی می‌کند.</small></div>
      <button class="primary-button" type="button" id="importSuggestedCatalog">افزودن خدمات پیشنهادی</button>
    </section>
    <div class="info-banner"><span>i</span><div>قیمت‌های پیشنهادی صرفاً نقطه شروع هستند. پس از تخصیص خدمت به آرایشگر، او می‌تواند قیمت ثابت، بازه تقریبی یا «پس از مشاوره» را انتخاب کند. مشتری برچسب «قیمت‌ها تقریبی هستند» را واضح می‌بیند.</div></div>
    <form id="serviceForm" class="manager-form service-create-form">
      <label>نام خدمت<input name="name" placeholder="مثلاً خدمت تخصصی جدید" required minlength="2" maxlength="140"></label>
      <label>نوع خدمت<input value="${genderLabel}" readonly aria-readonly="true"></label>
      <label>مدت پیش‌فرض (دقیقه)<input name="defaultDurationMinutes" type="number" min="5" max="720" step="5" value="30" required></label>
      <label>قیمت پیشنهادی از (تومان)<input name="suggestedPriceMinToman" type="number" min="0" max="1000000000" step="1000" value="0" placeholder="مثلاً ۳۰۰۰۰۰"></label>
      <label>قیمت پیشنهادی تا (تومان)<input name="suggestedPriceMaxToman" type="number" min="0" max="1000000000" step="1000" value="0" placeholder="مثلاً ۴۵۰۰۰۰"></label>
      <label class="service-description-field">توضیحات خدمت<input name="description" placeholder="توضیحات کوتاه خدمت"></label>
      <p class="muted service-description-field">این بازه فقط قیمت پیشنهادی تقریبی است. مدیر و آرایشگر می‌توانند تعرفه هر آرایشگر را تغییر دهند.</p>
      <button class="primary-button" type="submit">افزودن خدمت اختصاصی</button>
    </form>
    <div class="manager-list">${state.services.map(s=>`<article class="manager-item service-manager-item"><div><strong>${esc(s.name)}</strong><small>${s.gender==='female'?'زنانه':'مردانه'} · ${esc(s.categoryName||'بدون دسته')} · ${esc(s.description||'بدون توضیح')} · ${s.assignedEmployees} آرایشگر · مدت پایه ${s.defaultDurationMinutes||30} دقیقه</small>${Number(s.suggestedPriceMinToman)>0?`<b class="service-base-price">پیشنهاد اولیه: ${money(s.suggestedPriceMinToman)} تا ${money(s.suggestedPriceMaxToman)} تومان · قیمت‌ها تقریبی هستند</b>`:'<b class="muted">قیمت پس از تخصیص توسط مدیر یا آرایشگر تعیین می‌شود.</b>'}</div><span class="status-pill ${s.isActive?'':'off'}">${s.isActive?'فعال':'غیرفعال'}</span><details class="service-edit-details"><summary>ویرایش خدمت</summary><form class="manager-form" data-service-edit="${s.id}"><label>نام خدمت<input name="name" value="${esc(s.name)}" required></label><label>مدت پیش‌فرض<input name="defaultDurationMinutes" type="number" min="5" max="720" value="${s.defaultDurationMinutes||30}" required></label><label>قیمت پیشنهادی از<input name="suggestedPriceMinToman" type="number" min="0" max="1000000000" value="${Number(s.suggestedPriceMinToman||0)}"></label><label>قیمت پیشنهادی تا<input name="suggestedPriceMaxToman" type="number" min="0" max="1000000000" value="${Number(s.suggestedPriceMaxToman||0)}"></label><label class="wide-field">توضیحات<input name="description" value="${esc(s.description||'')}"></label><button class="primary-button">ذخیره خدمت</button></form></details><div class="manager-form-actions"><button class="secondary-button" data-service-status="${s.id}" data-active="${!s.isActive}">${s.isActive?'غیرفعال‌کردن':'فعال‌سازی'}</button><button type="button" class="danger-button" data-service-delete="${s.id}">بایگانی خدمت</button></div></article>`).join('')||'<div class="empty-state">هنوز خدمتی تعریف نشده است.</div>'}</div>`);
  $('#importSuggestedCatalog').onclick=async()=>{
    if(!window.confirm(`کاتالوگ پیشنهادی ${genderLabel} به سالن اضافه شود؟ خدمات تکراری دوباره ساخته نمی‌شوند.`))return;
    const button=$('#importSuggestedCatalog');button.disabled=true;
    try{const result=await api(`/management/salons/${state.salon.id}/service-catalog/import`,{method:'POST',body:JSON.stringify({gender})});toast(`${result.totalCatalogServices||result.createdServices} خدمت در کاتالوگ سالن آماده شد؛ ${result.assignedServices||0} خدمت با قیمت پیشنهادی به آرایشگر یگانه متصل شد.`);await render();}
    catch(error){toast(error.message);button.disabled=false;}
  };
  $('#serviceForm').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));d.gender=gender;d.defaultDurationMinutes=Number(d.defaultDurationMinutes);d.suggestedPriceMinToman=Number(d.suggestedPriceMinToman||0);d.suggestedPriceMaxToman=Number(d.suggestedPriceMaxToman||0);try{await api(`/management/salons/${state.salon.id}/services`,{method:'POST',body:JSON.stringify(d)});toast('خدمت با بازه پیشنهادی به فهرست سالن اضافه شد؛ مدیر و آرایشگر می‌توانند تعرفه اختصاصی را ویرایش کنند.');await render()}catch(x){toast(x.message)}};
  $$('[data-service-edit]').forEach(form=>form.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(form));d.defaultDurationMinutes=Number(d.defaultDurationMinutes);d.suggestedPriceMinToman=Number(d.suggestedPriceMinToman||0);d.suggestedPriceMaxToman=Number(d.suggestedPriceMaxToman||0);try{await api(`/management/salons/${state.salon.id}/services/${form.dataset.serviceEdit}`,{method:'PATCH',body:JSON.stringify(d)});toast('اطلاعات و قیمت پیشنهادی خدمت ذخیره شد.');await render()}catch(error){toast(error.message)}});
  $$('[data-service-status]').forEach(b=>b.onclick=async()=>{try{await api(`/management/salons/${state.salon.id}/services/${b.dataset.serviceStatus}/status`,{method:'PATCH',body:JSON.stringify({isActive:b.dataset.active==='true'})});toast('وضعیت خدمت تغییر کرد');render()}catch(x){toast(x.message)}});
  $$('[data-service-delete]').forEach(b=>b.onclick=async()=>{const item=b.closest('.manager-item');const name=item?.querySelector('strong')?.textContent||'این خدمت';if(!confirm(`خدمت «${name}» از فهرست مشتریان حذف و بایگانی شود؟ سوابق نوبت‌های قبلی حفظ می‌شوند.`))return;try{await api(`/management/salons/${state.salon.id}/services/${b.dataset.serviceDelete}`,{method:'DELETE'});toast('خدمت بایگانی شد و دیگر برای رزرو جدید نمایش داده نمی‌شود.');await render()}catch(error){toast(error.message)}});
}

async function appointments(){
  const statusFilter=$('#appointmentStatusFilter')?.value||'';
  const qs=statusFilter?`?status=${encodeURIComponent(statusFilter)}`:'';
  const d=await api(`/management/salons/${state.salon.id}/appointments${qs}`);
  state.appointments=d.appointments||[];
  panel('مدیریت نوبت‌ها','درخواست‌های رزرو، وضعیت پرداخت و تصمیم‌گیری مدیر سالن.',
    `<div class="manager-toolbar-inline"><label>فیلتر وضعیت<select id="appointmentStatusFilter"><option value="">همه وضعیت‌ها</option><option value="pending">در انتظار تأیید</option><option value="confirmed">تأییدشده</option><option value="completed">انجام‌شده</option><option value="rejected">ردشده</option><option value="cancelled">لغوشده</option><option value="no_show">عدم مراجعه</option></select></label><button id="reloadAppointments" class="secondary-button">به‌روزرسانی</button></div>
    <div class="manager-list">${state.appointments.map(a=>`<article class="manager-item appointment-item"><div class="appointment-main"><strong>${esc(a.customerName)}</strong><small>${esc(a.customerPhone)} · ${esc(a.branchName)} · ${esc(a.employeeName)}</small><small>${faDate(a.startsAt)} تا ${faDate(a.endsAt)}</small><small>${(a.services||[]).map(x=>`${esc(x.name)} (${money(x.priceToman)})`).join('، ')}</small><small>مبلغ نوبت: ${money(a.totalToman)} · وصول‌شده: ${money(a.paidToman)}</small>${a.note?`<small>توضیح مشتری: ${esc(a.note)}</small>`:''}${a.decisionNote?`<small>توضیح تصمیم: ${esc(a.decisionNote)}</small>`:''}</div><div class="appointment-actions"><span class="status-pill ${a.status==='pending'?'wait':(['rejected','cancelled','no_show'].includes(a.status)?'off':'')}">${statusText(a.status)}</span>${a.status==='pending'?`<button class="primary-button" data-appointment-decision="approve" data-id="${a.id}">تأیید نوبت</button><button class="danger-button" data-appointment-decision="reject" data-id="${a.id}">رد درخواست</button>`:''}</div></article>`).join('')||'<div class="empty-state">نوبتی با این وضعیت ثبت نشده است.</div>'}</div>`);
  $('#appointmentStatusFilter').value=statusFilter;
  $('#appointmentStatusFilter').onchange=appointments;
  $('#reloadAppointments').onclick=appointments;
  $$('[data-appointment-decision]').forEach(btn=>btn.onclick=async()=>{
    let reason='';
    if(btn.dataset.appointmentDecision==='reject'){
      reason=window.prompt('دلیل رد درخواست را وارد کن:')||'';
      if(!reason.trim()){toast('برای رد درخواست، دلیل را وارد کن.');return;}
    } else if(!window.confirm('این نوبت تأیید شود؟')) return;
    btn.disabled=true;
    try{await api(`/management/salons/${state.salon.id}/appointments/${btn.dataset.id}/decision`,{method:'POST',body:JSON.stringify({decision:btn.dataset.appointmentDecision,reason})});toast('وضعیت نوبت ثبت شد.');await appointments();}
    catch(e){toast(e.message);btn.disabled=false;}
  });
}
async function customers(query=''){
  const d=await api(`/management/salons/${state.salon.id}/customers${query?`?q=${encodeURIComponent(query)}`:''}`);
  state.customers=d.customers||[];
  panel('مدیریت مشتریان','فهرست مشتریان بر اساس سوابق رزرو در این سالن؛ اطلاعات بر اساس شماره تماس گروه‌بندی شده است.',
    `<form id="customerSearch" class="manager-form customer-search"><input name="q" value="${esc(query)}" placeholder="جستجو با نام یا شماره تماس"><button class="primary-button">جستجو</button><button type="button" id="clearCustomerSearch" class="secondary-button">پاک‌کردن</button></form>
    <div class="manager-list">${state.customers.map(c=>`<article class="manager-item customer-item"><div><strong>${esc(c.name)}</strong><small>${esc(c.phone)}</small><small>${c.appointmentsCount} نوبت · ${c.completedCount} انجام‌شده · ${c.pendingCount} در انتظار</small><small>ارزش خدمات انجام‌شده: ${money(c.completedValueToman)} · پرداخت ثبت‌شده: ${money(c.paidToman)}</small><small>آخرین مراجعه: ${faDate(c.lastVisitAt)}</small></div><button class="secondary-button" data-customer-history="${encodeURIComponent(c.phone)}">مشاهده سوابق</button></article>`).join('')||'<div class="empty-state">مشتری مطابق جستجو پیدا نشد.</div>'}</div><div id="customerHistory" class="customer-history-slot"></div>`);
  $('#customerSearch').onsubmit=e=>{e.preventDefault();customers(new FormData(e.target).get('q')||'')};
  $('#clearCustomerSearch').onclick=()=>customers('');
  $$('[data-customer-history]').forEach(btn=>btn.onclick=async()=>{
    const target=$('#customerHistory');target.innerHTML='<div class="loading-state">در حال دریافت سوابق...</div>';
    try{
      const phone=decodeURIComponent(btn.dataset.customerHistory);
      const history=await api(`/management/salons/${state.salon.id}/customers/${encodeURIComponent(phone)}/history`);
      target.innerHTML=`<section class="glass-panel manager-panel"><h3>سوابق ${esc(phone)}</h3><div class="manager-list">${(history.appointments||[]).map(a=>`<article class="manager-item"><div><strong>${statusText(a.status)} · ${money(a.totalToman)}</strong><small>${faDate(a.startsAt)} · ${esc(a.branchName)} · ${esc(a.employeeName)}</small><small>${(a.services||[]).map(x=>esc(x.name)).join('، ')}</small><small>پرداخت‌ها: ${(a.payments||[]).map(p=>`${money(p.amountToman)} (${esc(p.status)})`).join('، ')||'بدون پرداخت'}</small></div></article>`).join('')||'<div class="empty-state">سابقه‌ای موجود نیست.</div>'}</div></section>`;
    }catch(e){target.textContent=e.message;}
  });
}

async function accessControl(){
 const d=await api(`/access-control/salons/${state.salon.id}/access`);
 const labels={'appointments.view':'مشاهده نوبت‌ها','appointments.manage':'مدیریت نوبت‌ها','customers.view':'مشاهده مشتریان','customers.manage':'مدیریت مشتریان','services.manage':'مدیریت خدمات','employees.manage':'مدیریت کارکنان','branches.view':'مشاهده شعب','finance.view':'مشاهده امور مالی','finance.manage':'ثبت و مدیریت امور مالی','reports.view':'مشاهده گزارش‌ها'};
 const cards=d.employees.map(e=>`<article class="manager-item access-card"><div><strong>${esc(e.displayName)}</strong><small>${esc(e.role)} · ${esc(e.branchName)} · ${e.isActive?'فعال':'غیرفعال'}</small><div class="manager-grid access-grid">${d.permissionKeys.map(k=>`<label class="access-option"><input type="checkbox" data-permission="${k}" ${e.permissions[k]===true?'checked':''}><span>${labels[k]||k}</span></label>`).join('')}</div><div class="manager-form"><label>محدوده شعب</label><div class="manager-grid">${d.branches.map(b=>`<label class="access-option"><input type="checkbox" data-branch="${b.id}" checked><span>${esc(b.name)}</span></label>`).join('')}</div></div><button class="primary-button" data-save-access="${e.id}">ذخیره دسترسی‌ها</button></div></article>`).join('');
 panel('مدیریت سطح دسترسی','برای هر آرایشگر، دسترسی به بخش‌ها و شعب را جداگانه تنظیم کن. اگر هنوز تنظیمی ذخیره نشده باشد، رفتار قبلی حساب حفظ می‌شود.',cards||'<div class="empty-state">برای این سالن هنوز آرایشگری ثبت نشده است.</div>');
 $$('[data-save-access]').forEach(btn=>btn.onclick=async()=>{const card=btn.closest('.access-card');const permissions=[...card.querySelectorAll('[data-permission]')].map(x=>({key:x.dataset.permission,allowed:x.checked}));const branchIds=[...card.querySelectorAll('[data-branch]:checked')].map(x=>x.dataset.branch);if(!branchIds.length){toast('حداقل یک شعبه باید انتخاب شود.');return;}try{await api(`/access-control/salons/${state.salon.id}/employees/${btn.dataset.saveAccess}/permissions`,{method:'PUT',body:JSON.stringify({permissions})});await api(`/access-control/salons/${state.salon.id}/employees/${btn.dataset.saveAccess}/branch-access`,{method:'PUT',body:JSON.stringify({branchIds})});toast('دسترسی‌ها ذخیره شد.');}catch(e){toast(e.message)}});
}

function employees(){
  panel('کارکنان و آرایشگران','حساب آرایشگر را همین‌جا بساز، به شعبه متصل کن و خدمات/مدت/قیمت را مدیریت کن. هر آرایشگر پس از ورود، پنل مستقل خودش را می‌بیند.',
    `<section class="manager-subpanel"><h3>ساخت حساب جدید آرایشگر</h3><p class="muted">حساب با شماره موبایل و رمز ساخته می‌شود. پس از ثبت، آرایشگر مستقیماً به همین سالن و شعبه متصل خواهد بود و می‌تواند وارد پنل خودش شود.</p>
      <form id="createBarberAccount" class="manager-form barber-account-form">
        <label>نام و نام خانوادگی<input name="fullName" required minlength="2" maxlength="120"></label>
        <label>نام نمایشی در سالن<input name="displayName" placeholder="در صورت خالی‌بودن، نام کامل استفاده می‌شود"></label>
        <label>شماره موبایل ورود<input name="phone" type="tel" required minlength="10" maxlength="20" placeholder="09xxxxxxxxx"></label>
        <label>ایمیل (اختیاری)<input name="email" type="email" placeholder="name@example.com"></label>
        <label>رمز اولیه (حداقل ۱۰ نویسه)<input name="password" type="password" required minlength="10" maxlength="128"></label>
        <label>شعبه محل فعالیت<select name="branchId" required>${state.branches.filter(b=>b.isActive).map(b=>`<option value="${b.id}">${esc(b.name)} · ${esc(b.city)}</option>`).join('')||'<option value="">ابتدا شعبه فعال ایجاد کن</option>'}</select></label>
        <label class="wide-field">تخصص و توضیحات<input name="bio" maxlength="3000" placeholder="مثلاً اصلاح مو، رنگ و مش، ناخن..."></label>
        <button class="primary-button" type="submit" ${state.branches.some(b=>b.isActive)?'':'disabled'}>ساخت حساب و اتصال به سالن</button>
      </form>
    </section>
    <section class="manager-subpanel"><h3>آرایشگران متصل به سالن</h3><div class="manager-list">${state.employees.map(e=>`<article class="manager-item"><div><strong>${esc(e.displayName)}</strong><small>${esc(e.email||e.phone||'')} · ${esc(e.bio||'بدون توضیحات')} · ${esc(e.branchName||'')}</small></div><span class="status-pill ${e.isActive?'':'off'}">${e.isActive?'فعال':'غیرفعال'}</span><button data-employee-services="${e.id}" class="secondary-button">خدمات، مدت و قیمت</button><button data-employee-status="${e.id}" data-active="${!e.isActive}">${e.isActive?'غیرفعال‌کردن':'فعال‌سازی'}</button></article>`).join('')||'<div class="empty-state">هنوز آرایشگری به این سالن متصل نشده است.</div>'}</div></section>
    ${state.availableBarbers.length?`<details class="manager-subpanel"><summary>اتصال حساب آرایشگر موجود</summary><form id="employeeForm" class="manager-form"><label>حساب آرایشگر<select name="userId" required>${state.availableBarbers.map(u=>`<option value="${u.userId}">${esc(u.fullName)} · ${esc(u.email||u.phone||'')}</option>`).join('')}</select></label><label>شعبه<select name="branchId" required>${state.branches.filter(b=>b.isActive).map(b=>`<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></label><label>نام نمایشی<input name="displayName" required></label><label>تخصص<input name="bio"></label><button class="secondary-button">اتصال حساب موجود</button></form></details>`:''}
    <div id="employeeServiceEditor"></div>`);
  $('#createBarberAccount')?.addEventListener('submit',async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;const data=Object.fromEntries(new FormData(e.target));try{const result=await api(`/management/salons/${state.salon.id}/barber-accounts`,{method:'POST',body:JSON.stringify(data)});toast(`حساب ${result.account.fullName} ساخته شد. ${result.catalog?.servicesAssigned ? `${result.catalog.servicesAssigned} خدمت با قیمت تقریبی اولیه متصل شد. ` : ''}نام ورود: ${result.login.identifier}`);await render();}catch(error){toast(error.message);button.disabled=false}});
  $('#employeeForm')?.addEventListener('submit',async e=>{e.preventDefault();try{await api(`/management/salons/${state.salon.id}/employees`,{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});toast('حساب آرایشگر به سالن متصل شد؛ خدمات پیشنهادی در صورت تک‌آرایشگر بودن سالن به‌صورت اولیه متصل شدند.');await render()}catch(x){toast(x.message)}});
  $$('[data-employee-status]').forEach(b=>b.onclick=async()=>{try{await api(`/management/salons/${state.salon.id}/employees/${b.dataset.employeeStatus}/status`,{method:'PATCH',body:JSON.stringify({isActive:b.dataset.active==='true'})});toast('وضعیت آرایشگر تغییر کرد');render()}catch(x){toast(x.message)}});
  $$('[data-employee-services]').forEach(b=>b.onclick=()=>employeeServiceEditor(b.dataset.employeeServices));
}
async function employeeServiceEditor(employeeId){
  const target=$('#employeeServiceEditor');
  if(!target)return;
  target.innerHTML='<section class="glass-panel manager-panel">در حال دریافت خدمات آرایشگر...</section>';
  try{
    const assigned=await api(`/management/salons/${state.salon.id}/employees/${employeeId}/services`);
    const current=new Map((assigned.services||[]).map(s=>[s.serviceId,s]));
    const services=state.services.filter(s=>s.isActive && s.gender===state.salon.gender);
    const rows=services.map(s=>{
      const old=current.get(s.id);
      const mode=old?.priceMode||((Number(s.suggestedPriceMinToman)>0)?'approximate':'consultation');
      const min=old?.priceToman ?? Number(s.suggestedPriceMinToman||0);
      const max=old?.priceMaxToman ?? Number(s.suggestedPriceMaxToman||0);
      return `<article class="service-assign-option manager-service-pricing-row">
        <label class="service-assign-title"><input type="checkbox" data-assign-service="${s.id}" ${old?.isActive?'checked':''}><span><strong>${esc(s.name)}</strong><small>${esc(s.categoryName||'سایر خدمات')} · پیشنهاد سالن: ${Number(s.suggestedPriceMinToman)>0?`${money(s.suggestedPriceMinToman)} تا ${money(s.suggestedPriceMaxToman)} تومان`:'بدون بازه پیشنهادی'}</small></span></label>
        <label class="duration-field">مدت انجام (دقیقه)<input type="number" min="5" max="720" step="5" data-assign-duration="${s.id}" value="${old?.durationMinutes||s.defaultDurationMinutes||30}" ${old?.isActive?'':'disabled'}></label>
        <label class="duration-field">نحوه قیمت<select data-manager-price-mode="${s.id}" ${old?.isActive?'':'disabled'}><option value="fixed" ${mode==='fixed'?'selected':''}>قیمت ثابت</option><option value="approximate" ${mode==='approximate'?'selected':''}>قیمت تقریبی</option><option value="consultation" ${mode==='consultation'?'selected':''}>پس از مشاوره</option></select></label>
        <label class="duration-field" data-manager-min-wrap="${s.id}" ${mode==='consultation'?'hidden':''}>از (تومان)<input type="number" min="1" max="1000000000" step="1000" data-manager-price-min="${s.id}" value="${min||''}" placeholder="مبلغ شروع" ${old?.isActive?'':'disabled'}></label>
        <label class="duration-field" data-manager-max-wrap="${s.id}" ${mode!=='approximate'?'hidden':''}>تا (تومان)<input type="number" min="1" max="1000000000" step="1000" data-manager-price-max="${s.id}" value="${max||''}" placeholder="مبلغ پایان" ${old?.isActive?'':'disabled'}></label>
        <small class="manager-price-note">${mode==='consultation'?'مبلغ پس از مشاوره اعلام می‌شود.':mode==='approximate'?'قیمت‌ها تقریبی هستند و پیش از شروع خدمت تأیید مشتری لازم است.':'قیمت ثابت برای این آرایشگر ثبت می‌شود.'}</small>
        ${old?.isActive && old?.priceMode!=='consultation' ? `<button type="button" class="danger-button clear-service-price" data-clear-manager-price="${s.id}" data-employee="${employeeId}">حذف مبلغ و تبدیل به «پس از مشاوره»</button>` : ''}
      </article>`;
    }).join('');
    target.innerHTML=`<section class="glass-panel manager-panel employee-service-editor"><h3>تخصیص خدمات و مدت انجام · مدیریت تعرفه آرایشگر</h3><p class="muted">مدیر سالن و آرایشگر هر دو می‌توانند تعرفه اختصاصی همین آرایشگر را تغییر دهند. تعرفه در مشتری فقط زمانی قابل رزرو است که خدمت فعال و قیمت معتبر داشته باشد.</p><div class="catalog-bulk-toolbar"><label><input type="checkbox" id="selectAllEmployeeServices"> انتخاب همه خدمات فعال سالن برای این آرایشگر</label><span>${services.length} خدمت در کاتالوگ</span></div><p class="catalog-bulk-hint">با انتخاب همه، بازه‌های پیشنهادی تقریبی برای خدمات جدید آماده می‌شوند. خدماتی را که این آرایشگر ارائه نمی‌کند، از انتخاب خارج کن.</p><form id="employeeServicesForm" class="manager-list">${rows||'<div class="empty-state">برای این سالن هنوز خدمتی در کاتالوگ نیست. ابتدا از بخش خدمات، کاتالوگ پیشنهادی را اضافه کن.</div>'}<div class="info-banner"><span>i</span><div><strong>قیمت‌ها تقریبی هستند</strong><br>در حالت تقریبی، بازه قیمت نمایش داده می‌شود و مبلغ نهایی باید پیش از شروع خدمت به تأیید مشتری برسد.</div></div><div class="manager-form-actions"><button class="primary-button" ${services.length?'':'disabled'}>ذخیره تخصیص و تعرفه‌ها</button><button type="button" id="closeEmployeeServiceEditor" class="secondary-button">بستن</button></div></form></section>`;
    $$('[data-assign-service]').forEach(check=>check.onchange=()=>{
      const id=check.dataset.assignService;
      for(const selector of [`[data-assign-duration="${id}"]`,`[data-manager-price-mode="${id}"]`,`[data-manager-price-min="${id}"]`,`[data-manager-price-max="${id}"]`]){const field=$(selector);if(field)field.disabled=!check.checked;}
    });
    $('#selectAllEmployeeServices')?.addEventListener('change',event=>{
      $$('[data-assign-service]').forEach(check=>{check.checked=event.target.checked;check.dispatchEvent(new Event('change'));});
    });
    $$('[data-clear-manager-price]').forEach(button=>button.onclick=async()=>{
      const serviceName=button.closest('.manager-service-pricing-row')?.querySelector('.service-assign-title strong')?.textContent||'این خدمت';
      if(!confirm(`مبلغ عددی خدمت «${serviceName}» حذف شود؟ خدمت برای مشتری با وضعیت «قیمت پس از مشاوره» باقی می‌ماند.`))return;
      button.disabled=true;
      try{await api(`/management/salons/${state.salon.id}/employees/${employeeId}/services/${button.dataset.clearManagerPrice}/price`,{method:'DELETE'});toast('مبلغ حذف شد؛ خدمت با قیمت پس از مشاوره باقی ماند.');await employeeServiceEditor(employeeId)}catch(error){toast(error.message);button.disabled=false}
    });
    $$('[data-manager-price-mode]').forEach(mode=>mode.onchange=()=>{
      const id=mode.dataset.managerPriceMode;
      const min=$(`[data-manager-min-wrap="${id}"]`),max=$(`[data-manager-max-wrap="${id}"]`);
      if(min)min.hidden=mode.value==='consultation';
      if(max)max.hidden=mode.value!=='approximate';
      const note=mode.closest('.manager-service-pricing-row')?.querySelector('.manager-price-note');
      if(note)note.textContent=mode.value==='consultation'?'مبلغ پس از مشاوره اعلام می‌شود.':mode.value==='approximate'?'قیمت‌ها تقریبی هستند و پیش از شروع خدمت تأیید مشتری لازم است.':'قیمت ثابت برای این آرایشگر ثبت می‌شود.';
    });
    $('#employeeServicesForm').onsubmit=async e=>{
      e.preventDefault();
      const selected=[...e.target.querySelectorAll('[data-assign-service]:checked')].map(check=>{
        const id=check.dataset.assignService,mode=$(`[data-manager-price-mode="${id}"]`).value;
        const min=mode==='consultation'?0:Number($(`[data-manager-price-min="${id}"]`)?.value||0);
        const max=mode==='consultation'?null:mode==='fixed'?min:Number($(`[data-manager-price-max="${id}"]`)?.value||0);
        return {serviceId:id,durationMinutes:Number($(`[data-assign-duration="${id}"]`).value),priceMode:mode,priceMinToman:min,priceMaxToman:max};
      });
      if(selected.some(x=>!Number.isInteger(x.durationMinutes)||x.durationMinutes<5||x.durationMinutes>720)){toast('مدت هر خدمت باید بین ۵ تا ۷۲۰ دقیقه باشد.');return;}
      if(selected.some(x=>x.priceMode!=='consultation'&&(!Number.isSafeInteger(x.priceMinToman)||x.priceMinToman<1))){toast('قیمت شروع هر خدمت را معتبر وارد کن یا حالت پس از مشاوره را انتخاب کن.');return;}
      if(selected.some(x=>x.priceMode==='approximate'&&(!Number.isSafeInteger(x.priceMaxToman)||x.priceMaxToman<x.priceMinToman))){toast('مبلغ «تا» باید از مبلغ «از» کمتر نباشد.');return;}
      const button=e.submitter;button.disabled=true;
      try{await api(`/management/salons/${state.salon.id}/employees/${employeeId}/services`,{method:'PUT',body:JSON.stringify({services:selected})});toast('تخصیص خدمات و تعرفه‌های آرایشگر ذخیره شد و در فهرست مشتریان قابل نمایش است.');await employeeServiceEditor(employeeId)}catch(error){toast(error.message);button.disabled=false}
    };
    $('#closeEmployeeServiceEditor').onclick=()=>{target.innerHTML=''};
  }catch(e){target.innerHTML=`<section class="glass-panel manager-panel">${esc(e.message)}</section>`}
}
async function subscriptions(){
  const id=state.salon.id;
  const [catalog,current]=await Promise.all([api('/subscriptions/plans'),api(`/subscriptions/salons/${id}`)]);
  const plans=catalog.plans||[], sub=current.subscription, payments=current.payments||[], usage=current.customerUsage||{current:0,limit:20,unlimited:false,remaining:20,planName:'پایه'};
  const money=n=>new Intl.NumberFormat('fa-IR').format(Number(n||0))+' تومان';
  const date=v=>v?new Date(v).toLocaleDateString('fa-IR'):'—';
  const status=v=>({active:'فعال',pending:'در انتظار پرداخت',expired:'منقضی',cancelled:'لغوشده',failed:'ناموفق',paid:'پرداخت‌شده'}[v]||v||'—');
  const cards=plans.map(p=>`<article class="plan-card"><h3>${esc(p.name)}</h3><p class="muted">حداکثر شعبه: ${p.maxBranches??'—'} · کارکنان: ${p.maxEmployees??'—'} · مشتریان: ${p.maxCustomers==null?'نامحدود':p.maxCustomers}</p><ul>${(Array.isArray(p.features)?p.features:[]).map(x=>`<li>${esc(typeof x==='string'?x:JSON.stringify(x))}</li>`).join('')}</ul><label>مدت اشتراک<select data-term="${p.id}">${(p.prices||[]).map(x=>`<option value="${x.termMonths}" data-price="${x.payableToman}">${x.termMonths} ماه · ${money(x.payableToman)}</option>`).join('')}</select></label><button class="primary-button" data-buy="${p.id}">خرید / تمدید</button></article>`).join('');
  panel('اشتراک و تمدید سالن','پلن موردنظر را انتخاب کنید. اشتراک پس از تأیید پرداخت درگاه فعال می‌شود.',
   `<div class="subscription-current"><h3>وضعیت فعلی اشتراک</h3>${sub?`<div class="manager-grid"><div class="metric">پلن<strong>${esc(sub.plan_name)}</strong></div><div class="metric">وضعیت<strong>${status(sub.status)}</strong></div><div class="metric">شروع<strong>${date(sub.starts_at)}</strong></div><div class="metric">پایان اعتبار<strong>${date(sub.ends_at)}</strong></div></div>`:'<p class="muted">برای این سالن اشتراک فعالی ثبت نشده است؛ محدودیت پیش‌فرض پلن پایه اعمال می‌شود.</p>'}</div>
   <div class="subscription-current customer-quota-card"><h3>ظرفیت مشتریان سالن</h3><div class="manager-grid"><div class="metric">مشتریان ثبت‌شده<strong>${new Intl.NumberFormat('fa-IR').format(usage.current)}</strong></div><div class="metric">سقف پلن<strong>${usage.unlimited?'نامحدود':new Intl.NumberFormat('fa-IR').format(usage.limit)}</strong></div><div class="metric">ظرفیت باقی‌مانده<strong>${usage.unlimited?'نامحدود':new Intl.NumberFormat('fa-IR').format(usage.remaining)}</strong></div></div><p class="muted">هر مشتری پس از ارسال نخستین درخواست نوبت برای این سالن، یک‌بار در ظرفیت مشتریان همان سالن محاسبه می‌شود. لغو نوبت ظرفیت را آزاد نمی‌کند.</p></div>
   <div class="trial-box"><div><strong>دوره آزمایشی رایگان</strong><p class="muted">در صورت استفاده‌نشدن قبلی، امکان فعال‌سازی دوره آزمایشی وجود دارد.</p></div><button id="startTrial" class="secondary-button">فعال‌سازی آزمایشی</button></div>
   <h3>انتخاب پلن</h3><div class="plan-grid">${cards||'<p class="empty-state">در حال حاضر پلن فعالی برای خرید وجود ندارد.</p>'}</div>
   <h3>سوابق پرداخت</h3><div class="manager-list">${payments.map(p=>`<div class="manager-item"><div><strong>${money(p.amount_toman)} · ${p.term_months||'—'} ماه</strong><small>${date(p.created_at)} · ${status(p.status)}${p.ref_id?' · کد پیگیری '+esc(p.ref_id):''}</small></div><span class="status-pill ${p.status==='paid'?'':'off'}">${status(p.status)}</span></div>`).join('')||'<div class="empty-state">هنوز پرداختی ثبت نشده است.</div>'}</div>`);
  $('#startTrial').onclick=async()=>{try{await api(`/subscriptions/salons/${id}/trial`,{method:'POST',body:'{}'});toast('دوره آزمایشی فعال شد');subscriptions()}catch(e){toast(e.message)}};
  $$('[data-buy]').forEach(btn=>btn.onclick=async()=>{const planId=btn.dataset.buy;const termMonths=Number($(`[data-term="${planId}"]`).value);btn.disabled=true;try{const order=await api(`/subscriptions/salons/${id}/checkout`,{method:'POST',body:JSON.stringify({planId,termMonths})});const gateway=await api(`/subscriptions/payments/${order.payment.id}/request`,{method:'POST',body:'{}'});if(gateway.paymentUrl)location.href=gateway.paymentUrl;else toast('نشانی پرداخت از درگاه دریافت نشد.')}catch(e){toast(e.message);btn.disabled=false}});
}

function switchTab(tab){state.tab=tab;$$('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));render()}
$$('[data-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
$('#salonSelect').onchange=()=>{state.salon=state.salons.find(s=>s.id===$('#salonSelect').value)||null;render()};
$('#registerSalonButton').onclick=()=>renderCreateSalon();
$('#refresh').onclick=()=>loadSalons(state.salon?.id||null);
$('#logout').onclick=async()=>{try{await api('/auth/logout',{method:'POST'});location.href='/'}catch(e){toast(e.message)}};
init();
})();
