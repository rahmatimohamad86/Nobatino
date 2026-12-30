(() => {
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const state={user:null,salons:[],salon:null,branches:[],services:[],employees:[],overview:null,tab:'overview',editingServiceId:null};
const content=$('#managerContent');
async function api(path,options={}){const r=await fetch('/api'+path,{credentials:'same-origin',headers:{'Content-Type':'application/json',...(options.headers||{})},...options});const data=r.status===204?{}:await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.message||data.error||'خطا در ارتباط با سرور');return data}
function toast(m){const el=document.createElement('div');el.className='toast';el.textContent=m;$('#managerToast').append(el);setTimeout(()=>el.remove(),3000)}
function esc(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function panel(title,sub,body){content.innerHTML=`<section class="glass-panel manager-panel"><h2>${title}</h2><p class="muted">${sub||''}</p>${body}</section>`}
async function init(){try{const me=await api('/auth/me');state.user=me.user;$('#managerName').textContent=me.user.fullName||'مدیر سالن';await loadSalons()}catch(e){content.innerHTML=`<section class="glass-panel manager-panel"><h2>ورود به پنل مدیریت</h2><p class="muted">${esc(e.message)}؛ ابتدا با حساب مدیر سالن یا مالک وارد شوید.</p><a class="primary-button" href="/">رفتن به صفحه اصلی</a></section>`}}
async function loadSalons(){const d=await api('/management/salons');state.salons=d.salons||[];$('#salonSelect').innerHTML=state.salons.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')||'<option value="">هنوز سالنی ثبت نشده</option>';if(state.salons.length){state.salon=state.salons[0];$('#salonSelect').value=state.salon.id;await render()}else renderCreateSalon()}
function renderCreateSalon(){panel('ثبت اولین سالن','برای شروع مدیریت، مشخصات سالن را ثبت کن.',`<form id="createSalon" class="manager-form"><input name="name" placeholder="نام سالن" required minlength="2"><select name="gender"><option value="male">آرایشگاه مردانه</option><option value="female">سالن زیبایی زنانه</option></select><input name="phone" placeholder="شماره تماس"><input name="description" placeholder="توضیحات کوتاه"><button class="primary-button">ثبت سالن</button></form>`);$('#createSalon').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api('/management/salons',{method:'POST',body:JSON.stringify(Object.fromEntries(f))});toast('سالن ثبت شد');await loadSalons()}catch(x){toast(x.message)}}}
async function loadData(){if(!state.salon)return;const id=state.salon.id;const [b,s,e]=await Promise.all([api(`/management/salons/${id}/branches`),api(`/management/salons/${id}/services`),api(`/management/salons/${id}/employees`)]);state.branches=b.branches||[];state.services=s.services||[];state.employees=e.employees||[]}
async function render(){if(!state.salon)return renderCreateSalon();content.innerHTML='<section class="glass-panel manager-panel">در حال بارگذاری اطلاعات سالن...</section>';try{await loadData();if(state.tab==='overview'){try{state.overview=await api(`/management/salons/${state.salon.id}/overview`)}catch(error){state.overview=null;toast('آمار عملیاتی دریافت نشد؛ اطلاعات پایه سالن نمایش داده می‌شود.')}overview()}if(state.tab==='branches')branches();if(state.tab==='services')services();if(state.tab==='employees')employees();if(state.tab==='access')await accessControl();if(state.tab==='subscriptions')await subscriptions()}catch(e){panel('خطا در دریافت اطلاعات',e.message,'<p class="muted">اتصال سرور و دسترسی حساب را بررسی کن.</p>')}}
function overview(){
  const activeBranches=state.branches.filter(x=>x.isActive).length;
  const activeEmployees=state.employees.filter(x=>x.isActive).length;
  const activeServices=state.services.filter(x=>x.isActive).length;
  const stats=state.overview?.stats||{};
  const todayAppointments=state.overview?.todayAppointments||[];
  const money=value=>`${new Intl.NumberFormat('fa-IR').format(Number(value||0))} تومان`;
  const time=value=>value?new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tehran'}).format(new Date(value)):'—';
  const date=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Tehran'}).format(new Date());
  const statusLabel={pending:'در انتظار تأیید',confirmed:'تأییدشده',completed:'انجام‌شده',no_show:'عدم مراجعه'};
  const appointmentRows=todayAppointments.map(item=>`<article class="manager-today-row">
    <div class="manager-today-time"><strong>${time(item.startsAt)}</strong><small>${time(item.endsAt)}</small></div>
    <div class="manager-today-person"><strong>${esc(item.customerName||'مشتری')}</strong><small>${esc(item.serviceNames||'خدمت ثبت‌شده')} · ${esc(item.employeeName||'')}</small></div>
    <div class="manager-today-meta"><span class="manager-appointment-status ${esc(item.status)}">${statusLabel[item.status]||esc(item.status)}</span><strong>${money(item.totalToman)}</strong></div>
  </article>`).join('');
  const paid=Number(stats.paidThisMonthToman||0), booked=Number(stats.bookedThisMonthToman||0);
  const collectionRate=booked>0?Math.min(100,Math.round(paid/booked*100)):0;
  const metrics=[
    ['◷','نوبت‌های امروز',Number(stats.todayAppointments||0),'برنامه امروز سالن','today'],
    ['✦','در انتظار تأیید',Number(stats.pendingAppointments||0),'درخواست‌های نیازمند رسیدگی','pending'],
    ['▦','۷ روز آینده',Number(stats.nextWeekAppointments||0),'نوبت‌های پیش‌رو','week'],
    ['♧','وصولی این ماه',money(paid),'مجموع پرداخت‌های تأییدشده','revenue'],
    ['✓','خدمات انجام‌شده',Number(stats.completedThisMonth||0),'در ماه جاری','completed'],
    ['✂','تیم فعال',activeEmployees,`${activeBranches} شعبه فعال · ${activeServices} خدمت فعال`,'team']
  ];
  panel(`خوش آمدید، ${esc(state.user?.fullName||'مدیر')}`,'نمای زنده عملیات و وضعیت سالن شما',
    `<div class="manager-luxe-hero">
      <div class="manager-luxe-hero-copy"><span class="manager-luxe-eyebrow">NOBATINO · SALON ATELIER</span><h3>${esc(state.salon?.name||'سالن شما')}</h3><p>مرکز فرماندهی سالن؛ برنامه امروز، عملکرد مالی و وضعیت تیم در یک نگاه.</p><div class="manager-luxe-hero-meta"><span>▣ ${date}</span><span class="manager-salon-live"><i></i>${state.salon?.isActive===false?'سالن غیرفعال':'سالن فعال'}</span></div></div>
      <div class="manager-luxe-hero-seal"><img src="/assets/logo.svg" alt=""><span>نوبتینو</span><small>استودیو مدیریت سالن</small></div>
    </div>
    <div class="manager-luxe-metrics">${metrics.map(([icon,label,value,note,tone])=>`<article class="manager-luxe-metric metric-${tone}"><span class="manager-luxe-metric-icon">${icon}</span><div><small>${label}</small><strong>${esc(value)}</strong><em>${note}</em></div><i class="manager-metric-orbit"></i></article>`).join('')}</div>
    <div class="manager-luxe-workspace">
      <section class="manager-luxe-schedule">
        <div class="manager-luxe-section-head"><div><span class="manager-luxe-eyebrow">TODAY · LIVE SCHEDULE</span><h3>برنامه امروز سالن</h3><p>نوبت‌های ثبت‌شده امروز به ترتیب ساعت</p></div><span class="manager-luxe-count">${Number(stats.todayAppointments||0).toLocaleString('fa-IR')} نوبت</span></div>
        <div class="manager-today-list">${appointmentRows||`<div class="manager-luxe-empty"><span>✦</span><strong>امروز نوبتی ثبت نشده است</strong><small>با ثبت نوبت جدید، برنامه روزانه در این بخش نمایش داده می‌شود.</small></div>`}</div>
      </section>
      <aside class="manager-luxe-performance">
        <div class="manager-luxe-section-head"><div><span class="manager-luxe-eyebrow">MONTHLY PERFORMANCE</span><h3>عملکرد این ماه</h3><p>بر اساس رزروها و پرداخت‌های ثبت‌شده</p></div><span class="manager-performance-icon">♛</span></div>
        <div class="manager-performance-total"><small>مجموع پرداخت‌های موفق</small><strong>${money(paid)}</strong><span>وصولی تأییدشده در ماه جاری</span></div>
        <div class="manager-performance-track"><div><span>نسبت وصول به مبلغ نوبت‌های تأییدشده</span><b>${collectionRate.toLocaleString('fa-IR')}٪</b></div><i><span style="width:${collectionRate}%"></span></i></div>
        <div class="manager-performance-pairs"><div><small>مبلغ نوبت‌های تأییدشده</small><strong>${money(booked)}</strong></div><div><small>نوبت‌های انجام‌شده ماه</small><strong>${Number(stats.completedThisMonth||0).toLocaleString('fa-IR')}</strong></div></div>
        <button class="manager-luxe-link" data-jump="subscriptions">مشاهده اشتراک سالن <span>←</span></button>
      </aside>
    </div>
    <section class="manager-luxe-quick">
      <div class="manager-luxe-section-head"><div><span class="manager-luxe-eyebrow">SALON MANAGEMENT</span><h3>میزکار مدیریت</h3><p>دسترسی مستقیم به بخش‌های کلیدی سالن</p></div></div>
      <div class="manager-luxe-shortcuts">
        <button class="manager-luxe-shortcut shortcut-branches" data-jump="branches"><span>⌂</span><b>شعب و موقعیت‌ها</b><small>${activeBranches.toLocaleString('fa-IR')} شعبه فعال</small><i>←</i></button>
        <button class="manager-luxe-shortcut shortcut-services" data-jump="services"><span>✧</span><b>خدمات و تعرفه‌ها</b><small>${activeServices.toLocaleString('fa-IR')} خدمت فعال</small><i>←</i></button>
        <button class="manager-luxe-shortcut shortcut-team" data-jump="employees"><span>♙</span><b>تیم و آرایشگران</b><small>${activeEmployees.toLocaleString('fa-IR')} عضو فعال</small><i>←</i></button>
        <button class="manager-luxe-shortcut shortcut-access" data-jump="access"><span>⌘</span><b>دسترسی همکاران</b><small>نقش‌ها و مجوزها</small><i>←</i></button>
      </div>
    </section>`);
  $$('[data-jump]').forEach(b=>b.onclick=()=>switchTab(b.dataset.jump));
}

function branches(){panel('مدیریت شعب','ثبت شعبه جدید و فعال یا غیرفعال‌کردن شعب موجود.',`<form id="branchForm" class="manager-form"><input name="name" placeholder="نام شعبه" required><input name="city" placeholder="شهر" required><input name="address" placeholder="نشانی کامل" required><button class="primary-button">ثبت شعبه</button></form><div class="manager-list">${state.branches.map(b=>`<div class="manager-item"><div><strong>${esc(b.name)}</strong><small>${esc(b.city)} · ${esc(b.address)}</small></div><button data-branch-status="${b.id}" data-active="${!b.isActive}">${b.isActive?'غیرفعال‌کردن':'فعال‌سازی'}</button></div>`).join('')||'<div class="empty-state">هنوز شعبه‌ای ثبت نشده است.</div>'}</div>`);$('#branchForm').onsubmit=async e=>{e.preventDefault();try{await api(`/management/salons/${state.salon.id}/branches`,{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});toast('شعبه ثبت شد');render()}catch(x){toast(x.message)}};$$('[data-branch-status]').forEach(b=>b.onclick=async()=>{try{await api(`/management/salons/${state.salon.id}/branches/${b.dataset.branchStatus}/status`,{method:'PATCH',body:JSON.stringify({isActive:b.dataset.active==='true'})});render()}catch(x){toast(x.message)}})}
function services(){
  const editing=state.services.find(s=>s.id===state.editingServiceId)||null;
  const categories=[...new Map(state.services.filter(s=>s.categoryId&&s.categoryName).map(s=>[s.categoryId,{id:s.categoryId,name:s.categoryName,gender:s.gender}])).values()];
  const categoryOptions=categories.map(c=>`<option value="${esc(c.id)}" data-gender="${esc(c.gender)}" ${editing?.categoryId===c.id?'selected':''}>${esc(c.name)} · ${c.gender==='female'?'زنانه':'مردانه'}</option>`).join('');
  const servicesMarkup=state.services.map(s=>`<article class="service-admin-item ${s.isActive?'':'is-archived'}" data-service-admin-card data-search="${esc(`${s.name} ${s.description||''} ${s.categoryName||''}`)}">
    <div class="service-admin-item-main">
      <span class="service-admin-item-icon">${s.gender==='female'?'✿':'✂'}</span>
      <div class="service-admin-item-copy"><div class="service-admin-item-title"><strong>${esc(s.name)}</strong><span class="status-pill ${s.isActive?'':'off'}">${s.isActive?'فعال':'بایگانی‌شده'}</span></div>
      <p>${esc(s.description||'بدون توضیحات')}</p><small>${s.gender==='female'?'سالن زنانه':'آرایشگاه مردانه'} · ${esc(s.categoryName||'بدون دسته‌بندی')} · ${Number(s.assignedEmployees||0)} آرایشگر متصل</small></div>
    </div>
    <div class="service-admin-actions">
      <button type="button" class="service-action-edit" data-service-edit="${esc(s.id)}">ویرایش</button>
      ${s.isActive?`<button type="button" class="service-action-delete" data-service-delete="${esc(s.id)}">حذف از فهرست</button>`:`<button type="button" class="service-action-restore" data-service-restore="${esc(s.id)}">بازگردانی</button>`}
    </div>
  </article>`).join('');
  panel('خدمات و تعرفه‌ها','خدمات سالن را تعریف، ویرایش یا از فهرست فعال خارج کن. قیمت و مدت دقیق هر خدمت همچنان برای هر آرایشگر به‌صورت جداگانه تنظیم می‌شود.',
  `<div class="service-admin-shell">
    <div class="service-admin-summary"><div><span>کل خدمات</span><strong>${state.services.length}</strong></div><div><span>خدمات فعال</span><strong>${state.services.filter(s=>s.isActive).length}</strong></div><div><span>بایگانی‌شده</span><strong>${state.services.filter(s=>!s.isActive).length}</strong></div></div>
    <section class="service-editor-card ${editing?'is-editing':''}">
      <div class="service-editor-heading"><span class="service-editor-mark">${editing?'✎':'＋'}</span><div><h3>${editing?'ویرایش مشخصات خدمت':'افزودن خدمت جدید'}</h3><p>${editing?'اطلاعات خدمت را اصلاح و ذخیره کن.':'خدمت تازه را برای سالن ثبت کن.'}</p></div>${editing?'<span class="service-editing-label">حالت ویرایش</span>':''}</div>
      <form id="serviceForm" class="service-editor-form">
        <div class="service-editor-grid">
          <label class="service-editor-field service-name-field"><span>نام خدمت <b>*</b></span><input name="name" minlength="2" maxlength="140" placeholder="مثلاً کوتاهی مو" value="${editing?esc(editing.name):''}" required></label>
          <label class="service-editor-field"><span>نوع سالن <b>*</b></span><select name="gender"><option value="male" ${!editing||editing.gender==='male'?'selected':''}>آرایشگاه مردانه</option><option value="female" ${editing?.gender==='female'?'selected':''}>سالن زیبایی زنانه</option></select></label>
          <label class="service-editor-field"><span>دسته‌بندی</span><select name="categoryId"><option value="">بدون دسته‌بندی</option>${categoryOptions}</select></label>
          <label class="service-editor-field service-description-field"><span>توضیحات خدمت</span><textarea name="description" maxlength="2000" rows="3" placeholder="جزئیات کوتاه درباره این خدمت...">${editing?esc(editing.description||''):''}</textarea></label>
        </div>
        <div class="service-editor-footer"><p>تعرفه و مدت انجام، در بخش اختصاص خدمات به هر آرایشگر تنظیم می‌شود.</p><div>${editing?'<button type="button" class="service-cancel-edit" id="cancelServiceEdit">انصراف</button>':''}<button type="submit" class="primary-button">${editing?'ذخیره تغییرات':'ثبت خدمت'}</button></div></div>
      </form>
    </section>
    <div class="service-admin-list-heading"><div><h3>فهرست خدمات سالن</h3><p>برای اصلاح اطلاعات، روی «ویرایش» بزن. خدمات حذف‌شده از فهرست فعال قابل بازگردانی هستند.</p></div><label class="service-admin-search"><span>⌕</span><input id="serviceAdminSearch" type="search" placeholder="جست‌وجوی خدمت..."></label></div>
    <div class="service-admin-list" id="serviceAdminList">${servicesMarkup||'<div class="empty-state">هنوز خدمتی ثبت نشده است. از فرم بالا اولین خدمت سالن را اضافه کن.</div>'}</div>
  </div>`);
  $('#serviceForm').onsubmit=async e=>{
    e.preventDefault();
    const d=Object.fromEntries(new FormData(e.target));
    d.categoryId=d.categoryId||null;
    try{
      if(editing){await api(`/management/salons/${state.salon.id}/services/${editing.id}`,{method:'PATCH',body:JSON.stringify(d)});toast('تغییرات خدمت ذخیره شد');}
      else{await api(`/management/salons/${state.salon.id}/services`,{method:'POST',body:JSON.stringify(d)});toast('خدمت جدید اضافه شد');}
      state.editingServiceId=null;await render();
    }catch(x){toast(x.message)}
  };
  const genderSelect=$('#serviceForm [name="gender"]'), categorySelect=$('#serviceForm [name="categoryId"]');
  const syncServiceCategories=()=>{const gender=genderSelect?.value;Array.from(categorySelect?.options||[]).forEach(option=>{if(!option.value)return;option.disabled=Boolean(option.dataset.gender&&option.dataset.gender!==gender)});if(categorySelect?.selectedOptions[0]?.disabled)categorySelect.value=''};
  genderSelect?.addEventListener('change',syncServiceCategories);syncServiceCategories();
  $('#cancelServiceEdit')?.addEventListener('click',()=>{state.editingServiceId=null;services()});
  $$('[data-service-edit]').forEach(btn=>btn.onclick=()=>{state.editingServiceId=btn.dataset.serviceEdit;services();$('#serviceForm')?.scrollIntoView({behavior:'smooth',block:'center'});$('#serviceForm [name="name"]')?.focus()});
  $$('[data-service-delete]').forEach(btn=>btn.onclick=async()=>{
    const service=state.services.find(s=>s.id===btn.dataset.serviceDelete);
    if(!service||!window.confirm(`«${service.name}» از فهرست خدمات فعال خارج شود؟ سوابق رزرو قبلی حفظ می‌شوند و امکان بازگردانی وجود دارد.`))return;
    try{await api(`/management/salons/${state.salon.id}/services/${service.id}/status`,{method:'PATCH',body:JSON.stringify({isActive:false})});state.editingServiceId=null;toast('خدمت از فهرست فعال حذف و بایگانی شد.');await render()}catch(x){toast(x.message)}
  });
  $$('[data-service-restore]').forEach(btn=>btn.onclick=async()=>{
    try{await api(`/management/salons/${state.salon.id}/services/${btn.dataset.serviceRestore}/status`,{method:'PATCH',body:JSON.stringify({isActive:true})});toast('خدمت به فهرست فعال بازگردانده شد.');await render()}catch(x){toast(x.message)}
  });
  $('#serviceAdminSearch')?.addEventListener('input',e=>{
    const q=e.target.value.trim().toLocaleLowerCase('fa');
    $$('[data-service-admin-card]').forEach(card=>card.hidden=!card.dataset.search.toLocaleLowerCase('fa').includes(q));
  });
}
function employees(){
  const employeeCards=state.employees.map((employee,index)=>`
    <article class="team-member-card" style="--member-index:${index%6}">
      <div class="team-member-avatar">${esc((employee.displayName||employee.fullName||'آ').slice(0,1))}</div>
      <div class="team-member-info">
        <strong>${esc(employee.displayName||employee.fullName)}</strong>
        <span>${esc(employee.branchName||'بدون شعبه')}</span>
        <small>نام کاربری: <bdi>${esc(employee.username||'—')}</bdi> · ${esc(employee.phone||'')}</small>
      </div>
      <div class="team-member-actions">
        <span class="status-pill ${employee.isActive?'':'off'}">${employee.isActive?'فعال':'غیرفعال'}</span>
        <button class="team-status-button" data-employee-status="${employee.id}" data-active="${!employee.isActive}">${employee.isActive?'غیرفعال‌کردن':'فعال‌سازی'}</button>
      </div>
    </article>`).join('');
  const branchOptions=state.branches.filter(branch=>branch.isActive).map(branch=>`<option value="${branch.id}">${esc(branch.name)}</option>`).join('');
  panel('تیم حرفه‌ای سالن','حساب ورود و پروفایل کاری آرایشگر را همین‌جا با هم بسازید؛ دیگر نیازی به ساخت حساب جداگانه یا واردکردن شناسه UUID نیست.',`
    <div class="team-management-layout">
      <section class="team-register-card">
        <div class="team-register-heading">
          <span class="team-register-icon">✦</span>
          <div><span class="overview-eyebrow">NEW TEAM MEMBER</span><h3>ثبت آرایشگر جدید</h3><p>با ثبت این فرم، حساب ورود آرایشگر و پروفایل کاری او هم‌زمان ایجاد می‌شود.</p></div>
        </div>
        <form id="employeeForm" class="employee-register-form">
          <div class="employee-form-section-title"><span>۱</span><b>اطلاعات هویتی و ورود</b></div>
          <label>نام و نام خانوادگی<input name="fullName" required minlength="2" maxlength="120" autocomplete="name" placeholder="مثلاً علی رضایی"></label>
          <label>نام کاربری برای ورود<input name="username" required minlength="3" maxlength="32" autocomplete="off" placeholder="مثلاً ali.rezaei"><small>با همین نام کاربری وارد پنل آرایشگر می‌شود.</small></label>
          <div class="employee-form-two-cols">
            <label>شماره تماس<input name="phone" required inputmode="tel" autocomplete="tel" placeholder="09xxxxxxxxx"></label>
            <label>ایمیل (اختیاری)<input name="email" type="email" autocomplete="email" placeholder="name@example.com"></label>
          </div>
          <label>رمز عبور اولیه<input id="employeePassword" name="password" type="password" required minlength="10" maxlength="128" autocomplete="new-password" placeholder="حداقل ۱۰ نویسه"><small>رمز را به‌صورت امن به آرایشگر تحویل دهید.</small><button class="password-reveal" id="toggleEmployeePassword" type="button">نمایش رمز</button></label>
          <div class="employee-form-section-title"><span>۲</span><b>پروفایل کاری در سالن</b></div>
          <div class="employee-form-two-cols">
            <label>نام نمایشی<input name="displayName" required minlength="2" maxlength="120" placeholder="نامی که مشتری می‌بیند"></label>
            <label>شعبه محل فعالیت<select name="branchId" required ${branchOptions?'':'disabled'}>${branchOptions||'<option value="">ابتدا یک شعبه فعال بسازید</option>'}</select></label>
          </div>
          <label>تخصص و معرفی کوتاه<textarea name="bio" maxlength="3000" rows="3" placeholder="تخصص‌ها و مهارت‌های آرایشگر (اختیاری)"></textarea></label>
          <div class="employee-register-footer"><span>حساب با نقش اختصاصی آرایشگر ساخته می‌شود.</span><button class="primary-button team-submit-button" ${state.branches.some(branch=>branch.isActive)?'':'disabled'}>ساخت حساب و ثبت آرایشگر <span>←</span></button></div>
        </form>
      </section>
      <section class="team-roster-panel">
        <div class="team-roster-heading"><div><span class="overview-eyebrow">YOUR CREW</span><h3>اعضای تیم</h3></div><strong>${state.employees.length.toLocaleString('fa-IR')} نفر</strong></div>
        <div class="team-roster-list">${employeeCards||'<div class="team-empty-state"><span>✂</span><b>هنوز عضوی به تیم اضافه نشده</b><small>از فرم کناری اولین آرایشگر را ثبت کنید.</small></div>'}</div>
      </section>
    </div>`);
  $('#employeeForm').onsubmit=async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const submit=form.querySelector('button[type="submit"], .team-submit-button');
    const payload=Object.fromEntries(new FormData(form));
    submit.disabled=true;submit.classList.add('is-loading');submit.textContent='در حال ساخت حساب…';
    try{
      const result=await api(`/management/salons/${state.salon.id}/employees`,{method:'POST',body:JSON.stringify(payload)});
      const username=result.account?.username||payload.username;
      toast(`حساب آرایشگر ساخته شد؛ نام کاربری: ${username}`);
      await render();
    }catch(error){
      toast(error.message);
      submit.disabled=false;submit.classList.remove('is-loading');submit.innerHTML='ساخت حساب و ثبت آرایشگر <span>←</span>';
    }
  };
  $('#toggleEmployeePassword')?.addEventListener('click',()=>{
    const input=$('#employeePassword');
    const visible=input.type==='password';input.type=visible?'text':'password';
    $('#toggleEmployeePassword').textContent=visible?'پنهان‌کردن رمز':'نمایش رمز';
  });
  $$('[data-employee-status]').forEach(button=>button.onclick=async()=>{
    try{
      await api(`/management/salons/${state.salon.id}/employees/${button.dataset.employeeStatus}/status`,{method:'PATCH',body:JSON.stringify({isActive:button.dataset.active==='true'})});
      toast(button.dataset.active==='true'?'آرایشگر فعال شد':'آرایشگر غیرفعال شد');
      render();
    }catch(error){toast(error.message)}
  });
}
async function subscriptions(){
  const id=state.salon.id;
  const [catalog,current]=await Promise.all([api('/subscriptions/plans'),api(`/subscriptions/salons/${id}`)]);
  const plans=catalog.plans||[], sub=current.subscription, payments=current.payments||[];
  const money=n=>new Intl.NumberFormat('fa-IR').format(Number(n||0))+' تومان';
  const date=v=>v?new Date(v).toLocaleDateString('fa-IR'):'—';
  const status=v=>({active:'فعال',pending:'در انتظار پرداخت',expired:'منقضی',cancelled:'لغوشده',failed:'ناموفق',paid:'پرداخت‌شده'}[v]||v||'—');
  const cards=plans.map(p=>`<article class="plan-card"><h3>${esc(p.name)}</h3><p class="muted">حداکثر شعبه: ${p.maxBranches??'—'} · کارکنان: ${p.maxEmployees??'—'}</p><ul>${(Array.isArray(p.features)?p.features:[]).map(x=>`<li>${esc(typeof x==='string'?x:JSON.stringify(x))}</li>`).join('')}</ul><label>مدت اشتراک<select data-term="${p.id}">${(p.prices||[]).map(x=>`<option value="${x.termMonths}" data-price="${x.payableToman}">${x.termMonths} ماه · ${money(x.payableToman)}</option>`).join('')}</select></label><button class="primary-button" data-buy="${p.id}">خرید / تمدید</button></article>`).join('');
  panel('اشتراک و تمدید سالن','پلن موردنظر را انتخاب کنید. اشتراک پس از تأیید پرداخت درگاه فعال می‌شود.',
   `<div class="subscription-current"><h3>وضعیت فعلی اشتراک</h3>${sub?`<div class="manager-grid"><div class="metric">پلن<strong>${esc(sub.plan_name)}</strong></div><div class="metric">وضعیت<strong>${status(sub.status)}</strong></div><div class="metric">شروع<strong>${date(sub.starts_at)}</strong></div><div class="metric">پایان اعتبار<strong>${date(sub.ends_at)}</strong></div></div>`:'<p class="muted">برای این سالن اشتراک فعالی ثبت نشده است.</p>'}</div>
   <div class="trial-box"><div><strong>دوره آزمایشی رایگان</strong><p class="muted">در صورت استفاده‌نشدن قبلی، امکان فعال‌سازی دوره آزمایشی وجود دارد.</p></div><button id="startTrial" class="secondary-button">فعال‌سازی آزمایشی</button></div>
   <h3>انتخاب پلن</h3><div class="plan-grid">${cards||'<p class="empty-state">در حال حاضر پلن فعالی برای خرید وجود ندارد.</p>'}</div>
   <h3>سوابق پرداخت</h3><div class="manager-list">${payments.map(p=>`<div class="manager-item"><div><strong>${money(p.amount_toman)} · ${p.term_months||'—'} ماه</strong><small>${date(p.created_at)} · ${status(p.status)}${p.ref_id?' · کد پیگیری '+esc(p.ref_id):''}</small></div><span class="status-pill ${p.status==='paid'?'':'off'}">${status(p.status)}</span></div>`).join('')||'<div class="empty-state">هنوز پرداختی ثبت نشده است.</div>'}</div>`);
  $('#startTrial').onclick=async()=>{try{await api(`/subscriptions/salons/${id}/trial`,{method:'POST',body:'{}'});toast('دوره آزمایشی فعال شد');subscriptions()}catch(e){toast(e.message)}};
  $$('[data-buy]').forEach(btn=>btn.onclick=async()=>{const planId=btn.dataset.buy;const termMonths=Number($(`[data-term="${planId}"]`).value);btn.disabled=true;try{const order=await api(`/subscriptions/salons/${id}/checkout`,{method:'POST',body:JSON.stringify({planId,termMonths})});const gateway=await api(`/subscriptions/payments/${order.payment.id}/request`,{method:'POST',body:'{}'});if(gateway.paymentUrl)location.href=gateway.paymentUrl;else toast('نشانی پرداخت از درگاه دریافت نشد.')}catch(e){toast(e.message);btn.disabled=false}});
}

function switchTab(tab){state.tab=tab;$$('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));render()}
$$('[data-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));$('#salonSelect').onchange=()=>{state.salon=state.salons.find(s=>s.id===$('#salonSelect').value)||null;render()};$('#refresh').onclick=render;$('#logout').onclick=async()=>{try{await api('/auth/logout',{method:'POST'});location.href='/'}catch(e){toast(e.message)}};init();
})();
