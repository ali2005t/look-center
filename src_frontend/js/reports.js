import { db } from "./firebase.js";
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
// استيراد Chart.js بشكل متوافق مع المتصفح
import 'https://cdn.jsdelivr.net/npm/chart.js';

// --- تعريف متغير allInvoices كمتغير عام في أعلى الملف ---
let allInvoices = [];

function filterInvoiceByDate(inv, period, dateVal, monthVal, yearVal, startDateVal, endDateVal) {
  if (!inv.date) return false;
  let d = inv.date;
  if (typeof d === "object" && d.toDate) d = d.toDate();
  else d = new Date(d);
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return false;
  if (period === "day" && dateVal) {
    const sel = new Date(dateVal);
    return d.getFullYear() === sel.getFullYear() && d.getMonth() === sel.getMonth() && d.getDate() === sel.getDate();
  }
  if (period === "month" && monthVal) {
    const [y, m] = monthVal.split("-");
    return d.getFullYear() === +y && d.getMonth() + 1 === +m;
  }
  if (period === "year" && yearVal) {
    return d.getFullYear() === +yearVal;
  }
  if (period === "custom") {
    const start = startDateVal ? new Date(`${startDateVal}T00:00:00`) : null;
    const end = endDateVal ? new Date(`${endDateVal}T23:59:59.999`) : null;
    if (start && d < start) return false;
    if (end && d > end) return false;
    return true;
  }
  return true;
}

// دالة تطبيع اسم الفرقة
function normalizeGrade(g) {
  if (!g) return 'الفرقة الأولى';
  g = g.trim();
  if (g === 'أولى' || g === 'الأولى' || g === '1' || g === 'الفرقة الاولي' || g === 'الفرقة الأولى' || g === 'اولي') return 'الفرقة الأولى';
  if (g === 'ثانية' || g === 'الثانية' || g === '2' || g === 'الفرقة الثانية') return 'الفرقة الثانية';
  if (g === 'ثالثة' || g === 'الثالثة' || g === '3' || g === 'الفرقة الثالثة') return 'الفرقة الثالثة';
  if (g === 'رابعة' || g === 'الرابعة' || g === '4' || g === 'الفرقة الرابعة') return 'الفرقة الرابعة';
  return g;
}

async function loadReports() {
  // جلب أسماء الفرق من localStorage أو القيم الافتراضية
  let grades = JSON.parse(localStorage.getItem('grades') || '["الفرقة الأولى","الفرقة الثانية","الفرقة الثالثة","الفرقة الرابعة"]');
  // تصحيح أي أخطاء إملائية شائعة في أسماء الفرق
  const allowedGrades = ['الفرقة الأولى','الفرقة الثانية','الفرقة الثالثة','الفرقة الرابعة'];
  grades = grades.map(g => {
    if (g.trim() === 'الفرقة الاياي' || g.trim() === 'الفرقة الاولي' || g.trim() === '' || g.trim() === 'اولي' || g.trim() === 'الأولي' || g.trim() === 'الأولى') return 'الفرقة الأولى';
    if (g.trim() === 'الفرقة الثانية' || g.trim() === 'الثانية') return 'الفرقة الثانية';
    if (g.trim() === 'الفرقة الثالثة' || g.trim() === 'الثالثة') return 'الفرقة الثالثة';
    if (g.trim() === 'الفرقة الرابعة' || g.trim() === 'الرابعة') return 'الفرقة الرابعة';
    return g;
  }).filter(g => allowedGrades.includes(g));
  // ضمان وجود "الفرقة الأولى" دائماً في الجدول
  if (!grades.includes('الفرقة الأولى')) grades.unshift('الفرقة الأولى');

  // جلب تفعيل خيار انتظام/انتساب
  let showStudyType = localStorage.getItem('showStudyType') === '1';

  // أرباح حسب النوع
  const byType = { 'كورسات': 0, 'ملازم': 0, 'محاضرات فردية': 0, 'ملازم فردية': 0 };
  // أرباح حسب الفرقة
  const byGrade = {};
  // توزيع انتظام/انتساب
  const byStudyType = {};
  // عدد الفواتير حسب النوع والفرقة
  const byInvoiceCount = {};
  grades.forEach(g => {
    byGrade[g] = {};
    byStudyType[g] = { 'انتظام': 0, 'انتساب': 0 };
    byInvoiceCount[g] = { 'كورسات': 0, 'ملازم': 0, 'محاضرات فردية': 0, 'ملازم فردية': 0 };
  });
  const period = document.getElementById('filter-period')?.value || 'all';
  const dateVal = document.getElementById('filter-date')?.value;
  const monthVal = document.getElementById('filter-month')?.value;
  const yearVal = document.getElementById('filter-year')?.value;
  const startDateVal = document.getElementById('filter-start-date')?.value;
  const endDateVal = document.getElementById('filter-end-date')?.value;
  const rangeError = document.getElementById('filter-range-error');
  if (period === 'custom') {
    if (!startDateVal || !endDateVal) {
      if (rangeError) {
        rangeError.textContent = 'حدد تاريخ البداية وتاريخ النهاية لعرض التقرير.';
        rangeError.hidden = false;
      }
      return;
    }
    if (startDateVal > endDateVal) {
      if (rangeError) {
        rangeError.textContent = 'تاريخ البداية يجب أن يكون قبل تاريخ النهاية أو مساويًا له.';
        rangeError.hidden = false;
      }
      return;
    }
  }
  if (rangeError) {
    rangeError.textContent = '';
    rangeError.hidden = true;
  }
  // جلب الفواتير العادية ومدفوعات بوابة الطلاب معًا.
  const [snapshot, portalPaymentsSnapshot, portalRegistrationsSnapshot, usersSnapshot] = await Promise.all([
    getDocs(collection(db, "invoices")),
    getDocs(collection(db, "studentPortalPayments")),
    getDocs(collection(db, "studentRegistrations")),
    getDocs(collection(db, "users"))
  ]);
  const portalRegistrations = new Map(portalRegistrationsSnapshot.docs.map(docSnap => [docSnap.id, docSnap.data()]));
  const userNames = new Map(usersSnapshot.docs.map(docSnap => {
    const user = docSnap.data();
    return [docSnap.id, user.username || user.fullname || user.email || docSnap.id];
  }));
  const portalReportInvoices = [];
  const recordedPortalRegistrations = new Set();
  const reportTypes = ['كورسات', 'ملازم', 'محاضرات فردية', 'ملازم فردية'];

  const addPortalReportInvoice = (payment, registration, date) => {
    const subscriptions = Array.isArray(registration?.selectedSubscriptions) ? registration.selectedSubscriptions : [];
    const validSubscriptions = subscriptions.filter(item => reportTypes.includes(item.type));
    const recipient = userNames.get(payment.agentId || registration?.agentId) || payment.agentId || registration?.agentId || '-';
    portalReportInvoices.push({
      id: payment.id || registration?.id || `portal-${date.getTime()}`,
      student: payment.studentName || registration?.studentName || '-',
      recipient,
      grade: registration?.grade || '-',
      studyType: registration?.studyType || '-',
      subType: validSubscriptions.map(item => item.type).filter((type, index, list) => list.indexOf(type) === index).join(' + ') || 'بيع من الموقع',
      items: validSubscriptions.length ? validSubscriptions : [{ name: 'بيع من الموقع', price: Number(payment.amount || registration?.paidAmount || 0) }],
      date,
      isPortalPayment: true
    });
  };
  snapshot.forEach(docSnap => {
    const inv = docSnap.data();
    if (inv.isVip === true) return;
    if (!filterInvoiceByDate(inv, period, dateVal, monthVal, yearVal, startDateVal, endDateVal)) return;
    // تطبيع اسم الفرقة
    const grade = normalizeGrade(inv.grade);
    // أرباح حسب النوع (يشمل فقط الأنواع الأربعة المعتمدة)
    if (inv.subType && inv.items && Array.isArray(inv.items)) {
      if (['كورسات','ملازم','محاضرات فردية','ملازم فردية'].includes(inv.subType)) {
        byType[inv.subType] = (byType[inv.subType]||0) + (inv.items||[]).reduce((sum,x)=>sum+(+x.price||0),0);
      }
    }
    // أرباح حسب الفرقة (يشمل فقط الفرق الأربع المعتمدة)
    if (['الفرقة الأولى','الفرقة الثانية','الفرقة الثالثة','الفرقة الرابعة'].includes(grade) && inv.subType && ['كورسات','ملازم','محاضرات فردية','ملازم فردية'].includes(inv.subType)) {
      // تأكد من تهيئة القيم الافتراضية
      if (!byGrade[grade]) byGrade[grade] = {};
      if (!byGrade[grade][inv.subType]) byGrade[grade][inv.subType] = 0;
      byGrade[grade][inv.subType] += (inv.items||[]).reduce((sum,x)=>sum+(+x.price||0),0);
    }
    // توزيع انتظام/انتساب (فقط إذا كانت الفرقة معتمدة)
    if (
      ['الفرقة الأولى','الفرقة الثانية','الفرقة الثالثة','الفرقة الرابعة'].includes(grade) &&
      inv.student && inv.student !== '-' && inv.student.trim() !== '' &&
      inv.studyType && (inv.studyType === 'انتظام' || inv.studyType === 'انتساب') &&
      byStudyType[grade] && byStudyType[grade][inv.studyType] !== undefined
    ) {
      byStudyType[grade][inv.studyType]++;
    }
    // عدد الفواتير حسب النوع والفرقة
    if (['الفرقة الأولى','الفرقة الثانية','الفرقة الثالثة','الفرقة الرابعة'].includes(grade) && inv.subType && ['كورسات','ملازم','محاضرات فردية','ملازم فردية'].includes(inv.subType)) {
      if (!byInvoiceCount[grade]) byInvoiceCount[grade] = { 'كورسات': 0, 'ملازم': 0, 'محاضرات فردية': 0, 'ملازم فردية': 0 };
      byInvoiceCount[grade][inv.subType]++;
    }
  });

  const addPortalMetrics = (payment, registration, date) => {
    if (!filterInvoiceByDate({ date }, period, dateVal, monthVal, yearVal, startDateVal, endDateVal)) return;
    const subscriptions = Array.isArray(registration?.selectedSubscriptions) ? registration.selectedSubscriptions : [];
    const validSubscriptions = subscriptions.filter(item => reportTypes.includes(item.type));
    const grade = normalizeGrade(registration?.grade);
    const types = [...new Set(validSubscriptions.map(item => item.type))];
    const paymentAmount = Number(payment.amount || registration?.paidAmount || 0);
    types.forEach(type => {
      const typeAmount = validSubscriptions.filter(item => item.type === type).reduce((sum, item) => sum + Number(item.price || 0), 0);
      const amount = typeAmount || (types.length === 1 ? paymentAmount : 0);
      byType[type] += amount;
      if (byGrade[grade] && byInvoiceCount[grade]) {
        byGrade[grade][type] = (byGrade[grade][type] || 0) + amount;
        byInvoiceCount[grade][type] = (byInvoiceCount[grade][type] || 0) + 1;
      }
      if (byStudyType[grade] && (registration?.studyType === 'انتظام' || registration?.studyType === 'انتساب')) {
        byStudyType[grade][registration.studyType]++;
      }
    });
    if (!types.length) byType['كورسات'] += paymentAmount;
  };

  portalPaymentsSnapshot.forEach(docSnap => {
    const payment = { id: docSnap.id, ...docSnap.data() };
    if (payment.registrationId && !portalRegistrations.has(payment.registrationId)) return;
    let paymentDate = payment.paidAt;
    if (paymentDate?.toDate) paymentDate = paymentDate.toDate();
    else if (paymentDate) paymentDate = new Date(paymentDate);
    if (!paymentDate || Number.isNaN(paymentDate.getTime())) return;
    const registration = portalRegistrations.get(payment.registrationId);
    if (payment.registrationId) recordedPortalRegistrations.add(payment.registrationId);
    addPortalMetrics(payment, registration, paymentDate);
    if (filterInvoiceByDate({ date: paymentDate }, period, dateVal, monthVal, yearVal, startDateVal, endDateVal)) addPortalReportInvoice(payment, registration, paymentDate);
  });

  portalRegistrationsSnapshot.forEach(docSnap => {
    const registration = { id: docSnap.id, ...docSnap.data() };
    if (recordedPortalRegistrations.has(registration.id) || registration.paymentStatus !== 'paid') return;
    let paidDate = registration.paidAt;
    if (paidDate?.toDate) paidDate = paidDate.toDate();
    else if (paidDate) paidDate = new Date(paidDate);
    if (!paidDate || Number.isNaN(paidDate.getTime())) return;
    const payment = { id: registration.id, agentId: registration.agentId, studentName: registration.studentName, amount: registration.paidAmount };
    addPortalMetrics(payment, registration, paidDate);
    if (filterInvoiceByDate({ date: paidDate }, period, dateVal, monthVal, yearVal, startDateVal, endDateVal)) addPortalReportInvoice(payment, registration, paidDate);
  });
  // تحديث مربعات الأرباح
  document.getElementById('profit-courses').textContent = (byType['كورسات']||0) + ' ج';
  document.getElementById('profit-notes').textContent = (byType['ملازم']||0) + ' ج';
  document.getElementById('profit-lectures').textContent = (byType['محاضرات فردية']||0) + ' ج';
  document.getElementById('profit-indiv-notes').textContent = (byType['ملازم فردية']||0) + ' ج';
  // تحديث الجدول الثاني (الأرباح لكل فرقة)
  const gradeTable = document.querySelectorAll('#reports-summary table')[0];
  const gradeRows = gradeTable.querySelectorAll('tbody tr');
  let types = ['كورسات','ملازم','محاضرات فردية','ملازم فردية'];
  grades.forEach((g,gi)=>{
    types.forEach((t,ti)=>{
      if (gradeRows[gi]) gradeRows[gi].children[ti+1].textContent = (byGrade[g][t]||0)+' ج';
    });
    // تحديث اسم الفرقة في الجدول
    if (gradeRows[gi]) gradeRows[gi].children[0].textContent = g;
  });
  // توزيع الطلاب انتظام/انتساب
  setTimeout(() => {
    const studyTable = document.querySelectorAll('#reports-summary table')[1];
    if (studyTable) {
      const studyRows = studyTable.querySelectorAll('tbody tr');
      grades.forEach((g,gi)=>{
        if (studyRows[gi]) {
          studyRows[gi].children[0].textContent = g;
          studyRows[gi].children[1].textContent = byStudyType[g]['انتظام']||0;
          studyRows[gi].children[2].textContent = byStudyType[g]['انتساب']||0;
        }
      });
    }
    // تحديث جدول عدد الفواتير
    const invoiceCountTable = document.querySelectorAll('#reports-summary table')[2];
    if (invoiceCountTable) {
      const invoiceCountRows = invoiceCountTable.querySelectorAll('tbody tr');
      grades.forEach((g,gi)=>{
        if (invoiceCountRows[gi]) {
          const row = invoiceCountRows[gi];
          row.children[0].textContent = g;
          row.children[1].textContent = (byInvoiceCount[g]['كورسات']||0);
          row.children[2].textContent = (byInvoiceCount[g]['ملازم']||0);
          row.children[3].textContent = (byInvoiceCount[g]['ملازم فردية']||0);
          row.children[4].textContent = (byInvoiceCount[g]['محاضرات فردية']||0);
          const total = (byInvoiceCount[g]['كورسات']||0) + (byInvoiceCount[g]['ملازم']||0) + (byInvoiceCount[g]['ملازم فردية']||0) + (byInvoiceCount[g]['محاضرات فردية']||0);
          row.children[5].textContent = total;
        }
      });
    }
  }, 0);

  // رسم بياني للأرباح حسب النوع
  const ctx = document.getElementById('reports-chart-canvas');
  if (ctx) {
    if (window.reportsChart) window.reportsChart.destroy();
    window.reportsChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['كورسات', 'ملازم', 'محاضرات فردية', 'ملازم فردية'],
        datasets: [{
          label: 'إجمالي الأرباح (جنيه)',
          data: [byType['كورسات'], byType['ملازم'], byType['محاضرات فردية'], byType['ملازم فردية']],
          backgroundColor: ['#1976d2', '#43a047', '#fbc02d', '#8e24aa'],
          borderRadius: 12,
          borderWidth: 2,
          borderColor: '#fff',
          hoverBackgroundColor: ['#0d47a1', '#2e7d32', '#f9a825', '#6a1b9a'],
          shadowOffsetX: 2,
          shadowOffsetY: 2,
          shadowBlur: 8,
          shadowColor: 'rgba(25, 118, 210, 0.15)'
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { display: false },
          title: { display: true, text: 'الأرباح حسب النوع', font: { size: 22, weight: 'bold' } },
          tooltip: { enabled: true, backgroundColor: '#fff', titleColor: '#1976d2', bodyColor: '#333', borderColor: '#1976d2', borderWidth: 1 }
        },
        scales: {
          y: { beginAtZero: true, grid: { color: '#e3eaf2' }, ticks: { color: '#1976d2', font: { size: 15 } } },
          x: { grid: { display: false }, ticks: { color: '#333', font: { size: 15 } } }
        }
      }
    });
  }

  // رسم بياني دائري لنسبة أرباح كل نوع
  const pieCtx = document.getElementById('reports-pie-canvas');
  if (pieCtx) {
    if (window.reportsPieChart) window.reportsPieChart.destroy();
    window.reportsPieChart = new Chart(pieCtx, {
      type: 'pie',
      data: {
        labels: ['كورسات', 'ملازم', 'محاضرات فردية', 'ملازم فردية'],
        datasets: [{
          data: [byType['كورسات'], byType['ملازم'], byType['محاضرات فردية'], byType['ملازم فردية']],
          backgroundColor: ['#1976d2', '#43a047', '#fbc02d', '#8e24aa'],
          borderColor: '#fff',
          borderWidth: 2,
          hoverOffset: 16
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { position: 'bottom', labels: { color: '#1976d2', font: { size: 16, weight: 'bold' } } },
          title: { display: true, text: 'نسبة أرباح كل نوع', font: { size: 22, weight: 'bold' } },
          tooltip: { enabled: true, backgroundColor: '#fff', titleColor: '#1976d2', bodyColor: '#333', borderColor: '#1976d2', borderWidth: 1 }
        }
      }
    });
  }

  // رسم بياني خطي لتطور الأرباح عبر الشهور
  const lineCtx = document.getElementById('reports-line-canvas');
  if (lineCtx) {
    if (window.reportsLineChart) window.reportsLineChart.destroy();
    const monthlyTotals = new Map();
    const currentYear = new Date().getFullYear();
    const trendInvoices = [
      ...snapshot.docs
        .map(docSnap => docSnap.data())
        .filter(inv => filterInvoiceByDate(inv, period, dateVal, monthVal, yearVal, startDateVal, endDateVal)),
      ...portalReportInvoices
    ];
    trendInvoices.forEach(inv => {
      let d = inv.date;
      if (d?.toDate) d = d.toDate();
      else d = new Date(d);
      if (!(d instanceof Date) || Number.isNaN(d.getTime())) return;
      if (period === 'all' && d.getFullYear() !== currentYear) return;
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthlyTotals.set(monthKey, (monthlyTotals.get(monthKey) || 0) +
        invoiceCollectionAmount(inv));
    });
    const monthKeys = [...monthlyTotals.keys()].sort();
    const monthLabels = monthKeys.map(monthKey => {
      const [year, month] = monthKey.split('-').map(Number);
      return new Date(year, month - 1, 1).toLocaleDateString('ar-EG', { month: 'short', year: 'numeric' });
    });
    const chartTitle = period === 'all'
      ? `تطور الأرباح خلال ${currentYear}`
      : 'تطور الأرباح شهريًا للفترة المحددة';
    window.reportsLineChart = new Chart(lineCtx, {
      type: 'line',
      data: {
        labels: monthLabels,
        datasets: [{
          label: 'إجمالي الأرباح (جنيه)',
          data: monthKeys.map(monthKey => monthlyTotals.get(monthKey)),
          borderColor: '#1976d2',
          backgroundColor: 'rgba(25, 118, 210, 0.10)',
          tension: 0.4,
          fill: true,
          pointBackgroundColor: '#fff',
          pointBorderColor: '#1976d2',
          pointRadius: 6,
          pointHoverRadius: 10,
          borderWidth: 3,
          shadowOffsetX: 2,
          shadowOffsetY: 2,
          shadowBlur: 8,
          shadowColor: 'rgba(25, 118, 210, 0.10)'
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { display: false },
          title: { display: true, text: chartTitle, font: { size: 22, weight: 'bold' } },
          tooltip: { enabled: true, backgroundColor: '#fff', titleColor: '#1976d2', bodyColor: '#333', borderColor: '#1976d2', borderWidth: 1 }
        },
        scales: {
          y: { beginAtZero: true, grid: { color: '#e3eaf2' }, ticks: { color: '#1976d2', font: { size: 15 } } },
          x: { grid: { display: false }, ticks: { color: '#333', font: { size: 15 } } }
        }
      }
    });
  }

  // رسم بياني للأرباح حسب الانتساب/الانتظام
  const barCtx = document.getElementById('reports-bar-canvas');
  if (barCtx) {
    if (window.reportsBarChart) window.reportsBarChart.destroy();
    const regular = grades.map(g=>byStudyType[g]['انتظام']);
    const affiliate = grades.map(g=>byStudyType[g]['انتساب']);
    window.reportsBarChart = new Chart(barCtx, {
      type: 'bar',
      data: {
        labels: grades,
        datasets: [
          { label: 'انتظام', data: regular, backgroundColor: '#1976d2', borderRadius: 10, borderWidth: 2, borderColor: '#fff', hoverBackgroundColor: '#0d47a1' },
          { label: 'انتساب', data: affiliate, backgroundColor: '#fbc02d', borderRadius: 10, borderWidth: 2, borderColor: '#fff', hoverBackgroundColor: '#f9a825' }
        ]
      },
      options: {
        responsive: true,
        plugins: {
          title: { display: true, text: 'عدد الاشتراكات حسب الانتساب/الانتظام', font: { size: 22, weight: 'bold' } },
          legend: { position: 'top', labels: { color: '#1976d2', font: { size: 16, weight: 'bold' } } },
          tooltip: { enabled: true, backgroundColor: '#fff', titleColor: '#1976d2', bodyColor: '#333', borderColor: '#1976d2', borderWidth: 1 }
        },
        scales: {
          y: { beginAtZero: true, grid: { color: '#e3eaf2' }, ticks: { color: '#1976d2', font: { size: 15 } } },
          x: { grid: { display: false }, ticks: { color: '#333', font: { size: 15 } } }
        }
      }
    });
  }

  // --- إحصائيات سريعة ---
  let invoiceCount = 0;
  let totalIncome = 0;
  allInvoices = [];
  snapshot.forEach(docSnap => {
    const inv = docSnap.data();
    if (inv.isVip === true) return;
    if (!filterInvoiceByDate(inv, period, dateVal, monthVal, yearVal, startDateVal, endDateVal)) return;
    allInvoices.push({ ...inv, _reportId: docSnap.id });
    invoiceCount++;
    if (inv.items && Array.isArray(inv.items)) {
      totalIncome += invoiceCollectionAmount(inv);
    }
  });
  portalReportInvoices.forEach(inv => {
    allInvoices.push(inv);
    invoiceCount++;
    totalIncome += (inv.items || []).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  });
  const offerInvoices = allInvoices.filter(invoice => invoice.offer);
  const offerSaleKey = invoice => invoice.offerSaleId || invoice._reportId || invoice.id
    || `${invoice.offer.id}:${invoice.phone || invoice.student}:${invoice.date}`;
  const offerSales = new Map(offerInvoices.map(invoice => [
    offerSaleKey(invoice),
    invoice
  ]));
  const groups = new Map();
  for (const invoice of offerInvoices) {
    const { id, name } = invoice.offer;
    const group = groups.get(id) || { name, count: 0, saleIds: new Set(), students: new Set(), collected: 0 };
    const saleId = offerSaleKey(invoice);
    if (!group.saleIds.has(saleId)) {
      group.saleIds.add(saleId);
      group.count++;
    }
    group.students.add(String(invoice.phone || invoice.student).replace(/\D/g, '') || invoice.student);
    group.collected += invoiceCollectionAmount(invoice);
    groups.set(id, group);
  }
  const directCourses = allInvoices.filter(invoice => !invoice.offer && invoice.subType === 'كورسات').length;
  const directBooklets = allInvoices.filter(invoice => !invoice.offer && invoice.subType === 'ملازم').length;
  const offerCollected = offerInvoices.reduce((sum, invoice) => sum + invoiceCollectionAmount(invoice), 0);
  const offerSaleCount = offerSales.size;
  const offerReport = document.getElementById('offer-report-summary');
  offerReport.textContent = 'عمليات بيع العروض ' + offerSaleCount +
    ' · تحصيل العروض ' + offerCollected.toFixed(2) + ' ج' +
    ' · كورسات منفردة ' + directCourses + ' · ملازم منفردة ' + directBooklets +
    ' · كورسات من العروض ' + offerSaleCount + ' · ملازم من العروض ' + offerSaleCount;
  const breakdown = document.getElementById('offer-report-breakdown');
  breakdown.replaceChildren(...Array.from(groups.values(), group => {
    const row = document.createElement('li');
    row.textContent = group.name + ' · ' + group.count + ' عملية عرض · ' + group.students.size + ' طالب · ' + group.collected.toFixed(2) + ' ج';
    return row;
  }));
  window.allInvoices = allInvoices;
  // تحديث الإحصائيات السريعة
  document.querySelector('.quick-stats .stat-box:nth-child(1) div').textContent = invoiceCount;
  document.querySelector('.quick-stats .stat-box:nth-child(2) div').textContent = totalIncome + ' ج';

  // تحديث جدول ملخص المستخدمين بعد جلب الفواتير
  if (typeof window.renderUserSummaryTable === 'function') {
    window.renderUserSummaryTable();
  }

  // --- تقرير حسب المستلم/الكاشير ---
  // استخراج جميع المستلمين
  const recipients = Array.from(new Set(allInvoices.map(inv => inv.recipient).filter(x => x && x !== '-')));
  const select = document.getElementById('report-recipient-select');
  if (select) {
    select.innerHTML = '<option value="">كل المستلمين</option>' + recipients.map(r => `<option value="${r}">${r}</option>`).join('');
  }
  // عرض جدول الفواتير حسب المستلم
  function renderRecipientTable() {
    const selected = select ? select.value : '';
    const filtered = selected ? allInvoices.filter(inv => inv.recipient === selected) : allInvoices;
    const tbody = document.querySelector('#recipient-report-table-box tbody');
    if (!tbody) return;
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#b3b3b3;">لا توجد بيانات</td></tr>';
    } else {
      tbody.innerHTML = filtered.map((inv,i) => `
        <tr>
          <td>${i+1}</td>
          <td>${inv.subType||'-'}</td>
          <td>${invoiceCollectionAmount(inv)} ج</td>
          <td>${inv.date && inv.date.toDate ? inv.date.toDate().toLocaleDateString() : (inv.date || '-')}</td>
        </tr>
      `).join('');
    }
    // تمت إزالة صف أرباح اليوم للمستلم نهائياً من الجدول الرئيسي
    // --- أرباح كل مستلم حسب اليوم (جدول منفصل) ---
    (() => {
      const today = new Date();
      const todayStr = today.toLocaleDateString();
      let profitsByRecipient = {};
      allInvoices.forEach(inv => {
        if (!inv.recipient || inv.recipient === '-') return;
        let d = inv.date;
        if (d && d.toDate) d = d.toDate();
        else d = new Date(d);
        if (d.toLocaleDateString() === todayStr) {
          if (!profitsByRecipient[inv.recipient]) profitsByRecipient[inv.recipient] = 0;
          profitsByRecipient[inv.recipient] += invoiceCollectionAmount(inv);
        }
      });
      const profitEntries = Object.entries(profitsByRecipient);
      let profitTable = '';
      if (profitEntries.length) {
        profitTable = `
          <div style="margin-top:18px;margin-bottom:8px;font-weight:bold;color:#1976d2;">جدول أرباح اليوم لكل مستلم (${todayStr})</div>
          <table class="report-table" style="width:100%;background:#e3f2fd;border-radius:10px;box-shadow:0 1px 8px #e3f2fd44;margin-bottom:12px;">
            <thead><tr><th>المستلم</th><th>أرباح اليوم</th></tr></thead>
            <tbody>
              ${profitEntries.map(([name, profit]) => `<tr><td>${name}</td><td>${profit} ج</td></tr>`).join('')}
            </tbody>
          </table>
        `;
      }
      // تعبئة القسم الجديد في الصفحة
      const todayProfitSection = document.getElementById('recipient-today-profit-section');
      if (todayProfitSection) todayProfitSection.innerHTML = profitTable;
    })();
    // --- أرباح كل مستلم لكل يوم (جدول منفصل) ---
    (() => {
      // تجميع أرباح كل مستلم لكل يوم
      let profitsByRecipientDay = {};
      // فلترة حسب التاريخ إذا تم اختياره
      const dateInput = document.getElementById('user-profit-date');
      let selectedDate = '';
      if(dateInput && dateInput.value) {
        selectedDate = new Date(dateInput.value).toLocaleDateString();
      }
      allInvoices.forEach(inv => {
        if (!inv.recipient || inv.recipient === '-') return;
        let d = inv.date;
        if (d && d.toDate) d = d.toDate();
        else d = new Date(d);
        const dayStr = d.toLocaleDateString();
        if(selectedDate && dayStr !== selectedDate) return;
        const key = inv.recipient + '||' + dayStr;
        if (!profitsByRecipientDay[key]) profitsByRecipientDay[key] = { name: inv.recipient, day: dayStr, profit: 0 };
        profitsByRecipientDay[key].profit += invoiceCollectionAmount(inv);
      });
      const profitEntries = Object.values(profitsByRecipientDay).sort((a,b)=>{
        // الأحدث أولاً
        if (a.day === b.day) return a.name.localeCompare(b.name);
        return new Date(b.day) - new Date(a.day);
      });
      let profitTable = '';
      if (profitEntries.length) {
        profitTable = `
          <div style="margin-top:18px;margin-bottom:8px;font-weight:bold;color:#1976d2;">جدول أرباح كل مستلم لكل يوم</div>
          <table class="report-table" style="width:100%;background:#e3f2fd;border-radius:10px;box-shadow:0 1px 8px #e3f2fd44;margin-bottom:12px;">
            <thead><tr><th>المستلم</th><th>التاريخ</th><th>إجمالي الأرباح</th></tr></thead>
            <tbody>
              ${profitEntries.map(e => `<tr><td>${e.name}</td><td>${e.day}</td><td>${e.profit} ج</td></tr>`).join('')}
            </tbody>
          </table>
        `;
      }
      // إزالة أي جدول أرباح يومي سابق
      const oldTable = tbody.parentElement.parentElement.querySelector('.report-table[style*="background:#e3f2fd"]:not([data-type="today"])');
      if (oldTable) oldTable.parentElement.removeChild(oldTable.previousElementSibling), oldTable.parentElement.removeChild(oldTable);
      // إضافة الجدول بعد جدول الفواتير
      if (profitTable) {
        tbody.parentElement.insertAdjacentHTML('afterend', profitTable);
      }
      // تفعيل الفلترة فقط عند الضغط على زر التأكيد
      const confirmBtn = document.getElementById('user-profit-date-confirm');
      if(confirmBtn) {
        confirmBtn.onclick = () => {
          loadReports();
        };
      }
    })();
  }
  if (select) {
    select.onchange = renderRecipientTable;
    renderRecipientTable();
  }
  // تفعيل تقرير طلاب التقسيط
  renderLateStudentsTable();

  // --- تعبئة جدول ربح كل مستلم (اليوم فقط) ---
  // --- تعبئة جدول ربح كل مستلم حسب الفلترة ---
  let profitsByRecipientPeriod = {};
  const periodSelect = document.getElementById('filter-period');
  let selectedPeriod = periodSelect ? periodSelect.value : 'all';
  const dateInput = document.getElementById('user-profit-date');
  let selectedDate = dateInput && dateInput.value ? new Date(dateInput.value) : null;
  allInvoices.forEach(inv => {
    if (!inv.recipient || inv.recipient === '-') return;
    let d = inv.date;
    if (d && d.toDate) d = d.toDate();
    else d = new Date(d);
    let match = false;
    if (selectedPeriod === 'day' && selectedDate) {
      match = d.getFullYear() === selectedDate.getFullYear() && d.getMonth() === selectedDate.getMonth() && d.getDate() === selectedDate.getDate();
    } else if (selectedPeriod === 'month' && selectedDate) {
      match = d.getFullYear() === selectedDate.getFullYear() && d.getMonth() === selectedDate.getMonth();
    } else if (selectedPeriod === 'year' && selectedDate) {
      match = d.getFullYear() === selectedDate.getFullYear();
    } else if (selectedPeriod === 'all' || !selectedDate) {
      match = true;
    }
    if (match) {
      profitsByRecipientPeriod[inv.recipient] = (profitsByRecipientPeriod[inv.recipient] || 0) + invoiceCollectionAmount(inv);
    }
  });
  const profitEntriesPeriod = Object.entries(profitsByRecipientPeriod).sort((a,b)=>b[1]-a[1]);
  const profitTbody = document.querySelector('#recipient-total-profit-table tbody');
  if (profitTbody) {
    if (!profitEntriesPeriod.length) {
      profitTbody.innerHTML = '<tr><td colspan="2" style="text-align:center;color:#b3b3b3;">لا توجد بيانات</td></tr>';
    } else {
      profitTbody.innerHTML = profitEntriesPeriod.map(([name, profit]) => `<tr><td>${name}</td><td>${profit} ج</td></tr>`).join('');
    }
  }
}

// --- تصدير التقارير إلى Excel ---
document.getElementById('export-excel-btn').onclick = function() {
  try {
    // جمع بيانات الأرباح حسب النوع
    const profitData = [
      {
        'نوع الاشتراك': 'كورسات',
        'الإجمالي': document.getElementById('profit-courses').textContent
      },
      {
        'نوع الاشتراك': 'ملازم',
        'الإجمالي': document.getElementById('profit-notes').textContent
      },
      {
        'نوع الاشتراك': 'محاضرات فردية',
        'الإجمالي': document.getElementById('profit-lectures').textContent
      },
      {
        'نوع الاشتراك': 'ملازم فردية',
        'الإجمالي': document.getElementById('profit-indiv-notes').textContent
      }
    ];
    // جمع بيانات الجدول الأول (الأرباح لكل فرقة)
    const gradeTable = document.querySelectorAll('#reports-summary table')[0];
    const gradeRows = gradeTable.querySelectorAll('tbody tr');
    const gradeData = [];
    gradeRows.forEach(row => {
      gradeData.push({
        'الفرقة': row.children[0].textContent,
        'كورسات': row.children[1].textContent,
        'ملازم': row.children[2].textContent,
        'محاضرات فردية': row.children[3].textContent,
        'ملازم فردية': row.children[4].textContent
      });
    });
    // جمع بيانات الجدول الثاني (انتظام/انتساب)
    const studyTable = document.querySelectorAll('#reports-summary table')[1];
    const studyRows = studyTable.querySelectorAll('tbody tr');
    const studyData = [];
    studyRows.forEach(row => {
      studyData.push({
        'الفرقة': row.children[0].textContent,
        'انتظام': row.children[1].textContent,
        'انتساب': row.children[2].textContent
      });
    });
    // إنشاء ملف Excel
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(profitData);
    XLSX.utils.book_append_sheet(wb, ws1, 'ملخص الأرباح');
    const ws2 = XLSX.utils.json_to_sheet(gradeData);
    XLSX.utils.book_append_sheet(wb, ws2, 'الأرباح حسب الفرقة');
    const ws3 = XLSX.utils.json_to_sheet(studyData);
    XLSX.utils.book_append_sheet(wb, ws3, 'انتظام-انتساب');
    XLSX.writeFile(wb, 'reports.xlsx');
    showNotification('تم تصدير التقارير إلى Excel بنجاح', 'success');
  } catch(e) {
    showNotification('حدث خطأ أثناء التصدير: '+e.message, 'error');
  }
};

window.addEventListener("DOMContentLoaded", () => {
  // إظهار حقول التاريخ المناسبة حسب الفلتر
  const periodSel = document.getElementById('filter-period');
  const dateInput = document.getElementById('filter-date');
  const monthInput = document.getElementById('filter-month');
  const yearInput = document.getElementById('filter-year');
  const customDateRange = document.getElementById('custom-date-range');
  const startDateInput = document.getElementById('filter-start-date');
  const endDateInput = document.getElementById('filter-end-date');
  const toLocalDateInputValue = date => {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 10);
  };
  function updateDateInputs() {
    if (!periodSel) return;
    dateInput.style.display = periodSel.value === 'day' ? '' : 'none';
    monthInput.style.display = periodSel.value === 'month' ? '' : 'none';
    yearInput.style.display = periodSel.value === 'year' ? '' : 'none';
    if (customDateRange) customDateRange.style.display = periodSel.value === 'custom' ? 'flex' : 'none';
    if (periodSel.value === 'custom') {
      const today = new Date();
      if (startDateInput && !startDateInput.value) {
        startDateInput.value = toLocalDateInputValue(new Date(today.getFullYear(), today.getMonth(), 1));
      }
      if (endDateInput && !endDateInput.value) endDateInput.value = toLocalDateInputValue(today);
    }
  }
  if (periodSel) {
    periodSel.addEventListener('change', () => {
      updateDateInputs();
      loadReports();
    });
  }
  if (dateInput) dateInput.addEventListener('change', loadReports);
  if (monthInput) monthInput.addEventListener('change', loadReports);
  if (yearInput) yearInput.addEventListener('input', loadReports);
  if (startDateInput) startDateInput.addEventListener('change', loadReports);
  if (endDateInput) endDateInput.addEventListener('change', loadReports);
  updateDateInputs();
  loadReports();

  // --- جدول ملخص المستخدمين ---
  const userDateInput = document.getElementById('summary-day');
  const userMonthInput = document.getElementById('summary-month');
  const refreshSummaryBtn = document.getElementById('refresh-summary-btn');
  if (userDateInput) userDateInput.addEventListener('change', () => window.renderUserSummaryTable?.());
  if (userMonthInput) userMonthInput.addEventListener('change', () => window.renderUserSummaryTable?.());
  if (refreshSummaryBtn) refreshSummaryBtn.addEventListener('click', () => window.renderUserSummaryTable?.());

  window.renderUserSummaryTable = function renderUserSummaryTable() {
    // استخراج جميع الفواتير من allInvoices
    if (!window.allInvoices) {
      const tbody = document.querySelector('#user-summary-table tbody');
      if (tbody) tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#b3b3b3;">جاري تحميل البيانات...</td></tr>';
      return;
    }
    const invoices = window.allInvoices;
    let filteredInvoices = invoices;
    if (userMonthInput && userMonthInput.value) {
      const [year, month] = userMonthInput.value.split('-').map(Number);
      filteredInvoices = invoices.filter(inv => {
        let d = inv.date;
        if (d && d.toDate) d = d.toDate();
        else d = new Date(d);
        return d.getFullYear() === year && d.getMonth() + 1 === month;
      });
    }
    if (userDateInput && userDateInput.value) {
      const day = Number(userDateInput.value);
      filteredInvoices = invoices.filter(inv => {
        let d = inv.date;
        if (d && d.toDate) d = d.toDate();
        else d = new Date(d);
        return d.getDate() === day;
      });
    }
    // استخراج جميع المستخدمين
    const users = Array.from(new Set(filteredInvoices.map(inv => inv.recipient).filter(x => x && x !== '-')));
    // حساب عدد الفواتير والربح الكلي لكل مستخدم
    const summary = users.map(user => {
      const userInvoices = filteredInvoices.filter(inv => inv.recipient === user);
      const totalProfit = userInvoices.reduce((sum, inv) => sum + invoiceCollectionAmount(inv), 0);
      return {
        name: user,
        count: userInvoices.length,
        profit: totalProfit
      };
    });
    // تعبئة الجدول
    const tbody = document.querySelector('#user-summary-table tbody');
    if (!tbody) return;
    if (!summary.length) {
      tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#b3b3b3;">لا توجد بيانات مطابقة للفلترة المختارة</td></tr>';
    } else {
      tbody.innerHTML = summary.map(u => `<tr><td>${u.name}</td><td>${u.count}</td><td>${u.profit} ج</td></tr>`).join('');
    }
  }
  // تحديث الجدول عند تحميل الصفحة
  renderUserSummaryTable();
  // زر تأكيد الفلترة
  const confirmBtn = document.getElementById('user-profit-date-confirm');
  if (confirmBtn) {
    confirmBtn.onclick = () => {
      loadReports();
    };
  }

  // تحديث أسماء الفرق في رؤوس الجداول عند تحميل الصفحة (في حال تغيرت)
  let grades = JSON.parse(localStorage.getItem('grades') || '["الفرقة الأولى","الفرقة الثانية","الفرقة الثالثة","الفرقة الرابعة"]');
  // تحديث رؤوس الجدول الأول
  const gradeTable = document.querySelectorAll('#reports-summary table')[0];
  if (gradeTable) {
    const gradeRows = gradeTable.querySelectorAll('tbody tr');
    grades.forEach((g,gi)=>{
      if (gradeRows[gi]) gradeRows[gi].children[0].textContent = g;
    });
  }
  // تحديث رؤوس الجدول الثاني
  const studyTable = document.querySelectorAll('#reports-summary table')[1];
  if (studyTable) {
    const studyRows = studyTable.querySelectorAll('tbody tr');
    grades.forEach((g,gi)=>{
      if (studyRows[gi]) studyRows[gi].children[0].textContent = g;
    });
  }
});

// --- جدول طلاب التقسيط ---
function renderLateStudentsTable() {
  const lateTableBody = document.querySelector('#late-students-table tbody');
  if (!lateTableBody) return;
  const lateInvoices = allInvoices.filter(inv => {
    const total = Number(inv.installment?.total ?? inv.installment?.amount ?? inv.subscriptionAmount
      ?? inv.vipFinalPrice ?? (inv.items || []).reduce((sum, item) => sum + (Number(item.price) || 0), 0)) || 0;
    const paid = Number(inv.installment?.paid ?? inv.installment?.paidAmount ?? inv.paidAmount ?? 0) || 0;
    const rawRemaining = inv.installment?.remaining;
    const remaining = rawRemaining !== undefined && rawRemaining !== null && rawRemaining !== ''
      ? Number(rawRemaining)
      : total - paid;
    return (inv.payment === '\u062a\u0642\u0633\u064a\u0637' || Boolean(inv.installment))
      && Number.isFinite(remaining) && remaining > 0;
  });
  if (!lateInvoices.length) {
    lateTableBody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#b3b3b3;">لا يوجد طلاب لديهم فواتير تقسيط</td></tr>';
    return;
  }
  lateTableBody.innerHTML = lateInvoices.map((inv,i) => `
    <tr>
      <td>${i+1}</td>
      <td>${inv.student||'-'}</td>
      <td>${inv.phone||'-'}</td>
      <td>${inv.subType||'-'}</td>
      <td>${inv.installment?.total || inv.installment?.amount || '-'}</td>
      <td>${inv.installment?.paid || inv.installment?.paidAmount || '-'}</td>
      <td>${inv.installment?.remaining || (inv.installment?.total || inv.installment?.amount ? ((+inv.installment?.total||+inv.installment?.amount||0) - (+inv.installment?.paid||+inv.installment?.paidAmount||0)) : '-') }</td>
    </tr>
  `).join('');
}
import { invoiceCollectionAmount } from './offer-accounting.mjs';
