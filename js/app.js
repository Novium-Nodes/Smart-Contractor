// LocalStorage Storage Key
const STORAGE_KEY = 'SMART_CONTRACTOR_EXCEL_V1';

// Application State Object
let state = {
  activeTab: 'matrix', // 'matrix', 'expenses', 'masters', 'tools'
  period: {
    startDate: getTodayDateString(),
    endDate: getTodayDateString()
  },
  workers: [],
  sites: [
    { id: 'site_1', name: 'الموقع الرئيسي' }
  ],
  matrixRows: [],
  siteExpenses: [],
  companyPayments: [],
  masterWithdrawals: [],
  history: [],
  activeSiteFilter: 'ALL'
};

// Helper: Get Today YYYY-MM-DD
function getTodayDateString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Helper: Arabic Day Name from Date
function getArabicDayName(dateStr) {
  if (!dateStr) return '';
  const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const parts = String(dateStr).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return days[d.getDay()] || '';
}

// Helper: Format Date DD/MM/YYYY
function formatDateArabic(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

// Escape user-entered text before injecting into HTML attributes/content.
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}


// --- STRICT INPUT VALIDATION (prevent silent Number(x)||0 coercion) ---
// Allowed attendance ratios: 0..3 in steps of 0.25 (matches matrix step/max)
const ATTENDANCE_MIN = 0;
const ATTENDANCE_MAX = 3;
const ATTENDANCE_STEP = 0.25;

function parseStrictNumber(value) {
  if (value === null || value === undefined) return { ok: false, reason: 'empty' };
  const s = String(value).trim();
  if (s === '') return { ok: false, reason: 'empty' };
  // Reject mixed alphanumeric like "200abc" — must be pure numeric string
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, reason: 'invalid' };
  const n = Number(s);
  if (!Number.isFinite(n)) return { ok: false, reason: 'invalid' };
  return { ok: true, value: n };
}

function isAllowedAttendanceRatio(n) {
  if (!Number.isFinite(n)) return false;
  if (n < ATTENDANCE_MIN || n > ATTENDANCE_MAX) return false;
  // Multiples of 0.25 (tolerate float noise)
  const steps = Math.round(n / ATTENDANCE_STEP);
  return Math.abs(n - steps * ATTENDANCE_STEP) < 1e-9;
}

function formatAttendanceAllowedHint() {
  return `قيم مسموحة من ${ATTENDANCE_MIN} إلى ${ATTENDANCE_MAX} بخطوة ${ATTENDANCE_STEP} (مثل 0، 0.25، 0.5، 1، 1.5، 2، 3)`;
}

function validateAttendanceValue(rawValue, workerName) {
  const name = String(workerName || 'عامل').trim() || 'عامل';
  const parsed = parseStrictNumber(rawValue);
  if (!parsed.ok) {
    if (parsed.reason === 'empty') {
      return { ok: false, message: `${name}: حقل الحضور فارغ. ${formatAttendanceAllowedHint()}` };
    }
    return { ok: false, message: `${name}: قيمة الحضور «${String(rawValue)}» غير رقمية. ${formatAttendanceAllowedHint()}` };
  }
  if (parsed.value < 0) {
    return { ok: false, message: `${name}: الحضور لا يقبل قيماً سالبة (أُدخلت ${parsed.value}).` };
  }
  if (!isAllowedAttendanceRatio(parsed.value)) {
    return { ok: false, message: `${name}: الحضور «${parsed.value}» خارج القيم المسموحة. ${formatAttendanceAllowedHint()}` };
  }
  return { ok: true, value: parsed.value };
}

function validatePositiveMoney(rawValue, fieldLabel, allowZero) {
  const parsed = parseStrictNumber(rawValue);
  if (!parsed.ok) {
    if (parsed.reason === 'empty') {
      return { ok: false, message: `حقل «${fieldLabel}» فارغ. أدخل رقماً صالحاً.` };
    }
    return { ok: false, message: `قيمة «${fieldLabel}» («${String(rawValue)}») غير رقمية. أدخل رقماً صالحاً فقط.` };
  }
  if (parsed.value < 0) {
    return { ok: false, message: `قيمة «${fieldLabel}» لا تقبل أرقاماً سالبة.` };
  }
  if (!allowZero && parsed.value === 0) {
    return { ok: false, message: `قيمة «${fieldLabel}» يجب أن تكون أكبر من صفر.` };
  }
  return { ok: true, value: parsed.value };
}


/** Read a stored numeric value for calculations.
 *  - empty/missing → 0 (no movement)
 *  - invalid string → { ok:false } so callers never hide corrupt data as 0
 */
function readStoredNumber(value) {
  if (value === null || value === undefined) return { ok: true, value: 0, empty: true };
  const s = String(value).trim();
  if (s === '') return { ok: true, value: 0, empty: true };
  return parseStrictNumber(s);
}

/** Safe money for totals: returns number, or null if corrupt (caller must skip/flag) */
function moneyOrNull(value) {
  const r = readStoredNumber(value);
  if (!r.ok) return null;
  if (r.value < 0) return null;
  return r.value;
}

/** Safe attendance for totals: returns number in allowed set, or null if corrupt */
function attendanceOrNull(value) {
  const r = readStoredNumber(value);
  if (!r.ok) return null;
  if (!isAllowedAttendanceRatio(r.value)) return null;
  return r.value;
}



// Toast Notification System (NO alert())
function showToast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  
  let bg = 'bg-slate-900 text-white';
  if (type === 'success') bg = 'bg-sky-700 text-white';
  if (type === 'error') bg = 'bg-rose-700 text-white';
  if (type === 'warning') bg = 'bg-amber-500 text-slate-950 font-black';

  toast.className = `${bg} px-4 py-2.5 rounded-2xl shadow-xl text-xs font-extrabold flex items-center gap-2 border border-white/20 transition-all duration-300 transform translate-y-2 opacity-0 pointer-events-auto`;
  toast.innerHTML = `<span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
  }, 10);

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Custom Confirmation Modal (NO confirm())
let confirmCallback = null;
function showConfirmModal(title, message, onConfirm) {
  document.getElementById('confirmModalTitle').textContent = title;
  document.getElementById('confirmModalMessage').textContent = message;
  confirmCallback = onConfirm;

  const btn = document.getElementById('confirmModalBtnYes');
  btn.onclick = () => {
    closeModal('confirmModal');
    if (confirmCallback) confirmCallback();
  };

  openModal('confirmModal');
}

// --- DARK THEME MANAGEMENT ---
function initTheme() {
  const savedTheme = localStorage.getItem('APP_THEME');
  if (savedTheme === 'dark') {
    document.documentElement.classList.add('dark');
    updateThemeUI(true);
  } else {
    document.documentElement.classList.remove('dark');
    updateThemeUI(false);
  }
}

function toggleDarkTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('APP_THEME', isDark ? 'dark' : 'light');
  updateThemeUI(isDark);
  if (typeof showToast === 'function') {
    showToast(isDark ? 'تم تفعيل الوضع الداكن 🌙' : 'تم تفعيل الوضع المضيء ☀️', 'info');
  }
}

function updateThemeUI(isDark) {
  const icon = document.getElementById('themeToggleIcon');
  const text = document.getElementById('themeToggleText');
  const btn = document.getElementById('themeToggleBtn');

  if (icon) {
    icon.className = isDark ? 'fa-solid fa-sun text-amber-300 text-xs' : 'fa-solid fa-moon text-amber-300 text-xs';
  }
  if (text) {
    text.textContent = isDark ? 'الوضع المضيء' : 'الوضع الداكن';
  }
  if (btn) {
    btn.title = isDark ? 'التحويل للوضع المضيء' : 'التحويل للوضع الداكن';
  }
}

// App Initialization
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  loadStateFromStorage();
  setupDatePickers();
  switchAppTab(state.activeTab || 'workers');
  renderAllViews();
});

function switchAppTab(tabId) {
  state.activeTab = tabId;
  saveStateToStorage();

  // Hide all panels
  document.querySelectorAll('.app-tab-panel').forEach(p => p.classList.add('hidden'));

  // Remove active states from nav buttons
  document.querySelectorAll('.app-nav-btn').forEach(btn => {
    btn.classList.remove('text-[#00897b]', 'font-extrabold', 'scale-105', 'active');
    btn.classList.add('text-slate-500', 'font-bold');
  });

  // Show target panel
  const targetPanel = document.getElementById(`tab-panel-${tabId}`);
  if (targetPanel) {
    targetPanel.classList.remove('hidden');
  }

  // Highlight target nav button
  const activeBtn = document.getElementById(`nav-btn-${tabId}`);
  if (activeBtn) {
    activeBtn.classList.remove('text-slate-500', 'font-bold');
    activeBtn.classList.add('text-[#00897b]', 'font-extrabold', 'scale-105', 'active');
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setupDatePickers() {
  const today = getTodayDateString();
  if (document.getElementById('periodStartDate')) document.getElementById('periodStartDate').value = state.period.startDate || today;
  if (document.getElementById('periodEndDate')) document.getElementById('periodEndDate').value = state.period.endDate || today;

  if (document.getElementById('expDate')) document.getElementById('expDate').value = today;
  if (document.getElementById('cpDate')) document.getElementById('cpDate').value = today;
  if (document.getElementById('mwDate')) document.getElementById('mwDate').value = today;
}

function updatePeriodDates() {
  const startInput = document.getElementById('periodStartDate');
  const endInput = document.getElementById('periodEndDate');
  const start = startInput?.value || '';
  const end = endInput?.value || '';
  if (!start || !end || start > end) {
    showToast('يجب أن تكون بداية الفترة ونهايتها صحيحتين، والبداية ليست بعد النهاية.', 'warning');
    setupDatePickers();
    return false;
  }
  state.period.startDate = start;
  state.period.endDate = end;
  if (selectedWorkersLogDate && selectedWorkersLogDate < start) selectedWorkersLogDate = start;
  if (selectedWorkersLogDate && selectedWorkersLogDate > end) selectedWorkersLogDate = end;
  saveStateToStorage();
  renderAllViews();
  return true;
}

// --- MATRIX SITE / WORKER HELPERS ---
function getMatrixWorkerSiteId(row, workerId) {
  if (!row) return null;
  return (row.workerSites && row.workerSites[workerId]) || row.siteId || null;
}

function matrixRowHasWorkerData(row, workerId) {
  if (!row) return false;
  const maps = [row.attendance, row.advances, row.bonuses, row.notes, row.advanceNotes, row.bonusNotes, row.workerSites];
  return maps.some(map => map && Object.prototype.hasOwnProperty.call(map, workerId));
}

function getWorkerLogForDate(workerId, dateStr) {
  const rows = (state.matrixRows || []).filter(r => r.date === dateStr && matrixRowHasWorkerData(r, workerId));
  if (!rows.length) {
    return { ratio: 1, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: state.activeSiteFilter !== 'ALL' ? state.activeSiteFilter : (state.sites[0]?.id || '') };
  }

  // Normally a worker has one site per day. If legacy data contains multiple
  // rows for the same worker/date, preserve all numeric values instead of
  // silently dropping data; the UI uses the first/latest site for editing.
  const preferred = state.activeSiteFilter !== 'ALL'
    ? rows.find(r => getMatrixWorkerSiteId(r, workerId) === state.activeSiteFilter)
    : null;
  const row = preferred || rows[rows.length - 1];
  const sumMapValue = (key) => rows.reduce((sum, r) => {
    const n = moneyOrNull(r[key]?.[workerId]);
    return sum + (n === null ? 0 : n);
  }, 0);
  const joinMapText = (key) => rows.map(r => String(r[key]?.[workerId] || '').trim()).filter(Boolean).join(' | ');
  return {
    ratio: sumMapValue('attendance'),
    advance: sumMapValue('advances'),
    bonus: sumMapValue('bonuses'),
    notes: joinMapText('notes'),
    advanceNote: joinMapText('advanceNotes'),
    bonusNote: joinMapText('bonusNotes'),
    siteId: getMatrixWorkerSiteId(row, workerId) || state.sites[0]?.id || ''
  };
}

function normalizeMatrixRowsByWorkerSite() {
  if (!Array.isArray(state.matrixRows) || state.matrixRows.length === 0) return;
  const grouped = new Map();
  const ensureGroup = (date, dayName, siteId) => {
    const safeSiteId = siteId || state.sites[0]?.id || 'site_1';
    const key = `${date}_${safeSiteId}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        id: 'row_' + Date.now() + '_' + grouped.size,
        date,
        dayName: dayName || getArabicDayName(date),
        siteId: safeSiteId,
        attendance: {},
        advances: {},
        bonuses: {},
        notes: {},
        advanceNotes: {},
        bonusNotes: {},
        workerSites: {}
      });
    }
    return grouped.get(key);
  };
  state.matrixRows.forEach(row => {
    const ids = new Set([
      ...Object.keys(row.attendance || {}),
      ...Object.keys(row.advances || {}),
      ...Object.keys(row.bonuses || {}),
      ...Object.keys(row.notes || {}),
      ...Object.keys(row.advanceNotes || {}),
      ...Object.keys(row.bonusNotes || {}),
      ...Object.keys(row.workerSites || {})
    ]);
    if (ids.size === 0) {
      const target = ensureGroup(row.date, row.dayName, row.siteId);
      target.dayName = row.dayName || target.dayName;
      return;
    }
    ids.forEach(workerId => {
      const workerSiteId = getMatrixWorkerSiteId(row, workerId) || row.siteId || state.sites[0]?.id;
      const target = ensureGroup(row.date, row.dayName, workerSiteId);
      if (row.attendance && Object.prototype.hasOwnProperty.call(row.attendance, workerId)) {
        const a = attendanceOrNull(row.attendance[workerId]);
        if (a !== null) target.attendance[workerId] = a;
      }
      if (row.advances && Object.prototype.hasOwnProperty.call(row.advances, workerId)) {
        const a = moneyOrNull(row.advances[workerId]);
        if (a !== null && a > 0) target.advances[workerId] = a;
      }
      if (row.bonuses && Object.prototype.hasOwnProperty.call(row.bonuses, workerId)) {
        const a = moneyOrNull(row.bonuses[workerId]);
        if (a !== null && a > 0) target.bonuses[workerId] = a;
      }
      if (row.notes && Object.prototype.hasOwnProperty.call(row.notes, workerId)) target.notes[workerId] = row.notes[workerId] || '';
      if (row.advanceNotes && Object.prototype.hasOwnProperty.call(row.advanceNotes, workerId)) target.advanceNotes[workerId] = row.advanceNotes[workerId] || '';
      if (row.bonusNotes && Object.prototype.hasOwnProperty.call(row.bonusNotes, workerId)) target.bonusNotes[workerId] = row.bonusNotes[workerId] || '';
      target.workerSites[workerId] = workerSiteId;
    });
  });
  state.matrixRows = Array.from(grouped.values());
}

function loadStateFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = { ...state, ...parsed };
    }

    // Ensure all array/object properties exist safely
    if (!state.workers) state.workers = [];
    if (!state.teams) state.teams = [];
    if (!state.sites) state.sites = [];
    if (!state.matrixRows) state.matrixRows = [];

    // Normalize legacy rows so each (date + actual worker site) becomes its own row.
    normalizeMatrixRowsByWorkerSite();
    // Backward-compatible defaults for note maps.
    state.matrixRows.forEach(r => {
      if (!r.advanceNotes) r.advanceNotes = {};
      if (!r.bonusNotes) r.bonusNotes = {};
    });
    const persistedFinancialWarnings = validatePersistedFinancialEntries(state.matrixRows);
    if (persistedFinancialWarnings.length) {
      // Existing legacy data is preserved, but the user is warned that it
      // contains an incomplete financial transaction. New saves cannot
      // create this state.
      setTimeout(() => showToast(persistedFinancialWarnings[0], 'warning'), 300);
    }
    saveStateToStorage();

    if (!state.siteExpenses) state.siteExpenses = [];
    if (!state.companyPayments) state.companyPayments = [];
    if (!state.masterWithdrawals) state.masterWithdrawals = [];
    if (!state.history) state.history = [];
    if (state.autoDeleteOldArchives === undefined) state.autoDeleteOldArchives = false;
    // Explicit period flag only — do not auto-open period merely because old data exists.
    if (state.isPeriodActive === undefined) {
      state.isPeriodActive = false;
    }
    // If flagged active but dates missing/invalid, force inactive
    if (state.isPeriodActive && !(state.period?.startDate && state.period?.endDate && state.period.startDate <= state.period.endDate)) {
      state.isPeriodActive = false;
    }

    cleanupOldArchivesIfNeeded(true);
  } catch (e) {
    console.error('LocalStorage Read Error:', e);
  }
}

function saveStateToStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('LocalStorage Save Error:', e);
  }
}

function renderPeriodActions() {
  const container = document.getElementById('periodActionsContainer');
  if (!container) return;

  if (!state.isPeriodActive) {
    container.innerHTML = `
      <button onclick="openNewPeriod()" class="bg-emerald-600 hover:bg-emerald-500 text-white font-black px-3 py-1.5 rounded-xl text-[11px] flex items-center gap-1.5 shadow-sm transition active:scale-95">
        <i class="fa-solid fa-folder-plus text-xs"></i>
        <span>فتح فترة جديدة</span>
      </button>
    `;
  } else {
    container.innerHTML = `
      <button onclick="addMatrixRow()" class="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-2.5 py-1.5 rounded-xl text-[11px] flex items-center gap-1 shadow-sm transition active:scale-95">
        <i class="fa-solid fa-plus-circle text-xs"></i>
        <span>إضافة يوم</span>
      </button>
      <button onclick="promptClosePeriod()" class="bg-rose-700 hover:bg-rose-600 text-white font-extrabold px-2.5 py-1.5 rounded-xl text-[11px] flex items-center gap-1 shadow-sm transition active:scale-95">
        <i class="fa-solid fa-lock text-xs"></i>
        <span>إغلاق الفترة الحالية</span>
      </button>
      <button onclick="promptOpenNewPeriodWithClose()" class="bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold px-2.5 py-1.5 rounded-xl text-[11px] flex items-center gap-1.5 shadow-sm transition active:scale-95">
        <i class="fa-solid fa-folder-plus text-xs"></i>
        <span>فتح فترة جديدة</span>
      </button>
    `;
  }
}

function renderAllViews() {
  renderPeriodActions();
  renderSiteDropdowns();
  renderMatrixTable();
  renderFinancialBlocks();
  renderLedgers();
  renderWorkersTab();
  renderEntitlementsTable();
  renderWorkersModalList();
  renderSitesModalList();
  renderTeamsModalList();
  syncAutoDeleteToggles();
}

function onSiteFilterChange(val) {
  state.activeSiteFilter = val;
  renderMatrixTable();
  renderFinancialBlocks();
  renderLedgers();
  renderWorkersTab();
}

function renderSiteDropdowns() {
  const headerFilter = document.getElementById('siteFilter');
  const expSite = document.getElementById('expSiteId');
  const cpSite = document.getElementById('cpSiteId');
  const quickSite = document.getElementById('quickAssignSiteId');
  const quickTeam = document.getElementById('quickAssignTeamId');
  const entitlementFilter = document.getElementById('entitlementSiteFilter');

  let optionsHtml = '<option value="ALL">كل المواقع 🏗️</option>';
  let selectHtml = '';

  state.sites.forEach(s => {
    const selected = state.activeSiteFilter === s.id ? 'selected' : '';
    optionsHtml += `<option value="${s.id}" ${selected}>${escapeHtml(s.name)}</option>`;
    selectHtml += `<option value="${s.id}">${escapeHtml(s.name)}</option>`;
  });

  if (headerFilter) headerFilter.innerHTML = optionsHtml;
  if (expSite) expSite.innerHTML = selectHtml;
  if (cpSite) cpSite.innerHTML = selectHtml;
  if (quickSite) quickSite.innerHTML = selectHtml;
  if (entitlementFilter) {
    const currentValue = entitlementFilter.value || 'ALL';
    entitlementFilter.innerHTML = optionsHtml;
    entitlementFilter.value = currentValue === 'ALL' || (state.sites || []).some(site => site.id === currentValue) ? currentValue : 'ALL';
  }

  if (quickTeam) {
    let teamOptions = '';
    if (!state.teams || state.teams.length === 0) {
      teamOptions = '<option value="">لا توجد فرق معرفة بعد</option>';
    } else {
      state.teams.forEach(t => {
        const count = t.memberIds ? t.memberIds.length : 0;
        teamOptions += `<option value="${t.id}">${t.name} (${count} عمال)</option>`;
      });
    }
    quickTeam.innerHTML = teamOptions;
  }
}


// --- MATRIX ATTENDANCE ENGINE ---
function addMatrixRow() {
  if (!isActivePeriodValid()) {
    showToast('يجب فتح فترة حصر وتحديد بدايتها ونهايتها أولاً.', 'warning');
    return;
  }
  const targetSiteId = state.activeSiteFilter !== 'ALL' ? state.activeSiteFilter : (state.sites[0]?.id || 'site_1');
  const siteRows = state.matrixRows.filter(r => r.siteId === targetSiteId && r.date && isDateWithinActivePeriod(r.date));
  let candidateDate = siteRows.length ? siteRows.reduce((max, r) => r.date > max ? r.date : max, state.period.startDate) : state.period.startDate;
  if (siteRows.length) {
    const next = new Date(candidateDate);
    next.setDate(next.getDate() + 1);
    candidateDate = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
  }
  if (!isDateWithinActivePeriod(candidateDate)) {
    showToast('تم تسجيل جميع الأيام المتاحة داخل الفترة لهذا الموقع.', 'warning');
    return;
  }
  if (state.matrixRows.some(r => r.date === candidateDate && r.siteId === targetSiteId)) {
    showToast('هذا اليوم مسجل بالفعل لهذا الموقع.', 'warning');
    return;
  }
  state.matrixRows.push({
    id: 'row_' + Date.now(),
    date: candidateDate,
    dayName: getArabicDayName(candidateDate),
    siteId: targetSiteId,
    attendance: {}, advances: {}, bonuses: {}, notes: {}, advanceNotes: {}, bonusNotes: {}, workerSites: {}
  });
  saveStateToStorage();
  selectedWorkersLogDate = candidateDate;
  ensureTempStateForSelectedDate();
  renderAllViews();
  showToast(`تم تجهيز يوم ${formatDateArabic(candidateDate)} (${getArabicDayName(candidateDate)}) للتسجيل`, 'success');
}
function deleteMatrixRow(rowId) {
  showConfirmModal('حذف صف اليوم', 'هل أنت تأكد من حذف سجل هذا اليوم من جدول الحصر؟', () => {
    state.matrixRows = state.matrixRows.filter(r => r.id !== rowId);
    saveStateToStorage();
    renderMatrixTable();
    renderFinancialBlocks();
    showToast('تم حذف اليوم من الحصر', 'info');
  });
}

function updateMatrixCell(rowId, workerId, value) {
  const row = state.matrixRows.find(r => r.id === rowId);
  if (!row) return;
  if (!ensureDateAllowedForLogging(row.date)) {
    renderMatrixTable();
    return;
  }
  const worker = (state.workers || []).find(w => w.id === workerId);
  const workerName = worker?.name || 'عامل';
  // Empty cell → treat as 0 attendance (no work that day)
  if (value === '' || value === null || value === undefined) {
    if (!row.attendance) row.attendance = {};
    if (!row.workerSites) row.workerSites = {};
    row.attendance[workerId] = 0;
    row.workerSites[workerId] = row.siteId || state.sites[0]?.id || 'site_1';
    saveStateToStorage();
    renderMatrixTable();
    renderFinancialBlocks();
    return;
  }
  const att = validateAttendanceValue(value, workerName);
  if (!att.ok) {
    showToast(att.message, 'error');
    renderMatrixTable();
    return;
  }
  if (!row.attendance) row.attendance = {};
  if (!row.workerSites) row.workerSites = {};
  row.attendance[workerId] = att.value;
  row.workerSites[workerId] = row.siteId || state.sites[0]?.id || 'site_1';
  saveStateToStorage();
  renderMatrixTable();
  renderFinancialBlocks();
}

function updateMatrixRowField(rowId, field, value) {
  const row = state.matrixRows.find(r => r.id === rowId);
  if (row) {
    if (field === 'date') {
      if (!value) return;
      if (!ensureDateAllowedForLogging(value)) {
        renderMatrixTable();
        return;
      }
      const isDuplicate = state.matrixRows.some(r => r.id !== rowId && r.date === value && r.siteId === row.siteId);
      if (isDuplicate) {
        showToast(`عفواً، هذا اليوم (${formatDateArabic(value)}) مسجل بالفعل لهذا الموقع في جدول الحصر!`, 'warning');
        renderMatrixTable();
        return;
      }
      row.date = value;
      row.dayName = getArabicDayName(value);
    } else if (field === 'siteId') {
      const isDuplicate = state.matrixRows.some(r => r.id !== rowId && r.date === row.date && r.siteId === value);
      if (isDuplicate) {
        showToast(`عفواً، هذا اليوم (${formatDateArabic(row.date)}) مسجل بالفعل في الموقع المختار!`, 'warning');
        renderMatrixTable();
        return;
      }
      row.siteId = value;
    } else {
      row[field] = value;
    }
    saveStateToStorage();
    renderMatrixTable();
  }
}

function renderMatrixTable() {
  const headerRow = document.getElementById('matrixTableHeaderRow');
  const tbody = document.getElementById('matrixTableBody');
  const searchQ = (document.getElementById('searchInput')?.value || '').trim().toLowerCase();

  let rows = state.matrixRows || [];

  if (state.activeSiteFilter !== 'ALL') {
    rows = rows.filter(r => r.siteId === state.activeSiteFilter);
  }

  let activeWorkers = state.workers || [];
  if (state.activeSiteFilter !== 'ALL') {
    const visibleWorkerIds = new Set();
    rows.forEach(r => {
      Object.keys(r.workerSites || {}).forEach(wId => {
        if (getMatrixWorkerSiteId(r, wId) === state.activeSiteFilter) visibleWorkerIds.add(wId);
      });
      Object.keys(r.attendance || {}).forEach(wId => {
        if (getMatrixWorkerSiteId(r, wId) === state.activeSiteFilter) visibleWorkerIds.add(wId);
      });
    });
    activeWorkers = activeWorkers.filter(w => visibleWorkerIds.has(w.id));
  }

  if (searchQ) {
    rows = rows.filter(r => {
      const siteName = (state.sites || []).find(s => s.id === r.siteId)?.name || '';
      return r.date.includes(searchQ) || r.dayName.includes(searchQ) || siteName.toLowerCase().includes(searchQ);
    });
  }

  // Group display by date so the day/date appears once, with one or more
  // site rows underneath it. The data model remains one row per (date + site).
  const rowsByDate = new Map();
  rows.forEach(r => {
    if (!rowsByDate.has(r.date)) rowsByDate.set(r.date, []);
    rowsByDate.get(r.date).push(r);
  });
  const dateGroups = Array.from(rowsByDate.entries()).map(([date, dateRows]) => ({
    date,
    dayName: dateRows[0]?.dayName || getArabicDayName(date),
    rows: dateRows
  }));

  // Update Workers Count Badge
  const wBadge = document.getElementById('workersCountBadge');
  if (wBadge) wBadge.textContent = activeWorkers.length;
  const mRowsText = document.getElementById('matrixRowsCountText');
  if (mRowsText) {
    const totalSitesShown = rows.length;
    const suffix = totalSitesShown === dateGroups.length ? '' : ` • ${totalSitesShown} موقع`;
    mRowsText.textContent = `${dateGroups.length} يوم مسجل${suffix}`;
  }

  // 1. Build Header Columns
  let thHtml = `
    <th class="p-2 border border-slate-700 sticky-col-1">اليوم / التاريخ</th>
    <th class="p-2 border border-slate-700 sticky-col-2">الموقع</th>
  `;

  activeWorkers.forEach(w => {
    thHtml += `
      <th class="p-2 border border-slate-700 min-w-[90px]">
        <div class="font-extrabold text-amber-300 text-xs">${w.name}</div>
        <div class="text-[9px] text-slate-300">${w.rate} ج.م/يوم</div>
      </th>
    `;
  });

  thHtml += `
    <th class="p-2 border border-slate-700 w-24">إجمالي اليوم</th>
    <th class="p-2 border border-slate-700 w-12 no-print">حذف</th>
  `;
  headerRow.innerHTML = thHtml;

  // 2. Build Rows Body
  if (dateGroups.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${activeWorkers.length + 4}" class="p-8 text-center text-slate-400 font-bold">
          لا توجد سجلات أيام مسجلة بالفترة حتى الآن. اضغط على زر "إضافة يوم" لبدء التسجيل.
        </td>
      </tr>
    `;
  } else {
    let bodyHtml = '';
    dateGroups.forEach(group => {
      let groupTotalWages = 0;
      group.rows.forEach((r, rowIndex) => {
        let rowWageTotal = 0;

        let cellsHtml = '';
        activeWorkers.forEach(w => {
          const workerSiteId = getMatrixWorkerSiteId(r, w.id);
          const belongsToRowSite = workerSiteId === r.siteId;
          const count = belongsToRowSite ? (attendanceOrNull(r.attendance?.[w.id]) ?? 0) : 0;
          const rate = moneyOrNull(w.rate) ?? 0;
          if (belongsToRowSite) rowWageTotal += (count * rate);

          cellsHtml += `
            <td class="p-1 border border-slate-200">
              ${belongsToRowSite ? `<input type="number" step="0.25" min="0" max="3" value="${count || ''}" placeholder="0" 
                onchange="updateMatrixCell('${r.id}', '${w.id}', this.value)"
                class="w-full text-center font-extrabold bg-slate-50 focus:bg-amber-100 border border-slate-200 focus:border-sky-600 rounded p-1 text-slate-900 text-xs focus:outline-none">` : '<span class="text-slate-300 text-xs">—</span>'}
            </td>
          `;
        });
        groupTotalWages += rowWageTotal;
        const rowSiteName = (state.sites || []).find(s => s.id === r.siteId)?.name || 'غير محدد';
        const dateCell = rowIndex === 0 ? `
          <td class="p-1 border border-slate-200 sticky-col-1 text-right align-middle" rowspan="${group.rows.length}" data-pdf-day="${group.dayName}" data-pdf-date="${group.date}">
            <div class="text-[10px] font-black text-sky-800">${group.dayName}</div>
            <input type="date" value="${group.date}" onchange="updateMatrixDateForGroup('${group.date}', this.value)" class="text-[10px] font-bold bg-transparent focus:outline-none text-slate-600 w-full">
            ${group.rows.length > 1 ? `<div class="mt-1 text-[9px] font-black text-indigo-600 bg-indigo-50 rounded px-1.5 py-0.5 text-center">${group.rows.length} مواقع</div>` : ''}
          </td>` : '';

        bodyHtml += `
          <tr class="hover:bg-slate-50 transition">
            ${dateCell}

            <td class="p-1 border border-slate-200 sticky-col-2">
              <span class="block w-full text-[10px] font-black text-slate-700 text-center py-1.5" title="الموقع مثبت حسب سجل العامل">${rowSiteName}</span>
            </td>

            ${cellsHtml}

            <td class="p-2 border border-slate-200 font-extrabold text-sky-800 text-xs bg-sky-50/50">
              ${rowWageTotal.toLocaleString()} ج.م
            </td>

            <td class="p-1 border border-slate-200 no-print">
              <button onclick="deleteMatrixRow('${r.id}')" class="text-rose-600 hover:text-rose-800 p-1 text-xs" title="حذف موقع هذا اليوم">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </td>
          </tr>
        `;
      });
      bodyHtml += `
        <tr class="bg-emerald-50 border-b-2 border-emerald-200">
          <td class="p-1.5 border border-emerald-200 sticky-col-1 font-black text-emerald-900">${group.dayName}</td>
          <td class="p-1.5 border border-emerald-200 sticky-col-2 font-black text-emerald-900 text-center" colspan="${activeWorkers.length + 1}">إجمالي إجماليات مواقع اليوم</td>
          <td class="p-2 border border-emerald-200 font-black text-emerald-900 text-xs">${groupTotalWages.toLocaleString()} ج.م</td>
          <td class="p-1 border border-emerald-200 no-print">-</td>
        </tr>`;
    });

    tbody.innerHTML = bodyHtml;
  }

  // 3. Render Summary Totals Footers
  renderSummaryFooter(activeWorkers, rows);
}

function updateMatrixDateForGroup(oldDate, newDate) {
  if (!newDate) return;
  if (!ensureDateAllowedForLogging(newDate)) {
    renderMatrixTable();
    return;
  }
  if (!newDate || oldDate === newDate) return;
  const groupRows = (state.matrixRows || []).filter(r => r.date === oldDate);
  const conflicts = groupRows.some(r => (state.matrixRows || []).some(other =>
    other.id !== r.id && other.date === newDate && other.siteId === r.siteId
  ));
  if (conflicts) {
    showToast(`عفواً، اليوم ${formatDateArabic(newDate)} مسجل بالفعل لأحد المواقع في هذه المجموعة!`, 'warning');
    renderMatrixTable();
    return;
  }
  groupRows.forEach(r => {
    r.date = newDate;
    r.dayName = getArabicDayName(newDate);
  });
  saveStateToStorage();
  renderMatrixTable();
  renderFinancialBlocks();
}

function renderSummaryFooter(workers, rows) {
  const rowDays = document.getElementById('summaryRowDays');
  const rowRates = document.getElementById('summaryRowRates');
  const rowWages = document.getElementById('summaryRowWages');

  let daysCells = '<td class="p-2 border border-slate-700 sticky-col-1 font-black">إجمالي الأيام</td><td class="p-2 border border-slate-700 sticky-col-2">-</td>';
  let ratesCells = '<td class="p-2 border border-slate-700 sticky-col-1 font-black">الفئة (اليومية)</td><td class="p-2 border border-slate-700 sticky-col-2">-</td>';
  let wagesCells = '<td class="p-2 border border-slate-700 sticky-col-1">إجمالي المستحق</td><td class="p-2 border border-slate-700 sticky-col-2">-</td>';

  let grandTotalDays = 0;
  let grandTotalWages = 0;

  workers.forEach(w => {
    let workerDaysSum = 0;
    rows.forEach(r => {
      const c = attendanceOrNull(r.attendance?.[w.id]);
      if (c !== null) workerDaysSum += c;
    });

    const rate = moneyOrNull(w.rate);
    const safeRate = rate === null ? 0 : rate;
    const workerWageSum = workerDaysSum * safeRate;

    grandTotalDays += workerDaysSum;
    grandTotalWages += workerWageSum;

    daysCells += `<td class="p-2 border border-slate-700 font-black text-amber-300 text-xs">${workerDaysSum}</td>`;
    ratesCells += `<td class="p-2 border border-slate-700 text-slate-300 text-xs">${safeRate} ج.م</td>`;
    wagesCells += `<td class="p-2 border border-slate-700 font-extrabold text-amber-300 text-xs">${workerWageSum.toLocaleString()} ج.م</td>`;
  });

  daysCells += `<td class="p-2 border border-slate-700 font-black text-amber-300 text-xs">${grandTotalDays}</td><td class="p-2 border border-slate-700 no-print">-</td>`;
  ratesCells += `<td class="p-2 border border-slate-700 text-slate-400 text-xs">-</td><td class="p-2 border border-slate-700 no-print">-</td>`;
  wagesCells += `<td class="p-2 border border-slate-700 text-amber-300 font-black text-xs">${grandTotalWages.toLocaleString()} ج.م</td><td class="p-2 border border-slate-700 no-print">-</td>`;

  if (rowDays) rowDays.innerHTML = daysCells;
  if (rowRates) rowRates.innerHTML = ratesCells;
  if (rowWages) rowWages.innerHTML = wagesCells;
}


// --- FINANCIAL CALCULATIONS & SUMMARY BLOCKS ---
function computeFinancialTotals() {
  let filteredRows = state.matrixRows;
  let filteredExpenses = state.siteExpenses;
  let filteredPayments = state.companyPayments;

  if (state.activeSiteFilter !== 'ALL') {
    filteredRows = filteredRows.filter(r => r.siteId === state.activeSiteFilter);
    filteredExpenses = filteredExpenses.filter(e => e.siteId === state.activeSiteFilter);
    filteredPayments = filteredPayments.filter(p => p.siteId === state.activeSiteFilter);
  }

  // 1. Total Worker Wages (corrupt values skipped — validateState flags them)
  let totalWages = 0;
  filteredRows.forEach(r => {
    state.workers.forEach(w => {
      const count = attendanceOrNull(r.attendance?.[w.id]);
      const rate = moneyOrNull(w.rate);
      if (count === null || rate === null) return;
      totalWages += (count * rate);
    });
  });

  // 2. Total Site Expenses
  let totalExpenses = 0;
  filteredExpenses.forEach(e => {
    const amt = moneyOrNull(e.amount);
    if (amt === null) return;
    totalExpenses += amt;
  });

  // 3. Total Worker Bonuses (financial expense borne by the project)
  let totalBonuses = 0;
  filteredRows.forEach(r => {
    state.workers.forEach(w => {
      const bonus = moneyOrNull(r.bonuses?.[w.id]);
      if (bonus === null) return;
      totalBonuses += Math.max(0, bonus);
    });
  });

  // 4. Grand Total Expenses = Wages + Bonuses + Other/Site Expenses
  const grandTotalExpenses = totalWages + totalBonuses + totalExpenses;

  // 5. Total Company Payments
  let totalPayments = 0;
  filteredPayments.forEach(p => {
    const amt = moneyOrNull(p.amount);
    if (amt === null) return;
    totalPayments += amt;
  });

  // 6. Net Profit Pool = Company Payments - Grand Expenses
  const netProfitPool = totalPayments - grandTotalExpenses;

  // 7. حساب الإدارة - 100% من الأرباح
  const shareMaster = netProfitPool;
  let withdrawalsMaster = 0;

  state.masterWithdrawals.forEach(mw => {
    const amt = moneyOrNull(mw.amount);
    if (amt === null) return;
    withdrawalsMaster += amt;
  });

  const netMaster = shareMaster - withdrawalsMaster;

  return {
    totalWages,
    totalBonuses,
    totalExpenses,
    grandTotalExpenses,
    totalPayments,
    netProfitPool,
    shareMaster,
    withdrawalsMaster,
    netMaster
  };
}

function renderFinancialBlocks() {
  const totals = computeFinancialTotals();

  // Top Quick Stats Bar
  const elCP = document.getElementById('statTotalCompanyPayments');
  const elSE = document.getElementById('statTotalSiteExpenses');
  const elWW = document.getElementById('statTotalWorkerWages');
  const elNP = document.getElementById('statNetProfitPool');

  if (elCP) elCP.textContent = `${totals.totalPayments.toLocaleString()} ج.م`;
  if (elSE) elSE.textContent = `${totals.totalExpenses.toLocaleString()} ج.م`;
  if (elWW) elWW.textContent = `${totals.totalWages.toLocaleString()} ج.م`;
  const elWB = document.getElementById('statTotalWorkerBonuses');
  if (elWB) elWB.textContent = `${totals.totalBonuses.toLocaleString()} ج.م`;
  if (elNP) elNP.textContent = `${totals.netProfitPool.toLocaleString()} ج.م`;

  // Block 1 Elements
  const elBTW = document.getElementById('blockTotalWages');
  const elBTB = document.getElementById('blockTotalWorkerBonuses');
  const elBTE = document.getElementById('blockTotalExpenses');
  const elBGTE = document.getElementById('blockGrandTotalExpenses');

  if (elBTW) elBTW.textContent = `${totals.totalWages.toLocaleString()} ج.م`;
  if (elBTB) elBTB.textContent = `${totals.totalBonuses.toLocaleString()} ج.م`;
  if (elBTE) elBTE.textContent = `${totals.totalExpenses.toLocaleString()} ج.م`;
  if (elBGTE) elBGTE.textContent = `${totals.grandTotalExpenses.toLocaleString()} ج.م`;

  // Block 2 Elements
  const elBTCP = document.getElementById('blockTotalCompanyPayments');
  const elBED = document.getElementById('blockExpensesDeduction');
  const elBNP = document.getElementById('blockNetProfitPool');

  if (elBTCP) elBTCP.textContent = `${totals.totalPayments.toLocaleString()} ج.م`;
  if (elBED) elBED.textContent = `${totals.grandTotalExpenses.toLocaleString()} ج.م`;
  if (elBNP) elBNP.textContent = `${totals.netProfitPool.toLocaleString()} ج.م`;

  // Block 3 Elements (Master Ali Account)
  const elShare = document.getElementById('masterShare');
  const elDraws = document.getElementById('masterWithdrawals');
  const elNet = document.getElementById('masterNet');

  if (elShare) elShare.textContent = `${totals.shareMaster.toLocaleString()} ج.م`;
  if (elDraws) elDraws.textContent = `${totals.withdrawalsMaster.toLocaleString()} ج.م`;
  if (elNet) elNet.textContent = `${totals.netMaster.toLocaleString()} ج.م`;
}


// --- TRANSACTIONS & LEDGERS ENGINE ---
function openExpenseModal() {
  if (document.getElementById('expDate')) document.getElementById('expDate').value = getTodayDateString();
  renderSiteDropdowns();
  openModal('expenseModal');
}

function openCompanyPaymentModal() {
  if (document.getElementById('cpDate')) document.getElementById('cpDate').value = getTodayDateString();
  renderSiteDropdowns();
  openModal('companyPaymentModal');
}

function openMasterWithdrawalModal() {
  if (document.getElementById('mwDate')) document.getElementById('mwDate').value = getTodayDateString();
  openModal('masterWithdrawalModal');
}

function handleAddExpense(e) {
  e.preventDefault();
  const amountRaw = document.getElementById('expAmount').value;
  const date = document.getElementById('expDate').value;
  const siteId = document.getElementById('expSiteId').value;
  const category = document.getElementById('expCategory').value;
  const notes = String(document.getElementById('expNotes').value || '').trim();

  if (!state.isPeriodActive) {
    showToast('يجب فتح فترة حصر أولاً قبل تسجيل المصروفات.', 'warning');
    return;
  }
  if (!date || !ensureDateAllowedForLogging(date)) return;

  const money = validatePositiveMoney(amountRaw, 'مبلغ المصروف', false);
  if (!money.ok) {
    showToast(money.message, 'error');
    return;
  }
  if (!notes) {
    showToast('ملاحظة المصروف مطلوبة لتوضيح سبب المصروف.', 'warning');
    return;
  }
  if (!siteId) {
    showToast('اختر الموقع المرتبط بالمصروف.', 'warning');
    return;
  }

  const item = {
    id: 'exp_' + Date.now(),
    date,
    amount: money.value,
    siteId,
    category,
    notes
  };

  state.siteExpenses.push(item);
  saveStateToStorage();
  closeModal('expenseModal');
  document.getElementById('expAmount').value = '';
  document.getElementById('expNotes').value = '';
  renderAllViews();
  showToast('تم تسجيل المصروف بنجاح');
}

function deleteExpense(id) {
  showConfirmModal('حذف المصروف', 'هل أنت تأكد من حذف سجل المصروف؟', () => {
    state.siteExpenses = state.siteExpenses.filter(e => e.id !== id);
    saveStateToStorage();
    renderAllViews();
    showToast('تم حذف المصروف', 'info');
  });
}

function handleAddCompanyPayment(e) {
  e.preventDefault();
  const amountRaw = document.getElementById('cpAmount').value;
  const date = document.getElementById('cpDate').value;
  const siteId = document.getElementById('cpSiteId').value;
  const notes = String(document.getElementById('cpNotes').value || '').trim();

  if (!state.isPeriodActive) {
    showToast('يجب فتح فترة حصر أولاً قبل تسجيل دفعات الشركة.', 'warning');
    return;
  }
  if (!date || !ensureDateAllowedForLogging(date)) return;

  const money = validatePositiveMoney(amountRaw, 'مبلغ دفعة الشركة', false);
  if (!money.ok) {
    showToast(money.message, 'error');
    return;
  }
  if (!siteId) {
    showToast('اختر الموقع المرتبط بالدفعة.', 'warning');
    return;
  }

  const item = {
    id: 'cp_' + Date.now(),
    date,
    amount: money.value,
    siteId,
    notes: notes || 'دفعة محصلة من الشركة'
  };

  state.companyPayments.push(item);
  saveStateToStorage();
  closeModal('companyPaymentModal');
  document.getElementById('cpAmount').value = '';
  document.getElementById('cpNotes').value = '';
  renderAllViews();
  showToast('تم تسجيل دفعة الشركة بنجاح');
}

function deleteCompanyPayment(id) {
  showConfirmModal('حذف دفعة الشركة', 'هل أنت تأكد من حذف سجل دفعة الشركة؟', () => {
    state.companyPayments = state.companyPayments.filter(p => p.id !== id);
    saveStateToStorage();
    renderAllViews();
    showToast('تم حذف الدفعة', 'info');
  });
}

function handleAddMasterWithdrawal(e) {
  e.preventDefault();
  const masterId = document.getElementById('mwMasterId').value;
  const amountRaw = document.getElementById('mwAmount').value;
  const date = document.getElementById('mwDate').value;
  const notes = String(document.getElementById('mwNotes').value || '').trim();

  if (!state.isPeriodActive) {
    showToast('يجب فتح فترة حصر أولاً قبل تسجيل المسحوبات.', 'warning');
    return;
  }
  if (!date) {
    showToast('حدد تاريخ السحب الشخصي.', 'warning');
    return;
  }

  const money = validatePositiveMoney(amountRaw, 'مبلغ السحب الشخصي', false);
  if (!money.ok) {
    showToast(money.message, 'error');
    return;
  }

  const item = {
    id: 'mw_' + Date.now(),
    masterId,
    date,
    amount: money.value,
    notes: notes || 'سحب شخصي'
  };

  state.masterWithdrawals.push(item);
  saveStateToStorage();
  closeModal('masterWithdrawalModal');
  document.getElementById('mwAmount').value = '';
  document.getElementById('mwNotes').value = '';
  renderAllViews();
  showToast('تم خصم وتسجيل السحب الشخصي بنجاح');
}

function deleteMasterWithdrawal(id) {
  showConfirmModal('حذف السحب الشخصي', 'هل أنت تأكد من حذف هذا السحب؟', () => {
    state.masterWithdrawals = state.masterWithdrawals.filter(w => w.id !== id);
    saveStateToStorage();
    renderAllViews();
    showToast('تم حذف السحب', 'info');
  });
}

function renderLedgers() {
  let filteredExpenses = state.siteExpenses;
  let filteredPayments = state.companyPayments;

  if (state.activeSiteFilter !== 'ALL') {
    filteredExpenses = filteredExpenses.filter(e => e.siteId === state.activeSiteFilter);
    filteredPayments = filteredPayments.filter(p => p.siteId === state.activeSiteFilter);
  }

  // Update Badges
  const expB = document.getElementById('expensesCountBadge');
  const cpB = document.getElementById('companyPaymentsCountBadge');
  const mwB = document.getElementById('masterWithdrawalsCountBadge');

  if (expB) expB.textContent = filteredExpenses.length;
  if (cpB) cpB.textContent = filteredPayments.length;
  if (mwB) mwB.textContent = state.masterWithdrawals.length;

  // 1. Render Expenses Ledger List
  const expContainer = document.getElementById('expensesLedgerList');
  if (filteredExpenses.length === 0) {
    expContainer.innerHTML = '<div class="p-3 text-center text-slate-400 font-medium">لا توجد مصاريف مسجلة.</div>';
  } else {
    let html = '';
    filteredExpenses.slice().reverse().forEach(item => {
      const siteName = state.sites.find(s => s.id === item.siteId)?.name || 'الموقع';
      html += `
        <div class="p-2.5 rounded-xl bg-orange-50/50 border border-orange-100 flex items-center justify-between gap-2 overflow-hidden">
          <div class="min-w-0 flex-1">
            <div class="font-extrabold text-orange-950 text-xs sm:text-sm truncate">${item.notes}</div>
            <div class="text-[10px] text-slate-500 font-bold truncate">${formatDateArabic(item.date)} • ${siteName} (${item.category})</div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-black text-orange-700 text-xs sm:text-sm max-w-[130px] sm:max-w-[200px] truncate text-left inline-block" title="${item.amount.toLocaleString()} ج.م">${item.amount.toLocaleString()} ج.م</span>
            <button onclick="deleteExpense('${item.id}')" class="text-rose-600 hover:text-rose-800 hover:bg-rose-100 p-1.5 rounded-lg shrink-0 transition" title="حذف المصروف">
              <i class="fa-solid fa-xmark text-sm font-bold"></i>
            </button>
          </div>
        </div>
      `;
    });
    expContainer.innerHTML = html;
  }

  // 2. Render Company Payments Ledger List
  const cpContainer = document.getElementById('companyPaymentsLedgerList');
  if (filteredPayments.length === 0) {
    cpContainer.innerHTML = '<div class="p-3 text-center text-slate-400 font-medium">لا توجد دفعات شركات مسجلة.</div>';
  } else {
    let html = '';
    filteredPayments.slice().reverse().forEach(item => {
      const siteName = state.sites.find(s => s.id === item.siteId)?.name || 'الموقع';
      html += `
        <div class="p-2.5 rounded-xl bg-sky-50/60 border border-sky-100 flex items-center justify-between gap-2 overflow-hidden">
          <div class="min-w-0 flex-1">
            <div class="font-extrabold text-sky-950 text-xs sm:text-sm truncate">${item.notes}</div>
            <div class="text-[10px] text-slate-500 font-bold truncate">${formatDateArabic(item.date)} • ${siteName}</div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-black text-sky-700 text-xs sm:text-sm max-w-[130px] sm:max-w-[200px] truncate text-left inline-block" title="${item.amount.toLocaleString()} ج.م">${item.amount.toLocaleString()} ج.م</span>
            <button onclick="deleteCompanyPayment('${item.id}')" class="text-rose-600 hover:text-rose-800 hover:bg-rose-100 p-1.5 rounded-lg shrink-0 transition" title="حذف الدفعة">
              <i class="fa-solid fa-xmark text-sm font-bold"></i>
            </button>
          </div>
        </div>
      `;
    });
    cpContainer.innerHTML = html;
  }

  // 3. Render Master Withdrawals Ledger List
  const mwContainer = document.getElementById('masterWithdrawalsLedgerList');
  if (state.masterWithdrawals.length === 0) {
    mwContainer.innerHTML = '<div class="p-3 text-center text-slate-400 font-medium">لا توجد مسحوبات شخصية لـ الإدارة.</div>';
  } else {
    let html = '';
    state.masterWithdrawals.slice().reverse().forEach(item => {
      const masterName = 'الإدارة';
      html += `
        <div class="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200 flex items-center justify-between gap-2 overflow-hidden">
          <div class="min-w-0 flex-1">
            <div class="font-black text-amber-950 text-xs sm:text-sm truncate">${masterName}</div>
            <div class="text-[10px] text-slate-500 font-bold truncate">${formatDateArabic(item.date)} • ${item.notes}</div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-black text-amber-800 text-xs sm:text-sm max-w-[130px] sm:max-w-[200px] truncate text-left inline-block" title="${item.amount.toLocaleString()} ج.م">${item.amount.toLocaleString()} ج.م</span>
            <button onclick="deleteMasterWithdrawal('${item.id}')" class="text-rose-600 hover:text-rose-800 hover:bg-rose-100 p-1.5 rounded-lg shrink-0 transition" title="حذف السحب">
              <i class="fa-solid fa-xmark text-sm font-bold"></i>
            </button>
          </div>
        </div>
      `;
    });
    mwContainer.innerHTML = html;
  }
}


// --- WORKERS TAB VIEW RENDERER & TEAMS SYSTEM ---
let selectedWorkersLogDate = getTodayDateString();
let tempWorkersLogState = {}; // current selected date's worker draft state
const tempWorkersLogStateByDate = {}; // { date: { workerId: draft } }
let isWorkersGroupedByTeam = false;
let collapsedTeamIds = new Set();

function toggleTeamCollapse(teamId) {
  if (collapsedTeamIds.has(teamId)) {
    collapsedTeamIds.delete(teamId);
  } else {
    collapsedTeamIds.add(teamId);
  }
  renderWorkersTab();
}

function toggleWorkersGrouping() {
  isWorkersGroupedByTeam = !isWorkersGroupedByTeam;
  const lbl = document.getElementById('lblGroupTeams');
  const btn = document.getElementById('btnToggleGroupTeams');
  if (isWorkersGroupedByTeam) {
    collapsedTeamIds = new Set([...(state.teams || []).map(t => t.id), 'unassigned']);
    if (lbl) lbl.textContent = 'عرض فردي 👤';
    if (btn) {
      btn.classList.remove('bg-indigo-50', 'text-indigo-900', 'border-indigo-200');
      btn.classList.add('bg-indigo-700', 'text-white', 'border-indigo-800');
    }
  } else {
    if (lbl) lbl.textContent = 'تجميع حسب الفرق 👥';
    if (btn) {
      btn.classList.remove('bg-indigo-700', 'text-white', 'border-indigo-800');
      btn.classList.add('bg-indigo-50', 'text-indigo-900', 'border-indigo-200');
    }
  }
  renderWorkersTab();
}

function openTeamsModal() {
  renderTeamMembersChecklist();
  renderTeamsModalList();
  openModal('teamsModal');
}

function renderTeamMembersChecklist() {
  const container = document.getElementById('teamMembersChecklist');
  if (!container) return;
  if (!state.workers || state.workers.length === 0) {
    container.innerHTML = '<div class="text-slate-400 font-bold p-2 text-center col-span-full">لا يوجد عمال مسجلين بعد.</div>';
    return;
  }

  let html = '';
  state.workers.forEach(w => {
    html += `
      <label class="flex items-center gap-2 p-1.5 rounded-lg hover:bg-indigo-50/80 cursor-pointer border border-slate-100 transition">
        <input type="checkbox" name="teamWorkerMember" value="${w.id}" class="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500">
        <div class="truncate">
          <span class="font-extrabold text-slate-800">${w.name}</span>
          <span class="text-[10px] text-slate-400 block">${w.profession || 'عامل'}</span>
        </div>
      </label>
    `;
  });
  container.innerHTML = html;
}

function handleAddTeam(e) {
  e.preventDefault();
  const nameInput = document.getElementById('newTeamName');
  const teamName = (nameInput?.value || '').trim();
  if (!teamName) {
    showToast('يرجى كتابة اسم الفرقة', 'warning');
    return;
  }

  const checkedBoxes = document.querySelectorAll('input[name="teamWorkerMember"]:checked');
  const selectedMemberIds = Array.from(checkedBoxes).map(cb => cb.value);

  if (selectedMemberIds.length === 0) {
    showToast('اختر عامل واحد على الأقل للفرقة', 'warning');
    return;
  }

  if (!state.teams) state.teams = [];
  const newTeam = {
    id: 'team_' + Date.now(),
    name: teamName,
    memberIds: selectedMemberIds
  };

  state.teams.push(newTeam);
  saveStateToStorage();
  nameInput.value = '';
  renderAllViews();
  showToast(`تم إنشاء فرقة (${teamName}) تحتوي على ${selectedMemberIds.length} عمال بنجاح!`);
}

function deleteTeam(teamId) {
  const team = (state.teams || []).find(t => t.id === teamId);
  const name = team ? team.name : 'الفرقة';
  showConfirmModal('حذف فرقة العمل', `هل أنت تأكد من حذف فرقة (${name})؟`, () => {
    state.teams = (state.teams || []).filter(t => t.id !== teamId);
    saveStateToStorage();
    renderAllViews();
    showToast(`تم حذف فرقة (${name})`, 'info');
  });
}

function renderTeamsModalList() {
  const container = document.getElementById('teamsModalList');
  if (!container) return;

  if (!state.teams || state.teams.length === 0) {
    container.innerHTML = `
      <div class="p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-center text-slate-500 font-bold">
        لا توجد فرق عمل مسجلة بعد. أنشئ فرقتك الأولى من النموذج أعلاه.
      </div>
    `;
    return;
  }

  let html = '<h4 class="font-extrabold text-slate-700 text-xs mb-1.5">الفرق والتجمعات الحالية:</h4>';
  state.teams.forEach(t => {
    const members = (t.memberIds || []).map(mId => state.workers.find(w => w.id === mId)?.name).filter(Boolean);
    html += `
      <div class="bg-indigo-50/40 p-2.5 rounded-xl border border-indigo-100 flex items-center justify-between gap-2 overflow-hidden">
        <div class="min-w-0 flex-1">
          <div class="font-black text-indigo-950 text-xs flex items-center gap-1.5 truncate">
            <i class="fa-solid fa-people-group text-indigo-600 shrink-0"></i>
            <span class="truncate">${t.name}</span>
            <span class="bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0">${members.length} عمال</span>
          </div>
          <p class="text-[11px] text-slate-500 font-bold mt-0.5 truncate">الأعضاء: ${members.length > 0 ? members.join(' ، ') : 'لا يوجد عمال'}</p>
        </div>

        <button onclick="deleteTeam('${t.id}')" class="text-rose-600 hover:text-rose-800 p-1.5 rounded-lg hover:bg-rose-100 shrink-0 transition" title="حذف الفرقة">
          <i class="fa-solid fa-trash-can text-xs"></i>
        </button>
      </div>
    `;
  });
  container.innerHTML = html;
}

function applyQuickTeamAssignment() {
  const teamId = document.getElementById('quickAssignTeamId')?.value;
  const siteId = document.getElementById('quickAssignSiteId')?.value;
  const ratioRaw = document.getElementById('quickAssignRatio')?.value;
  const att = validateAttendanceValue(ratioRaw === undefined || ratioRaw === '' ? '1' : ratioRaw, 'تعيين الفرقة');
  if (!att.ok) {
    showToast(att.message, 'error');
    return;
  }
  const ratio = att.value;

  if (!teamId) {
    showToast('يرجى تحديد فرقة العمل أولاً', 'warning');
    return;
  }

  const team = (state.teams || []).find(t => t.id === teamId);
  if (!team || !team.memberIds || team.memberIds.length === 0) {
    showToast('هذه الفرقة لا تحتوي على عمال', 'warning');
    return;
  }

  const site = state.sites.find(s => s.id === siteId);
  const siteName = site ? site.name : '';

  let count = 0;
  team.memberIds.forEach(wId => {
    if (!tempWorkersLogState[wId]) {
      tempWorkersLogState[wId] = { ratio: ratio, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: siteId };
    }
    tempWorkersLogState[wId].ratio = ratio;
    if (siteId) tempWorkersLogState[wId].siteId = siteId;
    if (siteName && !tempWorkersLogState[wId].notes) {
      tempWorkersLogState[wId].notes = `عمل مع فرقة (${team.name}) بموقع ${siteName}`;
    }
    count++;
  });

  renderWorkersTab();
  showToast(`تم تسكين ${count} عمال من فرقة (${team.name}) بموقع ${siteName || ''} بنجاح! 🎉`);
}

function setWorkersLogDateToToday() {
  selectedWorkersLogDate = getTodayDateString();
  renderWorkersTab();
}

function isActivePeriodValid() {
  const start = state.period?.startDate || '';
  const end = state.period?.endDate || '';
  return Boolean(state.isPeriodActive && start && end && start <= end);
}

function isDateWithinActivePeriod(dateStr) {
  if (!isActivePeriodValid() || !dateStr) return false;
  return dateStr >= state.period.startDate && dateStr <= state.period.endDate;
}

function ensureDateAllowedForLogging(dateStr) {
  if (!state.isPeriodActive) {
    showToast('يجب فتح فترة حصر وتحديد بدايتها ونهايتها أولاً قبل تسجيل اليوميات.', 'warning');
    return false;
  }
  if (!state.period?.startDate || !state.period?.endDate || state.period.startDate > state.period.endDate) {
    showToast('حدد بداية ونهاية صحيحتين للفترة قبل تسجيل اليوميات.', 'warning');
    return false;
  }
  if (!isDateWithinActivePeriod(dateStr)) {
    showToast(`التاريخ ${formatDateArabic(dateStr)} خارج فترة الحصر الحالية (${formatDateArabic(state.period.startDate)} إلى ${formatDateArabic(state.period.endDate)}).`, 'warning');
    return false;
  }
  return true;
}

function ensureTempStateForSelectedDate() {
  if (!selectedWorkersLogDate) selectedWorkersLogDate = getTodayDateString();
  if (!tempWorkersLogStateByDate[selectedWorkersLogDate]) tempWorkersLogStateByDate[selectedWorkersLogDate] = {};
  tempWorkersLogState = tempWorkersLogStateByDate[selectedWorkersLogDate];
}

function changeWorkersLogDate(deltaDays) {
  if (!ensureDateAllowedForLogging(selectedWorkersLogDate || getTodayDateString())) return;
  const current = new Date(selectedWorkersLogDate || getTodayDateString());
  current.setDate(current.getDate() + deltaDays);
  const nextDate = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
  if (!ensureDateAllowedForLogging(nextDate)) return;
  selectedWorkersLogDate = nextDate;
  renderWorkersTab();
}

function onWorkersLogDateChange(newVal) {
  if (!newVal) return;
  if (!ensureDateAllowedForLogging(newVal)) {
    const picker = document.getElementById('workersLogDatePicker');
    if (picker) picker.value = selectedWorkersLogDate || state.period?.startDate || getTodayDateString();
    return;
  }
  selectedWorkersLogDate = newVal;
  renderWorkersTab();
}

function copyYesterdayWorkersLog() {
  const curDate = new Date(selectedWorkersLogDate || getTodayDateString());
  curDate.setDate(curDate.getDate() - 1);
  const yesterdayStr = `${curDate.getFullYear()}-${String(curDate.getMonth() + 1).padStart(2, '0')}-${String(curDate.getDate()).padStart(2, '0')}`;

  const yesterdayRows = (state.matrixRows || []).filter(r => r.date === yesterdayStr);
  if (yesterdayRows.length === 0) {
    showToast('لا توجد بيانات حضور مسجلة ليوم الأمس لنسخها', 'warning');
    return;
  }

  state.workers.forEach(w => {
    const previous = getWorkerLogForDate(w.id, yesterdayStr);
    if (!tempWorkersLogState[w.id]) {
      tempWorkersLogState[w.id] = { ratio: 1, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: '' };
    }
    // Copy attendance only. Financial adjustments and notes are intentionally reset
    // so yesterday's advance/bonus data can never leak into the new day.
    // Copy attendance only if valid; otherwise default to 0 (absent)
    const att = validateAttendanceValue(previous.ratio, w.name);
    tempWorkersLogState[w.id].ratio = att.ok ? att.value : 0;
    tempWorkersLogState[w.id].advance = 0;
    tempWorkersLogState[w.id].bonus = 0;
    tempWorkersLogState[w.id].notes = '';
    tempWorkersLogState[w.id].advanceNote = '';
    tempWorkersLogState[w.id].bonusNote = '';
    tempWorkersLogState[w.id].siteId = previous.siteId || tempWorkersLogState[w.id].siteId || state.sites[0]?.id || '';
  });

  renderWorkersTab();
  showToast('تم نسخ نسب حضور العمال من يوم الأمس بنجاح');
}

function setWorkerAttendanceRatio(workerId, ratio) {
  if (!tempWorkersLogState[workerId]) {
    tempWorkersLogState[workerId] = { ratio: 1, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: '' };
  }
  const worker = (state.workers || []).find(w => w.id === workerId);
  const att = validateAttendanceValue(ratio, worker?.name || 'عامل');
  if (!att.ok) {
    showToast(att.message, 'error');
    return;
  }
  tempWorkersLogState[workerId].ratio = att.value;
  renderWorkersTab();
}

function updateWorkerTempLog(workerId, field, val) {
  if (!tempWorkersLogState[workerId]) {
    tempWorkersLogState[workerId] = { ratio: 1, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: '' };
  }
  if (field === 'advance' || field === 'bonus') {
    // Allow empty while typing; reject non-numeric on non-empty input (do not coerce to 0)
    if (val === '' || val === null || val === undefined) {
      tempWorkersLogState[workerId][field] = 0;
    } else {
      const parsed = parseStrictNumber(val);
      if (!parsed.ok) {
        const worker = (state.workers || []).find(w => w.id === workerId);
        const label = field === 'advance' ? 'السلفة' : 'الحافز';
        showToast(`${worker?.name || 'عامل'}: قيمة ${label} «${String(val)}» غير صالحة. أدخل رقماً فقط.`, 'error');
        renderWorkersTab();
        return;
      }
      if (parsed.value < 0) {
        const worker = (state.workers || []).find(w => w.id === workerId);
        const label = field === 'advance' ? 'السلفة' : 'الحافز';
        showToast(`${worker?.name || 'عامل'}: ${label} لا تقبل قيماً سالبة.`, 'error');
        renderWorkersTab();
        return;
      }
      tempWorkersLogState[workerId][field] = parsed.value;
    }
  } else if (field === 'ratio') {
    const worker = (state.workers || []).find(w => w.id === workerId);
    const att = validateAttendanceValue(val, worker?.name || 'عامل');
    if (!att.ok) {
      showToast(att.message, 'error');
      renderWorkersTab();
      return;
    }
    tempWorkersLogState[workerId].ratio = att.value;
  } else {
    tempWorkersLogState[workerId][field] = String(val || '').trim();
  }

  // Live recalculation of worker net wage
  const w = state.workers.find(x => x.id === workerId);
  if (w) {
    const item = tempWorkersLogState[workerId];
    const net = ((w.rate || 0) * (item.ratio || 0)) + (item.bonus || 0) - (item.advance || 0);
    const elem = document.getElementById(`workerNetWage_${w.id}`);
    if (elem) elem.textContent = `${net.toLocaleString()} ج.م`;

    // Update grand total display
    let totalNet = 0;
    state.workers.forEach(wk => {
      const st = tempWorkersLogState[wk.id] || { ratio: 1, advance: 0, bonus: 0 };
      totalNet += ((wk.rate || 0) * (st.ratio || 0)) + (st.bonus || 0) - (st.advance || 0);
    });
    const totalElem = document.getElementById('workersLogTotalDailyWage');
    if (totalElem) totalElem.textContent = `${totalNet.toLocaleString()} ج.م`;
  }
}

function validateFinancialPair(workerName, typeLabel, amount, note, errors) {
  const name = String(workerName || 'عامل').trim() || 'عامل';
  const cleanNote = String(note || '').trim();
  const raw = amount;
  // Empty / missing amount means zero (no transaction) — only if truly empty
  let safeAmount = 0;
  if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
    const parsed = parseStrictNumber(raw);
    if (!parsed.ok) {
      errors.push(`${name}: قيمة ${typeLabel} «${String(raw)}» غير صالحة. أدخل رقماً فقط.`);
      return { amount: 0, note: cleanNote, invalid: true };
    }
    if (parsed.value < 0) {
      errors.push(`${name}: قيمة ${typeLabel} لا تقبل أرقاماً سالبة.`);
      return { amount: 0, note: cleanNote, invalid: true };
    }
    safeAmount = parsed.value;
  }

  // Strict pair rule:
  // - amount > 0 without note → reject
  // - note with amount 0 → reject
  // - amount 0 without note → no financial movement (OK)
  if (safeAmount > 0 && !cleanNote) {
    errors.push(`${name}: ${typeLabel} بمبلغ ${safeAmount.toLocaleString()} ج.م تحتاج إلى ملاحظة توضح السبب.`);
  }
  if (cleanNote && safeAmount <= 0) {
    errors.push(`${name}: توجد ملاحظة ${typeLabel} مع قيمة صفرية أو فارغة. أدخل مبلغ ${typeLabel} أو احذف الملاحظة.`);
  }
  return { amount: safeAmount, note: cleanNote, invalid: false };
}

function validateWorkerFinancialEntries() {
  const errors = [];
  state.workers.forEach(w => {
    const log = tempWorkersLogState[w.id] || { ratio: 1, advance: 0, bonus: 0, advanceNote: '', bonusNote: '' };
    const workerName = String(w.name || 'عامل').trim() || 'عامل';
    const att = validateAttendanceValue(log.ratio, workerName);
    if (!att.ok) errors.push(att.message);
    validateFinancialPair(workerName, 'السلفة', log.advance, log.advanceNote, errors);
    validateFinancialPair(workerName, 'الحافز', log.bonus, log.bonusNote, errors);
  });
  return errors;
}

function validatePersistedFinancialEntries(rows) {
  const errors = [];
  (Array.isArray(rows) ? rows : []).forEach(r => {
    const workerIds = new Set([
      ...Object.keys(r?.advances || {}),
      ...Object.keys(r?.bonuses || {}),
      ...Object.keys(r?.advanceNotes || {}),
      ...Object.keys(r?.bonusNotes || {})
    ]);
    workerIds.forEach(workerId => {
      const worker = (state.workers || []).find(w => w.id === workerId);
      const workerName = String(worker?.name || 'عامل').trim() || 'عامل';
      const dateLabel = r?.date ? ` (${formatDateArabic(r.date) || r.date})` : '';
      validateFinancialPair(`${workerName}${dateLabel}`, 'السلفة', r?.advances?.[workerId], r?.advanceNotes?.[workerId], errors);
      validateFinancialPair(`${workerName}${dateLabel}`, 'الحافز', r?.bonuses?.[workerId], r?.bonusNotes?.[workerId], errors);
    });
  });
  return errors;
}

/** Central state validator — blocks corrupt data from being saved/exported/imported */
function validateState(candidateState) {
  const s = candidateState || state;
  const errors = [];

  if (!Array.isArray(s.workers)) errors.push('قائمة العمال تالفة.');
  if (!Array.isArray(s.sites) || s.sites.length < 1) errors.push('يجب وجود موقع واحد على الأقل.');
  if (!Array.isArray(s.matrixRows)) errors.push('سجلات الحصر تالفة.');
  if (!Array.isArray(s.siteExpenses)) errors.push('سجلات المصاريف تالفة.');
  if (!Array.isArray(s.companyPayments)) errors.push('سجلات دفعات الشركة تالفة.');
  if (!Array.isArray(s.masterWithdrawals)) errors.push('سجلات المسحوبات تالفة.');
  if (s.period && s.period.startDate && s.period.endDate && s.period.startDate > s.period.endDate) {
    errors.push('تاريخ بداية الفترة بعد تاريخ نهايتها.');
  }
  if (s.isPeriodActive && !(s.period?.startDate && s.period?.endDate && s.period.startDate <= s.period.endDate)) {
    errors.push('الفترة مفعّلة لكن تواريخها غير صالحة.');
  }

  const workerIds = new Set();
  (s.workers || []).forEach(w => {
    const name = String(w?.name || '').trim();
    if (!name) errors.push('يوجد عامل بدون اسم.');
    if (w?.id) {
      if (workerIds.has(w.id)) errors.push(`تكرار معرّف عامل: ${w.id}`);
      workerIds.add(w.id);
    }
    if (w && w.rate !== undefined && w.rate !== null && String(w.rate).trim() !== '') {
      const rateParsed = parseStrictNumber(w.rate);
      if (!rateParsed.ok || rateParsed.value <= 0) {
        errors.push(`أجر يومية العامل «${name || 'غير معروف'}» غير صالح.`);
      }
    } else if (w) {
      errors.push(`أجر يومية العامل «${name || 'غير معروف'}» مفقود.`);
    }
  });

  const siteIds = new Set((s.sites || []).map(x => x.id));
  (s.sites || []).forEach(site => {
    if (!String(site?.name || '').trim()) errors.push('يوجد موقع بدون اسم.');
  });

  (s.matrixRows || []).forEach(r => {
    if (!r?.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date))) {
      errors.push('يوجد صف حصر بتاريخ غير صالح.');
      return;
    }
    if (s.isPeriodActive && s.period?.startDate && s.period?.endDate) {
      if (r.date < s.period.startDate || r.date > s.period.endDate) {
        errors.push(`يوم ${formatDateArabic(r.date)} خارج فترة الحصر المفتوحة.`);
      }
    }
    if (r.siteId && siteIds.size && !siteIds.has(r.siteId)) {
      errors.push(`صف بتاريخ ${formatDateArabic(r.date)} يشير إلى موقع غير موجود.`);
    }
    Object.keys(r.attendance || {}).forEach(wid => {
      const worker = (s.workers || []).find(x => x.id === wid);
      const wname = worker?.name || wid;
      const att = attendanceOrNull(r.attendance[wid]);
      if (att === null) {
        errors.push(`${wname}: حضور تالف «${String(r.attendance[wid])}» بتاريخ ${formatDateArabic(r.date)}.`);
      }
    });
    // Rate of known workers used with attendance should be valid (covered above)
  });

  const finErrors = validatePersistedFinancialEntries(s.matrixRows || []);
  errors.push(...finErrors);

  (s.siteExpenses || []).forEach((e, i) => {
    const p = moneyOrNull(e?.amount);
    if (p === null || p <= 0) errors.push(`مصروف #${i + 1}: مبلغ غير صالح.`);
    if (!String(e?.notes || '').trim()) errors.push(`مصروف #${i + 1}: الملاحظة مطلوبة.`);
    if (e?.date && s.isPeriodActive && s.period?.startDate && s.period?.endDate) {
      if (e.date < s.period.startDate || e.date > s.period.endDate) {
        errors.push(`مصروف #${i + 1}: تاريخ خارج الفترة.`);
      }
    }
  });
  (s.companyPayments || []).forEach((e, i) => {
    const p = moneyOrNull(e?.amount);
    if (p === null || p <= 0) errors.push(`دفعة شركة #${i + 1}: مبلغ غير صالح.`);
  });
  (s.masterWithdrawals || []).forEach((e, i) => {
    const p = moneyOrNull(e?.amount);
    if (p === null || p <= 0) errors.push(`سحب شخصي #${i + 1}: مبلغ غير صالح.`);
  });

  return errors;
}

function saveAllWorkersDailyLogs() {
  const targetDate = selectedWorkersLogDate || getTodayDateString();
  if (!ensureDateAllowedForLogging(targetDate)) return;
  ensureTempStateForSelectedDate();

  const financialValidationErrors = validateWorkerFinancialEntries();
  if (financialValidationErrors.length) {
    showToast(financialValidationErrors.join('\n'), 'error');
    return;
  }

  const performSave = () => {
    // Validate again immediately before mutating state. This protects the
    // saved-day edit path from race/stale-DOM mistakes and guarantees that
    // no invalid financial pair can be persisted.
    const lateValidationErrors = validateWorkerFinancialEntries();
    if (lateValidationErrors.length) {
      showToast(lateValidationErrors.join('\n'), 'error');
      return;
    }
    const fallbackSiteId = state.activeSiteFilter !== 'ALL'
      ? state.activeSiteFilter
      : (state.sites[0]?.id || 'site_1');
    const groupedBySite = new Map();
    state.workers.forEach(w => {
      const log = tempWorkersLogState[w.id] || { ratio: 1, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: fallbackSiteId };
      const siteId = log.siteId || fallbackSiteId;
      if (!groupedBySite.has(siteId)) {
        groupedBySite.set(siteId, {
          id: 'row_' + Date.now() + '_' + groupedBySite.size,
          date: targetDate,
          dayName: getArabicDayName(targetDate),
          siteId,
          attendance: {},
          advances: {},
          bonuses: {},
          notes: {},
          advanceNotes: {},
          bonusNotes: {},
          workerSites: {}
        });
      }
      const row = groupedBySite.get(siteId);
      // Values already validated twice before this point — persist cleaned numbers only
      const att = validateAttendanceValue(log.ratio, w.name);
      if (!att.ok) {
        showToast(att.message, 'error');
        return;
      }
      const advPair = validateFinancialPair(w.name, 'السلفة', log.advance, log.advanceNote, []);
      const bonPair = validateFinancialPair(w.name, 'الحافز', log.bonus, log.bonusNote, []);
      row.attendance[w.id] = att.value;
      // Only persist financial movement when amount > 0 (with note already enforced)
      if (advPair.amount > 0) {
        row.advances[w.id] = advPair.amount;
        row.advanceNotes[w.id] = advPair.note;
      }
      if (bonPair.amount > 0) {
        row.bonuses[w.id] = bonPair.amount;
        row.bonusNotes[w.id] = bonPair.note;
      }
      if (log.notes) row.notes[w.id] = log.notes || '';
      row.workerSites[w.id] = siteId;
    });

    state.matrixRows = (state.matrixRows || []).filter(r => r.date !== targetDate);
    state.matrixRows.push(...Array.from(groupedBySite.values()));
    saveStateToStorage();
    renderAllViews();
    showToast(`تم حفظ جميع التغيرات ليوميات العمال بتاريخ ${formatDateArabic(targetDate)} مع فصل المواقع بشكل صحيح!`);
  };

  const existingDay = (state.matrixRows || []).some(r => r.date === targetDate);
  if (existingDay) {
    showConfirmModal(
      'تعديل يوم محفوظ',
      `اليوم ${formatDateArabic(targetDate)} محفوظ بالفعل. المتابعة ستقوم بتعديل بيانات هذا اليوم.`,
      performSave
    );
    return;
  }

  performSave();
}

function renderWorkerCardHtml(w, log, row) {
  const rate = w.rate || 0;
  const netWage = (rate * log.ratio) + (log.bonus || 0) - (log.advance || 0);

  const ratioOptions = [
    { label: '1 يوم', val: 1 },
    { label: '0.5 نصف', val: 0.5 },
    { label: '1.5', val: 1.5 },
    { label: '2 يومين', val: 2 },
    { label: 'غائب', val: 0 }
  ];

  let ratioButtonsHtml = '';
  ratioOptions.forEach(opt => {
    const isActive = log.ratio === opt.val;
    const btnClass = isActive
      ? 'bg-[#00897b] text-white font-black shadow-xs rounded-xl px-2.5 py-1.5 text-xs transition'
      : 'bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold rounded-xl px-2 py-1.5 text-xs transition';

    ratioButtonsHtml += `
      <button onclick="setWorkerAttendanceRatio('${w.id}', ${opt.val})" class="${btnClass}">
        ${opt.label}
      </button>
    `;
  });

  // Find worker team
  const workerTeam = (state.teams || []).find(t => t.memberIds && t.memberIds.includes(w.id));
  const teamBadge = workerTeam ? `
    <span class="bg-indigo-50 text-indigo-800 border border-indigo-200 px-2 py-0.5 rounded-lg text-[10px] font-extrabold inline-flex items-center gap-1 shadow-2xs">
      <i class="fa-solid fa-people-group text-indigo-600"></i>
      ${escapeHtml(workerTeam.name)}
    </span>
  ` : '';

  // Site Selection per worker
  let siteOptionsHtml = '';
  state.sites.forEach(s => {
    const currentSiteId = log.siteId || (row && row.workerSites && row.workerSites[w.id]) || (row && row.siteId) || state.sites[0]?.id;
    const isSelected = currentSiteId === s.id;
    siteOptionsHtml += `<option value="${s.id}" ${isSelected ? 'selected' : ''}>${escapeHtml(s.name)}</option>`;
  });

  return `
    <div class="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm space-y-3">
      
      <!-- Header: Avatar, Name, Team Badge, Base Rate -->
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <div class="w-10 h-10 rounded-full bg-[#0d233a] text-white font-black text-sm flex items-center justify-center shadow-2xs">
            ${escapeHtml((w.name || "").charAt(0))}
          </div>
          <div>
            <div class="flex items-center gap-1.5 flex-wrap">
              <h4 class="font-black text-slate-900 text-sm sm:text-base leading-snug">${escapeHtml(w.name)}</h4>
              ${teamBadge}
            </div>
            <p class="text-[11px] font-bold text-slate-400">${escapeHtml(w.profession || 'صنايعي / عامل')}</p>
          </div>
        </div>

        <div class="text-left shrink-0">
          <div class="text-[10px] font-bold text-slate-400">يومية الأساس:</div>
          <div class="text-xs sm:text-sm font-black text-emerald-600">${rate.toLocaleString()} ج.م</div>
        </div>
      </div>

      <!-- Site Selector per Worker -->
      <div class="grid workers-summary-grid items-center gap-2 text-xs bg-slate-50/80 p-2 rounded-xl border border-slate-200/80 min-w-0">
        <span class="font-bold text-slate-600 text-[11px] flex items-center gap-1 min-w-0 whitespace-normal leading-tight">
          <i class="fa-solid fa-location-dot text-rose-500 shrink-0"></i><span>موقع العمل لليوم:</span>
        </span>
        <select onchange="updateWorkerTempLog('${w.id}', 'siteId', this.value)" class="w-full min-w-0 max-w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-black text-slate-800 outline-none focus:border-indigo-500">
          ${siteOptionsHtml}
        </select>
      </div>

      <!-- Attendance Ratio Buttons Section -->
      <div class="space-y-1.5">
        <div class="text-xs font-bold text-slate-500">نسبة الحضور لليوم:</div>
        <div class="grid grid-cols-5 gap-1.5 text-center">
          ${ratioButtonsHtml}
        </div>
      </div>

      <!-- Advances, bonuses and notes (collapsed by default) -->
      <details class="rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden min-w-0">
        <summary class="cursor-pointer select-none px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-black text-slate-700 list-none">
          <span class="flex items-center gap-1.5 min-w-0">
            <i class="fa-solid fa-wallet text-amber-600 shrink-0"></i>
            <span class="truncate">السلف والحوافز والملاحظات</span>
          </span>
          <span class="text-[10px] text-slate-400 shrink-0 flex items-center gap-1">
            <span>تفاصيل</span><i class="fa-solid fa-chevron-down"></i>
          </span>
        </summary>

        <div class="p-2.5 pt-0 space-y-2">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs min-w-0">
            <div class="min-w-0 rounded-xl border border-amber-100 bg-amber-50/60 p-2">
              <label class="block font-bold text-amber-700 text-[11px] mb-1">السلفة (ج.م)</label>
              <div class="grid workers-financial-grid gap-1.5 items-center min-w-0">
                <input type="number" min="0" step="any" inputmode="decimal" value="${log.advance}" oninput="updateWorkerTempLog('${w.id}', 'advance', this.value)" aria-label="سلفة اليوم" class="w-full min-w-0 box-border bg-white border border-amber-200 rounded-lg px-2 py-1.5 text-center font-bold text-slate-800 outline-none focus:border-amber-500">
                <input type="text" value="${escapeHtml(log.advanceNote || '')}" placeholder="ملاحظة السلفة" oninput="updateWorkerTempLog('${w.id}', 'advanceNote', this.value)" aria-label="ملاحظة السلفة" class="w-full min-w-0 box-border bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-700 placeholder:text-amber-500 outline-none focus:border-amber-500">
              </div>
              <div class="mt-1 text-[10px] text-amber-700/80 font-semibold break-words leading-relaxed" title="${escapeHtml(log.advanceNote || '')}">${log.advanceNote ? 'الملاحظة: ' + escapeHtml(log.advanceNote) : 'لا توجد ملاحظة'}</div>
            </div>

            <div class="min-w-0 rounded-xl border border-emerald-100 bg-emerald-50/60 p-2">
              <label class="block font-bold text-emerald-700 text-[11px] mb-1">حافز/إضافي (ج.م)</label>
              <div class="grid workers-financial-grid gap-1.5 items-center min-w-0">
                <input type="number" min="0" step="any" inputmode="decimal" value="${log.bonus}" oninput="updateWorkerTempLog('${w.id}', 'bonus', this.value)" aria-label="حافز أو إضافي" class="w-full min-w-0 box-border bg-white border border-emerald-200 rounded-lg px-2 py-1.5 text-center font-bold text-slate-800 outline-none focus:border-emerald-500">
                <input type="text" value="${escapeHtml(log.bonusNote || '')}" placeholder="ملاحظة الحافز" oninput="updateWorkerTempLog('${w.id}', 'bonusNote', this.value)" aria-label="ملاحظة الحافز" class="w-full min-w-0 box-border bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-700 placeholder:text-emerald-500 outline-none focus:border-emerald-500">
              </div>
              <div class="mt-1 text-[10px] text-emerald-700/80 font-semibold break-words leading-relaxed" title="${escapeHtml(log.bonusNote || '')}">${log.bonusNote ? 'الملاحظة: ' + escapeHtml(log.bonusNote) : 'لا توجد ملاحظة'}</div>
            </div>
          </div>

          <!-- General Notes -->
          <div class="min-w-0 rounded-xl border border-slate-200 bg-white p-2">
            <label class="block font-bold text-slate-600 text-[11px] mb-1">ملاحظة عامة</label>
            <input type="text" value="${escapeHtml(log.notes || '')}" placeholder="ملاحظات عامة..." oninput="updateWorkerTempLog('${w.id}', 'notes', this.value)" class="w-full min-w-0 box-border bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 placeholder:text-slate-400 outline-none focus:border-emerald-500">
          </div>
        </div>
      </details>

      <!-- Net Daily Wage -->
      <div class="flex items-center justify-between pt-1 border-t border-slate-100 text-xs">
        <span class="font-bold text-slate-500">مستحق اليوم:</span>
        <span id="workerNetWage_${w.id}" class="font-black text-emerald-600 text-sm sm:text-base">${netWage.toLocaleString()} ج.م</span>
      </div>

    </div>
  `;
}

function renderWorkersTab() {
  const activeWorkers = state.workers || [];
  const searchQ = (document.getElementById('workersTabSearchInput')?.value || '').trim().toLowerCase();

  if (!selectedWorkersLogDate) selectedWorkersLogDate = state.period?.startDate || getTodayDateString();
  ensureTempStateForSelectedDate();

  // Update Date Picker & Display
  const picker = document.getElementById('workersLogDatePicker');
  const display = document.getElementById('workersLogDateDisplay');
  const dayNameDisplay = document.getElementById('workersLogDayNameDisplay');
  if (picker) picker.value = selectedWorkersLogDate;
  if (display) display.textContent = formatDateArabic(selectedWorkersLogDate);
  if (dayNameDisplay) dayNameDisplay.textContent = getArabicDayName(selectedWorkersLogDate);
  if (picker) {
    picker.min = state.period?.startDate || '';
    picker.max = state.period?.endDate || '';
    picker.disabled = !state.isPeriodActive;
  }

  // Populate quick assignment dropdowns
  renderSiteDropdowns();

  // Load each worker's own record for the selected date, including their actual site.
  activeWorkers.forEach(w => {
    if (!tempWorkersLogState[w.id]) {
      tempWorkersLogState[w.id] = getWorkerLogForDate(w.id, selectedWorkersLogDate);
    }
  });

  const row = (state.matrixRows || []).find(r => r.date === selectedWorkersLogDate) || null;

  const container = document.getElementById('workersTabCardsContainer');
  if (!container) return;

  const filteredWorkers = activeWorkers.filter(w => 
    w.name.toLowerCase().includes(searchQ) || (w.profession || '').toLowerCase().includes(searchQ)
  );

  if (filteredWorkers.length === 0) {
    container.innerHTML = `
      <div class="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center space-y-2">
        <i class="fa-solid fa-users-slash text-2xl text-slate-400"></i>
        <p class="font-extrabold text-xs text-slate-600">لا يوجد عمال مطاطبقين للبحث في القائمة.</p>
        <button onclick="openWorkersModal()" class="bg-[#00897b] hover:bg-[#00796b] text-white font-bold px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1.5">
          <i class="fa-solid fa-plus"></i>
          <span>إضافة عامل جديد</span>
        </button>
      </div>
    `;
    const totalElem = document.getElementById('workersLogTotalDailyWage');
    if (totalElem) totalElem.textContent = '0 ج.م';
    return;
  }

  let totalDailyWageSum = 0;
  activeWorkers.forEach(w => {
    const log = tempWorkersLogState[w.id] || { ratio: 1, advance: 0, bonus: 0 };
    totalDailyWageSum += ((w.rate || 0) * log.ratio) + (log.bonus || 0) - (log.advance || 0);
  });

  let html = '';

  if (isWorkersGroupedByTeam) {
    // Group workers by Teams
    const teamAssignedWorkerIds = new Set();

    (state.teams || []).forEach(t => {
      const teamMembers = filteredWorkers.filter(w => (t.memberIds || []).includes(w.id));
      if (teamMembers.length > 0) {
        teamMembers.forEach(m => teamAssignedWorkerIds.add(m.id));

        let groupCardsHtml = '';
        teamMembers.forEach(w => {
          const log = tempWorkersLogState[w.id] || { ratio: 1, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: '' };
          groupCardsHtml += renderWorkerCardHtml(w, log, row);
        });

        const isCollapsed = collapsedTeamIds.has(t.id);
        html += `
          <div class="bg-indigo-50/50 rounded-2xl p-3.5 border-2 border-indigo-200/80 space-y-3 transition-all">
            <div onclick="toggleTeamCollapse('${t.id}')" class="flex items-center justify-between border-b border-indigo-200/80 pb-2 cursor-pointer select-none group">
              <div class="flex items-center gap-2 min-w-0">
                <span class="w-8 h-8 rounded-xl bg-indigo-700 text-white flex items-center justify-center font-black text-xs shadow-2xs shrink-0">
                  <i class="fa-solid fa-people-group"></i>
                </span>
                <div class="min-w-0">
                  <h4 class="font-black text-indigo-950 text-sm truncate">${t.name}</h4>
                  <span class="text-[10px] text-indigo-700 font-bold block truncate">${teamMembers.length} عمال متواجدين بالفرقة</span>
                </div>
              </div>

              <button type="button" onclick="event.stopPropagation(); toggleTeamCollapse('${t.id}')" class="bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-xs w-8 h-8 rounded-xl font-extrabold flex items-center justify-center transition shrink-0" title="${isCollapsed ? 'توسيع' : 'انكماش'}">
                <i class="fa-solid ${isCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'} text-xs"></i>
              </button>
            </div>

            <div class="space-y-3 ${isCollapsed ? 'hidden' : ''}">
              ${groupCardsHtml}
            </div>
          </div>
        `;
      }
    });

    // Unassigned workers
    const unassigned = filteredWorkers.filter(w => !teamAssignedWorkerIds.has(w.id));
    if (unassigned.length > 0) {
      let unassignedCardsHtml = '';
      unassigned.forEach(w => {
        const log = tempWorkersLogState[w.id] || { ratio: 1, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: '' };
        unassignedCardsHtml += renderWorkerCardHtml(w, log, row);
      });

      const isUnassignedCollapsed = collapsedTeamIds.has('unassigned');
      html += `
        <div class="bg-slate-100/60 rounded-2xl p-3.5 border border-slate-300 space-y-3 transition-all">
          <div onclick="toggleTeamCollapse('unassigned')" class="flex items-center justify-between border-b border-slate-200 pb-2 cursor-pointer select-none group">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-8 h-8 rounded-xl bg-slate-700 text-white flex items-center justify-center font-black text-xs shrink-0">
                <i class="fa-solid fa-user"></i>
              </span>
              <div class="min-w-0">
                <h4 class="font-black text-slate-800 text-sm truncate">عمال بدون فرقة (مستقلين)</h4>
                <span class="text-[10px] text-slate-500 font-bold block truncate">${unassigned.length} عمال</span>
              </div>
            </div>

            <button type="button" onclick="event.stopPropagation(); toggleTeamCollapse('unassigned')" class="bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs w-8 h-8 rounded-xl font-extrabold flex items-center justify-center transition shrink-0" title="${isUnassignedCollapsed ? 'توسيع' : 'انكماش'}">
              <i class="fa-solid ${isUnassignedCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'} text-xs"></i>
            </button>
          </div>

          <div class="space-y-3 ${isUnassignedCollapsed ? 'hidden' : ''}">
            ${unassignedCardsHtml}
          </div>
        </div>
      `;
    }

  } else {
    // Flat standard list
    filteredWorkers.forEach(w => {
      const log = tempWorkersLogState[w.id] || { ratio: 1, advance: 0, bonus: 0, notes: '', advanceNote: '', bonusNote: '', siteId: '' };
      html += renderWorkerCardHtml(w, log, row);
    });
  }

  container.innerHTML = html;

  // Update total daily wage display
  const totalElem = document.getElementById('workersLogTotalDailyWage');
  if (totalElem) totalElem.textContent = `${totalDailyWageSum.toLocaleString()} ج.م`;
}


// --- WORKERS & SITES MODALS MANAGEMENT ---
function openWorkersModal() {
  renderWorkersModalList();
  openModal('workersModal');
}

function handleAddWorker(e) {
  e.preventDefault();
  const name = document.getElementById('newWorkerName').value.trim();
  const profession = (document.getElementById('newWorkerProfession')?.value || '').trim();
  const rateRaw = document.getElementById('newWorkerRate').value;

  if (!name) {
    showToast('برجاء إدخال اسم العامل', 'warning');
    return;
  }
  const rateCheck = validatePositiveMoney(rateRaw, 'أجر اليومية', false);
  if (!rateCheck.ok) {
    showToast(rateCheck.message, 'error');
    return;
  }
  const rate = rateCheck.value;

  const w = {
    id: 'w_' + Date.now(),
    name,
    profession,
    rate
  };

  state.workers.push(w);
  saveStateToStorage();
  document.getElementById('newWorkerName').value = '';
  if (document.getElementById('newWorkerProfession')) document.getElementById('newWorkerProfession').value = '';
  document.getElementById('newWorkerRate').value = '';
  renderWorkersModalList();
  renderAllViews();
  showToast(`تم إضافة العامل "${name}" للقائمة`);
}

function updateWorkerRate(id, newRate) {
  const w = state.workers.find(x => x.id === id);
  if (!w) return;
  const check = validatePositiveMoney(newRate, `أجر يومية ${w.name || 'العامل'}`, false);
  if (!check.ok) {
    showToast(check.message, 'error');
    renderWorkersModalList();
    return;
  }
  w.rate = check.value;
  saveStateToStorage();
  renderAllViews();
}

function deleteWorker(id) {
  showConfirmModal('حذف العامل', 'هل أنت تأكد من حذف هذا العامل من القائمة؟', () => {
    state.workers = state.workers.filter(x => x.id !== id);
    saveStateToStorage();
    renderWorkersModalList();
    renderAllViews();
    showToast('تم حذف العامل من القائمة', 'info');
  });
}

function renderWorkersModalList() {
  const container = document.getElementById('workersModalList');
  if (state.workers.length === 0) {
    container.innerHTML = '<div class="p-3 text-center text-slate-400 font-bold">لا يوجد عمال مسجلين القائمة فارغة.</div>';
    return;
  }

  let html = '';
  state.workers.forEach(w => {
    html += `
      <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 overflow-hidden">
        <div class="min-w-0 flex-1">
          <span class="font-extrabold text-slate-800 text-xs truncate block">${w.name}</span>
          <span class="text-[10px] text-slate-500 font-bold truncate block">${w.profession || 'غير محددة'}</span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <span class="text-[10px] text-slate-500 font-bold">اليومية:</span>
          <input type="number" step="any" value="${w.rate}" onchange="updateWorkerRate('${w.id}', this.value)" class="w-16 text-center font-bold bg-white border border-slate-300 rounded p-1 text-sky-800 text-xs focus:outline-none">
          <span class="text-[10px] text-slate-500 font-bold">ج.م</span>
          <button onclick="deleteWorker('${w.id}')" class="text-rose-600 hover:text-rose-800 p-1.5 rounded-lg shrink-0 transition mr-1" title="حذف العامل">
            <i class="fa-solid fa-trash-can text-xs"></i>
          </button>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}

function openSitesModal() {
  renderSitesModalList();
  openModal('sitesModal');
}

function handleAddSite(e) {
  e.preventDefault();
  const name = document.getElementById('newSiteName').value.trim();
  if (!name) return;

  const s = { id: 'site_' + Date.now(), name };
  state.sites.push(s);
  saveStateToStorage();
  document.getElementById('newSiteName').value = '';
  renderSitesModalList();
  renderAllViews();
  showToast(`تم إضافة موقع "${name}"`);
}

function deleteSite(id) {
  if (state.sites.length <= 1) {
    showToast('يجب الاحتفاظ بموقع واحد على الأقل', 'warning');
    return;
  }
  showConfirmModal('حذف الموقع', 'هل أنت تأكد من حذف هذا الموقع؟', () => {
    state.sites = state.sites.filter(x => x.id !== id);
    if (state.activeSiteFilter === id) state.activeSiteFilter = 'ALL';
    saveStateToStorage();
    renderSitesModalList();
    renderAllViews();
    showToast('تم حذف الموقع', 'info');
  });
}

function renderSitesModalList() {
  const container = document.getElementById('sitesModalList');
  let html = '';
  state.sites.forEach(s => {
    html += `
      <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 overflow-hidden">
        <span class="font-extrabold text-slate-800 text-xs truncate min-w-0 flex-1">${s.name}</span>
        <button onclick="deleteSite('${s.id}')" class="text-rose-600 hover:text-rose-800 p-1.5 rounded-lg shrink-0 transition" title="حذف الموقع">
          <i class="fa-solid fa-trash-can text-xs"></i>
        </button>
      </div>
    `;
  });
  container.innerHTML = html;
}


// --- PERIOD CLOSING, OPENING, AUTO BACKUP & HISTORY ARCHIVE ---
function openNewPeriod() {
  const startInput = document.getElementById('periodStartDate');
  const endInput = document.getElementById('periodEndDate');
  const startDate = startInput?.value || '';
  const endDate = endInput?.value || '';
  if (!startDate || !endDate || startDate > endDate) {
    showToast('حدد تاريخ بداية ونهاية صحيحين ثم افتح الفترة.', 'warning');
    return;
  }
  state.isPeriodActive = true;
  state.period = { startDate, endDate };
  Object.keys(tempWorkersLogStateByDate).forEach(k => delete tempWorkersLogStateByDate[k]);
  if (!state.matrixRows) state.matrixRows = [];
  if (!selectedWorkersLogDate || !isDateWithinActivePeriod(selectedWorkersLogDate)) selectedWorkersLogDate = startDate;
  saveStateToStorage();
  setupDatePickers();
  renderAllViews();
  showToast(`تم فتح الفترة من ${formatDateArabic(startDate)} حتى ${formatDateArabic(endDate)} بنجاح`, 'success');
}

function promptOpenNewPeriodWithClose() {
  const hasData = (state.matrixRows && state.matrixRows.length > 0) ||
                  (state.siteExpenses && state.siteExpenses.length > 0) ||
                  (state.companyPayments && state.companyPayments.length > 0) ||
                  (state.masterWithdrawals && state.masterWithdrawals.length > 0);

  if (hasData) {
    showConfirmModal(
      '📂 أرشفة وفتح فترة جديدة',
      'هل ترغب في أرشفة وإغلاق الفترة الحالية وبدء فترة جديدة؟ سيتم نقل البيانات إلى الأرشيف وتنزيل نسخة احتياطية وتصفية الجدول للصفر.',
      () => {
        archiveAndResetPeriod();
        openNewPeriod();
      }
    );
  } else {
    openNewPeriod();
  }
}

function promptClosePeriod() {
  showConfirmModal(
    '🔒 إغلاق وتصفية الفترة الحالية',
    'هل أنت تأكد من إغلاق الفترة المالية الحالية؟ سيتم أرشفة كافة سجلات اليوميات والمصاريف والدفعات في سجل الحسابات التاريخي، وتنزيل نسخة احتياطية تلقائياً، وتصفية الجدول للصفر مع الاحتفاظ بقائمة العمال والمواقع.',
    () => {
      archiveAndResetPeriod();
    }
  );
}

function cleanupOldArchivesIfNeeded(silent = false) {
  if (!state.autoDeleteOldArchives || !state.history || state.history.length === 0) return;
  const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000; // 60 days (~2 months)
  const now = Date.now();
  const initialCount = state.history.length;

  state.history = state.history.filter(h => {
    let archiveTime = h.closedAtTimestamp;
    if (!archiveTime && h.id && typeof h.id === 'string' && h.id.startsWith('period_')) {
      archiveTime = Number(h.id.replace('period_', ''));
    }
    if (!archiveTime && h.endDate) {
      archiveTime = new Date(h.endDate).getTime();
    }
    if (!archiveTime || isNaN(archiveTime)) return true;

    return (now - archiveTime) <= sixtyDaysMs;
  });

  if (state.history.length < initialCount) {
    const deletedCount = initialCount - state.history.length;
    saveStateToStorage();
    if (!silent) {
      showToast(`تم تلقائياً حذف ${deletedCount} من الأرشيفات القديمة (تجاوزت شهرين)`, 'info');
    }
  }
}

function toggleAutoDeleteOldArchives(enabled) {
  state.autoDeleteOldArchives = Boolean(enabled);
  saveStateToStorage();
  syncAutoDeleteToggles();
  if (state.autoDeleteOldArchives) {
    cleanupOldArchivesIfNeeded(false);
    renderHistoryList();
    showToast('تم تفعيل الحذف التلقائي للأرشيف أقدم من شهرين');
  } else {
    showToast('تم إيقاف الحذف التلقائي للأرشيف');
  }
}

function syncAutoDeleteToggles() {
  const isChecked = Boolean(state.autoDeleteOldArchives);
  const t1 = document.getElementById('autoDeleteArchivesToggle');
  if (t1) t1.checked = isChecked;
  const t2 = document.getElementById('backupModalAutoDeleteToggle');
  const t3 = document.getElementById('backupModalAutoDeleteToggleSettings');
  if (t2) t2.checked = isChecked;
  if (t3) t3.checked = isChecked;
}

function archiveAndResetPeriod() {
  const totals = computeFinancialTotals();
  const closedTimestamp = Date.now();
  const closedStartDate = state.period.startDate;
  const closedEndDate = state.period.endDate;

  const archivedPeriod = {
    id: 'period_' + closedTimestamp,
    closedAtTimestamp: closedTimestamp,
    startDate: closedStartDate,
    endDate: closedEndDate,
    closedAt: new Date().toLocaleString('ar-EG'),
    totals,
    matrixRows: state.matrixRows,
    siteExpenses: state.siteExpenses,
    companyPayments: state.companyPayments,
    masterWithdrawals: state.masterWithdrawals
  };

  if (!state.history) state.history = [];
  state.history.unshift(archivedPeriod);

  // Perform optional auto-delete for old archives before exporting backup
  cleanupOldArchivesIfNeeded(true);

  // AUTOMATIC BACKUP DOWNLOAD AFTER PERIOD CLOSURE
  const backupFilename = `نسخة_احتياطية_إغلاق_فترة_${closedStartDate}_إلى_${closedEndDate}.json`;
  exportJSONBackup(backupFilename, 'تم إنشاء وتنزيل النسخة الاحتياطية التلقائية للفترة المغلقة');

  // RESET ACTIVE MATRIX & EXPENSES BUT PRESERVE WORKERS & SITES
  state.matrixRows = [];
  state.siteExpenses = [];
  state.companyPayments = [];
  state.masterWithdrawals = [];
  state.period = {
    startDate: getTodayDateString(),
    endDate: getTodayDateString()
  };
  state.isPeriodActive = false;
  Object.keys(tempWorkersLogStateByDate).forEach(k => delete tempWorkersLogStateByDate[k]);
  tempWorkersLogState = {};

  saveStateToStorage();
  setupDatePickers();
  renderAllViews();
  showToast('تم إغلاق وأرشفة الفترة المالية بنجاح', 'success');
  openHistoryModal();
}

function openHistoryModal() {
  cleanupOldArchivesIfNeeded(true);
  renderHistoryList();
  syncAutoDeleteToggles();
  openModal('historyModal');
}

function renderHistoryList() {
  const container = document.getElementById('historyListContainer');
  if (!state.history || state.history.length === 0) {
    container.innerHTML = '<div class="p-6 text-center text-slate-400 font-bold">لا توجد فترات مغلقة مؤرشفة سابقاً.</div>';
    return;
  }

  let html = '';
  state.history.forEach(h => {
    html += `
      <div class="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-2 text-xs">
        <div class="flex items-center justify-between border-b border-slate-200 pb-1.5">
          <span class="font-extrabold text-sky-900">
            <i class="fa-solid fa-calendar-check text-sky-600"></i>
            فترة من ${formatDateArabic(h.startDate)} حتى ${formatDateArabic(h.endDate)}
          </span>
          <span class="text-[10px] text-slate-500 font-bold">تاريخ الإغلاق: ${h.closedAt}</span>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center font-bold">
          <div class="bg-white p-1.5 rounded-xl border border-slate-200">
            <div class="text-[9px] text-slate-500">أجور العمال</div>
            <div class="text-xs font-black text-slate-800">${h.totals.totalWages.toLocaleString()} ج.م</div>
          </div>
          <div class="bg-white p-1.5 rounded-xl border border-slate-200">
            <div class="text-[9px] text-slate-500">مصاريف الموقع</div>
            <div class="text-xs font-black text-orange-700">${h.totals.totalExpenses.toLocaleString()} ج.م</div>
          </div>
          <div class="bg-white p-1.5 rounded-xl border border-slate-200">
            <div class="text-[9px] text-slate-500">دفعات الشركة</div>
            <div class="text-xs font-black text-sky-700">${h.totals.totalPayments.toLocaleString()} ج.م</div>
          </div>
          <div class="bg-slate-900 text-white p-1.5 rounded-xl">
            <div class="text-[9px] text-amber-300">صافي الأرباح</div>
            <div class="text-xs font-black text-amber-400">${h.totals.netProfitPool.toLocaleString()} ج.م</div>
          </div>
        </div>

        <div class="flex justify-between items-center text-[11px] font-bold text-slate-700 pt-1 border-t border-slate-200">
          <span>الصافي المستحق لـ الإدارة: <strong class="text-sky-700">${(h.totals.netMaster !== undefined ? h.totals.netMaster : (h.totals.netM1 !== undefined ? h.totals.netM1 + h.totals.netM2 : h.totals.netProfitPool)).toLocaleString()} ج.م</strong></span>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}


// --- WORKER ENTITLEMENTS (PERIOD TOTALS: WAGES + BONUS - ADVANCE) ---
function getEntitlementRows() {
  const siteFilter = document.getElementById('entitlementSiteFilter')?.value || 'ALL';
  const startDate = state.period?.startDate || '';
  const endDate = state.period?.endDate || '';
  // IMPORTANT: entitlements are aggregated by worker only, not by worker + site.
  // A worker may work at multiple sites during one period; all valid records belong
  // to the same entitlement row for that worker when the filter is ALL.
  const byWorker = new Map();

  (state.matrixRows || []).forEach(r => {
    if (!r.date || (startDate && r.date < startDate) || (endDate && r.date > endDate)) return;
    const rowSiteId = r.siteId || state.sites?.[0]?.id || '';
    const workerIds = new Set([
      ...Object.keys(r.attendance || {}),
      ...Object.keys(r.advances || {}),
      ...Object.keys(r.bonuses || {}),
      ...Object.keys(r.notes || {}),
      ...Object.keys(r.advanceNotes || {}),
      ...Object.keys(r.bonusNotes || {}),
      ...Object.keys(r.workerSites || {})
    ]);

    workerIds.forEach(workerId => {
      const worker = (state.workers || []).find(w => w.id === workerId);
      if (!worker) return;
      const actualSiteId = getMatrixWorkerSiteId(r, workerId) || rowSiteId;
      if (siteFilter !== 'ALL' && actualSiteId !== siteFilter) return;

      if (!byWorker.has(workerId)) {
        byWorker.set(workerId, {
          workerId,
          workerName: worker.name || 'عامل',
          profession: worker.profession || 'عامل',
          days: 0,
          wages: 0,
          bonus: 0,
          advance: 0,
          notes: []
        });
      }

      const item = byWorker.get(workerId);
      const ratio = attendanceOrNull(r.attendance?.[workerId]);
      const rate = moneyOrNull(worker.rate);
      const bonus = moneyOrNull(r.bonuses?.[workerId]);
      const advance = moneyOrNull(r.advances?.[workerId]);
      // Never coerce corrupt values to 0 — skip invalid fields
      const safeRatio = ratio === null ? 0 : ratio;
      const safeRate = rate === null ? 0 : rate;
      const safeBonus = bonus === null ? 0 : Math.max(0, bonus);
      const safeAdvance = advance === null ? 0 : Math.max(0, advance);

      item.days += safeRatio;
      item.wages += safeRatio * safeRate;
      item.bonus += safeBonus;
      item.advance += safeAdvance;

      const dayName = r.dayName || getArabicDayName(r.date) || '';
      const dateLabel = formatDateArabic(r.date);
      const datePrefix = dayName ? `${dayName} ${dateLabel}` : dateLabel;
      const advanceNote = String(r.advanceNotes?.[workerId] || '').trim();
      const bonusNote = String(r.bonusNotes?.[workerId] || '').trim();
      const generalNote = String(r.notes?.[workerId] || '').trim();

      if (advanceNote) item.notes.push({ date: r.date, dayName, type: 'سلفة', amount: advance > 0 ? advance : null, text: advanceNote, label: `${datePrefix} — سلفة` });
      if (bonusNote) item.notes.push({ date: r.date, dayName, type: 'حافز', amount: bonus > 0 ? bonus : null, text: bonusNote, label: `${datePrefix} — حافز` });
      if (generalNote) item.notes.push({ date: r.date, dayName, type: 'ملاحظة', amount: 0, text: generalNote, label: `${datePrefix} — ملاحظة` });
    });
  });

  return Array.from(byWorker.values())
    .map(item => ({
      ...item,
      days: Number(item.days.toFixed(2)),
      wages: Number(item.wages.toFixed(2)),
      bonus: Number(item.bonus.toFixed(2)),
      advance: Number(item.advance.toFixed(2)),
      net: Number((item.wages + item.bonus - item.advance).toFixed(2)),
      notes: item.notes
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.type).localeCompare(String(b.type)))
    }))
    .sort((a, b) => a.workerName.localeCompare(b.workerName, 'ar'));
}

function getEntitlementTotals() {
  return getEntitlementRows().reduce((t, item) => ({
    days: t.days + item.days,
    wages: t.wages + item.wages,
    bonus: t.bonus + item.bonus,
    advance: t.advance + item.advance,
    net: t.net + item.net
  }), { days: 0, wages: 0, bonus: 0, advance: 0, net: 0 });
}

function onEntitlementSiteFilterChange(value) {
  const filter = document.getElementById('entitlementSiteFilter');
  if (filter) filter.value = value;
  renderEntitlementsTable();
}

function showWorkerNotes(workerId) {
  const item = getEntitlementRows().find(r => r.workerId === workerId);
  const title = document.getElementById('workerNotesModalTitle');
  const subtitle = document.getElementById('workerNotesModalSubtitle');
  const list = document.getElementById('workerNotesModalList');
  if (!item || !list) return;

  if (title) title.textContent = `ملاحظات ${item.workerName}`;
  if (subtitle) subtitle.textContent = `${item.notes.length} ملاحظة مسجلة خلال فترة الحصر`;

  list.innerHTML = item.notes.length
    ? item.notes.map(note => `
        <div class="worker-note-item bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="font-black text-sky-800">${escapeHtml(note.label)}</span>
            <span class="text-[9px] font-extrabold rounded-lg px-2 py-0.5 ${note.type === 'سلفة' ? 'bg-amber-100 text-amber-800' : note.type === 'حافز' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}">${escapeHtml(note.type)}${note.type !== 'ملاحظة' && Number(note.amount) > 0 ? `: ${Number(note.amount).toLocaleString()} ج.م` : ''}</span>
          </div>
          <div class="text-[11px] font-semibold text-slate-700 leading-relaxed">${escapeHtml(note.text)}</div>
        </div>`).join('')
    : '<div class="p-6 text-center text-slate-400 font-bold">لا توجد ملاحظات مسجلة لهذا العامل.</div>';

  openModal('workerNotesModal');
}

function renderEntitlementsTable() {
  const body = document.getElementById('entitlementsTableBody');
  const foot = document.getElementById('entitlementsTableFoot');
  const count = document.getElementById('entitlementsCountText');
  if (!body || !foot) return;
  const rows = getEntitlementRows();
  if (count) count.textContent = `${rows.length} عامل`;
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="8" class="p-8 text-center text-slate-400 font-bold">لا توجد مستحقات ضمن الفترة والموقع المحددين.</td></tr>`;
  } else {
    body.innerHTML = rows.map(item => {
      const hasNotes = item.notes.length > 0;
      return `
        <tr class="hover:bg-emerald-50/40 transition">
          <td class="p-2 border border-slate-200 font-black text-slate-800">${escapeHtml(item.workerName)}</td>
          <td class="p-2 border border-slate-200 text-slate-600">${escapeHtml(item.profession)}</td>
          <td class="p-2 border border-slate-200">${item.days}</td>
          <td class="p-2 border border-slate-200">${item.wages.toLocaleString()} ج.م</td>
          <td class="p-2 border border-slate-200 text-emerald-700 font-bold">+ ${item.bonus.toLocaleString()} ج.م</td>
          <td class="p-2 border border-slate-200 text-amber-700 font-bold">- ${item.advance.toLocaleString()} ج.م</td>
          <td class="p-2 border border-slate-200 bg-emerald-50 font-black text-emerald-900">${item.net.toLocaleString()} ج.م</td>
          <td class="p-2 border border-slate-200 notes-column">
            <button type="button" ${hasNotes ? `onclick="showWorkerNotes('${item.workerId}')"` : 'disabled'} class="entitlement-notes-btn ${hasNotes ? 'bg-slate-800 hover:bg-slate-700 text-white' : 'bg-slate-200 text-slate-400'} font-bold px-2.5 py-1.5 rounded-lg text-[10px] inline-flex items-center justify-center gap-1.5">
              <i class="fa-solid fa-note-sticky"></i>
              <span>${hasNotes ? `عرض الملاحظات (${item.notes.length})` : 'لا توجد ملاحظات'}</span>
            </button>
          </td>
        </tr>`;
    }).join('');
  }
  const total = getEntitlementTotals();
  foot.innerHTML = `
    <tr>
      <td class="p-2 border border-slate-700" colspan="2">الإجمالي الكلي</td>
      <td class="p-2 border border-slate-700 text-amber-300">${Number(total.days.toFixed(2))}</td>
      <td class="p-2 border border-slate-700">${total.wages.toLocaleString()} ج.م</td>
      <td class="p-2 border border-slate-700 text-emerald-300">+ ${total.bonus.toLocaleString()} ج.م</td>
      <td class="p-2 border border-slate-700 text-amber-300">- ${total.advance.toLocaleString()} ج.م</td>
      <td class="p-2 border border-slate-700 text-emerald-300 font-black">${total.net.toLocaleString()} ج.م</td>
      <td class="p-2 border border-slate-700 notes-column">—</td>
    </tr>`;
}

function buildEntitlementsAOA() {
  const rows = getEntitlementRows();
  const total = getEntitlementTotals();
  const siteFilter = document.getElementById('entitlementSiteFilter')?.value || 'ALL';
  const siteName = siteFilter === 'ALL' ? 'كل المواقع' : ((state.sites || []).find(s => s.id === siteFilter)?.name || 'الموقع');
  const start = formatDateArabic(state.period?.startDate || '') || state.period?.startDate || '';
  const end = formatDateArabic(state.period?.endDate || '') || state.period?.endDate || '';
  const aoa = [
    ['كشف مستحقات العمال بعد السلف والحوافز'],
    [`الفترة: ${start} حتى ${end}`, `الموقع: ${siteName}`],
    ['العامل','المهنة','إجمالي الأيام','إجمالي اليوميات','حافز / إضافي','سلف','إجمالي المستحق بعد الخصم/الزيادة','الملاحظات']
  ];
  rows.forEach(item => aoa.push([
    item.workerName,
    item.profession,
    item.days,
    item.wages,
    item.bonus,
    item.advance,
    item.net,
    item.notes.map(n => `${n.label}${n.type !== 'ملاحظة' && Number(n.amount) > 0 ? ` (${Number(n.amount).toLocaleString()} ج.م)` : ''}: ${n.text}`).join(' | ')
  ]));
  aoa.push(['الإجمالي الكلي','', total.days, total.wages, total.bonus, total.advance, total.net, '']);
  return { aoa, siteName };
}

function validateEntitlementNumbers() {
  const rows = getEntitlementRows();
  return rows.every(item => Number.isFinite(item.days) && Number.isFinite(item.wages) && Number.isFinite(item.bonus) && Number.isFinite(item.advance) && Number.isFinite(item.net) && Math.abs(item.net - (item.wages + item.bonus - item.advance)) < 0.001);
}

async function exportEntitlementsToExcel() {
  const stateErrors = validateState(state);
  if (stateErrors.length) {
    showToast('تعذر التصدير:\n' + stateErrors.slice(0, 3).join('\n'), 'error');
    return;
  }
  if (!validateEntitlementNumbers()) {
    showToast('تعذر التصدير: توجد أرقام مستحقات غير صالحة', 'error');
    return;
  }
  try {
    const { aoa, siteName } = buildEntitlementsAOA();
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!views'] = [{ RTL: true }];
    ws['!cols'] = [{wch:22},{wch:20},{wch:14},{wch:18},{wch:18},{wch:14},{wch:25},{wch:48}];
    XLSX.utils.book_append_sheet(wb, ws, 'مستحقات العمال');
    const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array', compression: true });
    const arr = new Uint8Array(bytes);
    const filename = `مستحقات_العمال_${getTodayDateString()}.xlsx`;
    if (!(await exportBinaryFileNative(filename, arr, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))) {
      downloadBlobFallback(new Blob([arr], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
    }
    showToast(`تم تصدير حصر المستحقات لـ ${siteName} بنجاح`);
  } catch (err) {
    console.error('Entitlements Excel Export Error:', err);
    showToast('حدث خطأ أثناء تصدير حصر المستحقات إلى Excel', 'error');
  }
}

async function exportEntitlementsToPDF() {
  const stateErrors = validateState(state);
  if (stateErrors.length) {
    showToast('تعذر التصدير:\n' + stateErrors.slice(0, 3).join('\n'), 'error');
    return;
  }
  if (!validateEntitlementNumbers()) {
    showToast('تعذر التصدير: توجد أرقام مستحقات غير صالحة', 'error');
    return;
  }
  try {
    const original = document.getElementById('entitlementsPrintContainer');
    if (!original) return;
    renderEntitlementsTable();
    const clone = original.cloneNode(true);
    clone.querySelectorAll('.no-print, button, input, select, .notes-column').forEach(el => el.remove());
    const start = formatDateArabic(state.period?.startDate || '') || state.period?.startDate || '';
    const end = formatDateArabic(state.period?.endDate || '') || state.period?.endDate || '';
    const range = clone.querySelector('#entitlementsPrintRangeText');
    if (range) range.textContent = `فترة الحصر: من ${start} حتى ${end}`;
    const wrapper = document.createElement('div');
    wrapper.style.position = 'absolute'; wrapper.style.top = '-9999px'; wrapper.style.left = '-9999px';
    wrapper.style.width = '1400px'; wrapper.style.background = '#fff'; wrapper.style.padding = '24px';
    clone.style.width = '100%'; clone.style.maxWidth = 'none'; clone.style.overflow = 'visible'; clone.style.direction = 'rtl';
    clone.querySelectorAll('table').forEach(tbl => { tbl.style.width = '100%'; tbl.style.minWidth = '0'; tbl.style.tableLayout = 'fixed'; tbl.style.borderCollapse = 'collapse'; });
    clone.querySelectorAll('th, td').forEach(cell => { cell.style.whiteSpace = 'normal'; cell.style.wordBreak = 'break-word'; cell.style.overflowWrap = 'anywhere'; cell.style.overflow = 'visible'; cell.style.maxWidth = 'none'; cell.style.lineHeight = '1.35'; cell.style.verticalAlign = 'middle'; });
    wrapper.appendChild(clone); document.body.appendChild(wrapper);
    setTimeout(() => {
      html2canvas(clone, {scale:2, useCORS:true, logging:false, windowWidth:1300}).then(async canvas => {
        wrapper.remove();
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF('l', 'mm', 'a4');
        const pagePxHeight = Math.max(1, Math.floor(canvas.width * 210 / 297));
        let pageIndex = 0;
        for (let y = 0; y < canvas.height; y += pagePxHeight) {
          const sliceHeight = Math.min(pagePxHeight, canvas.height - y);
          const pageCanvas = document.createElement('canvas');
          pageCanvas.width = canvas.width; pageCanvas.height = sliceHeight;
          const ctx = pageCanvas.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
          ctx.drawImage(canvas, 0, y, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
          if (pageIndex > 0) pdf.addPage();
          const pageImg = pageCanvas.toDataURL('image/jpeg', 0.96);
          const pageH = 210 * (sliceHeight / pagePxHeight);
          pdf.addImage(pageImg, 'JPEG', 0, 0, 297, pageH);
          pageIndex++;
        }
        const filename = `مستحقات_العمال_${getTodayDateString()}.pdf`;
        const exported = await exportBinaryFileNative(filename, new Uint8Array(pdf.output('arraybuffer')), 'application/pdf');
        if (!exported) pdf.save(filename);
        showToast('تم تصدير PDF المستحقات بنجاح');
      }).catch(err => { wrapper.remove(); console.error('Entitlements PDF Error:', err); showToast('حدث خطأ أثناء تصدير PDF المستحقات', 'error'); });
    }, 150);
  } catch (err) {
    console.error('Entitlements PDF Export Error:', err);
    showToast('حدث خطأ أثناء تصدير PDF المستحقات', 'error');
  }
}

// --- WEB / NATIVE EXPORT UTILITIES ---
function uint8ArrayToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function exportBinaryFileNative(filename, bytes, mimeType) {
  try {
    const Capacitor = window.Capacitor;
    const Filesystem = window.CapacitorFilesystem;
    const Share = window.CapacitorShare;
    const isNative = Capacitor && typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform();
    if (!isNative || !Filesystem || !Share) return false;
    const base64 = uint8ArrayToBase64(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const result = await Filesystem.Filesystem.writeFile({
      path: filename,
      data: base64,
      directory: Filesystem.Directory.Cache,
      recursive: false
    });
    await Share.share({
      title: filename,
      files: [result.uri],
      dialogTitle: 'حفظ / مشاركة الملف'
    });
    return true;
  } catch (err) {
    console.error('Native file export failed, falling back to browser download:', err);
    return false;
  }
}

function downloadBlobFallback(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// --- WEB EXPORT UTILITIES ---
async function exportToExcel() {
  const stateErrors = validateState(state);
  if (stateErrors.length) {
    showToast('تعذر التصدير: ' + stateErrors.slice(0, 3).join(' | '), 'error');
    return;
  }

  try {
    const startDateRaw = state.period?.startDate || document.getElementById('period-start')?.value || document.getElementById('periodStartDate')?.value || '';
    const endDateRaw = state.period?.endDate || document.getElementById('period-end')?.value || document.getElementById('periodEndDate')?.value || '';
    const startDateFormatted = formatDateArabic(startDateRaw) || startDateRaw || '-';
    const endDateFormatted = formatDateArabic(endDateRaw) || endDateRaw || '-';
    const siteFilter = state.activeSiteFilter || document.getElementById('siteFilter')?.value || 'ALL';
    const siteName = siteFilter === 'ALL'
      ? 'كل المواقع'
      : ((state.sites || []).find(s => s.id === siteFilter)?.name || 'الموقع المحدد');

    const allRows = (state.matrixRows || []).filter(r => {
      if (!r?.date) return false;
      if (startDateRaw && r.date < startDateRaw) return false;
      if (endDateRaw && r.date > endDateRaw) return false;
      if (siteFilter !== 'ALL' && r.siteId !== siteFilter) return false;
      return true;
    });

    const activeWorkers = (state.workers || []).filter(w => {
      return allRows.some(r => matrixRowHasWorkerData(r, w.id));
    });

    const totalCols = 5 + activeWorkers.length;
    const workerStartCol = 3;
    const totalCol = totalCols - 1;
    const attendanceHeaders = ['اليوم', 'التاريخ', 'الموقع', ...activeWorkers.map(w => w.name || 'عامل'), 'إجمالي الموقع'];

    const thinBorder = {
      top: { style: 'thin', color: { rgb: '000000' } },
      bottom: { style: 'thin', color: { rgb: '000000' } },
      left: { style: 'thin', color: { rgb: '000000' } },
      right: { style: 'thin', color: { rgb: '000000' } }
    };
    const center = { horizontal: 'center', vertical: 'center', wrapText: true };
    const titleStyle = { fill:{fgColor:{rgb:'0F4C5C'}}, font:{name:'Cairo',bold:true,color:{rgb:'FFFFFF'},sz:14}, alignment:center, border:thinBorder };
    const subTitleStyle = { fill:{fgColor:{rgb:'D9EAF0'}}, font:{name:'Cairo',bold:true,color:{rgb:'12313B'},sz:10}, alignment:center, border:thinBorder };
    const headerStyle = { fill:{fgColor:{rgb:'D9D9D9'}}, font:{name:'Cairo',bold:true,color:{rgb:'000000'},sz:10}, alignment:center, border:thinBorder };
    const cellStyle = { font:{name:'Cairo',color:{rgb:'000000'},sz:10}, alignment:center, border:thinBorder };
    const totalStyle = { fill:{fgColor:{rgb:'00A65A'}}, font:{name:'Cairo',bold:true,color:{rgb:'FFFFFF'},sz:10}, alignment:center, border:thinBorder };
    const moneyStyle = { ...cellStyle, numFmt:'#,##0.00 "ج.م"' };
    const moneyTotalStyle = { ...totalStyle, numFmt:'#,##0.00 "ج.م"' };
    const dayStyle = { ...cellStyle, numFmt:'0.00' };
    const intStyle = { ...cellStyle, numFmt:'0.00' };

    function applyCellStyles(ws, styleMap) {
      Object.entries(styleMap).forEach(([ref, style]) => {
        if (!ws[ref]) ws[ref] = { t:'s', v:'' };
        ws[ref].s = style;
      });
    }

    function setSheetMeta(ws, widths, merges=[]) {
      ws['!views'] = [{ RTL: true }];
      ws['!cols'] = widths.map(wch => ({ wch }));
      if (merges.length) ws['!merges'] = merges;
      ws['!rows'] = Array.from({length: 80}, () => ({ hpt: 22 }));
    }

    // ------------------------------
    // SHEET 1: Daily Attendance / Basic Quantity Survey
    // ------------------------------
    const dailyAOA = [];
    const dailyStyles = {};
    const dailyMerges = [];
    dailyAOA.push([`كشف الحصر المالي — ${siteName}`]);
    dailyStyles['A1'] = titleStyle;
    dailyMerges.push({ s:{r:0,c:0}, e:{r:0,c:totalCols-1} });
    dailyAOA.push([`فترة الحصر: ${startDateFormatted} حتى ${endDateFormatted}`]);
    dailyStyles['A2'] = subTitleStyle;
    dailyMerges.push({ s:{r:1,c:0}, e:{r:1,c:totalCols-1} });
    dailyAOA.push(attendanceHeaders);
    for (let c=0; c<totalCols; c++) dailyStyles[XLSX.utils.encode_cell({r:2,c})]=headerStyle;

    const workerDays = new Map(activeWorkers.map(w => [w.id, 0]));
    const workerWages = new Map(activeWorkers.map(w => [w.id, 0]));
    const siteTotals = new Map();
    let currentRow = 3;

    allRows.forEach(r => {
      const row = new Array(totalCols).fill('');
      row[0] = r.dayName || getArabicDayName(r.date) || '';
      row[1] = formatDateArabic(r.date) || r.date;
      const siteObj = (state.sites || []).find(s => s.id === r.siteId);
      row[2] = siteObj?.name || '';
      let siteWageTotal = 0;

      activeWorkers.forEach((w, i) => {
        const actualSite = getMatrixWorkerSiteId(r, w.id);
        const ratio = actualSite === r.siteId ? (attendanceOrNull(r.attendance?.[w.id]) ?? 0) : 0;
        row[workerStartCol + i] = ratio;
        workerDays.set(w.id, workerDays.get(w.id) + ratio);
        const wage = ratio * (moneyOrNull(w.rate) ?? 0);
        workerWages.set(w.id, workerWages.get(w.id) + wage);
        siteWageTotal += wage;
      });
      row[totalCol] = siteWageTotal;
      dailyAOA.push(row);

      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:0})] = cellStyle;
      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:1})] = cellStyle;
      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:2})] = cellStyle;
      activeWorkers.forEach((w,i)=> dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:workerStartCol+i})] = dayStyle);
      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:totalCol})] = moneyStyle;

      const siteId = r.siteId || '';
      const existing = siteTotals.get(siteId) || { name: row[2], days: 0, wages: 0 };
      existing.days += activeWorkers.reduce((sum,w)=>sum + (getMatrixWorkerSiteId(r,w.id)===r.siteId ? (attendanceOrNull(r.attendance?.[w.id]) ?? 0) : 0), 0);
      existing.wages += siteWageTotal;
      siteTotals.set(siteId, existing);
      currentRow++;
    });

    // Daily totals row
    const dailyTotal = new Array(totalCols).fill('');
    dailyTotal[2] = 'إجمالي اليوميات';
    activeWorkers.forEach((w,i)=> dailyTotal[workerStartCol+i] = workerWages.get(w.id) || 0);
    dailyTotal[totalCol] = Array.from(workerWages.values()).reduce((a,b)=>a+b,0);
    dailyAOA.push(dailyTotal);
    for (let c=0;c<totalCols;c++) dailyStyles[XLSX.utils.encode_cell({r:currentRow,c})]=moneyTotalStyle;
    currentRow++;

    // Worker summary embedded in the same workbook, not mixed into the daily grid.
    dailyAOA.push(new Array(totalCols).fill(''));
    currentRow++;
    const summaryStart = currentRow;
    dailyAOA.push(['ملخص العمال', '', 'إجمالي الأيام', 'اليومية', 'إجمالي اليوميات']);
    for (let c=0;c<5;c++) dailyStyles[XLSX.utils.encode_cell({r:currentRow,c})]=headerStyle;
    currentRow++;
    activeWorkers.forEach(w=>{
      const rr = new Array(5).fill('');
      rr[0] = w.name || 'عامل';
      rr[1] = w.profession || 'عامل';
      rr[2] = Number((workerDays.get(w.id)||0).toFixed(2));
      rr[3] = moneyOrNull(w.rate) ?? 0;
      rr[4] = Number((workerWages.get(w.id)||0).toFixed(2));
      dailyAOA.push(rr);
      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:0})]=cellStyle;
      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:1})]=cellStyle;
      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:2})]=dayStyle;
      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:3})]=moneyStyle;
      dailyStyles[XLSX.utils.encode_cell({r:currentRow,c:4})]=moneyStyle;
      currentRow++;
    });
    const wsDaily = XLSX.utils.aoa_to_sheet(dailyAOA);
    applyCellStyles(wsDaily, dailyStyles);
    setSheetMeta(wsDaily, [14,16,22,18,...activeWorkers.map(()=>12),20], dailyMerges);

    // ------------------------------
    // SHEET 2: Entitlements (same data source as the UI)
    // ------------------------------
    const entitlementRows = getEntitlementRows();
    const entAOA = [
      ['مستحقات العمال'],
      [`الفترة: ${startDateFormatted} حتى ${endDateFormatted}`, `النطاق: ${siteName}`],
      ['العامل','المهنة','إجمالي الأيام','إجمالي اليوميات','حافز / إضافي','سلف','صافي المستحق','عدد الملاحظات']
    ];
    const entStyles = {};
    entStyles['A1'] = titleStyle;
    entAOA[0] = ['مستحقات العمال'];
    const entMerges = [{s:{r:0,c:0},e:{r:0,c:7}}];
    for(let c=0;c<8;c++) entStyles[XLSX.utils.encode_cell({r:2,c})]=headerStyle;
    entitlementRows.forEach((item, idx)=>{
      entAOA.push([
        item.workerName,
        item.profession,
        item.days,
        item.wages,
        item.bonus,
        item.advance,
        item.net,
        item.notes.length
      ]);
      const r=3+idx;
      entStyles[XLSX.utils.encode_cell({r,c:0})]=cellStyle;
      entStyles[XLSX.utils.encode_cell({r,c:1})]=cellStyle;
      entStyles[XLSX.utils.encode_cell({r,c:2})]=dayStyle;
      entStyles[XLSX.utils.encode_cell({r,c:3})]=moneyStyle;
      entStyles[XLSX.utils.encode_cell({r,c:4})]=moneyStyle;
      entStyles[XLSX.utils.encode_cell({r,c:5})]=moneyStyle;
      entStyles[XLSX.utils.encode_cell({r,c:6})]=moneyStyle;
      entStyles[XLSX.utils.encode_cell({r,c:7})]=intStyle;
    });
    const et = getEntitlementTotals();
    entAOA.push(['الإجمالي الكلي','',et.days,et.wages,et.bonus,et.advance,et.net,entitlementRows.reduce((s,x)=>s+x.notes.length,0)]);
    const tr=3+entitlementRows.length;
    for(let c=0;c<8;c++) entStyles[XLSX.utils.encode_cell({r:tr,c})]=moneyTotalStyle;
    entStyles[XLSX.utils.encode_cell({r:tr,c:2})]=dayStyle;
    entStyles[XLSX.utils.encode_cell({r:tr,c:7})]=intStyle;
    const wsEnt = XLSX.utils.aoa_to_sheet(entAOA);
    applyCellStyles(wsEnt, entStyles);
    setSheetMeta(wsEnt, [24,20,14,18,16,16,20,14], entMerges);

    // ------------------------------
    // SHEET 3: Financial Summary
    // ------------------------------
    const ft = computeFinancialTotals();
    const expensesInput = document.getElementById('input-expenses') || document.getElementById('expAmount');
    const otherExpensesInput = document.getElementById('input-other-expenses');
    const companyPaymentsInput = document.getElementById('input-company-payments') || document.getElementById('cpAmount');
    const parseOverride = (raw, fallback) => {
      if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
      const p = parseStrictNumber(raw);
      if (!p.ok || p.value < 0) {
        showToast('قيمة مالية غير صالحة في حقول ملخص التصدير. أدخل رقماً صالحاً فقط.', 'error');
        return null;
      }
      return p.value;
    };
    const expenses = parseOverride(expensesInput?.value, ft.totalExpenses);
    if (expenses === null) return;
    const otherExpenses = parseOverride(otherExpensesInput?.value, 0);
    if (otherExpenses === null) return;
    const companyPayments = parseOverride(companyPaymentsInput?.value, ft.totalPayments);
    if (companyPayments === null) return;
    const workerWageTotal = et.wages;
    const workerBonusTotal = et.bonus;
    const grandExpenses = workerWageTotal + workerBonusTotal + expenses + otherExpenses;
    const netProfit = companyPayments - grandExpenses;
    const finAOA = [
      ['الملخص المالي'],
      [`الفترة: ${startDateFormatted} حتى ${endDateFormatted}`, `النطاق: ${siteName}`],
      ['البند','القيمة'],
      ['إجمالي يوميات العمال', workerWageTotal],
      ['إجمالي حوافز العمال', workerBonusTotal],
      ['مصاريف الموقع', expenses],
      ['مصاريف أخرى', otherExpenses],
      ['إجمالي المصروفات', grandExpenses],
      ['إجمالي الدفعات من الشركة', companyPayments],
      ['صافي الربح / المتبقي', netProfit]
    ];
    const finStyles={'A1':titleStyle};
    for(let c=0;c<2;c++) finStyles[XLSX.utils.encode_cell({r:2,c})]=headerStyle;
    for(let r=3;r<finAOA.length;r++){ finStyles[`A${r+1}`]=cellStyle; finStyles[`B${r+1}`]=moneyStyle; }
    finStyles[`A8`]=totalStyle; finStyles[`B8`]=moneyTotalStyle;
    finStyles[`A10`]=totalStyle; finStyles[`B10`]=moneyTotalStyle;
    const wsFin=XLSX.utils.aoa_to_sheet(finAOA);
    applyCellStyles(wsFin, finStyles);
    setSheetMeta(wsFin,[30,22],[{s:{r:0,c:0},e:{r:0,c:1}},{s:{r:1,c:0},e:{r:1,c:1}}]);

    const wb = XLSX.utils.book_new();
    // Rebuild workbook in the intended order; wsDaily/wsEnt/wsFin are already constructed.
    XLSX.utils.book_append_sheet(wb, wsDaily, 'كشف الحصر');
    XLSX.utils.book_append_sheet(wb, wsEnt, 'مستحقات العمال');
    XLSX.utils.book_append_sheet(wb, wsFin, 'الملخص المالي');

    const bytes = XLSX.write(wb, { bookType:'xlsx', type:'array', compression:true });
    const filename = `الحصر_المالي_${getTodayDateString()}.xlsx`;
    const arr = new Uint8Array(bytes);
    if (!(await exportBinaryFileNative(filename, arr, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))) {
      downloadBlobFallback(new Blob([arr], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), filename);
    }
    showToast('تم تصدير ملف Excel بنجاح');
  } catch (err) {
    console.error('Excel Export Error:', err);
    showToast('حدث خطأ أثناء تصدير Excel', 'error');
  }
}

let pdfExportBusy = false;
async function exportToPDF() {
  const stateErrors = validateState(state);
  if (stateErrors.length) {
    showToast('تعذر التصدير: ' + stateErrors.slice(0, 3).join(' | '), 'error');
    return;
  }

  if (pdfExportBusy) return;
  pdfExportBusy = true;
  let pdfWrapper = null;
  try {
    showToast('جاري تجهيز تقرير PDF للجدول بالكامل...', 'info');

    const original = document.getElementById('excelPrintContainer');
    if (!original) {
      showToast('جدول الحصر غير موجود', 'error');
      pdfExportBusy = false;
      return;
    }

    // The live matrix is a scroll viewport. For PDF we must capture its
    // COMPLETE scroll area in both directions, not just the visible 1400px
    // viewport. This is critical when the report has many worker columns.
    const sourceMatrixViewport = original.querySelector('#matrixScrollViewport, .matrix-scroll-container');
    const sourceMatrixTable = sourceMatrixViewport ? sourceMatrixViewport.querySelector('table') : null;
    const fullMatrixWidth = Math.max(
      sourceMatrixViewport ? sourceMatrixViewport.scrollWidth : 0,
      sourceMatrixTable ? sourceMatrixTable.scrollWidth : 0,
      1
    );
    // PDF geometry: keep the full-width table centered inside equal side insets.
    const pdfSideInsetPx = 12;
    const pdfCloneWidth = fullMatrixWidth + (pdfSideInsetPx * 2);
    const fullMatrixHeight = Math.max(
      sourceMatrixViewport ? sourceMatrixViewport.scrollHeight : 0,
      sourceMatrixTable ? sourceMatrixTable.scrollHeight : 0
    );

    // 1. Clone the report.
    const clone = original.cloneNode(true);
    clone.classList.remove('excel-container-fullscreen');
    Object.assign(clone.style, {
      position: 'relative',
      width: `${pdfCloneWidth}px`,
      height: 'auto',
      minHeight: '0',
      maxHeight: 'none',
      overflow: 'visible',
      transform: 'none',
      boxSizing: 'border-box',
      padding: '12px',
      margin: '0'
    });

    // Mount off-screen so browser layout is fully resolved before rasterization.
    pdfWrapper = document.createElement('div');
    Object.assign(pdfWrapper.style, {
      position: 'absolute',
      left: '-100000px',
      top: '0',
      width: `${pdfCloneWidth}px`,
      height: 'auto',
      minHeight: '1px',
      background: '#ffffff',
      padding: '0',
      margin: '0',
      overflow: 'visible',
      zIndex: '-1'
    });
    pdfWrapper.appendChild(clone);
    document.body.appendChild(pdfWrapper);

    // 2. Remove interactive controls.
    clone.querySelectorAll('.no-print, #fullscreenControlBar, button').forEach(el => el.remove());

    // 3. Make printable sheet header visible.
    const printHeader = clone.querySelector('.print\\:block');
    if (printHeader) {
      printHeader.classList.remove('hidden', 'print:block');
      printHeader.style.display = 'block';
    }

    const startDateInput = document.getElementById('period-start') || document.getElementById('periodStartDate');
    const endDateInput = document.getElementById('period-end') || document.getElementById('periodEndDate');
    const startStr = (startDateInput && startDateInput.value) ? startDateInput.value : (state.period ? state.period.startDate : '');
    const endStr = (endDateInput && endDateInput.value) ? endDateInput.value : (state.period ? state.period.endDate : '');
    const rangeText = clone.querySelector('#printPeriodRangeText');
    if (rangeText) {
      rangeText.innerText = `فترة الحصر: من ${formatDateArabic(startStr) || startStr} حتى ${formatDateArabic(endStr) || endStr}`;
    }

    // 4. Replace inputs/selects with static text matching the live values.
    const origInputs = original.querySelectorAll('input, select');
    const cloneInputs = clone.querySelectorAll('input, select');
    cloneInputs.forEach((clonedEl, idx) => {
      const origEl = origInputs[idx];
      if (!origEl) return;
      let textVal = '';
      if (origEl.tagName === 'SELECT') {
        textVal = origEl.options && origEl.selectedIndex >= 0 ? origEl.options[origEl.selectedIndex].text : origEl.value;
      } else {
        textVal = origEl.value || '';
      }
      const span = document.createElement('span');
      span.textContent = textVal;
      span.className = 'font-bold text-slate-800 text-xs px-1 inline-block';
      if (clonedEl.type === 'date') {
        span.classList.add('matrix-pdf-date-value');
        span.setAttribute('data-pdf-date', textVal || '');
      }
      if (clonedEl.parentNode) clonedEl.parentNode.replaceChild(span, clonedEl);
    });

    // 5. Expand every scrollable ancestor in the clone. Also force the
    // matrix viewport to the FULL live scroll width, so 20+ worker columns
    // are captured instead of stopping at the visible viewport.
    const scrollContainers = clone.querySelectorAll(
      '.matrix-scroll-container, #matrixScrollViewport, .overflow-auto, .overflow-x-auto, .overflow-y-auto'
    );
    scrollContainers.forEach(sc => {
      sc.style.setProperty('max-height', 'none', 'important');
      sc.style.setProperty('min-height', '0', 'important');
      sc.style.setProperty('overflow', 'visible', 'important');
      sc.style.setProperty('position', 'static', 'important');
      sc.style.setProperty('flex', 'none', 'important');
      sc.style.setProperty('box-shadow', 'none', 'important');
      sc.style.setProperty('border', 'none', 'important');
      sc.style.setProperty('width', `${fullMatrixWidth}px`, 'important');
      sc.style.setProperty('margin-left', 'auto', 'important');
      sc.style.setProperty('margin-right', 'auto', 'important');
      sc.style.setProperty('height', 'auto', 'important');
      sc.style.setProperty('max-width', 'none', 'important');
    });

    const clonedMatrixViewport = clone.querySelector('#matrixScrollViewport, .matrix-scroll-container');
    const clonedMatrixZoomWrapper = clone.querySelector('#matrixZoomWrapper, .matrix-zoom-wrapper');
    const clonedMatrixTable = clone.querySelector('#matrixScrollViewport table, .matrix-scroll-container table');
    if (clonedMatrixViewport) {
      clonedMatrixViewport.style.setProperty('width', `${fullMatrixWidth}px`, 'important');
      clonedMatrixViewport.style.setProperty('margin-left', 'auto', 'important');
      clonedMatrixViewport.style.setProperty('margin-right', 'auto', 'important');
      clonedMatrixViewport.style.setProperty('height', 'auto', 'important');
      clonedMatrixViewport.style.setProperty('max-height', 'none', 'important');
      clonedMatrixViewport.style.setProperty('overflow', 'visible', 'important');
    }
    if (clonedMatrixZoomWrapper) {
      clonedMatrixZoomWrapper.style.setProperty('transform', 'none', 'important');
      clonedMatrixZoomWrapper.style.setProperty('width', `${fullMatrixWidth}px`, 'important');
      clonedMatrixZoomWrapper.style.setProperty('margin-left', 'auto', 'important');
      clonedMatrixZoomWrapper.style.setProperty('margin-right', 'auto', 'important');
      clonedMatrixZoomWrapper.style.setProperty('min-width', '0', 'important');
      clonedMatrixZoomWrapper.style.setProperty('max-width', 'none', 'important');
    }
    if (clonedMatrixTable) {
      clonedMatrixTable.style.setProperty('width', `${fullMatrixWidth}px`, 'important');
      clonedMatrixTable.style.setProperty('min-width', `${fullMatrixWidth}px`, 'important');
      clonedMatrixTable.style.setProperty('height', 'auto', 'important');
      clonedMatrixTable.style.setProperty('min-height', '0', 'important');
      clonedMatrixTable.style.setProperty('max-height', 'none', 'important');
      clonedMatrixTable.style.setProperty('overflow', 'visible', 'important');
      // Sticky header/footer must become normal table flow in the PDF.
      clonedMatrixTable.querySelectorAll('thead, tfoot').forEach(group => {
        group.style.setProperty('position', 'static', 'important');
        group.style.setProperty('top', 'auto', 'important');
        group.style.setProperty('bottom', 'auto', 'important');
      });
    }

    // Neutralize fullscreen rules in the entire clone.
    clone.querySelectorAll('.excel-container-fullscreen').forEach(el => {
      el.classList.remove('excel-container-fullscreen');
      el.style.setProperty('height', 'auto', 'important');
      el.style.setProperty('max-height', 'none', 'important');
      el.style.setProperty('overflow', 'visible', 'important');
    });

    // Remove sticky/fixed positioning in the PDF clone. This prevents
    // sticky worker/day columns from overlapping after horizontal expansion.
    clone.querySelectorAll('.sticky, .sticky-col-1, .sticky-col-2, .sticky-col-3, th, td').forEach(el => {
      el.style.setProperty('position', 'static', 'important');
      el.style.setProperty('left', 'auto', 'important');
      el.style.setProperty('right', 'auto', 'important');
      el.style.setProperty('top', 'auto', 'important');
      el.style.setProperty('bottom', 'auto', 'important');
    });

    // PDF-only day/date rendering. Use regular cells to avoid html2canvas
    // rowspan bugs; the label is placed in the geometric middle row of the day.
    const dayCellClones = Array.from(clone.querySelectorAll('tbody td.sticky-col-1[data-pdf-day]'));
    dayCellClones.forEach(sourceCell => {
      const firstRow = sourceCell.parentElement;
      const rowSpanCount = Math.max(1, parseInt(sourceCell.getAttribute('rowspan') || '1', 10));
      const dayText = (sourceCell.getAttribute('data-pdf-day') || '').trim();
      const rawDate = (sourceCell.getAttribute('data-pdf-date') || '').trim();
      const dateText = rawDate ? (formatDateArabic(rawDate) || rawDate) : '';

      const workerRows = [firstRow];
      let cursor = firstRow.nextElementSibling;
      while (workerRows.length < rowSpanCount && cursor) {
        if (cursor.classList.contains('bg-emerald-50')) break;
        const blankDayCell = document.createElement('td');
        blankDayCell.className = sourceCell.className;
        blankDayCell.classList.add('matrix-pdf-day-cell');
        Object.assign(blankDayCell.style, {
          position: 'static',
          padding: '0',
          overflow: 'visible',
          boxSizing: 'border-box',
          verticalAlign: 'middle',
          background: '#ffffff',
          borderTop: '0',
          borderBottom: '0'
        });
        cursor.insertBefore(blankDayCell, cursor.firstChild);
        workerRows.push(cursor);
        cursor = cursor.nextElementSibling;
      }

      sourceCell.removeAttribute('rowspan');
      sourceCell.classList.add('matrix-pdf-day-cell');
      sourceCell.innerHTML = '';
      Object.assign(sourceCell.style, {
        position: 'static',
        padding: '0',
        overflow: 'visible',
        boxSizing: 'border-box',
        verticalAlign: 'middle',
        background: '#ffffff',
        borderBottom: '0'
      });

      workerRows.forEach((row, idx) => {
        const cell = row.querySelector('td.matrix-pdf-day-cell');
        if (!cell) return;
        Object.assign(cell.style, {
          textAlign: 'center',
          background: '#ffffff',
          borderLeft: '1px solid #e2e8f0',
          borderRight: '1px solid #e2e8f0',
          overflow: 'visible',
          verticalAlign: 'middle'
        });
        if (idx > 0) cell.style.borderTop = '0';
        if (idx < workerRows.length - 1) cell.style.borderBottom = '0';
        else cell.style.borderBottom = '1px solid #e2e8f0';
        cell.innerHTML = '';
      });

      const middleIndex = Math.floor((workerRows.length - 1) / 2);
      const labelCell = workerRows[middleIndex].querySelector('td.matrix-pdf-day-cell');
      if (labelCell) {
        const label = document.createElement('div');
        Object.assign(label.style, {
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          boxSizing: 'border-box',
          padding: '4px 3px',
          lineHeight: '1.25',
          textAlign: 'center',
          overflow: 'visible',
          fontFamily: 'Arial, "Noto Sans Arabic", sans-serif'
        });
        const dayLine = document.createElement('div');
        dayLine.textContent = dayText;
        Object.assign(dayLine.style, {
          fontSize: '10px',
          fontWeight: '900',
          lineHeight: '1.25',
          whiteSpace: 'nowrap',
          margin: '0'
        });
        label.appendChild(dayLine);
        if (dateText) {
          const dateLine = document.createElement('div');
          dateLine.textContent = dateText;
          Object.assign(dateLine.style, {
            fontSize: '8px',
            fontWeight: '800',
            lineHeight: '1.25',
            whiteSpace: 'nowrap',
            margin: '2px 0 0'
          });
          label.appendChild(dateLine);
        }
        labelCell.appendChild(label);
      }
    });

    // Final safety pass: no descendant may reintroduce a viewport clamp.
    clone.querySelectorAll('*').forEach(el => {
      const cs = window.getComputedStyle(el);
      const numericMaxH = parseFloat(cs.maxHeight);
      const numericMaxW = parseFloat(cs.maxWidth);
      if (Number.isFinite(numericMaxH) && numericMaxH > 0 && numericMaxH < Math.max(fullMatrixHeight, 1)) {
        el.style.setProperty('max-height', 'none', 'important');
      }
      if (Number.isFinite(numericMaxW) && numericMaxW > 0 && numericMaxW < fullMatrixWidth) {
        el.style.setProperty('max-width', 'none', 'important');
      }
    });

    // Force a layout read after all width/height changes.
    void clone.offsetWidth;
    void clone.offsetHeight;

    // html2canvas has practical browser canvas limits. Use the largest safe
    // scale that still keeps the COMPLETE report inside a ~12k px dimension.
    const estimatedW = Math.max(pdfCloneWidth, fullMatrixWidth, clone.scrollWidth || 0, 1);
    const estimatedH = Math.max(fullMatrixHeight, clone.scrollHeight || 0, 1);
    const rasterScale = Math.max(1, Math.min(3, 12000 / Math.max(estimatedW, estimatedH)));

    const canvas = await html2canvas(clone, {
      scale: rasterScale,
      useCORS: true,
      logging: false,
      windowWidth: Math.ceil(estimatedW),
      windowHeight: Math.ceil(estimatedH),
      backgroundColor: '#ffffff',
      imageTimeout: 0
    });

    if (document.body.contains(pdfWrapper)) document.body.removeChild(pdfWrapper);
    pdfWrapper = null;

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF('l', 'mm', 'a4', true);
    const pageW = 297;
    const pageH = 210;
    const margin = 4;
    const usableW = pageW - (margin * 2);
    const usableH = pageH - (margin * 2);
    const scaleToFit = Math.min(usableW / canvas.width, usableH / canvas.height);
    const drawW = canvas.width * scaleToFit;
    const drawH = canvas.height * scaleToFit;
    const offsetX = margin + ((usableW - drawW) / 2);
    const offsetY = margin + ((usableH - drawH) / 2);

    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', offsetX, offsetY, drawW, drawH, undefined, 'FAST');

    const filename = `الحصر_المالي_${getTodayDateString()}.pdf`;
    const pdfArrayBuffer = pdf.output('arraybuffer');
    const exportedNatively = await exportBinaryFileNative(filename, new Uint8Array(pdfArrayBuffer), 'application/pdf');
    if (!exportedNatively) pdf.save(filename);
    showToast('تم تصدير ملف PDF للجدول كاملاً بنجاح', 'success');
    pdfExportBusy = false;
  } catch (err) {
    if (pdfWrapper && document.body.contains(pdfWrapper)) document.body.removeChild(pdfWrapper);
    pdfWrapper = null;
    console.error('PDF Export Error:', err);
    const reason = err?.message ? `: ${err.message}` : '';
    showToast(`حدث خطأ أثناء تصدير PDF${reason}`, 'error');
    pdfExportBusy = false;
  }
}

// --- BACKUP & RESTORE ---
async function exportJSONBackup(customFilename, customToastMessage) {
  try {
    const filename = customFilename || `نسخة_احتياطية_مقاولات_${getTodayDateString()}.json`;
    const json = JSON.stringify(state, null, 2);
    const encoder = new TextEncoder();
    const bytes = encoder.encode(json);
    const exportedNatively = await exportBinaryFileNative(filename, bytes, 'application/json');

    if (!exportedNatively) {
      const blob = new Blob([bytes], { type: 'application/json;charset=utf-8' });
      downloadBlobFallback(blob, filename);
    }

    showToast(customToastMessage || 'تم تنزيل النسخة الاحتياطية بنجاح');
  } catch (err) {
    console.error('JSON Backup Export Error:', err);
    showToast('حدث خطأ أثناء إنشاء النسخة الاحتياطية', 'error');
  }
}

function importJSONBackup(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(evt) {
    try {
      const parsed = JSON.parse(evt.target.result);
      if (parsed && typeof parsed === 'object') {
        const previousState = state;
        const candidate = { ...state, ...parsed };
        // Normalize arrays before validation
        if (!Array.isArray(candidate.matrixRows)) candidate.matrixRows = [];
        if (!Array.isArray(candidate.workers)) candidate.workers = [];
        if (!Array.isArray(candidate.sites)) candidate.sites = state.sites;
        const validationErrors = validateState(candidate);
        if (validationErrors.length) {
          showToast('تعذر الاستيراد:\n' + validationErrors.slice(0, 5).join('\n'), 'error');
          return;
        }
        state = candidate;
        // Ensure note maps exist
        state.matrixRows.forEach(r => {
          if (!r.advanceNotes) r.advanceNotes = {};
          if (!r.bonusNotes) r.bonusNotes = {};
        });
        saveStateToStorage();
        closeModal('backupModal');
        switchAppTab(state.activeTab || 'matrix');
        renderAllViews();
        showToast('تم استيراد النسخة الاحتياطية بنجاح');
      }
    } catch (err) {
      showToast('ملف النسخة الاحتياطية غير صالح', 'error');
    }
  };
  reader.readAsText(file);
}

function confirmClearAllData() {
  showConfirmModal('مسح كافة البيانات', 'هل أنت تأكد بشكل قاطع من مسح وتفريغ كافة البيانات والسجلات بالكامل؟ لا يمكن التراجع عن هذا الإجراء!', () => {
    state = {
      activeTab: state.activeTab || 'workers',
      period: {
        startDate: getTodayDateString(),
        endDate: getTodayDateString()
      },
      workers: [],
      sites: [],
      teams: [],
      matrixRows: [],
      siteExpenses: [],
      companyPayments: [],
      masterWithdrawals: [],
      history: [],
      activeSiteFilter: 'ALL'
    };
    saveStateToStorage();
    renderAllViews();
    showToast('تم مسح وإعادة ضبط كافة البيانات بنجاح', 'success');
  });
}

// MODAL UTILITIES
function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
  if (id === 'historyModal' || id === 'backupModal') {
    syncAutoDeleteToggles();
  }
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}

// --- FULLSCREEN & TOUCH PINCH ZOOM LOGIC FOR MATRIX TABLE ---
let isMatrixFullScreen = false;
let matrixZoomScale = 1.0;
let initialPinchDist = null;
let initialZoomScale = 1.0;

function toggleMatrixFullScreen() {
  const container = document.getElementById('excelPrintContainer');
  const controlBar = document.getElementById('fullscreenControlBar');
  const btnIcon = document.getElementById('fullscreenBtnIcon');
  const btnText = document.getElementById('fullscreenBtnText');
  
  isMatrixFullScreen = !isMatrixFullScreen;

  if (isMatrixFullScreen) {
    container.classList.add('excel-container-fullscreen');
    if (controlBar) controlBar.classList.remove('hidden');
    if (btnIcon) btnIcon.className = 'fa-solid fa-compress text-xs';
    if (btnText) btnText.innerText = '';
    
    try {
      if (container.requestFullscreen && !document.fullscreenElement) {
        container.requestFullscreen().catch(() => {});
      }
    } catch(e) {}
  } else {
    container.classList.remove('excel-container-fullscreen');
    if (controlBar) controlBar.classList.add('hidden');
    if (btnIcon) btnIcon.className = 'fa-solid fa-expand text-xs';
    if (btnText) btnText.innerText = '';
    resetMatrixZoom();

    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch(e) {}
  }
}

function setMatrixZoom(newScale) {
  matrixZoomScale = Math.min(Math.max(newScale, 0.5), 3.0);
  const wrapper = document.getElementById('matrixZoomWrapper');
  const badge = document.getElementById('matrixZoomBadge');
  
  if (wrapper) {
    wrapper.style.transform = `scale(${matrixZoomScale})`;
  }
  if (badge) {
    badge.innerText = `${Math.round(matrixZoomScale * 100)}%`;
  }
}

function zoomMatrix(delta) {
  setMatrixZoom(matrixZoomScale + delta);
}

function resetMatrixZoom() {
  setMatrixZoom(1.0);
}

function setupPinchZoomListeners() {
  const viewport = document.getElementById('matrixScrollViewport');
  if (!viewport) return;

  viewport.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      initialPinchDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      initialZoomScale = matrixZoomScale;
    }
  }, { passive: true });

  viewport.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && initialPinchDist) {
      const currentDist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      if (initialPinchDist > 0) {
        const factor = currentDist / initialPinchDist;
        setMatrixZoom(initialZoomScale * factor);
      }
    }
  }, { passive: true });

  viewport.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) {
      initialPinchDist = null;
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupPinchZoomListeners();
});

// --- GLOBAL API FOR HTML onclick/onchange (Vite + Capacitor WebView) ---
// HTML uses inline handlers (onclick/onchange/onsubmit). After Vite build the script
// may run in a non-global scope; binding to window keeps Capacitor/Android working.
(function exposeAppApiToWindow() {
  if (typeof window === 'undefined') return;
  var api = {
    addMatrixRow: typeof addMatrixRow === "function" ? addMatrixRow : undefined,
    applyQuickTeamAssignment: typeof applyQuickTeamAssignment === "function" ? applyQuickTeamAssignment : undefined,
    changeWorkersLogDate: typeof changeWorkersLogDate === "function" ? changeWorkersLogDate : undefined,
    closeModal: typeof closeModal === "function" ? closeModal : undefined,
    confirmClearAllData: typeof confirmClearAllData === "function" ? confirmClearAllData : undefined,
    copyYesterdayWorkersLog: typeof copyYesterdayWorkersLog === "function" ? copyYesterdayWorkersLog : undefined,
    deleteCompanyPayment: typeof deleteCompanyPayment === "function" ? deleteCompanyPayment : undefined,
    deleteExpense: typeof deleteExpense === "function" ? deleteExpense : undefined,
    deleteMasterWithdrawal: typeof deleteMasterWithdrawal === "function" ? deleteMasterWithdrawal : undefined,
    deleteMatrixRow: typeof deleteMatrixRow === "function" ? deleteMatrixRow : undefined,
    deleteSite: typeof deleteSite === "function" ? deleteSite : undefined,
    deleteTeam: typeof deleteTeam === "function" ? deleteTeam : undefined,
    deleteWorker: typeof deleteWorker === "function" ? deleteWorker : undefined,
    exportEntitlementsToExcel: typeof exportEntitlementsToExcel === "function" ? exportEntitlementsToExcel : undefined,
    exportEntitlementsToPDF: typeof exportEntitlementsToPDF === "function" ? exportEntitlementsToPDF : undefined,
    exportJSONBackup: typeof exportJSONBackup === "function" ? exportJSONBackup : undefined,
    exportToExcel: typeof exportToExcel === "function" ? exportToExcel : undefined,
    exportToPDF: typeof exportToPDF === "function" ? exportToPDF : undefined,
    handleAddCompanyPayment: typeof handleAddCompanyPayment === "function" ? handleAddCompanyPayment : undefined,
    handleAddExpense: typeof handleAddExpense === "function" ? handleAddExpense : undefined,
    handleAddMasterWithdrawal: typeof handleAddMasterWithdrawal === "function" ? handleAddMasterWithdrawal : undefined,
    handleAddSite: typeof handleAddSite === "function" ? handleAddSite : undefined,
    handleAddTeam: typeof handleAddTeam === "function" ? handleAddTeam : undefined,
    handleAddWorker: typeof handleAddWorker === "function" ? handleAddWorker : undefined,
    importJSONBackup: typeof importJSONBackup === "function" ? importJSONBackup : undefined,
    onEntitlementSiteFilterChange: typeof onEntitlementSiteFilterChange === "function" ? onEntitlementSiteFilterChange : undefined,
    onSiteFilterChange: typeof onSiteFilterChange === "function" ? onSiteFilterChange : undefined,
    onWorkersLogDateChange: typeof onWorkersLogDateChange === "function" ? onWorkersLogDateChange : undefined,
    openCompanyPaymentModal: typeof openCompanyPaymentModal === "function" ? openCompanyPaymentModal : undefined,
    openExpenseModal: typeof openExpenseModal === "function" ? openExpenseModal : undefined,
    openHistoryModal: typeof openHistoryModal === "function" ? openHistoryModal : undefined,
    openMasterWithdrawalModal: typeof openMasterWithdrawalModal === "function" ? openMasterWithdrawalModal : undefined,
    openModal: typeof openModal === "function" ? openModal : undefined,
    openNewPeriod: typeof openNewPeriod === "function" ? openNewPeriod : undefined,
    openSitesModal: typeof openSitesModal === "function" ? openSitesModal : undefined,
    openTeamsModal: typeof openTeamsModal === "function" ? openTeamsModal : undefined,
    openWorkersModal: typeof openWorkersModal === "function" ? openWorkersModal : undefined,
    promptClosePeriod: typeof promptClosePeriod === "function" ? promptClosePeriod : undefined,
    promptOpenNewPeriodWithClose: typeof promptOpenNewPeriodWithClose === "function" ? promptOpenNewPeriodWithClose : undefined,
    renderMatrixTable: typeof renderMatrixTable === "function" ? renderMatrixTable : undefined,
    renderWorkersTab: typeof renderWorkersTab === "function" ? renderWorkersTab : undefined,
    resetMatrixZoom: typeof resetMatrixZoom === "function" ? resetMatrixZoom : undefined,
    saveAllWorkersDailyLogs: typeof saveAllWorkersDailyLogs === "function" ? saveAllWorkersDailyLogs : undefined,
    setWorkerAttendanceRatio: typeof setWorkerAttendanceRatio === "function" ? setWorkerAttendanceRatio : undefined,
    setWorkersLogDateToToday: typeof setWorkersLogDateToToday === "function" ? setWorkersLogDateToToday : undefined,
    showWorkerNotes: typeof showWorkerNotes === "function" ? showWorkerNotes : undefined,
    switchAppTab: typeof switchAppTab === "function" ? switchAppTab : undefined,
    toggleAutoDeleteOldArchives: typeof toggleAutoDeleteOldArchives === "function" ? toggleAutoDeleteOldArchives : undefined,
    toggleDarkTheme: typeof toggleDarkTheme === "function" ? toggleDarkTheme : undefined,
    toggleMatrixFullScreen: typeof toggleMatrixFullScreen === "function" ? toggleMatrixFullScreen : undefined,
    toggleTeamCollapse: typeof toggleTeamCollapse === "function" ? toggleTeamCollapse : undefined,
    toggleWorkersGrouping: typeof toggleWorkersGrouping === "function" ? toggleWorkersGrouping : undefined,
    updateMatrixCell: typeof updateMatrixCell === "function" ? updateMatrixCell : undefined,
    updateMatrixDateForGroup: typeof updateMatrixDateForGroup === "function" ? updateMatrixDateForGroup : undefined,
    updatePeriodDates: typeof updatePeriodDates === "function" ? updatePeriodDates : undefined,
    updateWorkerRate: typeof updateWorkerRate === "function" ? updateWorkerRate : undefined,
    updateWorkerTempLog: typeof updateWorkerTempLog === "function" ? updateWorkerTempLog : undefined,
    zoomMatrix: typeof zoomMatrix === "function" ? zoomMatrix : undefined,
  };
  for (var key in api) {
    if (Object.prototype.hasOwnProperty.call(api, key) && typeof api[key] === "function") {
      window[key] = api[key];
    }
  }
})();
