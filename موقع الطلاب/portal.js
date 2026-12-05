import { db } from '../src_frontend/js/firebase.js';
import { addDoc, collection, doc, getDoc, getDocs, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

const params = new URLSearchParams(window.location.search);
let agentId = params.get('agent');
const agentBanner = document.getElementById('agent-banner');
const form = document.getElementById('student-form');
const errorBox = document.getElementById('portal-error');
const successBox = document.getElementById('success-message');
const gradeSelect = document.getElementById('student-grade');
const optionsBox = document.getElementById('subscription-options');
const offersBox = document.getElementById('offer-options');
const totalBox = document.getElementById('selected-total');
let availableSubscriptions = [];
let availableOffers = [];
let offerLoadError = false;

function normalizePhone(value) {
  return String(value || '')
    .replace(/[٠-٩۰-۹]/g, digit => {
      const arabicIndic = '٠١٢٣٤٥٦٧٨٩'.indexOf(digit);
      return String(arabicIndic >= 0 ? arabicIndic : '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));
    })
    .replace(/\D/g, '');
}

function withTimeout(promise, label, timeoutMs = 12000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`انتهت مهلة الاتصال أثناء ${label}`)), timeoutMs))
  ]);
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  form.hidden = true;
}

function renderSubscriptionOptions() {
  const grade = gradeSelect.value;
  const matching = availableSubscriptions.filter(item => item.grade === grade && item.published !== false && (item.type === 'ملازم' || item.type === 'كورسات'));
  optionsBox.innerHTML = matching.length ? matching.map(item => `<label class="subscription-option"><span><input type="checkbox" value="${item.id}"> ${item.name} (${item.type})</span><strong class="subscription-price">${Number(item.price || 0).toFixed(2)} ج</strong></label>`).join('') : '<p>لا توجد اشتراكات منشورة لهذه الفرقة حاليًا.</p>';
  optionsBox.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
    if (input.checked) offersBox.querySelectorAll('input[type="radio"]').forEach(radio => { radio.checked = false; });
    updateTotal();
  }));
  renderOfferOptions();
}

function renderOfferOptions() {
  const grade = gradeSelect.value;
  const offers = availableOffers.filter(item => item.grade === grade && item.active === true);
  offersBox.replaceChildren();
  if (!grade) {
    offersBox.textContent = 'اختر الفرقة أولًا لعرض العروض المتاحة.';
    updateTotal();
    return;
  }
  if (offerLoadError) {
    offersBox.textContent = 'تعذر تحميل العروض. يمكنك اختيار اشتراك عادي أو تحديث الصفحة.';
    updateTotal();
    return;
  }
  if (!offers.length) {
    offersBox.textContent = 'لا توجد عروض متاحة لهذه الفرقة حاليًا.';
    updateTotal();
    return;
  }

  for (const offer of offers) {
    const course = availableSubscriptions.find(item => item.id === offer.courseId);
    const booklet = availableSubscriptions.find(item => item.id === offer.bookletId);
    if (!course || !booklet || course.grade !== grade || booklet.grade !== grade ||
        course.type !== 'كورسات' || booklet.type !== 'ملازم') continue;
    const originalPrice = Number(course.price || 0) + Number(booklet.price || 0);
    const offerPrice = Number(offer.price);
    if (!Number.isFinite(offerPrice) || offerPrice < 0 || offerPrice > originalPrice) continue;
    const label = document.createElement('label');
    label.className = 'subscription-option offer-option';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'student-offer';
    radio.value = offer.id;
    radio.addEventListener('change', () => {
      if (radio.checked) optionsBox.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = false; });
      updateTotal();
    });
    const description = document.createElement('span');
    description.className = 'offer-option-copy';
    const name = document.createElement('strong');
    name.textContent = offer.name || 'عرض اشتراك';
    const components = document.createElement('small');
    components.textContent = `${course.name} + ${booklet.name}`;
    description.append(name, components);
    const pricing = document.createElement('span');
    pricing.className = 'offer-option-price';
    const amount = document.createElement('strong');
    amount.textContent = `${offerPrice.toFixed(2)} ج`;
    pricing.append(amount);
    if (originalPrice > offerPrice) {
      const original = document.createElement('del');
      original.textContent = `${originalPrice.toFixed(2)} ج`;
      const saving = document.createElement('small');
      saving.textContent = `وفّر ${(originalPrice - offerPrice).toFixed(2)} ج`;
      pricing.append(original, saving);
    }
    label.append(radio, description, pricing);
    offersBox.append(label);
  }
  if (!offersBox.children.length) offersBox.textContent = 'لا توجد عروض صالحة لهذه الفرقة حاليًا.';
  updateTotal();
}

function updateTotal() {
  const selectedOfferId = offersBox.querySelector('input[type="radio"]:checked')?.value;
  const selectedOffer = availableOffers.find(item => item.id === selectedOfferId);
  if (selectedOffer) {
    totalBox.textContent = Number(selectedOffer.price || 0).toFixed(2);
    return;
  }
  const selected = [...optionsBox.querySelectorAll('input:checked')].map(input => input.value);
  const total = availableSubscriptions.filter(item => selected.includes(item.id)).reduce((sum, item) => sum + Number(item.price || 0), 0);
  totalBox.textContent = total.toFixed(2);
}

async function loadPortalOptions() {
  const [subscriptionsSnapshot, offersResult] = await Promise.all([
    withTimeout(getDocs(collection(db, 'subscriptions')), 'تحميل الاشتراكات'),
    withTimeout(getDocs(collection(db, 'offers')), 'تحميل العروض')
      .then(snapshot => ({ snapshot }))
      .catch(error => ({ error }))
  ]);
  availableSubscriptions = subscriptionsSnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  offerLoadError = Boolean(offersResult.error);
  if (offerLoadError) {
    console.error('تعذر تحميل عروض موقع الطلاب:', offersResult.error);
    availableOffers = [];
  } else {
    availableOffers = offersResult.snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  }
  renderSubscriptionOptions();
}

async function loadAgent() {
  if (!agentId) {
    // If the link does not contain an agent ID, proceed with a default placeholder.
    // This allows the registration form to work for testing or when the admin link is not set.
    console.warn('Agent ID missing in URL. Using default placeholder.');
    // You may set a default agent ID here if desired, e.g., a special "guest" agent.
    // For now we use a generic value.
    agentId = 'guest';
    // Proceed with a generic guest registration (no admin validation)
    agentBanner.textContent = 'تسجيل عام (بدون مسؤول)';
    await loadPortalOptions();
    form.hidden = false;
    return;
  }

  const agentSnapshot = await withTimeout(getDoc(doc(db, 'users', agentId)), 'التحقق من المسؤول');
  if (!agentSnapshot.exists()) {
    showError('هذا الرابط غير صالح أو لم يعد متاحًا.');
    return;
  }

  const agent = agentSnapshot.data();
  if (agent.active === false || agent.studentPortalEnabled === false) {
    showError('التسجيل متوقف حاليًا لهذا المسؤول.');
    return;
  }

    agentBanner.textContent = `كود المسؤول: ${agent.studentPortalCode || 'غير محدد'}`;
  await loadPortalOptions();
  form.hidden = false;
}

gradeSelect.addEventListener('change', renderSubscriptionOptions);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox.hidden = true;
  errorBox.textContent = '';
  const submitButton = form.querySelector('button');
  submitButton.disabled = true;
  submitButton.textContent = 'جاري التسجيل...';

  try {
    const selectedIds = [...optionsBox.querySelectorAll('input:checked')].map(input => input.value);
    const selectedOfferId = offersBox.querySelector('input[type="radio"]:checked')?.value;
    const selectedOffer = availableOffers.find(item => item.id === selectedOfferId && item.active === true && item.grade === gradeSelect.value);
    const selectedSubscriptions = selectedOffer
      ? [selectedOffer.courseId, selectedOffer.bookletId]
        .map(id => availableSubscriptions.find(item => item.id === id))
        .filter(item => item && (item.type === 'ملازم' || item.type === 'كورسات'))
        .map(item => ({ id: item.id, name: item.name, type: item.type, price: Number(item.price || 0) }))
      : availableSubscriptions.filter(item => selectedIds.includes(item.id) && (item.type === 'ملازم' || item.type === 'كورسات'))
        .map(item => ({ id: item.id, name: item.name, type: item.type, price: Number(item.price || 0) }));
    if (!selectedSubscriptions.length || (selectedOffer && selectedSubscriptions.length !== 2)) {
      errorBox.textContent = 'اختر اشتراكًا أو عرضًا صالحًا قبل الإرسال.';
      errorBox.hidden = false;
      submitButton.disabled = false;
      submitButton.textContent = 'إرسال البيانات';
      return;
    }
    const phone = document.getElementById('student-phone').value.trim();
    const phoneKey = normalizePhone(phone);
    if (!phoneKey) {
      errorBox.textContent = 'أدخل رقم هاتف صحيحًا.';
      errorBox.hidden = false;
      submitButton.disabled = false;
      submitButton.textContent = 'إرسال البيانات';
      return;
    }
    const requestedIds = new Set(selectedSubscriptions.map(item => item.id));
    const [registrationsSnapshot, vipRegistrationsSnapshot, invoicesSnapshot] = await Promise.all([
      withTimeout(getDocs(collection(db, 'studentRegistrations')), 'التحقق من تسجيلات الرقم'),
      withTimeout(getDocs(collection(db, 'vipRegistrations')), 'التحقق من اشتراكات الرقم'),
      withTimeout(getDocs(collection(db, 'invoices')), 'التحقق من الفواتير السابقة')
    ]);
    const duplicateNames = new Set();
    [registrationsSnapshot, vipRegistrationsSnapshot, invoicesSnapshot].forEach(snapshot => {
      snapshot.docs.forEach(existingDoc => {
        const existing = existingDoc.data();
        if (normalizePhone(existing.phone || existing.studentPhone) !== phoneKey) return;
        const existingItems = [existing.items, existing.selectedSubscriptions, existing.subscriptions, existing.selectedItems]
          .find(items => Array.isArray(items) && items.length) || [];
        existingItems.forEach(item => {
          const subscriptionId = item?.id || item?.subscriptionId;
          if (!requestedIds.has(subscriptionId)) return;
          const selected = selectedSubscriptions.find(subscription => subscription.id === subscriptionId);
          if (selected) duplicateNames.add(selected.name);
        });
      });
    });
    if (duplicateNames.size) {
      errorBox.textContent = `رقم الهاتف مسجل بالفعل في: ${[...duplicateNames].join('، ')}. يمكنك تسجيل اشتراك مختلف لهذا الرقم.`;
      errorBox.hidden = false;
      submitButton.disabled = false;
      submitButton.textContent = 'إرسال البيانات';
      return;
    }
    await addDoc(collection(db, 'studentRegistrations'), {
      agentId,
      studentName: document.getElementById('student-name').value.trim(),
      phone,
      grade: document.getElementById('student-grade').value,
      studyType: document.getElementById('study-type').value,
      selectedSubscriptions,
      ...(selectedOffer ? { offer: {
        id: selectedOffer.id,
        name: selectedOffer.name,
        price: Number(selectedOffer.price || 0),
        originalPrice: selectedSubscriptions.reduce((sum, item) => sum + item.price, 0),
        courseId: selectedOffer.courseId,
        bookletId: selectedOffer.bookletId
      } } : {}),
      requestedAmount: selectedOffer ? Number(selectedOffer.price || 0) : selectedSubscriptions.reduce((sum, item) => sum + item.price, 0),
      notes: document.getElementById('student-notes').value.trim(),
      paymentStatus: 'unpaid',
      source: 'student-portal',
      registeredAt: serverTimestamp()
    });
    form.hidden = true;
    successBox.hidden = false;
    agentBanner.textContent = 'تم التسجيل بنجاح';
  } catch (error) {
    console.error(error);
    errorBox.hidden = true;
    showError('تعذر حفظ البيانات الآن. حاول مرة أخرى.');
    submitButton.disabled = false;
    submitButton.textContent = 'إرسال البيانات';
  }
});

loadAgent().catch((error) => {
  console.error(error);
  const reason = error.code === 'permission-denied'
    ? 'صلاحيات Firebase تمنع الوصول إلى بيانات التسجيل.'
    : error.message || 'تعذر الاتصال بقاعدة البيانات.';
  showError(`تعذر التحقق من رابط التسجيل: ${reason}`);
});
