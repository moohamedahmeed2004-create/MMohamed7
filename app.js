const DEFAULT_PROVIDERS = ['Tru', 'ValU', 'Forsa', 'Blnk', 'Aman', 'Souhoola', 'Contact', 'Halan'];
let employees = [], transactions = [], customers = [], attendance = [], closings = [], deviceAlerts = [], auditLogs = [], noReplyLeads = [];
let shiftSettings = { start: '12:00', grace: 30, mode: 'fixed', amount: 50, geoEnabled: false, officeLat: '', officeLng: '', geoRadius: 150 };
let selectedArchiveMonth = '';

const LANG_TEXT = {
  ar: {
    brand: 'Office Desk', navDash: 'الرئيسية والعمليات', navEmp: 'الموظفين والرواتب',
    navAtt: 'الحضور والـ QR والتقفيل', navArchive: 'تقفيلات الشهور', navScan: 'فتح شاشة السكان', navLogout: 'تسجيل الخروج',
    pageTitle: 'لوحة التحكم المالية والعمليات', pageSub: 'متابعة العمليات والعمولات وقبض التاجر والنسخة الاحتياطية',
    btnBackup: 'نسخة احتياطية', btnAddTx: 'إضافة سحبة / أبليكشن', btnAman: 'تمويل أمان',
    btnCalc: 'حاسبة الأقساط', btnAddCust: 'إضافة عميل', toggleLabel: 'EN'
  },
  en: {
    brand: 'Office Desk', navDash: 'Dashboard & Deals', navEmp: 'Employees & Payroll',
    navAtt: 'Attendance, QR & Closing', navArchive: 'Monthly Closings', navScan: 'Open Scan Kiosk', navLogout: 'Logout',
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

async function getTrustedServerTime() {
  const localNow = new Date();
  const localMs = localNow.getTime();
  let serverMs = localMs;
  let source = 'local_fallback';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://worldtimeapi.org/api/timezone/Africa/Cairo', {
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (typeof data.unixtime === 'number') {
        serverMs = data.unixtime * 1000;
        source = 'worldtimeapi_cairo';
      }
    }
  } catch (e) {
    source = 'local_fallback';
  }

  const srvDate = new Date(serverMs);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(srvDate);

  const map = {};
  parts.forEach(p => { map[p.type] = p.value; });

  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const timeHM = `${map.hour}:${map.minute}`;
  const skewMinutes = Math.round(Math.abs(localMs - serverMs) / 60000);

  return { dateStr, timeHM, serverMs, skewMinutes, source };
}

function getAdminRole() { return sessionStorage.getItem('office_admin_role') || ''; }
function getActorLabel() { return getAdminRole() === 'viewer' ? 'doaa (عرض فقط)' : 'Mohamed (إدارة)'; }
function isViewerRole() { return getAdminRole() === 'viewer'; }
function canWriteData() {
  if (getAdminRole() === 'admin') return true;
  alert('حساب مدير العرض فقط لا يملك صلاحية الإضافة أو التعديل أو الحذف.');
  return false;
}
function applyRolePermissionsUI() {
  const viewer = isViewerRole();
  document.querySelectorAll('.admin-only-btn').forEach(el => { el.style.display = viewer ? 'none' : ''; });
  document.querySelectorAll('.admin-only-section').forEach(el => { el.style.display = viewer ? 'none' : ''; });
  const badge = document.getElementById('roleBadge');
  if (badge) {
    const role = getAdminRole();
    if (!role) { badge.innerHTML = ''; return; }
    badge.innerHTML = viewer ? '<span class="badge-viewer">مدير للعرض فقط</span>' : '<span class="badge-ok">صلاحية كاملة</span>';
  }
}

async function logAudit(action, moduleName, oldVal, newVal) {
  try {
    const srv = await getTrustedServerTime();
    await db.collection('audit_logs').add({
      action,
      module: moduleName,
      actor: getActorLabel(),
      timestamp: `${srv.dateStr} ${srv.timeHM}`,
      createdAtMs: srv.serverMs,
      oldValue: oldVal === null || oldVal === undefined ? '-' : (typeof oldVal === 'string' ? oldVal : JSON.stringify(oldVal)),
      newValue: newVal === null || newVal === undefined ? '-' : (typeof newVal === 'string' ? newVal : JSON.stringify(newVal))
    });
  } catch (e) {
    console.warn('Audit log skipped:', e.message);
  }
}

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

function checkAdminAuth() {
  const ok = sessionStorage.getItem('office_admin_logged') === '1';
  document.getElementById('loginOverlay').style.display = ok ? 'none' : 'flex';
  applyRolePermissionsUI();
}
function handleAdminLogin(e) {
  e.preventDefault();
  const user = document.getElementById('adminUserInput').value.trim();
  const pass = document.getElementById('adminPassInput').value.trim();
  if (user === 'Mohamed' && pass === '614511') {
    sessionStorage.setItem('office_admin_logged', '1');
    sessionStorage.setItem('office_admin_role', 'admin');
    checkAdminAuth();
    renderAllTables();
  } else if (user.toLowerCase() === 'doaa' && pass === '8522') {
    sessionStorage.setItem('office_admin_logged', '1');
    sessionStorage.setItem('office_admin_role', 'viewer');
    checkAdminAuth();
    renderAllTables();
  } else {
    alert('بيانات الدخول غير صحيحة');
  }
}
function logoutAdmin() {
  sessionStorage.removeItem('office_admin_logged');
  sessionStorage.removeItem('office_admin_role');
  checkAdminAuth();
}

function renderAllTables() {
  renderTransactionsTable();
  renderCustomersTable();
  renderEmployeesTable();
  renderAttendanceTable();
  renderClosingsTable();
  renderClosedMonthsArchive();
  renderAuditLogTable();
  renderSalesSidebar();
  renderNoReplyTable();
}

function switchTab(tabId, linkEl) {
  document.querySelectorAll('.tab-section').forEach(s => s.classList.remove('active'));
  document.getElementById(tabId)?.classList.add('active');
  document.querySelectorAll('.sidebar-nav a').forEach(a => a.classList.remove('active'));
  if (linkEl) linkEl.classList.add('active');
  if (tabId === 'tab-months-archive') renderClosedMonthsArchive();
  if (tabId === 'tab-noreply') renderNoReplyTable();
}
function openModal(id) { const el = document.getElementById(id); if (el) el.style.display = 'flex'; }
function closeModal(id) { const el = document.getElementById(id); if (el) el.style.display = 'none'; }

function getBackupReminderInfo() {
  let lastDownloadMs = 0;
  let lastDownloadText = 'لم يتم تنزيل ملف خارجي بعد';
  try {
    lastDownloadMs = Number(localStorage.getItem('office_last_download_backup_ms') || 0);
    lastDownloadText = localStorage.getItem('office_last_download_backup_text') || 'لم يتم تنزيل ملف خارجي بعد';
  } catch (e) {}

  if (!lastDownloadMs) {
    return { overdue: true, daysSince: null, lastDownloadText, message: 'لم تقم بتنزيل نسخة احتياطية خارجية (JSON) على جهازك بعد.' };
  }
  const daysSince = Math.floor((Date.now() - lastDownloadMs) / 86400000);
  return {
    overdue: daysSince >= 7,
    daysSince,
    lastDownloadText,
    message: daysSince >= 7
      ? `مرّ ${daysSince} يوم على آخر نسخة احتياطية خارجية (${lastDownloadText}). يُنصح بتنزيل نسخة الآن.`
      : `آخر نسخة احتياطية خارجية منذ ${daysSince} يوم (${lastDownloadText}).`
  };
}

function buildSnapshotObject() {
  return { savedAt: new Date().toLocaleString('ar-EG'), employees, transactions, customers, attendance, closings, noReplyLeads, shiftSettings };
}
function runAutoBackupNow() {
  try {
    const snap = buildSnapshotObject();
    localStorage.setItem('office_auto_backup_v1', JSON.stringify(snap));
    localStorage.setItem('office_last_backup_time', snap.savedAt);
    const lbl = document.getElementById('lastBackupTime');
    if (lbl) lbl.textContent = snap.savedAt;
  } catch (e) {}
}
function openBackupModal() {
  if (!canWriteData()) return;
  runAutoBackupNow();
  const rem = getBackupReminderInfo();
  const box = document.getElementById('backupReminderBanner');
  if (box) {
    box.style.display = rem.overdue ? 'block' : 'none';
    box.textContent = rem.message;
  }
  const dlLbl = document.getElementById('lastDownloadBackupTime');
  if (dlLbl) dlLbl.textContent = rem.lastDownloadText;
  openModal('backupModal');
}
function downloadBackupJson() {
  const nowStr = new Date().toLocaleString('ar-EG');
  try {
    localStorage.setItem('office_last_download_backup_ms', String(Date.now()));
    localStorage.setItem('office_last_download_backup_text', nowStr);
  } catch (e) {}
  const blob = new Blob([JSON.stringify(buildSnapshotObject(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `office_backup_${todayYMD()}.json`;
  a.click();
  updateBellAlerts();
}
async function restoreBackupJson(ev) {
  if (!canWriteData()) return;
  const file = ev.target.files?.[0];
  if (!file) return;
  const data = JSON.parse(await file.text());
  for (const col of ['employees', 'transactions', 'customers', 'attendance', 'closings', 'no_reply_leads']) {
    const list = col === 'no_reply_leads' ? (data.noReplyLeads || []) : (data[col] || []);
    for (const item of list) {
      const copy = { ...item };
      const id = copy.id;
      delete copy.id;
      if (id) await db.collection(col).doc(String(id)).set(copy, { merge: true });
      else await db.collection(col).add(copy);
    }
  }
  await logAudit('استعادة نسخة احتياطية', 'النسخ الاحتياطي', '-', file.name);
  alert('تمت استعادة النسخة الاحتياطية بنجاح');
  closeModal('backupModal');
}

function parseHM(t) {
  if (!t || !/^\d{2}:\d{2}$/.test(String(t))) return null;
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
}
function calcWorkHours(rec) {
  const inM = parseHM(rec.checkIn);
  const outM = parseHM(rec.checkOut);
  if (inM === null || outM === null || outM < inM) return 0;
  return (outM - inM) / 60;
}
function getRowAnomalies(rec, dayStr = todayYMD()) {
  const list = Array.isArray(rec.anomalies) ? [...rec.anomalies] : [];
  const inM = parseHM(rec.checkIn);
  const outM = parseHM(rec.checkOut);
  if ((!rec.checkIn || rec.checkIn === '-') && rec.checkOut && rec.checkOut !== '-') list.push('انصراف من غير حضور');
  if (inM !== null && outM !== null) {
    if (outM < inM) list.push('الانصراف قبل الحضور');
    else {
      const diff = outM - inM;
      if (diff < 5) list.push('الفرق أقل من 5 دقائق');
      if (diff > 14 * 60) list.push('الفرق أكثر من 14 ساعة');
    }
  }
  if (rec.checkIn && rec.checkIn !== '-' && (!rec.checkOut || rec.checkOut === '-') && String(rec.date || '') < dayStr) {
    list.push('مفيش انصراف');
  }
  if (Number(rec.scanCount || 0) > 2) list.push('تكرار سكان');
  if (Array.isArray(rec.devicesUsed) && rec.devicesUsed.length > 1) list.push('تسجيل من أكتر من جهاز');
  if (rec.manualEdit) list.push('وقت اتعدل يدويًا');
  if (Number(rec.clockSkewMinutes || 0) > 3) list.push(`فرق ساعة الجهاز (${rec.clockSkewMinutes} د)`);
  return [...new Set(list)];
}

function getEmpMonthlySummary(emp, month = currentYM()) {
  const empTx = transactions.filter(t => t.salesRep === emp.name && t.status !== 'مرفوض' && String(t.date || '').startsWith(month));
  const withdrawnVolume = empTx.reduce((s, t) => s + Number(t.amount || 0), 0);
  const dealsComm = empTx.reduce((s, t) => s + Number(t.commission || 0), 0);
  const avgRate = withdrawnVolume > 0 ? ((dealsComm / withdrawnVolume) * 100).toFixed(2) : '0.00';

  const empAtt = attendance.filter(a => a.empName === emp.name && String(a.date || '').startsWith(month));
  const presentDays = empAtt.filter(a => a.checkIn && a.checkIn !== '-').length;
  const lateDays = empAtt.filter(a => Number(a.lateMinutes || 0) > 0 || a.isLate).length;
  const lateMins = empAtt.reduce((s, a) => s + Number(a.lateMinutes || 0), 0);
  const lateDeduction = empAtt.reduce((s, a) => s + Number(a.lateDeduction || 0), 0);
  const totalHours = empAtt.reduce((s, a) => s + calcWorkHours(a), 0);
  const anomalyDays = empAtt.filter(a => getRowAnomalies(a).length > 0).length;

  const totalComm = Number(emp.commissions || 0) + dealsComm;
  const totalDeductions = Number(emp.advances || 0) + Number(emp.deductions || 0) + lateDeduction;
  const netPayable = Number(emp.salary || 0) + totalComm - totalDeductions;

  return { withdrawnVolume, avgRate, presentDays, lateDays, lateMins, lateDeduction, totalHours, anomalyDays, totalComm, totalDeductions, netPayable };
}

function updateBellAlerts() {
  const day = todayYMD();
  const todayLogs = attendance.filter(a => a.date === day);
  const lateToday = todayLogs.filter(a => Number(a.lateMinutes || 0) > 0 || a.isLate);
  const checkedInNames = new Set(todayLogs.filter(a => a.checkIn && a.checkIn !== '-').map(a => a.empName));
  const missingToday = employees.filter(e => !checkedInNames.has(e.name));
  const anomalyToday = todayLogs.filter(a => getRowAnomalies(a, day).length > 0);
  const deviceAttemptsToday = deviceAlerts.filter(d => d.date === day);
  const backupRem = getBackupReminderInfo();

  const totalAlerts = lateToday.length + missingToday.length + anomalyToday.length + deviceAttemptsToday.length + (backupRem.overdue ? 1 : 0);
  const badge = document.getElementById('bellCount');
  if (badge) badge.textContent = String(totalAlerts);

  const box = document.getElementById('alertsContent');
  if (!box) return;
  const viewer = isViewerRole();
  box.innerHTML = `
    <div style="margin-bottom:14px;padding:10px;border-radius:8px;border:1px solid var(--border-subtle);background:rgba(255,255,255,0.02);">
      <h4 style="color:${backupRem.overdue ? '#f59e0b' : 'var(--emerald)'};margin-bottom:6px;">تذكير النسخة الاحتياطية الخارجية</h4>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span>${esc(backupRem.message)}</span>
        ${viewer ? '' : '<button type="button" class="btn-action" onclick="downloadBackupJson()">تنزيل JSON الآن</button>'}
      </div>
    </div>
    <div style="margin-bottom:14px;">
      <h4 style="color:#f87171;margin-bottom:6px;">متأخرون اليوم (${lateToday.length})</h4>
      ${lateToday.length ? lateToday.map(x => `<div style="padding:6px 0;border-bottom:1px solid var(--border-subtle);">• <b>${esc(x.empName)}</b> — تأخير ${Number(x.lateMinutes || 0)} دقيقة (خصم ${Number(x.lateDeduction || 0)} ج.م)</div>`).join('') : '<div style="color:var(--text-secondary)">لا يوجد متأخرون اليوم</div>'}
    </div>
    <div style="margin-bottom:14px;">
      <h4 style="color:var(--gold-bright);margin-bottom:6px;">لم يسجلوا حضور اليوم (${missingToday.length})</h4>
      ${missingToday.length ? missingToday.map(e => `<div style="padding:6px 0;border-bottom:1px solid var(--border-subtle);display:flex;justify-content:space-between;align-items:center;"><span>• <b>${esc(e.name)}</b></span>${viewer ? '' : `<button type="button" class="btn-action" onclick="quickMarkLeave('${esc(e.id)}')">تسجيل إجازة</button>`}</div>`).join('') : '<div style="color:var(--text-secondary)">الجميع سجل حضور اليوم</div>'}
    </div>
    <div style="margin-bottom:14px;">
      <h4 style="color:#fb923c;margin-bottom:6px;">حالات غريبة اليوم (${anomalyToday.length})</h4>
      ${anomalyToday.length ? anomalyToday.map(x => `<div style="padding:6px 0;border-bottom:1px solid var(--border-subtle);">• <b>${esc(x.empName)}</b> — ${esc(getRowAnomalies(x, day).join('، '))}</div>`).join('') : '<div style="color:var(--text-secondary)">لا توجد حالات غريبة اليوم</div>'}
    </div>
    <div>
      <h4 style="color:#f43f5e;margin-bottom:6px;">محاولات تسجيل من جهاز آخر اليوم (${deviceAttemptsToday.length})</h4>
      ${deviceAttemptsToday.length ? deviceAttemptsToday.map(d => `<div style="padding:6px 0;border-bottom:1px solid var(--border-subtle);">• <b>${esc(d.empName)}</b> (${esc(d.time || '-')}) — جهاز محظور: <code>${esc(d.attemptedDeviceId)}</code></div>`).join('') : '<div style="color:var(--text-secondary)">لا توجد محاولات من جهاز آخر اليوم</div>'}
    </div>
  `;
}

async function quickMarkLeave(empId) {
  if (!canWriteData()) return;
  const emp = employees.find(x => x.id === empId);
  if (!emp) return;
  const oldBal = Number(emp.vacationBalance ?? 21);
  const newBal = oldBal - 1;
  await db.collection('employees').doc(empId).update({ vacationBalance: newBal });
  await logAudit('خصم يوم إجازة', 'الموظفين', `${emp.name}: ${oldBal} يوم`, `${emp.name}: ${newBal} يوم`);
  alert(`تم خصم يوم إجازة من رصيد ${emp.name}`);
}

function openAlertsModal() { updateBellAlerts(); openModal('alertsModal'); }

async function resetEmployeeDevice(empId) {
  if (!canWriteData()) return;
  const emp = employees.find(x => x.id === empId);
  if (!emp) return;
  if (!confirm(`تصفير الجهاز المرتبط بالموظف ${emp.name} ليتمكن من الربط بهاتف جديد؟`)) return;
  const oldDev = emp.boundDeviceId || 'غير مرتبط';
  await db.collection('employees').doc(empId).update({ boundDeviceId: '', boundDeviceLabel: '' });
  await logAudit('تصفير الجهاز', 'الموظفين', `${emp.name} (${oldDev})`, `${emp.name} (غير مرتبط)`);
  alert(`تم تصفير جهاز ${emp.name}`);
}

function exportMonthlySummaryExcel() {
  const month = document.getElementById('attFilterMonth')?.value || currentYM();
  const rows = [['اسم الموظف', 'أيام الحضور', 'أيام التأخير', 'دقائق التأخير', 'خصم التأخير (ج.م)', 'إجمالي الساعات', 'أيام التنبيه', 'صافي القبض (ج.م)']];
  employees.forEach(emp => {
    const s = getEmpMonthlySummary(emp, month);
    rows.push([emp.name, s.presentDays, s.lateDays, s.lateMins, Number(s.lateDeduction.toFixed(2)), Number(s.totalHours.toFixed(2)), s.anomalyDays, Number(s.netPayable.toFixed(2))]);
  });
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `ملخص_${month}`);
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.writeFile(wb, `ملخص_شهري_${month}.xlsx`);
}

function exportManagerExcel() {
  const month = document.getElementById('attFilterMonth')?.value || currentYM();
  const rows = [['اسم الموظف', 'القبض بالعمولة (ج.م)', 'إجمالي المسحوب طول الشهر (ج.م)', 'نسبة العمولة (%)', 'التأخيرات', 'إجمالي المخصوم (ج.م)']];
  employees.forEach(emp => {
    const s = getEmpMonthlySummary(emp, month);
    rows.push([emp.name, Number(s.netPayable.toFixed(2)), Number(s.withdrawnVolume.toFixed(2)), `${s.avgRate}%`, `${s.lateDays} أيام (${s.lateMins} د)`, Number(s.totalDeductions.toFixed(2))]);
  });
  const ws = XLSX.utils.aoa_to_sheet(rows);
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

function initRealtimeListeners() {
  db.collection('employees').onSnapshot(snap => {
    employees = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
    populateEmployeeDropdowns();
    renderSalesSidebar();
    renderEmployeesTable();
    if (selectedArchiveMonth) openMonthArchiveDetails(selectedArchiveMonth);
    updateBellAlerts();
    runAutoBackupNow();
  });

  db.collection('transactions').onSnapshot(snap => {
    transactions = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
    renderStats();
    renderTransactionsTable();
    renderSalesSidebar();
    renderEmployeesTable();
    if (selectedArchiveMonth) openMonthArchiveDetails(selectedArchiveMonth);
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
    renderClosedMonthsArchive();
    if (selectedArchiveMonth) openMonthArchiveDetails(selectedArchiveMonth);
  });

  db.collection('device_alerts').onSnapshot(snap => {
    deviceAlerts = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
    updateBellAlerts();
  });

  db.collection('audit_logs').onSnapshot(snap => {
    auditLogs = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
    renderAuditLogTable();
  });

  db.collection('no_reply_leads').onSnapshot(snap => {
    noReplyLeads = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
    renderNoReplyTable();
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
  ['txSalesSelect', 'amanSalesSelect', 'custSalesSelect', 'closingEmpSelect', 'manualAttEmp', 'noReplySalesSelect'].forEach(id => {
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
  const viewer = isViewerRole();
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
      <td>${viewer ? '<span style="color:var(--text-secondary)">عرض فقط</span>' : `
        <button type="button" class="btn-icon btn-edit" onclick="openTxModal('${esc(tx.id)}')"><i class="fas fa-edit"></i></button>
        <button type="button" class="btn-icon btn-delete" onclick="deleteDocById('transactions','${esc(tx.id)}')"><i class="fas fa-trash"></i></button>
      `}</td>
    </tr>
  `).join('');
}

function renderCustomersTable() {
  const tb = document.getElementById('customersTable');
  if (!tb) return;
  const viewer = isViewerRole();
  tb.innerHTML = customers.length ? customers.map(c => `
    <tr>
      <td><b>${esc(c.name)}</b></td><td>${esc(c.phone)}</td><td>${esc(c.salesRep || '-')}</td>
      <td>${esc(c.followUp || '-')}</td><td>${esc(c.status || '-')}</td><td>${esc(c.notes || '-')}</td>
      <td>${viewer ? '<span style="color:var(--text-secondary)">عرض فقط</span>' : `<button type="button" class="btn-icon btn-delete" onclick="deleteDocById('customers','${esc(c.id)}')"><i class="fas fa-trash"></i></button>`}</td>
    </tr>
  `).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--text-secondary)">لا يوجد عملاء</td></tr>';
}

function renderEmployeesTable() {
  const tb = document.getElementById('employeesTable');
  if (!tb) return;
  const viewer = isViewerRole();
  tb.innerHTML = employees.length ? employees.map(emp => {
    const s = getEmpMonthlySummary(emp);
    const devText = emp.boundDeviceId ? `<span class="badge-ok" title="${esc(emp.boundDeviceId)}">${esc(emp.boundDeviceLabel || 'مرتبط')}</span>` : '<span style="color:var(--text-secondary)">غير مرتبط</span>';
    return `
      <tr>
        <td><b>${esc(emp.name)}</b></td>
        <td>${devText} ${!viewer && emp.boundDeviceId ? `<button type="button" class="btn-action" onclick="resetEmployeeDevice('${esc(emp.id)}')">تصفير الجهاز</button>` : ''}</td>
        <td>${viewer ? '••••' : `<span style="font-family:monospace;color:var(--gold-bright);margin-left:6px;">${esc(emp.password || '1234')}</span><button type="button" class="btn-action" onclick="openPassModal('${esc(emp.id)}','${esc(emp.name)}','${esc(emp.password || '1234')}')">تعديل</button>`}</td>
        <td>${Number(emp.salary || 0).toLocaleString('en-US')} ج.م</td>
        <td>${Number(emp.vacationBalance ?? 21)} يوم</td>
        <td>${Number(emp.advances || 0).toLocaleString('en-US')} ج.م</td>
        <td>${Number(emp.deductions || 0).toLocaleString('en-US')} ج.م</td>
        <td style="color:#f87171;">${s.lateDeduction.toLocaleString('en-US')} ج.م</td>
        <td style="color:var(--gold-bright);">${s.totalComm.toLocaleString('en-US')} ج.م</td>
        <td style="color:var(--emerald);font-weight:800;">${s.netPayable.toLocaleString('en-US')} ج.م</td>
        <td>${viewer ? '<span style="color:var(--text-secondary)">عرض فقط</span>' : `
          <button type="button" class="btn-action" onclick="openAdjModal('${esc(emp.id)}','advance','تسجيل سلفة','مبلغ السلفة')">+ سلفة</button>
          <button type="button" class="btn-action" onclick="openAdjModal('${esc(emp.id)}','deduction','تسجيل خصم','مبلغ الخصم')">- خصم</button>
          <button type="button" class="btn-action" onclick="openAdjModal('${esc(emp.id)}','commission','عمولة يدوية','مبلغ العمولة')">+ عمولة</button>
          <button type="button" class="btn-action" onclick="openAdjModal('${esc(emp.id)}','leave','خصم إجازة','عدد الأيام')">إجازة</button>
          <button type="button" class="btn-icon btn-delete" onclick="deleteDocById('employees','${esc(emp.id)}')"><i class="fas fa-trash"></i></button>
        `}</td>
      </tr>
    `;
  }).join('') : '<tr><td colspan="11" style="text-align:center;color:var(--text-secondary)">لا يوجد موظفون</td></tr>';
}

function fillCurrentOfficeLocation() {
  if (!canWriteData()) return;
  if (!navigator.geolocation) return alert('المتصفح لا يدعم تحديد الموقع');
  navigator.geolocation.getCurrentPosition(pos => {
    document.getElementById('officeLatInput').value = pos.coords.latitude.toFixed(6);
    document.getElementById('officeLngInput').value = pos.coords.longitude.toFixed(6);
    document.getElementById('geoEnabledInput').checked = true;
  }, () => alert('يرجى السماح بالوصول للموقع أولاً'));
}

async function saveShiftSettings() {
  if (!canWriteData()) return;
  const oldCfg = { ...shiftSettings };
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
  await logAudit('تعديل إعدادات الشيفت واللوكيشن', 'الإعدادات', oldCfg, payload);
  alert('تم حفظ إعدادات الشيفت واللوكيشن');
}

function defaultScanUrl() { return window.location.href.split('#')[0].replace(/index\.html.*$/, '') + 'scan.html'; }
function renderScanQR() {
  const inp = document.getElementById('scanUrlInput');
  const url = inp.value.trim() || defaultScanUrl();
  inp.value = url;
  try { localStorage.setItem('office_scan_url', url); } catch (e) {}
  const box = document.getElementById('qrBox');
  box.innerHTML = '';
  new QRCode(box, { text: url, width: 190, height: 190 });
  document.getElementById('qrUrlText').textContent = url;
}
function copyScanUrl() { navigator.clipboard?.writeText(document.getElementById('scanUrlInput').value.trim()); alert('تم نسخ الرابط'); }
function printScanQR() {
  const w = window.open('', '_blank', 'width=420,height=520');
  w.document.write('<html dir="rtl"><body style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;font-family:Tahoma;"><h2>امسح الكود لتسجيل الحضور والانصراف</h2><div style="margin:16px 0;">' + document.getElementById('qrBox').innerHTML + '</div><small>' + esc(document.getElementById('scanUrlInput').value.trim()) + '</small><script>window.onload=()=>window.print();<\/script></body></html>');
  w.document.close();
}

function renderAttendanceTable() {
  const tb = document.getElementById('attendanceTable');
  if (!tb) return;
  const viewer = isViewerRole();
  const mo = document.getElementById('attFilterMonth').value;
  const empFilter = document.getElementById('attFilterEmp').value;
  const filtered = attendance.filter(a => (!mo || String(a.date || '').startsWith(mo)) && (!empFilter || a.empName === empFilter));
  tb.innerHTML = filtered.length ? filtered.map(a => {
    const anomalies = getRowAnomalies(a);
    const scans = Number(a.scanCount || (a.checkIn && a.checkIn !== '-' ? 1 : 0));
    const alertCell = anomalies.length
      ? `<span class="badge-anom" title="${esc(anomalies.join(' | '))}">${esc(anomalies.join('، '))}</span>`
      : '<span style="color:var(--text-secondary)">سليم</span>';
    return `
      <tr>
        <td>${esc(a.date)}</td><td><b>${esc(a.empName)}</b></td>
        <td>${esc(a.checkInDisplay || a.checkIn || '-')}</td><td>${esc(a.checkOutDisplay || a.checkOut || '-')}</td>
        <td>${Number(a.lateMinutes || 0)}</td>
        <td style="color:${Number(a.lateDeduction || 0) > 0 ? '#f87171' : 'inherit'};">${Number(a.lateDeduction || 0)} ج.م</td>
        <td>${a.isLate ? '<span class="badge-late">متأخر</span>' : '<span class="badge-ok">في الموعد</span>'}</td>
        <td><b>${scans}</b></td>
        <td>${alertCell}</td>
        <td>${viewer ? '<span style="color:var(--text-secondary)">عرض فقط</span>' : `<button type="button" class="btn-icon btn-delete" onclick="deleteDocById('attendance','${esc(a.id)}')"><i class="fas fa-trash"></i></button>`}</td>
      </tr>
    `;
  }).join('') : '<tr><td colspan="10" style="text-align:center;color:var(--text-secondary)">لا توجد سجلات حضور</td></tr>';
}

function printPayslipForClosing(closingId) {
  const c = closings.find(x => x.id === closingId);
  if (!c) return;
  const monthTx = transactions.filter(t => t.salesRep === c.empName && t.status !== 'مرفوض' && String(t.date || '').startsWith(c.month));
  const totalWithdrawn = monthTx.reduce((s, t) => s + Number(t.amount || 0), 0);
  const txRowsHtml = monthTx.length
    ? monthTx.map(t => `<tr><td>${esc(t.date || '-')}</td><td>${esc(t.type || '-')}</td><td>${esc(t.provider || '-')}</td><td>${Number(t.amount || 0).toLocaleString('en-US')} ج.م</td><td>${Number(t.commission || 0).toLocaleString('en-US')} ج.م</td></tr>`).join('')
    : '<tr><td colspan="5" style="text-align:center;">لا توجد عمليات مسجلة في هذا الشهر</td></tr>';

  const w = window.open('', '_blank', 'width=760,height=820');
  w.document.write('<html dir="rtl"><head><title>كشف مرتب</title><style>body{font-family:Tahoma,Arial,sans-serif;padding:24px;color:#111;}table{width:100%;border-collapse:collapse;margin-top:12px;}th,td{border:1px solid #ccc;padding:8px;text-align:right;}</style></head><body><h2>كشف مرتب وتقفيل شهري</h2><div>الموظف: <b>' + esc(c.empName) + '</b> | الشهر: <b>' + esc(c.month) + '</b></div><div>الأساسي: <b>' + Number(c.baseSalary || 0).toLocaleString('en-US') + ' ج.م</b> | العمولات: <b>' + Number(c.commissions || 0).toLocaleString('en-US') + ' ج.م</b> | الخصومات: <b>' + Number(c.totalDeductions || 0).toLocaleString('en-US') + ' ج.م</b> | إجمالي المسحوب: <b>' + totalWithdrawn.toLocaleString('en-US') + ' ج.م</b> | صافي القبض: <b>' + Number(c.netPayable || 0).toLocaleString('en-US') + ' ج.م</b></div><table><thead><tr><th>التاريخ</th><th>النوع</th><th>المزود</th><th>المبلغ</th><th>العمولة</th></tr></thead><tbody>' + txRowsHtml + '</tbody></table><script>window.onload=()=>window.print();<\/script></body></html>');
  w.document.close();
}

async function closeEmployeeMonth(e) {
  e.preventDefault();
  if (!canWriteData()) return;
  const empName = document.getElementById('closingEmpSelect').value;
  const month = document.getElementById('closingMonthInput').value || currentYM();
  const notes = document.getElementById('closingNotesInput').value.trim();
  const emp = employees.find(x => x.name === empName);
  if (!emp) return;
  const srv = await getTrustedServerTime();
  const s = getEmpMonthlySummary(emp, month);
  const txCount = transactions.filter(t => t.salesRep === empName && t.status !== 'مرفوض' && String(t.date || '').startsWith(month)).length;
  const payload = { month, empName, txCount, baseSalary: Number(emp.salary || 0), commissions: s.totalComm, totalDeductions: s.totalDeductions, netPayable: s.netPayable, notes, createdAtMs: srv.serverMs };
  await db.collection('closings').add(payload);
  await logAudit('تقفيل شهر موظف', 'التقفيل', '-', `${empName} (${month}) - صافي: ${s.netPayable.toFixed(2)}`);
  document.getElementById('closingNotesInput').value = '';
}

function renderClosingsTable() {
  const tb = document.getElementById('closingsTable');
  if (!tb) return;
  const viewer = isViewerRole();
  tb.innerHTML = closings.length ? closings.map(c => `
    <tr>
      <td>${esc(c.month)}</td><td><b>${esc(c.empName)}</b></td><td>${Number(c.txCount || 0)}</td>
      <td>${Number(c.baseSalary || 0).toLocaleString('en-US')} ج.م</td>
      <td>${Number(c.commissions || 0).toLocaleString('en-US')} ج.م</td>
      <td>${Number(c.totalDeductions || 0).toLocaleString('en-US')} ج.م</td>
      <td style="color:var(--emerald);font-weight:800;">${Number(c.netPayable || 0).toLocaleString('en-US')} ج.م</td>
      <td>${esc(c.notes || '-')}</td>
      <td>
        <button type="button" class="btn-action" onclick="printPayslipForClosing('${esc(c.id)}')" title="طباعة كشف المرتب"><i class="fas fa-print"></i> طباعة</button>
        ${viewer ? '' : `<button type="button" class="btn-icon btn-delete" onclick="deleteDocById('closings','${esc(c.id)}')"><i class="fas fa-trash"></i></button>`}
      </td>
    </tr>
  `).join('') : '<tr><td colspan="9" style="text-align:center;color:var(--text-secondary)">لا توجد تقفيلات</td></tr>';
}

function renderClosedMonthsArchive() {
  const listEl = document.getElementById('closedMonthsList');
  if (!listEl) return;
  const monthsMap = new Map();
  closings.forEach(c => {
    const m = String(c.month || '').trim();
    if (!m) return;
    if (!monthsMap.has(m)) monthsMap.set(m, { month: m, count: 0, totalNet: 0, totalDed: 0 });
    const item = monthsMap.get(m);
    item.count += 1;
    item.totalNet += Number(c.netPayable || 0);
    item.totalDed += Number(c.totalDeductions || 0);
  });
  const months = Array.from(monthsMap.values()).sort((a, b) => b.month.localeCompare(a.month));
  if (!months.length) {
    listEl.innerHTML = '<div style="color:var(--text-secondary)">لا توجد شهور متقفلة بعد.</div>';
    return;
  }
  listEl.innerHTML = months.map(m => {
    const active = selectedArchiveMonth === m.month;
    return `
      <div onclick="openMonthArchiveDetails('${esc(m.month)}')" style="cursor:pointer;padding:14px;border-radius:10px;border:1px solid ${active ? 'var(--gold)' : 'var(--border-subtle)'};background:${active ? 'rgba(212,175,55,0.08)' : 'rgba(255,255,255,0.02)'};">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <b style="font-size:16px;color:var(--gold-bright);">${esc(m.month)}</b>
          <span class="badge-ok">${m.count} موظف</span>
        </div>
        <div style="font-size:13px;color:var(--emerald);font-weight:700;">إجمالي القبض: ${m.totalNet.toLocaleString('en-US')} ج.م</div>
        <div style="font-size:12px;color:#f87171;margin-top:2px;">إجمالي الخصم/السلف: ${m.totalDed.toLocaleString('en-US')} ج.م</div>
      </div>
    `;
  }).join('');
}

function closeMonthArchiveDetails() {
  selectedArchiveMonth = '';
  const box = document.getElementById('monthArchiveDetails');
  if (box) box.style.display = 'none';
  renderClosedMonthsArchive();
}

function openMonthArchiveDetails(month) {
  selectedArchiveMonth = month;
  renderClosedMonthsArchive();
  const box = document.getElementById('monthArchiveDetails');
  const titleEl = document.getElementById('selectedArchiveMonthTitle');
  const container = document.getElementById('monthArchiveEmployeesContainer');
  if (!box || !titleEl || !container) return;
  box.style.display = 'block';
  titleEl.textContent = `تفاصيل شهر ${month}`;
  const monthClosings = closings.filter(c => String(c.month || '').trim() === month);
  container.innerHTML = monthClosings.length ? monthClosings.map(c => `
    <div style="border:1px solid var(--border-subtle);border-radius:10px;padding:14px;margin-bottom:14px;background:rgba(255,255,255,0.015);">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
        <b>${esc(c.empName)}</b>
        <button type="button" class="btn-action" onclick="printPayslipForClosing('${esc(c.id)}')"><i class="fas fa-print"></i> طباعة كشف المرتب</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:13px;">
        <span>الأساسي: <b>${Number(c.baseSalary || 0).toLocaleString('en-US')} ج.م</b></span>
        <span>العمولات: <b style="color:var(--gold-bright)">${Number(c.commissions || 0).toLocaleString('en-US')} ج.م</b></span>
        <span>الخصم والسلف: <b style="color:#f87171">${Number(c.totalDeductions || 0).toLocaleString('en-US')} ج.م</b></span>
        <span>القبض الصافي: <b style="color:var(--emerald)">${Number(c.netPayable || 0).toLocaleString('en-US')} ج.م</b></span>
      </div>
    </div>
  `).join('') : '<div style="color:var(--text-secondary)">لا توجد بيانات تقفيل لهذا الشهر.</div>';
}

function renderAuditLogTable() {
  const tb = document.getElementById('auditLogTable');
  if (!tb) return;
  tb.innerHTML = auditLogs.length ? auditLogs.slice(0, 100).map(item => `
    <tr>
      <td><b>${esc(item.action)}</b></td>
      <td>${esc(item.module || '-')}</td>
      <td>${esc(item.actor || '-')}</td>
      <td>${esc(item.timestamp || '-')}</td>
      <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;" title="${esc(item.oldValue || '-')}">${esc(item.oldValue || '-')}</td>
      <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;color:var(--gold-bright);" title="${esc(item.newValue || '-')}">${esc(item.newValue || '-')}</td>
    </tr>
  `).join('') : '<tr><td colspan="6" style="text-align:center;color:var(--text-secondary)">لا توجد عمليات مسجلة بعد</td></tr>';
}

function normalizeEgPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('01') && digits.length === 11) digits = '20' + digits;
  return digits;
}

function loadNoReplyTemplate() {
  const ta = document.getElementById('noReplyTemplateInput');
  if (!ta) return;
  try {
    ta.value = localStorage.getItem('office_noreply_template') || 'أهلاً بحضرتك، حاولنا نتواصل معاك بخصوص طلبك، لو لسه مهتم ابعتلنا في أي وقت.';
  } catch (e) {}
}

function saveNoReplyTemplate() {
  const ta = document.getElementById('noReplyTemplateInput');
  if (!ta) return;
  try {
    localStorage.setItem('office_noreply_template', ta.value.trim());
    alert('تم حفظ الرسالة الثابتة');
  } catch (e) {}
}

async function addNoReplyNumbers() {
  if (!canWriteData()) return;
  const raw = document.getElementById('noReplyBulkInput').value || '';
  const salesRep = document.getElementById('noReplySalesSelect')?.value || '';
  const note = document.getElementById('noReplyNoteInput').value.trim();
  const parts = raw.split(/[\n,،;]+/).map(p => normalizeEgPhone(p)).filter(p => p.length >= 10);
  const uniquePhones = [...new Set(parts)];
  if (!uniquePhones.length) return alert('اكتب رقم موبايل صحيح واحد على الأقل');

  const srv = await getTrustedServerTime();
  for (const phone of uniquePhones) {
    await db.collection('no_reply_leads').add({ phone, salesRep, note, status: 'لم يُرسل', createdAtMs: srv.serverMs });
  }
  await logAudit('إضافة أرقام لم ترد', 'واتساب', null, `${uniquePhones.length} رقم`);
  document.getElementById('noReplyBulkInput').value = '';
  document.getElementById('noReplyNoteInput').value = '';
}

function buildWaLink(phone) {
  const msg = (document.getElementById('noReplyTemplateInput')?.value || localStorage.getItem('office_noreply_template') || '').trim();
  const cleanPhone = normalizeEgPhone(phone);
  return `https://web.whatsapp.com/send?phone=${encodeURIComponent(cleanPhone)}&text=${encodeURIComponent(msg)}`;
}

async function sendNoReplyWa(id, phone) {
  const msg = (document.getElementById('noReplyTemplateInput')?.value || localStorage.getItem('office_noreply_template') || '').trim();
  try {
    await navigator.clipboard?.writeText(msg);
  } catch (e) {}

  const link = buildWaLink(phone);
  const waWin = window.open(link, 'office_wa_web');
  if (waWin) {
    waWin.focus();
  } else {
    window.location.href = link;
  }

  if (!isViewerRole() && id) {
    await db.collection('no_reply_leads').doc(id).update({ status: 'تم الفتح' });
  }
}

function sendNextNoReplyBatch() {
  const nextItem = [...noReplyLeads].reverse().find(x => x.status !== 'تم الفتح');
  if (!nextItem) return alert('كل الأرقام في القائمة تم فتحها بالفعل');
  sendNoReplyWa(nextItem.id, nextItem.phone);
}

function renderNoReplyTable() {
  const tb = document.getElementById('noReplyTable');
  const cnt = document.getElementById('noReplyCounter');
  if (!tb) return;
  const pendingCount = noReplyLeads.filter(x => x.status !== 'تم الفتح').length;
  if (cnt) cnt.textContent = `${noReplyLeads.length} رقم (متبقي ${pendingCount})`;

  if (!noReplyLeads.length) {
    tb.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-secondary)">لا توجد أرقام مضافة</td></tr>';
    return;
  }
  const viewer = isViewerRole();
  tb.innerHTML = noReplyLeads.map(item => `
    <tr>
      <td dir="ltr" style="text-align:right;"><b>${esc(item.phone)}</b></td>
      <td>${esc(item.salesRep || '-')}</td>
      <td>${esc(item.note || '-')}</td>
      <td>${item.status === 'تم الفتح' ? '<span class="badge-ok">تم الفتح</span>' : '<span class="badge-late">لم يُرسل</span>'}</td>
      <td><button type="button" class="btn-action" onclick="sendNoReplyWa('${esc(item.id)}','${esc(item.phone)}')"><i class="fab fa-whatsapp"></i> إرسال</button></td>
      <td>${viewer ? '-' : `<button type="button" class="btn-icon btn-delete" onclick="deleteDocById('no_reply_leads','${esc(item.id)}')"><i class="fas fa-trash"></i></button>`}</td>
    </tr>
  `).join('');
}

async function deleteDocById(col, id) {
  if (!canWriteData()) return;
  if (col === 'audit_logs') return alert('سجل العمليات غير قابل للحذف.');
  const arrMap = { employees, transactions, customers, attendance, closings, no_reply_leads: noReplyLeads };
  const oldItem = (arrMap[col] || []).find(x => x.id === id) || null;
  if (confirm('تأكيد الحذف؟')) {
    await db.collection(col).doc(id).delete();
    await logAudit('حذف سجل', col, oldItem, null);
  }
}

function openTxModal(editId = '') {
  if (!canWriteData()) return;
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
function openAmanModal() { if (!canWriteData()) return; document.getElementById('amanForm').reset(); updateAmanComm(); openModal('amanModal'); }
function updateAmanComm() {
  document.getElementById('amanCommPreview').textContent = `${((Number(document.getElementById('amanAmountInput').value || 0) * Number(document.getElementById('amanRateInput').value || 0)) / 100).toFixed(2)} ج.م`;
}
function openCalcModal() { calcInstallment(); openModal('calcModal'); }
function calcInstallment() {
  const ra = Number(document.getElementById('refAmt').value || 10000), rm = Number(document.getElementById('refMos').value || 24), ri = Number(document.getElementById('refInst').value || 500);
  const ta = Number(document.getElementById('tgtAmt').value || 0), tm = Number(document.getElementById('tgtMos').value || 36);
  document.getElementById('calcMonthlyOut').textContent = `${((ta * ((ri * rm) / (ra * rm))) / (tm || 1)).toFixed(2)} ج.م`;
}
function openCustomerModal() { if (!canWriteData()) return; document.getElementById('customerForm').reset(); openModal('customerModal'); }
function openEmpModal() { if (!canWriteData()) return; document.getElementById('empForm').reset(); document.getElementById('empPassInput').value = '1234'; document.getElementById('empSalaryInput').value = '5000'; document.getElementById('empLeaveInput').value = '21'; openModal('empModal'); }
function openPassModal(id, name, p) { if (!canWriteData()) return; document.getElementById('passEmpId').value = id; document.getElementById('passEmpName').value = name; document.getElementById('passNewValue').value = p; openModal('passModal'); }
function openAdjModal(id, type, title, label) { if (!canWriteData()) return; document.getElementById('empAdjForm').reset(); document.getElementById('adjEmpId').value = id; document.getElementById('adjType').value = type; document.getElementById('empAdjTitle').textContent = title; document.getElementById('adjAmountLabel').textContent = label; openModal('empAdjModal'); }
async function openManualAttModal() {
  if (!canWriteData()) return;
  document.getElementById('manualAttForm').reset();
  const srv = await getTrustedServerTime();
  document.getElementById('manualAttDate').value = srv.dateStr;
  document.getElementById('manualAttIn').value = srv.timeHM;
  openModal('manualAttModal');
}

document.addEventListener('DOMContentLoaded', async () => {
  let savedLang = 'ar', savedScanUrl = '', lastB = '';
  try {
    savedLang = localStorage.getItem('office_ui_lang') || 'ar';
    savedScanUrl = localStorage.getItem('office_scan_url') || '';
    lastB = localStorage.getItem('office_last_backup_time') || '';
  } catch (e) {}

  applyLang(savedLang);
  loadNoReplyTemplate();
  checkAdminAuth();
  const srvInit = await getTrustedServerTime();
  document.getElementById('attFilterMonth').value = srvInit.dateStr.slice(0, 7);
  document.getElementById('closingMonthInput').value = srvInit.dateStr.slice(0, 7);
  document.getElementById('scanUrlInput').value = savedScanUrl || defaultScanUrl();
  if (lastB && document.getElementById('lastBackupTime')) document.getElementById('lastBackupTime').textContent = lastB;
  renderScanQR();
  initRealtimeListeners();
  setInterval(runAutoBackupNow, 300000);

  document.getElementById('txForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!canWriteData()) return;
    const editId = document.getElementById('txEditId').value;
    const oldTx = editId ? transactions.find(x => x.id === editId) : null;
    let provider = document.getElementById('txProviderSelect').value;
    if (provider === '__new__') provider = document.getElementById('customProviderInput').value.trim() || 'أخرى';
    const amount = Number(document.getElementById('txAmountInput').value || 0);
    const rate = Number(document.getElementById('txRateInput').value || 0);
    const srv = await getTrustedServerTime();
    const day = oldTx?.date || srv.dateStr;
    const payload = { salesRep: document.getElementById('txSalesSelect').value, type: document.getElementById('txTypeSelect').value, provider, amount, rate, commission: (amount * rate) / 100, payoutDate: plus14Days(day), status: document.getElementById('txStatusSelect').value, date: day, createdAtMs: oldTx?.createdAtMs || srv.serverMs };
    if (editId) {
      await db.collection('transactions').doc(editId).update(payload);
      await logAudit('تعديل معاملة', 'المعاملات', oldTx, payload);
    } else {
      await db.collection('transactions').add(payload);
      await logAudit('إضافة معاملة', 'المعاملات', null, payload);
    }
    closeModal('txModal');
  });

  document.getElementById('amanForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!canWriteData()) return;
    const amount = Number(document.getElementById('amanAmountInput').value || 0);
    const rate = Number(document.getElementById('amanRateInput').value || 0);
    const srv = await getTrustedServerTime();
    const day = srv.dateStr;
    const payload = { salesRep: document.getElementById('amanSalesSelect').value, type: 'تمويل أمان', provider: 'Aman', amount, rate, commission: (amount * rate) / 100, payoutDate: plus14Days(day), status: 'تم الصرف', date: day, createdAtMs: srv.serverMs };
    await db.collection('transactions').add(payload);
    await logAudit('إضافة تمويل أمان', 'المعاملات', null, payload);
    closeModal('amanModal');
  });

  document.getElementById('customerForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!canWriteData()) return;
    const srv = await getTrustedServerTime();
    const payload = { name: document.getElementById('custName').value.trim(), phone: document.getElementById('custPhone').value.trim(), salesRep: document.getElementById('custSalesSelect').value, followUp: document.getElementById('custFollowUp').value, status: document.getElementById('custStatus').value, notes: document.getElementById('custNotes').value.trim(), createdAtMs: srv.serverMs };
    await db.collection('customers').add(payload);
    await logAudit('إضافة عميل', 'العملاء', null, payload);
    closeModal('customerModal');
  });

  document.getElementById('empForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!canWriteData()) return;
    const empName = document.getElementById('empNameInput').value.trim();
    if (!empName) return alert('يرجى إدخال اسم الموظف أولاً.');
    const payload = { name: empName, password: document.getElementById('empPassInput').value.trim() || '1234', salary: Number(document.getElementById('empSalaryInput').value || 0), vacationBalance: Number(document.getElementById('empLeaveInput').value || 21), advances: 0, deductions: 0, commissions: 0, boundDeviceId: '', boundDeviceLabel: '' };
    await db.collection('employees').add(payload);
    await logAudit('إضافة موظف', 'الموظفين', null, payload);
    closeModal('empModal');
  });

  document.getElementById('passForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!canWriteData()) return;
    const id = document.getElementById('passEmpId').value;
    const emp = employees.find(x => x.id === id);
    const newPass = document.getElementById('passNewValue').value.trim() || '1234';
    await db.collection('employees').doc(id).update({ password: newPass });
    await logAudit('تعديل باسورد موظف', 'الموظفين', `${emp?.name || id}: ${emp?.password || '-'}`, `${emp?.name || id}: ${newPass}`);
    closeModal('passModal');
  });

  document.getElementById('empAdjForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!canWriteData()) return;
    const id = document.getElementById('adjEmpId').value, type = document.getElementById('adjType').value, val = Number(document.getElementById('adjAmountInput').value || 0);
    const emp = employees.find(x => x.id === id);
    if (!emp || val <= 0) return;
    if (type === 'advance') {
      const oldV = Number(emp.advances || 0);
      await db.collection('employees').doc(id).update({ advances: oldV + val });
      await logAudit('تسجيل سلفة', 'الموظفين', `${emp.name}: ${oldV}`, `${emp.name}: ${oldV + val}`);
    } else if (type === 'deduction') {
      const oldV = Number(emp.deductions || 0);
      await db.collection('employees').doc(id).update({ deductions: oldV + val });
      await logAudit('تسجيل خصم', 'الموظفين', `${emp.name}: ${oldV}`, `${emp.name}: ${oldV + val}`);
    } else if (type === 'commission') {
      const oldV = Number(emp.commissions || 0);
      await db.collection('employees').doc(id).update({ commissions: oldV + val });
      await logAudit('إضافة عمولة يدوية', 'الموظفين', `${emp.name}: ${oldV}`, `${emp.name}: ${oldV + val}`);
    } else if (type === 'leave') {
      const oldV = Number(emp.vacationBalance ?? 21);
      await db.collection('employees').doc(id).update({ vacationBalance: oldV - val });
      await logAudit('خصم إجازة', 'الموظفين', `${emp.name}: ${oldV}`, `${emp.name}: ${oldV - val}`);
    }
    closeModal('empAdjModal');
  });

  document.getElementById('manualAttForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!canWriteData()) return;
    const srv = await getTrustedServerTime();
    const empName = document.getElementById('manualAttEmp').value, emp = employees.find(x => x.name === empName);
    const date = document.getElementById('manualAttDate').value || srv.dateStr;
    const checkIn = document.getElementById('manualAttIn').value || '-';
    const checkOut = document.getElementById('manualAttOut').value || '-';
    const docId = `${date}_${emp ? emp.id : empName}`;
    const oldAtt = attendance.find(x => x.id === docId) || null;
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
    const existingAnomalies = Array.isArray(oldAtt?.anomalies) ? oldAtt.anomalies : [];
    const anomalies = [...new Set([...existingAnomalies, 'وقت اتعدل يدويًا'])];
    if (srv.skewMinutes > 3) anomalies.push(`فرق ساعة الجهاز (${srv.skewMinutes} د)`);
    const payload = { empId: emp ? emp.id : '', empName, date, checkIn, checkInDisplay: checkIn, checkOut, checkOutDisplay: checkOut, lateMinutes, lateDeduction, isLate: lateMinutes > 0, manualEdit: true, anomalies, clockSkewMinutes: srv.skewMinutes, timeSource: srv.source, scanCount: Number(oldAtt?.scanCount || 0) + 1 };
    await db.collection('attendance').doc(docId).set(payload, { merge: true });
    await logAudit('تسجيل/تعديل حضور يدوي', 'الحضور', oldAtt, payload);
    closeModal('manualAttModal');
  });
});
