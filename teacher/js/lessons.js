import {
    db, collection, addDoc, getDocs, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, COMPONENTS, escapeHTML, getEmbedPreviewUrl
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');

const RESOURCE_TYPES = {
    pdf: { label: '📄 وثيقة / ملخص PDF', badge: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300' },
    video: { label: '▶️ فيديو تعليمي', badge: 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300' },
    slides: { label: '📊 عرض شرائح', badge: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300' },
    exam: { label: '🎓 فرض / امتحان إشهادي', badge: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300' },
    link: { label: '🔗 مورد رقمي / مرجع', badge: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' }
};

const TERM_LABELS = { '': 'غير محددة', s1: 'الدورة الأولى', s2: 'الدورة الثانية' };

let appRef = null;
let rootEl = null;

let lessons = [];
let classesByLevel = {};

let editingId = null;
let formState = {
    level: 'common-sci',
    limitToClasses: false,
    selectedClasses: new Set(),
    archiveLevel: 'all',
    archiveComponent: 'all'
};

export async function init(app, container) {
    appRef = app;
    rootEl = container;
    renderShell();
    bindEvents();
    await loadAllData();
}

export async function onShow(app, container) {
    appRef = app;
    rootEl = container;
    await loadAllData();
}

function renderShell() {
    const levelOptions = EDITABLE_LEVELS
        .map(([k, v]) => `<option value="${k}">${escapeHTML(v)}</option>`)
        .join('');
    const compOptions = COMPONENTS
        .map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`)
        .join('');
    const typeOptions = Object.entries(RESOURCE_TYPES)
        .map(([k, v]) => `<option value="${k}">${v.label}</option>`)
        .join('');

    rootEl.innerHTML = `
        <div class="space-y-6">
            <!-- نموذج إضافة / تعديل مورد في المكتبة -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
                <div class="flex items-center justify-between gap-3">
                    <h2 id="les-form-title" class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>📚</span><span>إضافة مورد إلى المكتبة الرقمية</span>
                    </h2>
                    <button id="les-cancel-edit" class="hidden px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 text-xs font-bold">إلغاء التعديل ✕</button>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">المستوى الدراسي</label>
                        <select id="les-level" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${levelOptions}
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">المكون</label>
                        <select id="les-component" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${compOptions}
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">الدورة (اختياري)</label>
                        <select id="les-term" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            <option value="">بدون تحديد</option>
                            <option value="s1">الدورة الأولى</option>
                            <option value="s2">الدورة الثانية</option>
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">نوع المورد</label>
                        <select id="les-type" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${typeOptions}
                        </select>
                    </div>
                </div>

                <div class="space-y-3">
                    <input type="text" id="les-title" placeholder="عنوان الدرس أو المورد (مثال: ملخص درس التمييز + تمارين تطبيقية)" class="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    <input type="text" id="les-note" placeholder="توجيه قصير للتلاميذ (اختياري — مثال: ركزوا على الخطاطة التركيبية في الصفحة 2)" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold outline-none focus:ring-2 focus:ring-indigo-500">
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">الرابط الأساسي (Drive / YouTube / رابط مباشر)</label>
                        <input type="url" id="les-url" dir="ltr" placeholder="https://drive.google.com/file/d/..." class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500">
                        <p id="les-embed-hint" class="text-[11px] font-bold text-slate-400 mt-1">روابط YouTube وGoogle Drive تفتح بمعاينة مدمجة تلقائياً لدى التلميذ.</p>
                    </div>
                    <div class="space-y-2">
                        <label class="block text-[11px] font-bold text-slate-500">رابط ثانٍ اختياري (عناصر الإجابة / تمارين مرفقة)</label>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input type="url" id="les-sec-url" dir="ltr" placeholder="رابط التصحيح أو المرفق..." class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500">
                            <input type="text" id="les-sec-label" placeholder="اسم الزر (مثال: عناصر الإجابة)" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                        </div>
                    </div>
                </div>

                <!-- التثبيت وتخصيص الأقسام -->
                <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-3">
                    <div class="flex flex-wrap gap-5">
                        <label class="flex items-center gap-2 cursor-pointer text-xs font-extrabold text-slate-700 dark:text-slate-200">
                            <input type="checkbox" id="les-pinned" class="w-4 h-4 accent-indigo-600 rounded">
                            <span>📌 تثبيت كوثيقة مرجعية أعلى المكتبة</span>
                        </label>
                        <label class="flex items-center gap-2 cursor-pointer text-xs font-extrabold text-slate-700 dark:text-slate-200">
                            <input type="checkbox" id="les-limit-cls" class="w-4 h-4 accent-[#0f8a5a] rounded">
                            <span>🎯 تخصيص لأقسام محددة فقط (الافتراضي: كل أقسام المستوى)</span>
                        </label>
                    </div>
                    <div id="les-classes-list" class="hidden flex-wrap gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700"></div>
                </div>

                <div class="flex flex-wrap gap-3">
                    <button type="button" id="les-save-publish" class="flex-1 min-w-[180px] py-3.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-sm font-extrabold shadow-md transition-all">حفظ ونشر في المكتبة 🚀</button>
                    <button type="button" id="les-save-draft" class="px-6 py-3.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-sm font-bold transition-all">حفظ كمسودة 📝</button>
                </div>
            </div>

            <!-- أرشيف المكتبة -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">🗂️ موارد المكتبة المسجلة</h3>
                    <div class="flex flex-wrap gap-2">
                        <select id="les-filter-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">جميع المستويات</option>
                            ${levelOptions}
                        </select>
                        <select id="les-filter-comp" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">جميع المكونات</option>
                            ${compOptions}
                        </select>
                    </div>
                </div>
                <div id="les-archive-list" class="space-y-3"></div>
            </div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const [lesSnap, stSnap, clsSnap] = await Promise.all([
            getDocs(collection(db, 'lessons')),
            getDocs(collection(db, 'students')),
            getDocs(collection(db, 'classes'))
        ]);

        lessons = lesSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

        classesByLevel = {};
        stSnap.docs.forEach(d => {
            const st = d.data();
            if (!st.level || !st.className) return;
            if (!classesByLevel[st.level]) classesByLevel[st.level] = new Set();
            classesByLevel[st.level].add(st.className.trim());
        });
        clsSnap.docs.forEach(d => {
            const c = d.data();
            if (!c.level || !c.className) return;
            if (!classesByLevel[c.level]) classesByLevel[c.level] = new Set();
            classesByLevel[c.level].add(c.className.trim());
        });

        renderClassCheckboxes();
        renderArchive();
    } catch {
        appRef.showToast('تعذر تحميل موارد المكتبة.', 'error');
    }
}

function renderClassCheckboxes() {
    const wrap = rootEl.querySelector('#les-classes-list');
    if (!formState.limitToClasses) {
        wrap.classList.add('hidden');
        wrap.classList.remove('flex');
        return;
    }
    wrap.classList.remove('hidden');
    wrap.classList.add('flex');

    const classes = Array.from(classesByLevel[formState.level] || []).sort((a, b) => a.localeCompare(b, 'ar'));
    if (classes.length === 0) {
        wrap.innerHTML = `<span class="text-xs font-bold text-slate-400">لا توجد أقسام مسجلة في هذا المستوى.</span>`;
        return;
    }

    wrap.innerHTML = classes.map(cls => {
        const checked = formState.selectedClasses.has(cls);
        return `
            <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border cursor-pointer text-xs font-bold transition-all ${
                checked
                    ? 'bg-[#0f8a5a] text-white border-[#0f8a5a]'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
            }">
                <input type="checkbox" data-action="toggle-les-cls" data-class="${escapeHTML(cls)}" ${checked ? 'checked' : ''} class="hidden">
                <span>${checked ? '✓ ' : ''}${escapeHTML(cls)}</span>
            </label>`;
    }).join('');
}

async function saveLesson(published) {
    const level = rootEl.querySelector('#les-level').value;
    const component = rootEl.querySelector('#les-component').value;
    const term = rootEl.querySelector('#les-term').value;
    const resourceType = rootEl.querySelector('#les-type').value;
    const title = rootEl.querySelector('#les-title').value.trim();
    const note = rootEl.querySelector('#les-note').value.trim();
    const url = rootEl.querySelector('#les-url').value.trim();
    const secondaryUrl = rootEl.querySelector('#les-sec-url').value.trim();
    const secondaryLabel = rootEl.querySelector('#les-sec-label').value.trim();
    const pinned = rootEl.querySelector('#les-pinned').checked;

    if (!title || !url) return appRef.showToast('أدخل عنوان الدرس والرابط الأساسي أولاً.', 'error');
    if (!/^https?:\/\//i.test(url)) return appRef.showToast('يجب أن يبدأ الرابط بـ http:// أو https://', 'warning');
    if (secondaryUrl && !/^https?:\/\//i.test(secondaryUrl)) {
        return appRef.showToast('يجب أن يبدأ الرابط الثاني بـ http:// أو https://', 'warning');
    }

    const targetClasses = formState.limitToClasses ? Array.from(formState.selectedClasses) : [];
    if (formState.limitToClasses && targetClasses.length === 0) {
        return appRef.showToast('اختر قسماً واحداً على الأقل أو ألغِ خيار التخصيص.', 'warning');
    }

    const payload = {
        level,
        component,
        term,
        resourceType,
        title,
        note,
        url,
        link: url, // توافق مع النسخ القديمة
        secondaryUrl,
        secondaryLabel: secondaryUrl ? (secondaryLabel || 'عناصر الإجابة / مرفق') : '',
        pinned,
        targetClasses,
        published,
        updatedAt: new Date().toISOString()
    };

    try {
        if (editingId) {
            await updateDoc(doc(db, 'lessons', editingId), payload);
            appRef.showToast('تم تحديث المورد بنجاح ✓');
        } else {
            payload.createdAt = new Date().toISOString();
            await addDoc(collection(db, 'lessons'), payload);
            appRef.showToast(published ? 'تم نشر المورد في المكتبة 🚀' : 'تم حفظ المورد كمسودة 📝');
        }
        resetForm();
        await loadAllData();
    } catch {
        appRef.showToast('تعذر حفظ المورد في المكتبة.', 'error');
    }
}

function resetForm() {
    editingId = null;
    rootEl.querySelector('#les-form-title').innerHTML = `<span>📚</span><span>إضافة مورد إلى المكتبة الرقمية</span>`;
    rootEl.querySelector('#les-cancel-edit').classList.add('hidden');
    rootEl.querySelector('#les-title').value = '';
    rootEl.querySelector('#les-note').value = '';
    rootEl.querySelector('#les-url').value = '';
    rootEl.querySelector('#les-sec-url').value = '';
    rootEl.querySelector('#les-sec-label').value = '';
    rootEl.querySelector('#les-term').value = '';
    rootEl.querySelector('#les-pinned').checked = false;
    rootEl.querySelector('#les-limit-cls').checked = false;
    formState.limitToClasses = false;
    formState.selectedClasses = new Set();
    renderClassCheckboxes();
    updateEmbedHint('');
}

function startEdit(id) {
    const l = lessons.find(x => x.id === id);
    if (!l) return;

    editingId = id;
    formState.level = l.level || 'common-sci';
    const hasTargets = Array.isArray(l.targetClasses) && l.targetClasses.length > 0;
    formState.limitToClasses = hasTargets;
    formState.selectedClasses = new Set(hasTargets ? l.targetClasses : []);

    rootEl.querySelector('#les-level').value = formState.level;
    rootEl.querySelector('#les-component').value = l.component || COMPONENTS[0];
    rootEl.querySelector('#les-term').value = l.term || '';
    rootEl.querySelector('#les-type').value = l.resourceType || 'pdf';
    rootEl.querySelector('#les-title').value = l.title || '';
    rootEl.querySelector('#les-note').value = l.note || '';
    rootEl.querySelector('#les-url').value = l.url || l.link || '';
    rootEl.querySelector('#les-sec-url').value = l.secondaryUrl || '';
    rootEl.querySelector('#les-sec-label').value = l.secondaryLabel || '';
    rootEl.querySelector('#les-pinned').checked = Boolean(l.pinned);
    rootEl.querySelector('#les-limit-cls').checked = hasTargets;

    rootEl.querySelector('#les-form-title').innerHTML = `<span>✏️</span><span>تعديل مورد في المكتبة</span>`;
    rootEl.querySelector('#les-cancel-edit').classList.remove('hidden');
    renderClassCheckboxes();
    updateEmbedHint(l.url || l.link || '');
    rootEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateEmbedHint(url) {
    const el = rootEl.querySelector('#les-embed-hint');
    if (!url.trim()) {
        el.textContent = 'روابط YouTube وGoogle Drive تفتح بمعاينة مدمجة تلقائياً لدى التلميذ.';
        el.className = 'text-[11px] font-bold text-slate-400 mt-1';
        return;
    }
    const preview = getEmbedPreviewUrl(url);
    if (preview) {
        el.textContent = '✅ هذا الرابط يدعم المعاينة المدمجة داخل المنصة مباشرة.';
        el.className = 'text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-1';
    } else {
        el.textContent = 'ℹ️ سيُفتح هذا الرابط في نافذة خارجية جديدة لدى التلميذ.';
        el.className = 'text-[11px] font-bold text-slate-500 mt-1';
    }
}

function renderArchive() {
    const listEl = rootEl.querySelector('#les-archive-list');
    const filtered = lessons.filter(l => {
        if (formState.archiveLevel !== 'all' && l.level !== formState.archiveLevel) return false;
        if (formState.archiveComponent !== 'all' && l.component !== formState.archiveComponent) return false;
        return true;
    });

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="p-8 text-center text-xs font-bold text-slate-400">لا توجد موارد مسجلة مطابقة للتصفية.</div>`;
        return;
    }

    listEl.innerHTML = filtered.map(l => {
        const typeMeta = RESOURCE_TYPES[l.resourceType] || RESOURCE_TYPES.pdf;
        const mainUrl = l.url || l.link || '';
        const canEmbed = Boolean(getEmbedPreviewUrl(mainUrl));
        const targetText = Array.isArray(l.targetClasses) && l.targetClasses.length > 0
            ? `أقسام محددة: ${l.targetClasses.join('، ')}`
            : 'كل أقسام المستوى';

        return `
            <div class="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            ${l.pinned ? `<span class="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold">📌 مثبّت</span>` : ''}
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${typeMeta.badge}">${typeMeta.label}</span>
                            <span class="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">${escapeHTML(LEVELS[l.level] || l.level)}</span>
                            ${l.component ? `<span class="px-2.5 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-700 text-[11px] font-bold">${escapeHTML(l.component)}</span>` : ''}
                            ${l.term ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">${TERM_LABELS[l.term] || ''}</span>` : ''}
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${l.published ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'}">
                                ${l.published ? 'منشور ✓' : 'مسودة 📝'}
                            </span>
                        </div>
                        <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHTML(l.title)}</h4>
                        <p class="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            ${escapeHTML(targetText)}${canEmbed ? ' • 👁️ يدعم المعاينة المدمجة' : ''}${l.secondaryUrl ? ` • 📎 ${escapeHTML(l.secondaryLabel || 'مرفق ثانٍ')}` : ''}
                        </p>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5">
                        <a href="${escapeHTML(mainUrl)}" target="_blank" rel="noopener" class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold">فتح ↗</a>
                        <button data-action="toggle-pin" data-id="${l.id}" title="تثبيت" class="px-2.5 py-1.5 rounded-xl bg-slate-200/80 hover:bg-slate-300 dark:bg-slate-700 text-xs font-bold">📌</button>
                        <button data-action="toggle-pub" data-id="${l.id}" class="px-3 py-1.5 rounded-xl text-[11px] font-bold ${l.published ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                            ${l.published ? 'إخفاء' : 'نشر 🚀'}
                        </button>
                        <button data-action="edit-les" data-id="${l.id}" class="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold">تعديل ✏️</button>
                        <button data-action="delete-les" data-id="${l.id}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[11px] font-bold">حذف 🗑️</button>
                    </div>
                </div>
            </div>`;
    }).join('');
}

function bindEvents() {
    rootEl.querySelector('#les-level').addEventListener('change', e => {
        formState.level = e.target.value;
        formState.selectedClasses = new Set();
        renderClassCheckboxes();
    });
    rootEl.querySelector('#les-limit-cls').addEventListener('change', e => {
        formState.limitToClasses = e.target.checked;
        renderClassCheckboxes();
    });
    rootEl.querySelector('#les-url').addEventListener('input', e => updateEmbedHint(e.target.value));
    rootEl.querySelector('#les-cancel-edit').addEventListener('click', resetForm);
    rootEl.querySelector('#les-save-publish').addEventListener('click', () => saveLesson(true));
    rootEl.querySelector('#les-save-draft').addEventListener('click', () => saveLesson(false));

    rootEl.querySelector('#les-filter-level').addEventListener('change', e => {
        formState.archiveLevel = e.target.value;
        renderArchive();
    });
    rootEl.querySelector('#les-filter-comp').addEventListener('change', e => {
        formState.archiveComponent = e.target.value;
        renderArchive();
    });

    rootEl.addEventListener('change', e => {
        const cb = e.target.closest('input[data-action="toggle-les-cls"]');
        if (!cb) return;
        const cls = cb.getAttribute('data-class');
        if (cb.checked) formState.selectedClasses.add(cls);
        else formState.selectedClasses.delete(cls);
        renderClassCheckboxes();
    });

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const id = btn.getAttribute('data-id');

        if (action === 'edit-les') {
            startEdit(id);
        } else if (action === 'toggle-pin') {
            const l = lessons.find(x => x.id === id);
            if (!l) return;
            await updateDoc(doc(db, 'lessons', id), { pinned: !l.pinned });
            await loadAllData();
            appRef.showToast(!l.pinned ? 'تم تثبيت المورد أعلى المكتبة 📌' : 'تم إلغاء التثبيت.');
        } else if (action === 'toggle-pub') {
            const l = lessons.find(x => x.id === id);
            if (!l) return;
            await updateDoc(doc(db, 'lessons', id), { published: !l.published });
            await loadAllData();
            appRef.showToast(!l.published ? 'تم نشر المورد 🚀' : 'تم إخفاء المورد كمسودة.');
        } else if (action === 'delete-les') {
            if (!confirm('هل تريد حذف هذا المورد من المكتبة نهائياً؟')) return;
            await deleteDoc(doc(db, 'lessons', id));
            await loadAllData();
            appRef.showToast('تم حذف المورد.');
        }
    });
}