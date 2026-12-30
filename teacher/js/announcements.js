import {
    db, collection, addDoc, getDocs, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, escapeHTML, formatArabicDate, formatRelativeDate
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');

const ANN_TYPES = {
    general: { label: '📢 إخبار عام / توجيه', badge: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800' },
    urgent: { label: '🔴 عاجل / تنبيه هام', badge: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800' },
    exam: { label: '📅 موعد فرض محروس', badge: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
    activity: { label: '🏛️ نشاط ثقافي / تظاهرة', badge: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' }
};

let appRef = null;
let rootEl = null;

let announcements = [];
let allStudents = [];
let allReads = [];
let classesByLevel = {};

let editingId = null;
let formState = {
    scope: 'level', // 'all' | 'level' | 'classes'
    level: 'common-sci',
    selectedClasses: new Set(),
    archiveLevel: 'all',
    archiveType: 'all'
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

    const typeOptions = Object.entries(ANN_TYPES)
        .map(([k, v]) => `<option value="${k}">${v.label}</option>`)
        .join('');

    rootEl.innerHTML = `
        <div class="space-y-6">
            <!-- نموذج إنشاء / تعديل إعلان -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
                <div class="flex items-center justify-between gap-3">
                    <h2 id="ann-form-title" class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>📢</span><span>نشر إعلان جديد</span>
                    </h2>
                    <button id="ann-cancel-edit" class="hidden px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 text-xs font-bold">إلغاء التعديل ✕</button>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">نوع الإعلان</label>
                        <select id="ann-type" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${typeOptions}
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">نطاق الاستهداف</label>
                        <select id="ann-scope" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            <option value="all">🌐 تعميم على جميع تلاميذ المنصة</option>
                            <option value="level" selected>🎓 مستوى دراسي كامل</option>
                            <option value="classes">🎯 قسم أو أقسام محددة</option>
                        </select>
                    </div>
                    <div id="ann-level-wrap">
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">المستوى الدراسي</label>
                        <select id="ann-level" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${levelOptions}
                        </select>
                    </div>
                </div>

                <!-- اختيار الأقسام عند التخصيص -->
                <div id="ann-classes-wrap" class="hidden p-4 rounded-2xl bg-indigo-50/50 dark:bg-slate-800/50 border border-indigo-200/70 dark:border-slate-700 space-y-2.5">
                    <p class="text-xs font-extrabold text-slate-800 dark:text-white">اختر الأقسام المعنية بهذا الإعلان:</p>
                    <div id="ann-classes-list" class="flex flex-wrap gap-2"></div>
                </div>

                <div class="space-y-3">
                    <input type="text" id="ann-title" placeholder="عنوان الإعلان (مثال: موعد الفرض المحروس الأول — الدورة الأولى)" class="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    <textarea id="ann-body" rows="4" placeholder="نص الإعلان وتفاصيله (الموعد، الدروس المشمولة، التوجيهات...)" class="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"></textarea>
                </div>

                <!-- رابط مرفق وتاريخ انتهاء اختياريان -->
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">إخفاء تلقائي بعد تاريخ (اختياري)</label>
                        <input type="date" id="ann-expires" class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">رابط مرفق (اختياري)</label>
                        <input type="url" id="ann-link-url" dir="ltr" placeholder="https://..." class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500">
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">عنوان زر الرابط (اختياري)</label>
                        <input type="text" id="ann-link-label" placeholder="مثال: الاطلاع على برنامج الفروض" class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    </div>
                </div>

                <!-- خيارات التثبيت وتأكيد الاطلاع -->
                <div class="flex flex-wrap gap-4 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                    <label class="flex items-center gap-2 cursor-pointer text-xs font-extrabold text-slate-700 dark:text-slate-200">
                        <input type="checkbox" id="ann-pinned" class="w-4 h-4 accent-indigo-600 rounded">
                        <span>📌 تثبيت الإعلان في أعلى القائمة</span>
                    </label>
                    <label class="flex items-center gap-2 cursor-pointer text-xs font-extrabold text-slate-700 dark:text-slate-200">
                        <input type="checkbox" id="ann-require-ack" class="w-4 h-4 accent-[#0f8a5a] rounded">
                        <span>✅ طلب «تأكيد الاطلاع» من التلاميذ ومتابعة نسبتهم</span>
                    </label>
                </div>

                <div class="flex flex-wrap gap-3">
                    <button type="button" id="ann-save-publish" class="flex-1 min-w-[180px] py-3.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-sm font-extrabold shadow-md transition-all">حفظ ونشر الإعلان 🚀</button>
                    <button type="button" id="ann-save-draft" class="px-6 py-3.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-sm font-bold transition-all">حفظ كمسودة 📝</button>
                </div>
            </div>

            <!-- أرشيف الإعلانات -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">🗂️ أرشيف الإعلانات</h3>
                    <div class="flex flex-wrap gap-2">
                        <select id="ann-filter-type" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">كل الأنواع</option>
                            ${typeOptions}
                        </select>
                        <select id="ann-filter-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">كل المستويات</option>
                            <option value="global">تعميم عام</option>
                            ${levelOptions}
                        </select>
                    </div>
                </div>
                <div id="ann-archive-list" class="space-y-3"></div>
            </div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const [annSnap, stSnap, clsSnap, readSnap] = await Promise.all([
            getDocs(collection(db, 'announcements')),
            getDocs(collection(db, 'students')),
            getDocs(collection(db, 'classes')),
            getDocs(collection(db, 'announcement_reads'))
        ]);

        announcements = annSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

        allStudents = stSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        allReads = readSnap.docs.map(d => ({ id: d.id, ...d.data() }));

        classesByLevel = {};
        allStudents.forEach(st => {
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

        updateScopeUI();
        renderArchive();
    } catch {
        appRef.showToast('تعذر تحميل الإعلانات.', 'error');
    }
}

function getTargetStudentsForAnnouncement(ann) {
    const scope = ann.scope || (ann.level === 'all' ? 'all' : 'level');
    if (scope === 'all' || ann.level === 'all') return allStudents;
    const byLvl = allStudents.filter(s => s.level === ann.level);
    if (scope === 'classes' && Array.isArray(ann.targetClasses) && ann.targetClasses.length > 0) {
        const cleanSet = new Set(ann.targetClasses.map(c => c.trim()));
        return byLvl.filter(s => cleanSet.has((s.className || '').trim()));
    }
    return byLvl;
}

function isExpired(expiresAt) {
    if (!expiresAt) return false;
    const today = new Date().toISOString().split('T')[0];
    return today > String(expiresAt).split('T')[0];
}

function updateScopeUI() {
    const levelWrap = rootEl.querySelector('#ann-level-wrap');
    const classesWrap = rootEl.querySelector('#ann-classes-wrap');

    levelWrap.classList.toggle('hidden', formState.scope === 'all');
    classesWrap.classList.toggle('hidden', formState.scope !== 'classes');

    if (formState.scope === 'classes') {
        const listEl = rootEl.querySelector('#ann-classes-list');
        const classes = Array.from(classesByLevel[formState.level] || []).sort((a, b) => a.localeCompare(b, 'ar'));
        if (classes.length === 0) {
            listEl.innerHTML = `<span class="text-xs font-bold text-slate-400">لا توجد أقسام مسجلة في هذا المستوى بعد.</span>`;
        } else {
            listEl.innerHTML = classes.map(cls => {
                const checked = formState.selectedClasses.has(cls);
                return `
                    <label class="inline-flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer text-xs font-bold transition-all ${
                        checked
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }">
                        <input type="checkbox" data-action="toggle-ann-cls" data-class="${escapeHTML(cls)}" ${checked ? 'checked' : ''} class="hidden">
                        <span>${checked ? '✓ ' : ''}${escapeHTML(cls)}</span>
                    </label>`;
            }).join('');
        }
    }
}

async function saveAnnouncement(published) {
    const type = rootEl.querySelector('#ann-type').value;
    const scope = rootEl.querySelector('#ann-scope').value;
    const level = scope === 'all' ? 'all' : rootEl.querySelector('#ann-level').value;
    const title = rootEl.querySelector('#ann-title').value.trim();
    const body = rootEl.querySelector('#ann-body').value.trim();
    const expiresAt = rootEl.querySelector('#ann-expires').value || '';
    const linkUrl = rootEl.querySelector('#ann-link-url').value.trim();
    const linkLabel = rootEl.querySelector('#ann-link-label').value.trim();
    const pinned = rootEl.querySelector('#ann-pinned').checked;
    const requireAck = rootEl.querySelector('#ann-require-ack').checked;

    if (!title || !body) return appRef.showToast('المرجو إدخال عنوان الإعلان ومحتواه.', 'error');
    if (linkUrl && !/^https?:\/\//i.test(linkUrl)) {
        return appRef.showToast('يجب أن يبدأ الرابط المرفق بـ http:// أو https://', 'warning');
    }

    const targetClasses = scope === 'classes' ? Array.from(formState.selectedClasses) : [];
    if (scope === 'classes' && targetClasses.length === 0) {
        return appRef.showToast('اختر قسماً واحداً على الأقل للاستهداف.', 'error');
    }

    const payload = {
        type,
        scope,
        level,
        targetClasses,
        title,
        body,
        content: body, // توافق مع الصيغة القديمة
        expiresAt,
        linkUrl,
        linkLabel,
        pinned,
        requireAck,
        published,
        updatedAt: new Date().toISOString()
    };

    try {
        if (editingId) {
            await updateDoc(doc(db, 'announcements', editingId), payload);
            appRef.showToast('تم تحديث الإعلان بنجاح ✓');
        } else {
            payload.createdAt = new Date().toISOString();
            await addDoc(collection(db, 'announcements'), payload);
            appRef.showToast(published ? 'تم نشر الإعلان بنجاح 🚀' : 'تم حفظ الإعلان كمسودة 📝');
        }
        resetForm();
        await loadAllData();
    } catch {
        appRef.showToast('حدث خطأ أثناء حفظ الإعلان.', 'error');
    }
}

function resetForm() {
    editingId = null;
    rootEl.querySelector('#ann-form-title').innerHTML = `<span>📢</span><span>نشر إعلان جديد</span>`;
    rootEl.querySelector('#ann-cancel-edit').classList.add('hidden');
    rootEl.querySelector('#ann-title').value = '';
    rootEl.querySelector('#ann-body').value = '';
    rootEl.querySelector('#ann-expires').value = '';
    rootEl.querySelector('#ann-link-url').value = '';
    rootEl.querySelector('#ann-link-label').value = '';
    rootEl.querySelector('#ann-pinned').checked = false;
    rootEl.querySelector('#ann-require-ack').checked = false;
    formState.selectedClasses = new Set();
    updateScopeUI();
}

function startEdit(id) {
    const ann = announcements.find(a => a.id === id);
    if (!ann) return;

    editingId = id;
    const scope = ann.scope || (ann.level === 'all' ? 'all' : 'level');
    formState.scope = scope;
    formState.level = ann.level && ann.level !== 'all' ? ann.level : 'common-sci';
    formState.selectedClasses = new Set(Array.isArray(ann.targetClasses) ? ann.targetClasses : []);

    rootEl.querySelector('#ann-type').value = ann.type || 'general';
    rootEl.querySelector('#ann-scope').value = scope;
    rootEl.querySelector('#ann-level').value = formState.level;
    rootEl.querySelector('#ann-title').value = ann.title || '';
    rootEl.querySelector('#ann-body').value = ann.body || ann.content || '';
    rootEl.querySelector('#ann-expires').value = ann.expiresAt || '';
    rootEl.querySelector('#ann-link-url').value = ann.linkUrl || '';
    rootEl.querySelector('#ann-link-label').value = ann.linkLabel || '';
    rootEl.querySelector('#ann-pinned').checked = Boolean(ann.pinned);
    rootEl.querySelector('#ann-require-ack').checked = Boolean(ann.requireAck);

    rootEl.querySelector('#ann-form-title').innerHTML = `<span>✏️</span><span>تعديل الإعلان</span>`;
    rootEl.querySelector('#ann-cancel-edit').classList.remove('hidden');
    updateScopeUI();
    rootEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openReadReportModal(annId) {
    const ann = announcements.find(a => a.id === annId);
    if (!ann) return;

    const targetStudents = getTargetStudentsForAnnouncement(ann);
    const readsForAnn = allReads.filter(r => r.announcementId === annId);
    const readMap = new Map(readsForAnn.map(r => [String(r.studentCode).toUpperCase(), r]));

    const readList = [];
    const unreadList = [];

    targetStudents
        .sort((a, b) => (a.className || '').localeCompare(b.className || '', 'ar') || (a.name || '').localeCompare(b.name || '', 'ar'))
        .forEach(st => {
            const key = String(st.code || '').toUpperCase();
            if (readMap.has(key)) readList.push({ st, read: readMap.get(key) });
            else unreadList.push(st);
        });

    const pct = targetStudents.length > 0 ? Math.round((readList.length / targetStudents.length) * 100) : 0;

    const html = `
        <div class="space-y-4">
            <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p class="font-extrabold text-sm text-slate-900 dark:text-white">${escapeHTML(ann.title)}</p>
                    <p class="text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">اطّلع عليه: ${readList.length} من أصل ${targetStudents.length} تلميذاً (${pct}%)</p>
                </div>
                <div class="w-full sm:w-44 h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div class="h-full bg-[#0f8a5a] rounded-full" style="width:${pct}%"></div>
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-2.5">
                    <h4 class="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">✅ أكّدوا الاطلاع (${readList.length})</h4>
                    <div class="max-h-72 overflow-y-auto space-y-1.5 text-xs">
                        ${readList.length === 0
                            ? `<p class="text-slate-400 font-bold">لم يؤكد أي تلميذ الاطلاع بعد.</p>`
                            : readList.map(({ st, read }) => `
                                <div class="p-2 rounded-xl bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
                                    <span class="font-bold text-slate-800 dark:text-slate-100">${escapeHTML(st.name)}</span>
                                    <span class="text-[10px] font-bold text-slate-400">${escapeHTML(st.className || '')} • ${formatRelativeDate(read.readAt)}</span>
                                </div>`).join('')}
                    </div>
                </div>

                <div class="p-4 rounded-2xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 space-y-2.5">
                    <h4 class="text-xs font-extrabold text-rose-800 dark:text-rose-300">⏳ لم يؤكدوا بعد (${unreadList.length})</h4>
                    <div class="max-h-72 overflow-y-auto space-y-1.5 text-xs">
                        ${unreadList.length === 0
                            ? `<p class="text-emerald-600 font-bold">اطّلع جميع التلاميذ المستهدفين! 🎉</p>`
                            : unreadList.map(st => `
                                <div class="p-2 rounded-xl bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
                                    <span class="font-bold text-slate-800 dark:text-slate-100">${escapeHTML(st.name)}</span>
                                    <span class="text-[10px] font-bold text-slate-400">${escapeHTML(st.className || '')}</span>
                                </div>`).join('')}
                    </div>
                </div>
            </div>
        </div>
    `;

    appRef.openModal('📊 تقرير اطلاع التلاميذ على الإعلان', html);
}

function renderArchive() {
    const listEl = rootEl.querySelector('#ann-archive-list');
    const filtered = announcements.filter(a => {
        if (formState.archiveType !== 'all' && (a.type || 'general') !== formState.archiveType) return false;
        if (formState.archiveLevel === 'global' && a.level !== 'all') return false;
        if (formState.archiveLevel !== 'all' && formState.archiveLevel !== 'global' && a.level !== formState.archiveLevel) return false;
        return true;
    });

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="p-8 text-center text-xs font-bold text-slate-400">لا توجد إعلانات مطابقة.</div>`;
        return;
    }

    listEl.innerHTML = filtered.map(a => {
        const typeMeta = ANN_TYPES[a.type] || ANN_TYPES.general;
        const expired = isExpired(a.expiresAt);
        const scopeText = (a.scope === 'all' || a.level === 'all')
            ? '🌐 جميع تلاميذ المنصة'
            : (a.scope === 'classes' && Array.isArray(a.targetClasses) && a.targetClasses.length > 0)
                ? `${LEVELS[a.level] || a.level}: ${a.targetClasses.join('، ')}`
                : `${LEVELS[a.level] || a.level} (كل الأقسام)`;

        let ackBtn = '';
        if (a.requireAck) {
            const targets = getTargetStudentsForAnnouncement(a);
            const targetCodes = new Set(targets.map(s => String(s.code || '').toUpperCase()));
            const readCount = new Set(
                allReads
                    .filter(r => r.announcementId === a.id && targetCodes.has(String(r.studentCode || '').toUpperCase()))
                    .map(r => String(r.studentCode || '').toUpperCase())
            ).size;

            ackBtn = `
                <button data-action="view-reads" data-id="${a.id}" class="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-extrabold">
                    👁️ اطّلع عليه: ${readCount} / ${targets.length}
                </button>`;
        }

        return `
            <div class="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            ${a.pinned ? `<span class="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold">📌 مثبّت</span>` : ''}
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${typeMeta.badge}">${typeMeta.label}</span>
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${a.published ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'}">
                                ${a.published ? 'منشور ✓' : 'مسودة 📝'}
                            </span>
                            ${expired ? `<span class="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-bold">منتهي الصلاحية</span>` : ''}
                        </div>
                        <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHTML(a.title)}</h4>
                        <p class="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            ${escapeHTML(scopeText)} • ${formatRelativeDate(a.createdAt)}${a.expiresAt ? ` • ينتهي: ${formatArabicDate(a.expiresAt)}` : ''}
                        </p>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5">
                        ${ackBtn}
                        <button data-action="toggle-pin" data-id="${a.id}" title="تثبيت / إلغاء التثبيت" class="px-2.5 py-1.5 rounded-xl bg-slate-200/80 hover:bg-slate-300 dark:bg-slate-700 text-xs font-bold">📌</button>
                        <button data-action="toggle-pub" data-id="${a.id}" class="px-3 py-1.5 rounded-xl text-[11px] font-bold ${a.published ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                            ${a.published ? 'إخفاء' : 'نشر 🚀'}
                        </button>
                        <button data-action="edit-ann" data-id="${a.id}" class="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold">تعديل ✏️</button>
                        <button data-action="delete-ann" data-id="${a.id}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[11px] font-bold">حذف 🗑️</button>
                    </div>
                </div>
                <p class="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-pre-line line-clamp-2">${escapeHTML(a.body || a.content || '')}</p>
            </div>`;
    }).join('');
}

function bindEvents() {
    rootEl.querySelector('#ann-scope').addEventListener('change', e => {
        formState.scope = e.target.value;
        updateScopeUI();
    });
    rootEl.querySelector('#ann-level').addEventListener('change', e => {
        formState.level = e.target.value;
        formState.selectedClasses = new Set();
        updateScopeUI();
    });
    rootEl.querySelector('#ann-cancel-edit').addEventListener('click', resetForm);
    rootEl.querySelector('#ann-save-publish').addEventListener('click', () => saveAnnouncement(true));
    rootEl.querySelector('#ann-save-draft').addEventListener('click', () => saveAnnouncement(false));

    rootEl.querySelector('#ann-filter-type').addEventListener('change', e => {
        formState.archiveType = e.target.value;
        renderArchive();
    });
    rootEl.querySelector('#ann-filter-level').addEventListener('change', e => {
        formState.archiveLevel = e.target.value;
        renderArchive();
    });

    rootEl.addEventListener('change', e => {
        const cb = e.target.closest('input[data-action="toggle-ann-cls"]');
        if (!cb) return;
        const cls = cb.getAttribute('data-class');
        if (cb.checked) formState.selectedClasses.add(cls);
        else formState.selectedClasses.delete(cls);
        updateScopeUI();
    });

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const id = btn.getAttribute('data-id');

        if (action === 'view-reads') {
            openReadReportModal(id);
        } else if (action === 'edit-ann') {
            startEdit(id);
        } else if (action === 'toggle-pin') {
            const ann = announcements.find(a => a.id === id);
            if (!ann) return;
            await updateDoc(doc(db, 'announcements', id), { pinned: !ann.pinned });
            await loadAllData();
            appRef.showToast(!ann.pinned ? 'تم تثبيت الإعلان في الأعلى 📌' : 'تم إلغاء التثبيت.');
        } else if (action === 'toggle-pub') {
            const ann = announcements.find(a => a.id === id);
            if (!ann) return;
            await updateDoc(doc(db, 'announcements', id), { published: !ann.published });
            await loadAllData();
            appRef.showToast(!ann.published ? 'تم نشر الإعلان 🚀' : 'تم إخفاء الإعلان كمسودة.');
        } else if (action === 'delete-ann') {
            if (!confirm('هل تريد حذف هذا الإعلان نهائياً؟')) return;
            await deleteDoc(doc(db, 'announcements', id));
            await loadAllData();
            appRef.showToast('تم حذف الإعلان.');
        }
    });
}