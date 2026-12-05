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
  return String(va���q�^