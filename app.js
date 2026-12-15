const DEFAULT_PROVIDERS = ['Tru', 'ValU', 'Forsa', 'Blnk', 'Aman', 'Souhoola', 'Contact', 'Halan'];
let employees = [], transactions = [], customers = [], attendance = [], closings = [];
let shiftSettings = { start: '12:00', grace: 30, mode: 'fixed', amount: 50, geoEnabled: false, officeLat: '', officeLng: '', geoRadius: 150 };

const LANG_TEXT = {
  ar: {
    brand: 'Office Desk', navDash: 'الرئيسية والعمليات', navEmp: 'الموظفين والرواتب',
    navAtt: 'الحضور والـ QR والتقفيل', navScan: 'فتح شاشة السكان', navLogout: 'تسجيل الخروج',
    pageTitle: 'لوحة التحكم المالية والعمليات', pageSub: 'متابعة العمليات والعمولات وقبض التاجر والنسخة الاحتياطية',
    btnBackup: 'نسخة احتياطية', btnAddTx: 'إضافة سحبة / أبليكشن', btnAman: 'تمويل أمان',
    btnCalc: 'حاسبة الأقساط', btnAddCust: 'إضافة عميل', toggleLabel: 'EN'
  },
  en: {
    brand: 'Office Desk', navDash: 'Dashboard & Deals', navEmp: 'Employees & Payroll',
    navAtt: 'Attendance, QR & Closing', navScan: 'Open Scan Kiosk', navLogout: 'Logout',
    pageTitle: 'Financial Control & Operations', pageSub: 'Live deals, commissions, merchant payouts & auto backup',
    btnBackup: 'Auto Backup', btnAddTx: 'Add Deal / App', btnAman: 'Aman Finance',
    btnCalc: 'Installment Calc', btnAddCust: 'Add Client', toggleLabel: 'عربي'
  }
};

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function todayYMD() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function currentYM() { return todayYMD().slice(0, 7); }
function plus14Days(dateStr) {
  const base = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
  base.setDate(base.getDate() + 14);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
}

/* اللغة */
function applyLang(lang) {
  const l = lang === 'en' ? 'en' : 'ar';
  localStorage.setItem('office_ui_lang', l);
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const k = el.getAttribute('data-i18n');
    if (LANG_TEXT[l][k]) el.textContent = LANG_TEXT[l][k];
  });
  const btn = document.getElementById('langBtn');
  if (btn) btn.innerHTML = `<i class="fas fa-language" style="color:var(--sky)"></i> ${LANG_TEXT[l].toggleLabel}`;
}
function toggleLang() { applyLang((localStorage.getItem('office_ui_lang') || 'ar') === 'ar' ? 'en' : 'ar'); }

/* تسجيل الدخول */
function checkAdminAuth() {
  const ok = sessionStorage.getItem('office_admin_logged') === '1';
  document.getElementById('loginOverlay').style.display = ok ? 'none' : 'flex';
}
function handleAdminLogin(e) {
  e.preventDefault();
  if (document.getElementById('adminUserInput').value.trim() === 'Mohamed' && document.getElementById('adminPassInput').value.trim() === '614511') {
    sessionStorage.setItem('office_admin_logged', '1');
    checkAdminAuth();
  } else alert('بيانات الدخول غير صحيحة');
}
function logoutAdmin() { sessionStorage.removeItem('office_admin_logged'); checkAdminAuth(); }

function switchTab(tabId, linkEl) {
  document.querySelectorAll('.tab-section').forEach(s => s.classList.remove('active'));
  document.getElementById(tabId)?.classList.add('active');
  document.querySelectorAll('.sidebar-nav a').forEach(a => a.classList.remove('active'));
  if (linkEl) linkEl.classList.add('active');
}
function openModal(id) { const el = document.getElementById(id); if (el) el.style.display = 'flex'; }
function closeModal(id) { const el = document.getElementById(id); if (el) el.style.display = 'none'; }

/* النسخة الاحتياطية التلقائية */
function buildSnapshotObject() {
  return { savedAt: new Date().toLocaleString('ar-EG'), employees, transactions, customers, attendance, closings, shiftSettings };
}
function runAutoBackupNow() {
  const snap = buildSnapshotObject();
  localStorage.setItem('office_auto_backup_v1', JSON.stringify(snap));
  localStorage.setItem('office_last_backup_time', snap.savedAt);
  const lbl = document.getElementById('lastBackupTime');
  if (lbl) lbl.textContent = snap.savedAt;
}
function openBackupModal() {
  runAutoBackupNow();
  openModal('backupModal');
}
function downloadBackupJson() {
  const blob = new Blob([JSON.stringify(buildSnapshotObject(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `office_backup_${todayYMD()}.json`;
  a.click();
}
async function restoreBackupJson(ev) {
  const file = ev.target.files?.[0];
  if (!file) return;
  const data = JSON.parse(await file.text());
  for (const col of ['employees', 'transactions', 'customers', 'attendance', 'closings']) {
    for (const item of (data[col] || [])) {
      const copy = { ...item };
      const id = copy.id;
      delete copy.id;
      if (id) await db.collection(col).doc(String(id)).set(copy, { merge: true });
      else await db.collection(col).add(copy);
    }
  }
  alert('تمت استعادة النسخة الاحتياطية بنجاح');
  closeModal('backupModal');
}

/* حساب بيانات الموظف الشهرية */
function getEmpMonthlySummary(emp, month = currentYM()) {
  const empTx = transactions.filter(t => t.salesRep === emp.name && t.status !== 'مرفوض' && String(t.date || '').startsWith(month));
  const withdrawnVolume = empTx.reduce((s, t) => s + Number(t.amount || 0), 0);
  const dealsComm = empTx.reduce((s, t) => s + Number(t.commission || 0), 0);
  const avgRate = withdrawnVolume > 0 ? ((dealsComm / withdrawnVolume) * 100).toFixed(2) : '0.00';

  const empAtt = attendance.filter(a => a.empName === emp.name && String(a.date || '').startsWith(month));
  const lateDays = empAtt.filter(a => Number(a.lateMinutes || 0) > 0).length;
  const lateMins = empAtt.reduce((s, a) => s + Number(a.lateMinutes || 0), 0);
  const lateDeduction = empAtt.reduce((s, a) => s + Number(a.lateDeduction || 0), 0);

  const totalComm = Number(emp.commissions || 0) + dealsComm;
  const totalDeductions = Number(emp.advances || 0) + Number(emp.deductions || 0) + lateDeduction;
  const netPayable = Number(emp.salary || 0) + totalComm - totalDeductions;

  return { withdrawnVolume, avgRate, lateDays, lateMins, lateDeduction, totalComm, totalDeductions, netPayable };
}

/* الجرس للتنبيهات */
function updateBellAlerts() {
  const day = todayYMD();
  const todayLogs = attendance.filter(a => a.date === day);
  const lateToday = todayLogs.filter(a => Number(a.lateMinutes || 0) > 0 || a.isLate);
  const checkedInNames = new Set(todayLogs.filter(a => a.checkIn && a.checkIn !== '-').map(a => a.empName));
  const missingToday = employees.filter(e => !checkedInNames.has(e.name));
  const totalAlerts = lateToday.length + missingToday.length;

  const badge = document.getElementById('bellCount');
  if (badge) badge.textContent = String(totalAlerts);

  const box = document.getElementById('alertsContent');
  if (!box) return;
  box.innerHTML = `
    <div style="margin-bottom:14px;">
      <h4 style="color:#f87171;margin-bottom:6px;">متأخرون اليوم (${lateToday.length})</h4>
      ${lateToday.length ? lateToday.map(x => `<div style="padding:6px 0;border-bottom:1px solid var(--border-subtle);">• <b>${esc(x.empName)}</b> — تأخير ${Number(x.lateMinutes || 0)} دقيقة (خصم ${Number(x.lateDeduction || 0)} ج.م)</div>`).join('') : '<div style="color:var(--text-secondary)">لا يوجد متأخرون اليوم</div>'}
    </div>
    <div>
      <h4 style="color:var(--gold-bright);margin-bottom:6px;">لم يسجلوا حضور اليوم (${missingToday.length})</h4>
      ${missingToday.length ? missingToday.map(e => `<div style="padding:6px 0;border-bottom:1px solid var(--border-subtle);display:flex;justify-content:space-between;align-items:center;"><span>• <b>${esc(e.name)}</b></span><button class="btn-action" onclick="quickMarkLeave('${esc(e.id)}')">تسجيل إجازة</button></div>`).join('') : '<div style="color:var(--text-secondary)">الجميع سجل حضور اليوم</div>'}
    </div>
  `;
}

async function quickMarkLeave(empId) {
  const emp = employees.find(x => x.id === empId);
  if (!emp) return;
  await db.collection('employees').doc(empId).update({ vacationBalance: Number(emp.vacationBalance ?? 21) - 1 });
  alert(`تم خصم يوم إجازة من رصيد ${emp.name}`);
}

function openAlertsModal() { updateBellAlerts(); openModal('alertsModal'); }

/* شيت إكسيل منظم للمدير (الاسم، القبض بالعمولة، المسحوب، النسبة، التأخيرات، المخصوم) */
function exportManagerExcel() {
  const month = document.getElementById('attFilterMonth')?.value || currentYM();
  const header = ['اسم الموظف', 'القبض بالعمولة (ج.م)', 'إجمالي المسحوب طول الشهر (ج.م)', 'نسبة العمولة (%)', 'التأخيرات', 'إجمالي المخصوم (ج.م)'];
  const rows = [header];

  employees.forEach(emp => {
    const s = getEmpMonthlySummary(emp, month);
    rows.push([
      emp.name,
      Number(s.netPayable.toFixed(2)),
      Number(s.withdrawnVolume.toFixed(2)),
      `${s.avgRate}%`,
      `${s.lateDays} أيام (${s.lateMins} د)`,
      Number(s.totalDeductions.toFixed(2))
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 22 }, { wch: 20 }, { wch: 26 }, { wch: 18 }, { wch: 20 }, { wch: 20 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `تقرير_${month}`);
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.writeFile(wb, `تقرير_المدير_${month}.xlsx`);
}

function exportCustomersExcel() {
  const ws = XLSX.utils.json_to_sheet(customers.length ? customers : [{}]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Customers');
  XLSX.writeFile(wb, `customers_${todayYMD()}.xlsx`);
}

/* ربط Firestore اللحظي */
function initRealtimeListeners() {
  db.collection('employees').onSnapshot(snap => {
    employees = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
    populateEmployeeDropdowns();
    renderSalesSidebar();
    renderEmployeesTable();
    updateBellAlerts();
    runAutoBackupNow();
  });

  db.collection('transactions').onSnapshot(snap => {
    transactions = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
    renderStats();
    renderTransactionsTable();
    renderSalesSidebar();
    renderEmployeesTable();
    runAutoBackupNow();
  });

  db.collection('customers').onSnapshot(snap => {
    customers = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
    renderCustomersTable();
    runAutoBackupNow();
  });

  db.collection('attendance').onSnapshot(snap => {
    attendance = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    renderAttendanceTable();
    renderSalesSidebar();
    renderEmployeesTable();
    updateBellAlerts();
    runAutoBackupNow();
  });

  db.collection('closings').onSnapshot(snap => {
    closings = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(b.month || '').localeCompare(String(a.month || '')));
    renderClosingsTable();
  });

  db.collection('settings').doc('shift').onSnapshot(doc => {
    if (doc.exists) {
      shiftSettings = { ...shiftSettings, ...doc.data() };
      document.getElementById('shiftStartInput').value = shiftSettings.start || '12:00';
      document.getElementById('shiftGraceInput').value = shiftSettings.grace ?? 30;
      document.getElementById('shiftDeductionMode').value = shiftSettings.mode || 'fixed';
      document.getElementById('shiftDeductionAmount').value = shiftSettings.amount ?? 50;
      document.getElementById('geoEnabledInput').checked = Boolean(shiftSettings.geoEnabled);
      document.getElementById('officeLatInput').value = shiftSettings.officeLat ?? '';
      document.getElementById('officeLngInput').value = shiftSettings.officeLng ?? '';
      document.getElementById('geoRadiusInput').value = shiftSettings.geoRadius ?? 150;
    }
  });
}

function populateEmployeeDropdowns() {
  const opts = employees.map(e => `<option value="${esc(e.name)}">${esc(e.name)}</option>`).join('');
  ['txSalesSelect', 'amanSalesSelect', 'custSalesSelect', 'closingEmpSelect', 'manualAttEmp'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = opts;
    if (prev && Array.from(el.options).some(o => o.value === prev)) el.value = prev;
  });
  const filterEl = document.getElementById('attFilterEmp');
  if (filterEl) {
    const prev = filterEl.value;
    filterEl.innerHTML = '<option value="">كل الموظفين</option>' + opts;
    filterEl.value = prev;
  }
}

/* فريق العمل يظهر العمولة والقبض بالعمولة */
function renderSalesSidebar() {
  const ul = document.getElementById('salesList');
  if (!ul) return;
  if (!employees.length) {
    ul.innerHTML = '<li style="color:var(--text-secondary)">لا يوجد موظفون مضافون بعد</li>';
    return;
  }
  ul.innerHTML = employees.map(emp => {
    const s = getEmpMonthlySummary(emp);
    return `
      <li class="team-member-card">
        <div class="team-member-top">
          <span><i class="fas fa-user-circle" style="color:var(--gold)"></i> ${esc(emp.name)}</span>
          <span style="color:var(--emerald);">${s.netPayable.toLocaleString('en-US', { maximumFractionDigits: 0 })} ج.م</span>
        </div>
        <div class="team-member-meta">
          <span>العمولة: <b style="color:var(--gold-bright)">${s.totalComm.toLocaleString('en-US', { maximumFractionDigits: 0 })} ج.م</b></span>
          <span>قبض بالعمولة</span>
        </div>
      </li>
    `;
  }).join('');
}

function renderStats() {
  const day = todayYMD(), mon = currentYM();
  let sDay = 0, sMon = 0, cDay = 0, cMon = 0;
  transactions.forEach(tx => {
    if (tx.status === 'مرفوض') return;
    const amt = Number(tx.amount || 0);
    const dt = String(tx.date || '');
    if (dt === day) { sDay += amt; cDay++; }
    if (dt.startsWith(mon)) { sMon += amt; cMon++; }
  });
  document.getElementById('todayAmount').textContent = `${sDay.toLocaleString('en-US')} ج.م`;
  document.getElementById('monthAmount').textContent = `${sMon.toLocaleString('en-US')} ج.م`;
  document.getElementById('todayCount').textContent = cDay;
  document.getElementById('monthCount').textContent = cMon;
}

function renderTransactionsTable() {
  const tb = document.getElementById('transactionsTable');
  if (!tb) return;
  if (!transactions.length) {
    tb.innerHTML = '<tr><td colspan="10" style="text-align:center;color:var(--text-secondary)">لا توجد معاملات مسجلة</td></tr>';
    return;
  }
  tb.innerHTML = transactions.map(tx => `
    <tr>
      <td>${esc(tx.salesRep)}</td><td>${esc(tx.type)}</td><td>${esc(tx.provider)}</td>
      <td>${Number(tx.amount || 0).toLocaleString('en-US')} ج.م</td><td>${Number(tx.rate || 0)}%</td>
      <td style="color:var(--gold-bright);font-weight:700;">${Number(tx.commission || 0).toLocaleString('en-US')} ج.م</td>
      <td>${esc(tx.payoutDate || plus14Days(tx.date))}</td><td>${esc(tx.status || 'تم الصرف')}</td><td>${esc(tx.date || '-')}</td>
      <td>
        <button class="btn-icon btn-edit" onclick="openTxModal('${esc(tx.id)}')"><i class="fas fa-edit"></i></button>
        <button class="btn-icon btn-delete" onclick="deleteDocById('transactions','${esc(tx.id)}')"><i class="fas fa-trash"></i></button>
      </td>
    </tr>
  `).join('');
}

function renderCustomersTable() {
  const tb = document.getElementById('customersTable');
  if (!tb) return;
  tb.innerHTML = customers.length ? customers.map(c => `
    <tr>
      <td><b>${esc(c.name)}</b></td><td>${esc(c.phone)}</td><td>${esc(c.salesRep || '-')}</td>
      <td>${esc(c.followUp || '-')}</td><td>${esc(c.status || '-')}</td><td>${esc(c.notes || '-')}</td>
      <td><button class="btn-icon btn-delete" onclick="deleteDocById('customers','${esc(c.id)}')"><i class="fas fa-trash"></i></button></td>
    </tr>
  `).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--text-secondary)">لا يوجد عملاء</td></tr>';
}

function renderEmployeesTable() {
  const tb = document.getElementById('employeesTable');
  if (!tb) return;
  tb.innerHTML = employees.length ? employees.map(emp => {
    const s = getEmpMonthlySummary(emp);
    return `
      <tr>
        <td><b>${esc(emp.name)}</b></td>
        <td><span style="font-family:monospace;color:var(--gold-bright);margin-left:6px;">${esc(emp.password || '1234')}</span><button class="btn-action" onclick="openPassModal('${esc(emp.id)}','${esc(emp.name)}','${esc(emp.password || '1234')}')">تعديل</button></td>
        <td>${Number(emp.salary || 0).toLocaleString('en-US')} ج.م</td>
        <td>${Number(emp.vacationBalance ?? 21)} يوم</td>
        <td>${Number(emp.advances || 0).toLocaleString('en-US')} ج.م</td>
        <td>${Number(emp.deductions || 0).toLocaleString('en-US')} ج.م</td>
        <td style="color:#f87171;">${s.lateDeduction.toLocaleString('en-US')} ج.م</td>
        <td style="color:var(--gold-bright);">${s.totalComm.toLocaleString('en-US')} ج.م</td>
        <td style="color:var(--emerald);font-weight:800;">${s.netPayable.toLocaleString('en-US')} ج.م</td>
        <td>
          <button class="btn-action" onclick="openAdjModal('${esc(emp.id)}','advance','تسجيل سلفة','مبلغ السلفة')">+ سلفة</button>
          <button class="btn-action" onclick="openAdjModal('${esc(emp.id)}','deduction','تسجيل خصم','مبلغ الخصم')">- خصم</button>
          <button class="btn-action" onclick="openAdjModal('${esc(emp.id)}','commission','عمولة يدوية','مبلغ العمولة')">+ عمولة</button>
          <button class="btn-action" onclick="openAdjModal('${esc(emp.id)}','leave','خصم إجازة','عدد الأيام')">إجازة</button>
          <button class="btn-icon btn-delete" onclick="deleteDocById('employees','${esc(emp.id)}')"><i class="fas fa-trash"></i></button>
        </td>
      </tr>
    `;
  }).join('') : '<tr><td colspan="10" style="text-align:center;color:var(--text-secondary)">لا يوجد موظفون</td></tr>';
}

function fillCurrentOfficeLocation() {
  if (!navigator.geolocation) return alert('المتصفح لا يدعم تحديد الموقع');
  navigator.geolocation.getCurrentPosition(pos => {
    document.getElementById('officeLatInput').value = pos.coords.latitude.toFixed(6);
    document.getElementById('officeLngInput').value = pos.coords.longitude.toFixed(6);
    document.getElementById('geoEnabledInput').checked = true;
  }, () => alert('يرجى السماح بالوصول للموقع أولاً'));
}

async function saveShiftSettings() {
  const payload = {
    start: document.getElementById('shiftStartInput').value || '12:00',
    grace: Number(document.getElementById('shiftGraceInput').value || 0),
    mode: document.getElementById('shiftDeductionMode').value || 'fixed',
    amount: Number(document.getElementById('shiftDeductionAmount').value || 0),
    geoEnabled: Boolean(document.getElementById('geoEnabledInput').checked),
    officeLat: document.getElementById('officeLatInput').value.trim(),
    officeLng: document.getElementById('officeLngInput').value.trim(),
    geoRadius: Number(document.getElementById('geoRadiusInput').value || 150)
  };
  await db.collection('settings').doc('shift').set(payload, { merge: true });
  alert('تم حفظ إعدادات الشيفت واللوكيشن');
}

function defaultScanUrl() { return window.location.href.split('#')[0].replace(/index\.html.*$/, '') + 'scan.html'; }
function renderScanQR() {
  const inp = document.getElementById('scanUrlInput');
  const url = inp.value.trim() || defaultScanUrl();
  inp.value = url;
  localStorage.setItem('office_scan_url', url);
  const box = document.getElementById('qrBox');
  box.innerHTML = '';
  new QRCode(box, { text: url, width: 190, height: 190 });
  document.getElementById('qrUrlText').textContent = url;
}
function copyScanUrl() { navigator.clipboard?.writeText(document.getElementById('scanUrlInput').value.trim()); alert('تم نسخ الرابط'); }
function printScanQR() {
  const w = window.open('', '_blank', 'width=420,height=520');
  w.document.write(`<html dir="rtl"><body style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;font-family:Tahoma;"><h2>امسح الكود لتسجيل الحضور والانصراف</h2><div style="margin:16px 0;">${document.getElementById('qrBox').innerHTML}</div><small>${esc(document.getElementById('scanUrlInput').value.trim())}</small><script>window.onload=()=>window.print();<\/script></body></html>`);
  w.document.close();
}

function renderAttendanceTable() {
  const tb = document.getElementById('attendanceTable');
  if (!tb) return;
  const mo = document.getElementById('attFilterMonth').value;
  const empFilter = document.getElementById('attFilterEmp').value;
  const filtered = attendance.filter(a => (!mo || String(a.date || '').startsWith(mo)) && (!empFilter || a.empName === empFilter));
  tb.innerHTML = filtered.length ? filtered.map(a => `
    <tr>
      <td>${esc(a.date)}</td><td><b>${esc(a.empName)}</b></td>
      <td>${esc(a.checkInDisplay || a.checkIn || '-')}</td><td>${esc(a.checkOutDisplay || a.checkOut || '-')}</td>
      <td>${Number(a.lateMinutes || 0)}</td>
      <td style="color:${Number(a.lateDeduction || 0) > 0 ? '#f87171' : 'inherit'};">${Number(a.lateDeduction || 0)} ج.م</td>
      <td>${a.isLate ? '<span class="badge-late">متأخر</span>' : '<span class="badge-ok">في الموعد</span>'}</td>
      <td><button class="btn-icon btn-delete" onclick="deleteDocById('attendance','${esc(a.id)}')"><i class="fas fa-trash"></i></button></td>
    </tr>
  `).join('') : '<tr><td colspan="8" style="text-align:center;color:var(--text-secondary)">لا توجد سجلات حضور</td></tr>';
}

async function closeEmployeeMonth(e) {
  e.preventDefault();
  const empName = document.getElementById('closingEmpSelect').value;
  const month = document.getElementById('closingMonthInput').value || currentYM();
  const notes = document.getElementById('closingNotesInput').value.trim();
  const emp = employees.find(x => x.name === empName);
  if (!emp) return;
  const s = getEmpMonthlySummary(emp, month);
  const txCount = transactions.filter(t => t.salesRep === empName && t.status !== 'مرفوض' && String(t.date || '').startsWith(month)).length;
  await db.collection('closings').add({
    month, empName, txCount, baseSalary: Number(emp.salary || 0),
    commissions: s.totalComm, totalDeductions: s.totalDeductions, netPayable: s.netPayable, notes, createdAtMs: Date.now()
  });
  document.getElementById('closingNotesInput').value = '';
}

function renderClosingsTable() {
  const tb = document.getElementById('closingsTable');
  if (!tb) return;
  tb.innerHTML = closings.length ? closings.map(c => `
    <tr>
      <td>${esc(c.month)}</td><td><b>${esc(c.empName)}</b></td><td>${Number(c.txCount || 0)}</td>
      <td>${Number(c.baseSalary || 0).toLocaleString('en-US')} ج.م</td>
      <td>${Number(c.commissions || 0).toLocaleString('en-US')} ج.م</td>
      <td>${Number(c.totalDeductions || 0).toLocaleString('en-US')} ج.م</td>
      <td style="color:var(--emerald);font-weight:800;">${Number(c.netPayable || 0).toLocaleString('en-US')} ج.م</td>
      <td>${esc(c.notes || '-')}</td>
      <td><button class="btn-icon btn-delete" onclick="deleteDocById('closings','${esc(c.id)}')"><i class="fas fa-trash"></i></button></td>
    </tr>
  `).join('') : '<tr><td colspan="9" style="text-align:center;color:var(--text-secondary)">لا توجد تقفيلات</td></tr>';
}

async function deleteDocById(col, id) { if (confirm('تأكيد الحذف؟')) await db.collection(col).doc(id).delete(); }

function openTxModal(editId = '') {
  const sel = document.getElementById('txProviderSelect');
  sel.innerHTML = DEFAULT_PROVIDERS.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('') + '<option value="__new__">+ إضافة جديد</option>';
  document.getElementById('customProviderBox').style.display = 'none';
  document.getElementById('txEditId').value = editId;
  if (editId) {
    const tx = transactions.find(x => x.id === editId);
    if (tx) {
      document.getElementById('txSalesSelect').value = tx.salesRep || '';
      document.getElementById('txTypeSelect').value = tx.type || 'سحبة / أبليكشن';
      sel.value = tx.provider || DEFAULT_PROVIDERS[0];
      document.getElementById('txAmountInput').value = tx.amount || 0;
      document.getElementById('txRateInput').value = tx.rate || 0;
      document.getElementById('txStatusSelect').value = tx.status || 'تم الصرف';
    }
  } else { document.getElementById('txForm').reset(); document.getElementById('txEditId').value = ''; }
  updateTxComm();
  openModal('txModal');
}
function toggleCustomProvider() { document.getElementById('customProviderBox').style.display = document.getElementById('txProviderSelect').value === '__new__' ? 'block' : 'none'; }
function updateTxComm() {
  document.getElementById('txCommPreview').textContent = `${((Number(document.getElementById('txAmountInput').value || 0) * Number(document.getElementById('txRateInput').value || 0)) / 100).toFixed(2)} ج.م`;
}
function openAmanModal() { document.getElementById('amanForm').reset(); updateAmanComm(); openModal('amanModal'); }
function updateAmanComm() {
  document.getElementById('amanCommPreview').textContent = `${((Number(document.getElementById('amanAmountInput').value || 0) * Number(document.getElementById('amanRateInput').value || 0)) / 100).toFixed(2)} ج.م`;
}
function openCalcModal() { calcInstallment(); openModal('calcModal'); }
function calcInstallment() {
  const ra = Number(document.getElementById('refAmt').value || 10000), rm = Number(document.getElementById('refMos').value || 24), ri = Number(document.getElementById('refInst').value || 500);
  const ta = Number(document.getElementById('tgtAmt').value || 0), tm = Number(document.getElementById('tgtMos').value || 36);
  document.getElementById('calcMonthlyOut').textContent = `${((ta * ((ri * rm) / (ra * rm))) / (tm || 1)).toFixed(2)} ج.م`;
}
function openCustomerModal() { document.getElementById('customerForm').reset(); openModal('customerModal'); }
function openEmpModal() { document.getElementById('empForm').reset(); document.getElementById('empPassInput').value = '1234'; document.getElementById('empSalaryInput').value = '5000'; document.getElementById('empLeaveInput').value = '21'; openModal('empModal'); }
function openPassModal(id, name, p) { document.getElementById('passEmpId').value = id; document.getElementById('passEmpName').value = name; document.getElementById('passNewValue').value = p; openModal('passModal'); }
function openAdjModal(id, type, title, label) { document.getElementById('empAdjForm').reset(); document.getElementById('adjEmpId').value = id; document.getElementById('adjType').value = type; document.getElementById('empAdjTitle').textContent = title; document.getElementById('adjAmountLabel').textContent = label; openModal('empAdjModal'); }
function openManualAttModal() { document.getElementById('manualAttForm').reset(); document.getElementById('manualAttDate').value = todayYMD(); openModal('manualAttModal'); }

document.addEventListener('DOMContentLoaded', () => {
  applyLang(localStorage.getItem('office_ui_lang') || 'ar');
  checkAdminAuth();
  document.getElementById('attFilterMonth').value = currentYM();
  document.getElementById('closingMonthInput').value = currentYM();
  document.getElementById('scanUrlInput').value = localStorage.getItem('office_scan_url') || defaultScanUrl();
  const lastB = localStorage.getItem('office_last_backup_time');
  if (lastB && document.getElementById('lastBackupTime')) document.getElementById('lastBackupTime').textContent = lastB;
  renderScanQR();
  initRealtimeListeners();
  setInterval(runAutoBackupNow, 300000);

  document.getElementById('txForm').addEventListener('submit', async e => {
    e.preventDefault();
    const editId = document.getElementById('txEditId').value;
    let provider = document.getElementById('txProviderSelect').value;
    if (provider === '__new__') provider = document.getElementById('customProviderInput').value.trim() || 'أخرى';
    const amount = Number(document.getElementById('txAmountInput').value || 0);
    const rate = Number(document.getElementById('txRateInput').value || 0);
    const day = todayYMD();
    const payload = { salesRep: document.getElementById('txSalesSelect').value, type: document.getElementById('txTypeSelect').value, provider, amount, rate, commission: (amount * rate) / 100, payoutDate: plus14Days(day), status: document.getElementById('txStatusSelect').value, date: day, createdAtMs: Date.now() };
    if (editId) await db.collection('transactions').doc(editId).update(payload);
    else await db.collection('transactions').add(payload);
    closeModal('txModal');
  });

  document.getElementById('amanForm').addEventListener('submit', async e => {
    e.preventDefault();
    const amount = Number(document.getElementById('amanAmountInput').value || 0);
    const rate = Number(document.getElementById('amanRateInput').value || 0);
    const day = todayYMD();
    await db.collection('transactions').add({ salesRep: document.getElementById('amanSalesSelect').value, type: 'تمويل أمان', provider: 'Aman', amount, rate, commission: (amount * rate) / 100, payoutDate: plus14Days(day), status: 'تم الصرف', date: day, createdAtMs: Date.now() });
    closeModal('amanModal');
  });

  document.getElementById('customerForm').addEventListener('submit', async e => {
    e.preventDefault();
    await db.collection('customers').add({ name: document.getElementById('custName').value.trim(), phone: document.getElementById('custPhone').value.trim(), salesRep: document.getElementById('custSalesSelect').value, followUp: document.getElementById('custFollowUp').value, status: document.getElementById('custStatus').value, notes: document.getElementById('custNotes').value.trim(), createdAtMs: Date.now() });
    closeModal('customerModal');
  });

  document.getElementById('empForm').addEventListener('submit', async e => {
    e.preventDefault();
    await db.collection('employees').add({ name: document.getElementById('empNameInput').value.trim(), password: document.getElementById('empPassInput').value.trim() || '1234', salary: Number(document.getElementById('empSalaryInput').value || 0), vacationBalance: Number(document.getElementById('empLeaveInput').value || 21), advances: 0, deductions: 0, commissions: 0 });
    closeModal('empModal');
  });

  document.getElementById('passForm').addEventListener('submit', async e => {
    e.preventDefault();
    await db.collection('employees').doc(document.getElementById('passEmpId').value).update({ password: document.getElementById('passNewValue').value.trim() || '1234' });
    closeModal('passModal');
  });

  document.getElementById('empAdjForm').addEventListener('submit', async e => {
    e.preventDefault();
    const id = document.getElementById('adjEmpId').value, type = document.getElementById('adjType').value, val = Number(document.getElementById('adjAmountInput').value || 0);
    const emp = employees.find(x => x.id === id);
    if (!emp || val <= 0) return;
    if (type === 'advance') await db.collection('employees').doc(id).update({ advances: Number(emp.advances || 0) + val });
    else if (type === 'deduction') await db.collection('employees').doc(id).update({ deductions: Number(emp.deductions || 0) + val });
    else if (type === 'commission') await db.collection('employees').doc(id).update({ commissions: Number(emp.commissions || 0) + val });
    else if (type === 'leave') await db.collection('employees').doc(id).update({ vacationBalance: Number(emp.vacationBalance ?? 21) - val });
    closeModal('empAdjModal');
  });

  document.getElementById('manualAttForm').addEventListener('submit', async e => {
    e.preventDefault();
    const empName = document.getElementById('manualAttEmp').value, emp = employees.find(x => x.name === empName);
    const date = document.getElementById('manualAttDate').value || todayYMD(), checkIn = document.getElementById('manualAttIn').value || '-', checkOut = document.getElementById('manualAttOut').value || '-';
    let lateMinutes = 0, lateDeduction = 0;
    if (checkIn !== '-') {
      const [sh, sm] = String(shiftSettings.start || '12:00').split(':').map(Number);
      const [ih, im] = checkIn.split(':').map(Number);
      const over = (ih * 60 + im) - ((sh || 12) * 60 + (sm || 0));
      if (over > Number(shiftSettings.grace ?? 30)) {
        lateMinutes = over;
        lateDeduction = shiftSettings.mode === 'minute' ? Number(shiftSettings.amount || 0) * over : Number(shiftSettings.amount || 0);
      }
    }
    await db.collection('attendance').doc(`${date}_${emp ? emp.id : empName}`).set({ empId: emp ? emp.id : '', empName, date, checkIn, checkInDisplay: checkIn, checkOut, checkOutDisplay: checkOut, lateMinutes, lateDeduction, isLate: lateMinutes > 0 }, { merge: true });
    closeModal('manualAttModal');
  });
});