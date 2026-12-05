import { auth, db } from './firebase.js';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { addDoc, collection, doc, getDocs, serverTimestamp, updateDoc } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

const form = document.getElementById('offer-form');
const { grade, offerName, courseId, bookletId, price, active } = form.elements;
const summary = document.getElementById('offer-price-summary');
const originalPrice = summary.querySelector('[data-offer-total]');
const finalPrice = summary.querySelector('[data-offer-price]');
const savings = summary.querySelector('[data-offer-saving]');
const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const formatPrice = amount => currency.format(amount) + ' ج';
const status = document.getElementById('offer-management-status');
const list = document.getElementById('offer-list');
const offerCollection = collection(db, 'offers');
let subscriptions = [];
let editingId = null;
let canManage = false;
let saving = false;

function renderPrice() {
  const original = [courseId.value, bookletId.value].reduce((total, id) =>
    total + (Number(subscriptions.find(item => item.id === id)?.price) || 0), 0);
  const hasComponents = Boolean(courseId.value && bookletId.value);
  const hasPrice = price.value !== '';
  originalPrice.textContent = hasComponents ? formatPrice(original) : '—';
  finalPrice.textContent = hasPrice ? formatPrice(Number(price.value)) : '—';
  savings.textContent = hasComponents && hasPrice && Number(price.value) <= original
    ? formatPrice(original - Number(price.value))
    : '—';
  return original;
}

function renderComponents() {
  for (const [field, type] of [[courseId, 'كورسات'], [bookletId, 'ملازم']]) {
    field.replaceChildren(new Option('اختر ' + type, ''));
    for (const item of subscriptions.filter(item => item.grade === grade.value && item.type === type)) {
      field.add(new Option(item.name + ' · ' + item.price + ' ج', item.id));
    }
  }
  renderPrice();
}

async function renderOffers() {
  const snapshot = await getDocs(offerCollection);
  list.replaceChildren();
  for (const offerDoc of snapshot.docs) {
    const offer = offerDoc.data();
    const row = document.createElement('li');
    const details = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = offer.name;
    const meta = document.createElement('small');
    meta.textContent = offer.grade + ' · ' + formatPrice(offer.price);
    details.append(name, meta);
    const badge = document.createElement('span');
    badge.className = 'offer-list-status';
    badge.classList.toggle('is-active', offer.active === true);
    badge.textContent = offer.active ? 'نشط' : 'متوقف';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'تعديل';
    edit.addEventListener('click', () => {
      if (saving) return;
      editingId = offerDoc.id;
      grade.value = offer.grade;
      renderComponents();
      offerName.value = offer.name;
      courseId.value = offer.courseId;
      bookletId.value = offer.bookletId;
      price.value = offer.price;
      active.checked = offer.active === true;
      renderPrice();
      offerName.focus();
    });
    row.append(details, badge, edit);
    list.append(row);
  }
}

grade.addEventListener('change', renderComponents);
[courseId, bookletId, price].forEach(field => field.addEventListener('input', renderPrice));
form.addEventListener('reset', () => {
  editingId = null;
  queueMicrotask(renderComponents);
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!canManage || saving) return;
  const name = offerName.value.trim();
  const amount = Number(price.value);
  if (!name || !courseId.value || !bookletId.value || price.value === '' || !Number.isFinite(amount) || amount < 0 || amount > renderPrice()) {
    status.textContent = 'راجع المكونات والسعر. سعر العرض لازم يكون بين صفر والسعر الأصلي.';
    return;
  }
  const data = {
    name, grade: grade.value, courseId: courseId.value, bookletId: bookletId.value,
    price: amount, active: active.checked, updatedAt: serverTimestamp(), updatedBy: auth.currentUser.uid
  };
  saving = true;
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    if (editingId) await updateDoc(doc(offerCollection, editingId), data);
    else await addDoc(offerCollection, { ...data, createdAt: serverTimestamp() });
    form.reset();
    status.textContent = 'تم حفظ العرض.';
    try {
      await renderOffers();
    } catch (error) {
      console.error(error);
      status.textContent = 'تم حفظ العرض، وتعذر تحديث القائمة.';
    }
  } catch (error) {
    console.error(error);
    status.textContent = 'تعذر حفظ العرض. راجع الاتصال والصلاحيات.';
  } finally {
    saving = false;
    submit.disabled = false;
  }
});

onAuthStateChanged(auth, async user => {
  canManage = false;
  form.hidden = true;
  list.replaceChildren();
  status.textContent = 'جاري التحقق من صلاحية إدارة العروض…';
  if (!user?.email) {
    status.textContent = 'سجّل الدخول عشان تقدر تدير العروض.';
    return;
  }
  try {
    const users = await getDocs(collection(db, 'users'));
    if (auth.currentUser?.uid !== user.uid) return;
    const email = user.email.trim().toLowerCase();
    const profile = users.docs.find(item => String(item.data().email || '').trim().toLowerCase() === email)?.data();
    const allowed = profile && profile.active !== false &&
      (profile.type === 'مدير' || (Array.isArray(profile.permissions) && profile.permissions.includes('manage_offers')));
    if (!allowed) {
      status.textContent = 'إضافة العروض وتعديلها محتاجين صلاحية «إدارة العروض».';
      return;
    }
    const catalog = await getDocs(collection(db, 'subscriptions'));
    if (auth.currentUser?.uid !== user.uid) return;
    subscriptions = catalog.docs.map(item => ({ ...item.data(), id: item.id }));
    grade.replaceChildren(new Option('اختر الفرقة', ''), ...[...new Set(subscriptions.map(item => item.grade).filter(Boolean))].map(value => new Option(value, value)));
    renderComponents();
    canManage = true;
    form.hidden = false;
    status.textContent = '';
    await renderOffers();
  } catch (error) {
    console.error(error);
    status.textContent = 'تعذر تحميل العروض أو الاشتراكات.';
  }
});
