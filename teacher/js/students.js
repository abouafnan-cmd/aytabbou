import {
    db, collection, addDoc, getDocs, setDoc, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, WEEKDAYS_AR, SCHOOL_DAYS_ORDER, escapeHTML, makeClassDocId
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');

let appRef = null;
let rootEl = null;
let allStudents = [];
let classSchedules = {}; // key: makeClassDocId(level, className) -> { level, className, days: [] }

let state = {
    scheduleLevel: 'common-sci',
    filterLevel: 'all',
    filterClass: 'all',
    filterStatus: 'all',
    search: ''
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

    rootEl.innerHTML = `
        <div class="space-y-6">
            <!-- 1. ضبط أيام حصص اللغة العربية لكل قسم -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h2 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                            <span>🗓️</span><span>جدول حصص الأقسام (أيام دراسة اللغة العربية)</span>
                        </h2>
                        <p class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                            اضغط على أيام الأسبوع التي يدرس فيها كل قسم لتُعتمد تلقائياً في اليومية الذكية للتكليفات.
                        </p>
                    </div>
                    <select id="st-sched-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                        ${levelOptions}
                    </select>
                </div>

                <div id="st-schedules-list" class="grid grid-cols-1 md:grid-cols-2 gap-3"></div>

                <!-- إضافة قسم جديد يدوياً قبل استيراد تلاميذه (اختياري) -->
                <div class="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                    <input type="text" id="st-new-class-name" placeholder="إضافة قسم جديد يدوياً (مثال: 1 باك علوم 1)" class="flex-1 min-w-[200px] p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    <button id="st-add-class-btn" class="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-bold transition-colors">+ تسجيل القسم</button>
                </div>
            </div>

            <!-- 2. إضافة تلميذ فردي + استيراد لائحة قسم -->
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <!-- إضافة فردية -->
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                    <h3 class="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>➕</span><span>إضافة تلميذ(ة) جديد</span>
                    </h3>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select id="st-add-level" class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${levelOptions}
                        </select>
                        <input type="text" id="st-add-class" placeholder="القسم (مثال: 1 باك علوم 1)" class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                        <input type="text" id="st-add-code" dir="ltr" placeholder="رمز مسار أو المعرّف" class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono font-bold text-center outline-none focus:ring-2 focus:ring-indigo-500">
                        <input type="text" id="st-add-name" placeholder="الاسم الكامل (اللقب ثم الاسم)" class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    </div>
                    <button id="st-add-single-btn" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-extrabold shadow-sm transition-all">حفظ التلميذ (بكلمة مرور أولية: 0000)</button>
                </div>

                <!-- استيراد جماعي -->
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                    <h3 class="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>📥</span><span>استيراد لائحة قسم (Excel أو لصق سريع)</span>
                    </h3>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select id="st-bulk-level" class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500">
                            ${levelOptions}
                        </select>
                        <input type="text" id="st-bulk-class" placeholder="اسم القسم المستهدف" class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500">
                    </div>
                    <div class="space-y-2">
                        <label class="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            ارفع ملف Excel (العمود الأول: المعرّف، العمود الثاني: اللقب والاسم) أو ألصق السطور أسفله:
                        </label>
                        <input type="file" id="st-bulk-file" accept=".xlsx,.xls,.csv,.txt" class="w-full text-xs file:ml-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-emerald-50 dark:file:bg-emerald-950/60 file:text-emerald-700 dark:file:text-emerald-300 file:font-bold">
                        <textarea id="st-bulk-text" rows="3" placeholder="مثال للصق السريع (سطر لكل تلميذ):&#10;G135001234 | أيت عبو عبد المجيد&#10;G135001235 | العلمي سلمى" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"></textarea>
                    </div>
                    <button id="st-bulk-import-btn" class="w-full py-3 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-sm transition-all">استيراد اللائحة الآن</button>
                </div>
            </div>

            <!-- 3. جدول لوائح التلاميذ -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                        <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                            <span>👨‍🎓</span><span>لوائح التلاميذ المسجلين</span>
                            <span id="st-count-pill" class="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-extrabold">0</span>
                        </h3>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <button id="st-export-btn" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors">تصدير Excel 📥</button>
                        <button id="st-delete-class-btn" class="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900 text-xs font-bold transition-colors">حذف القسم المحدد 🗑️</button>
                    </div>
                </div>

                <!-- فلاتر الجدول -->
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <select id="st-filter-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">جميع المستويات</option>
                        ${levelOptions}
                    </select>
                    <select id="st-filter-class" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">جميع الأقسام</option>
                    </select>
                    <select id="st-filter-status" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">حالة التفعيل: الكل</option>
                        <option value="active">مفعّل (غيّر 0000) 🔒</option>
                        <option value="default">لم يفعّل بعد (0000) ⏳</option>
                    </select>
                    <input type="text" id="st-search" placeholder="🔍 بحث بالاسم أو المعرّف..." class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                </div>

                <div class="overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-slate-800">
                    <table id="students-export-table" class="w-full text-right text-xs sm:text-sm">
                        <thead class="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-extrabold">
                            <tr>
                                <th class="p-3">#</th>
                                <th class="p-3">المعرّف</th>
                                <th class="p-3">الاسم الكامل</th>
                                <th class="p-3">المستوى</th>
                                <th class="p-3">القسم</th>
                                <th class="p-3">الحساب</th>
                                <th class="p-3 text-center">إجراءات</th>
                            </tr>
                        </thead>
                        <tbody id="st-table-body" class="divide-y divide-slate-100 dark:divide-slate-800"></tbody>
                    </table>
                </div>
            </div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const [stSnap, clsSnap] = await Promise.all([
            getDocs(collection(db, 'students')),
            getDocs(collection(db, 'classes'))
        ]);

        allStudents = stSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (a.className || '').localeCompare(b.className || '', 'ar') || (a.name || '').localeCompare(b.name || '', 'ar'));

        classSchedules = {};
        clsSnap.docs.forEach(d => {
            classSchedules[d.id] = { id: d.id, ...d.data() };
        });

        renderSchedules();
        populateClassFilter();
        renderStudentsTable();
    } catch {
        appRef.showToast('تعذر تحميل لوائح التلاميذ والأقسام.', 'error');
    }
}

function getDistinctClassesForLevel(level) {
    const set = new Set();
    allStudents.forEach(st => {
        if (st.level === level && st.className) set.add(st.className.trim());
    });
    Object.values(classSchedules).forEach(cls => {
        if (cls.level === level && cls.className) set.add(cls.className.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
}

function renderSchedules() {
    const listEl = rootEl.querySelector('#st-schedules-list');
    const level = state.scheduleLevel;
    const classes = getDistinctClassesForLevel(level);

    if (classes.length === 0) {
        listEl.innerHTML = `
            <div class="col-span-full p-5 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs font-bold text-slate-500">
                لا توجد أقسام مسجلة في «${escapeHTML(LEVELS[level] || level)}» بعد. استورد لائحة تلاميذ أو سجّل اسماً لقسم جديد أسفله.
            </div>`;
        return;
    }

    listEl.innerHTML = classes.map(clsName => {
        const docId = makeClassDocId(level, clsName);
        const days = Array.isArray(classSchedules[docId]?.days) ? classSchedules[docId].days : [];
        const count = allStudents.filter(s => s.level === level && (s.className || '').trim() === clsName).length;

        const dayButtons = SCHOOL_DAYS_ORDER.map(dayNum => {
            const active = days.includes(dayNum);
            return `
                <button type="button"
                    data-action="toggle-day"
                    data-level="${escapeHTML(level)}"
                    data-class="${escapeHTML(clsName)}"
                    data-day="${dayNum}"
                    class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition-all border ${
                        active
                            ? 'bg-[#0f8a5a] text-white border-[#0f8a5a] shadow-sm'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }">
                    ${WEEKDAYS_AR[dayNum]}
                </button>`;
        }).join('');

        return `
            <div class="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
                <div class="flex items-center justify-between gap-2">
                    <div class="font-extrabold text-sm text-slate-900 dark:text-white">${escapeHTML(clsName)}</div>
                    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${days.length > 0 ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'}">
                        ${days.length > 0 ? `${days.length} حصص/أسبوع` : 'لم تُضبط الحصص'} • ${count} تلميذ
                    </span>
                </div>
                <div class="flex flex-wrap gap-1.5">${dayButtons}</div>
            </div>`;
    }).join('');
}

async function toggleClassDay(level, className, dayNum) {
    const docId = makeClassDocId(level, className);
    const currentDays = Array.isArray(classSchedules[docId]?.days) ? [...classSchedules[docId].days] : [];
    const idx = currentDays.indexOf(dayNum);
    if (idx >= 0) currentDays.splice(idx, 1);
    else currentDays.push(dayNum);
    currentDays.sort((a, b) => a - b);

    const payload = {
        level,
        className,
        days: currentDays,
        updatedAt: new Date().toISOString()
    };

    try {
        await setDoc(doc(db, 'classes', docId), payload, { merge: true });
        classSchedules[docId] = { id: docId, ...payload };
        renderSchedules();
        appRef.showToast(`تم تحديث أيام حصص قسم «${className}» ✓`);
    } catch {
        appRef.showToast('تعذر حفظ جدول القسم. تحقق من قواعد Firestore.', 'error');
    }
}

async function addManualClass() {
    const input = rootEl.querySelector('#st-new-class-name');
    const className = input.value.trim();
    if (!className) return appRef.showToast('أدخل اسم القسم أولاً.', 'error');

    const level = state.scheduleLevel;
    const docId = makeClassDocId(level, className);
    try {
        const payload = {
            level,
            className,
            days: classSchedules[docId]?.days || [],
            updatedAt: new Date().toISOString()
        };
        await setDoc(doc(db, 'classes', docId), payload, { merge: true });
        classSchedules[docId] = { id: docId, ...payload };
        input.value = '';
        renderSchedules();
        populateClassFilter();
        appRef.showToast(`تم تسجيل القسم «${className}» بنجاح.`);
    } catch {
        appRef.showToast('تعذر تسجيل القسم.', 'error');
    }
}

function populateClassFilter() {
    const clsSelect = rootEl.querySelector('#st-filter-class');
    const set = new Set();
    allStudents.forEach(st => {
        if ((state.filterLevel === 'all' || st.level === state.filterLevel) && st.className) {
            set.add(st.className.trim());
        }
    });
    const list = Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
    const prev = state.filterClass;
    clsSelect.innerHTML = `<option value="all">جميع الأقسام</option>` +
        list.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    if (list.includes(prev)) clsSelect.value = prev;
    else {
        state.filterClass = 'all';
        clsSelect.value = 'all';
    }
}

function getFilteredStudents() {
    const q = state.search.trim().toLowerCase();
    return allStudents.filter(st => {
        if (state.filterLevel !== 'all' && st.level !== state.filterLevel) return false;
        if (state.filterClass !== 'all' && (st.className || '').trim() !== state.filterClass) return false;
        const isActive = st.password && st.password !== '0000';
        if (state.filterStatus === 'active' && !isActive) return false;
        if (state.filterStatus === 'default' && isActive) return false;
        if (q) {
            const hay = `${st.code || ''} ${st.name || ''} ${st.className || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
}

function renderStudentsTable() {
    const tbody = rootEl.querySelector('#st-table-body');
    const list = getFilteredStudents();
    rootEl.querySelector('#st-count-pill').textContent = String(list.length);

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="p-8 text-center text-slate-400 font-bold">لا توجد نتائج مطابقة.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map((st, idx) => {
        const isActive = st.password && st.password !== '0000';
        return `
            <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                <td class="p-3 font-bold text-slate-400">${idx + 1}</td>
                <td class="p-3 font-mono font-bold text-indigo-700 dark:text-indigo-400" dir="ltr">${escapeHTML(st.code)}</td>
                <td class="p-3 font-extrabold text-slate-900 dark:text-white">${escapeHTML(st.name)}</td>
                <td class="p-3 font-semibold text-slate-600 dark:text-slate-300">${escapeHTML(LEVELS[st.level] || st.level)}</td>
                <td class="p-3"><span class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold text-xs">${escapeHTML(st.className || '—')}</span></td>
                <td class="p-3">
                    ${isActive
                        ? `<span class="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold">مفعّل 🔒</span>`
                        : `<span class="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[11px] font-extrabold">0000 ⏳</span>`
                    }
                </td>
                <td class="p-3">
                    <div class="flex items-center justify-center gap-1.5">
                        <button data-action="reset-pass" data-id="${st.id}" title="إعادة كلمة المرور إلى 0000" class="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-bold">🔑 0000</button>
                        <button data-action="edit-student" data-id="${st.id}" title="تعديل الاسم أو القسم" class="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold">✏️</button>
                        <button data-action="delete-student" data-id="${st.id}" title="حذف التلميذ" class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[11px] font-bold">🗑️</button>
                    </div>
                </td>
            </tr>`;
    }).join('');
}

async function addSingleStudent() {
    const level = rootEl.querySelector('#st-add-level').value;
    const className = rootEl.querySelector('#st-add-class').value.trim();
    const code = rootEl.querySelector('#st-add-code').value.trim().toUpperCase();
    const name = rootEl.querySelector('#st-add-name').value.trim();

    if (!className || !code || !name) {
        return appRef.showToast('المرجو ملء القسم والمعرّف والاسم الكامل.', 'error');
    }
    if (allStudents.some(s => s.level === level && (s.code || '').toUpperCase() === code)) {
        return appRef.showToast('هذا المعرّف مسجّل مسبقاً في هذا المستوى!', 'warning');
    }

    const btn = rootEl.querySelector('#st-add-single-btn');
    btn.disabled = true;
    try {
        await addDoc(collection(db, 'students'), {
            level,
            className,
            code,
            name,
            password: '0000',
            createdAt: new Date().toISOString()
        });
        rootEl.querySelector('#st-add-code').value = '';
        rootEl.querySelector('#st-add-name').value = '';
        await loadAllData();
        appRef.refreshStats();
        appRef.showToast(`تمت إضافة «${name}» بنجاح 🎉`);
    } catch {
        appRef.showToast('تعذر حفظ التلميذ.', 'error');
    } finally {
        btn.disabled = false;
    }
}

async function handleBulkFileChange(file) {
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    const textarea = rootEl.querySelector('#st-bulk-text');

    try {
        if (ext === 'xlsx' || ext === 'xls') {
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: 'array' });
            const sheet = wb.Sheets[wb.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
            const lines = [];
            rows.forEach((row, idx) => {
                if (!Array.isArray(row) || row.length < 2) return;
                const c0 = String(row[0] ?? '').trim();
                const c1 = String(row[1] ?? '').trim();
                if (!c0 || !c1) return;
                if (idx === 0 && /المعرف|الرمز|code|massar|مسار|الاسم/i.test(`${c0} ${c1}`)) return;
                lines.push(`${c0} | ${c1}`);
            });
            textarea.value = lines.join('\n');
            appRef.showToast(`تمت قراءة ${lines.length} سطراً من ملف Excel. راجعها ثم اضغط استيراد.`);
        } else {
            const text = await file.text();
            textarea.value = text;
            appRef.showToast('تمت قراءة الملف النصي بنجاح.');
        }
    } catch {
        appRef.showToast('تعذر قراءة الملف المرفوع.', 'error');
    }
}

async function importBulkStudents() {
    const level = rootEl.querySelector('#st-bulk-level').value;
    const className = rootEl.querySelector('#st-bulk-class').value.trim();
    const raw = rootEl.querySelector('#st-bulk-text').value.trim();

    if (!className) return appRef.showToast('حدد اسم القسم المستهدف أولاً.', 'error');
    if (!raw) return appRef.showToast('ألصق لائحة التلاميذ أو ارفع ملف Excel أولاً.', 'error');

    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const existingCodes = new Set(
        allStudents.filter(s => s.level === level).map(s => (s.code || '').toUpperCase())
    );

    const toInsert = [];
    let skipped = 0;

    for (const line of lines) {
        const parts = line.split(/[|,;\t]+/).map(p => p.trim()).filter(Boolean);
        if (parts.length < 2) { skipped++; continue; }
        const code = parts[0].toUpperCase();
        const name = parts.slice(1).join(' ').trim();
        if (!code || !name || existingCodes.has(code)) { skipped++; continue; }
        existingCodes.add(code);
        toInsert.push({ level, className, code, name, password: '0000', createdAt: new Date().toISOString() });
    }

    if (toInsert.length === 0) {
        return appRef.showToast('لم يتم العثور على تلاميذ جدد للاستيراد (ربما هم مسجلون مسبقاً).', 'warning');
    }

    const btn = rootEl.querySelector('#st-bulk-import-btn');
    btn.disabled = true;
    btn.textContent = `جاري استيراد ${toInsert.length} تلميذاً... ⏳`;

    try {
        for (const item of toInsert) {
            await addDoc(collection(db, 'students'), item);
        }
        rootEl.querySelector('#st-bulk-text').value = '';
        rootEl.querySelector('#st-bulk-file').value = '';
        state.scheduleLevel = level;
        rootEl.querySelector('#st-sched-level').value = level;
        await loadAllData();
        appRef.refreshStats();
        appRef.showToast(`تم استيراد ${toInsert.length} تلميذاً بنجاح${skipped ? ` (وتجاوز ${skipped})` : ''}! 🎉`);
    } catch {
        appRef.showToast('حدث خطأ أثناء الاستيراد الجماعي.', 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = 'استيراد اللائحة الآن';
    }
}

async function handleStudentAction(action, id) {
    const st = allStudents.find(s => s.id === id);
    if (!st) return;

    if (action === 'reset-pass') {
        if (!confirm(`هل تريد إعادة كلمة مرور «${st.name}» إلى 0000؟`)) return;
        try {
            await updateDoc(doc(db, 'students', id), { password: '0000' });
            await loadAllData();
            appRef.refreshStats();
            appRef.showToast(`أُعيدت كلمة مرور «${st.name}» إلى 0000 🔑`);
        } catch {
            appRef.showToast('تعذر إعادة تعيين كلمة المرور.', 'error');
        }
    } else if (action === 'edit-student') {
        const newName = prompt('تعديل الاسم الكامل (اللقب ثم الاسم):', st.name);
        if (newName === null) return;
        const newClass = prompt('تعديل اسم القسم:', st.className || '');
        if (newClass === null) return;
        if (!newName.trim() || !newClass.trim()) return appRef.showToast('لا يمكن ترك الاسم أو القسم فارغاً.', 'error');
        try {
            await updateDoc(doc(db, 'students', id), { name: newName.trim(), className: newClass.trim() });
            await loadAllData();
            appRef.showToast('تم تحديث بيانات التلميذ ✓');
        } catch {
            appRef.showToast('تعذر تحديث البيانات.', 'error');
        }
    } else if (action === 'delete-student') {
        if (!confirm(`هل أنت متأكد من حذف «${st.name}» من اللائحة؟`)) return;
        try {
            await deleteDoc(doc(db, 'students', id));
            await loadAllData();
            appRef.refreshStats();
            appRef.showToast('تم حذف التلميذ.');
        } catch {
            appRef.showToast('تعذر حذف التلميذ.', 'error');
        }
    }
}

async function deleteSelectedClass() {
    if (state.filterClass === 'all') {
        return appRef.showToast('اختر أولاً قسماً محدداً من قائمة «الأقسام» لحذفه.', 'warning');
    }
    const targets = allStudents.filter(s =>
        (state.filterLevel === 'all' || s.level === state.filterLevel) &&
        (s.className || '').trim() === state.filterClass
    );
    if (targets.length === 0) return appRef.showToast('لا يوجد تلاميذ في هذا القسم.', 'warning');
    if (!confirm(`تنبيه: سيتم حذف جميع تلاميذ قسم «${state.filterClass}» (${targets.length} تلميذاً). هل أنت متأكد؟`)) return;

    try {
        for (const st of targets) {
            await deleteDoc(doc(db, 'students', st.id));
        }
        state.filterClass = 'all';
        await loadAllData();
        appRef.refreshStats();
        appRef.showToast(`تم حذف ${targets.length} تلميذاً بنجاح.`);
    } catch {
        appRef.showToast('تعذر إتمام حذف القسم.', 'error');
    }
}

function bindEvents() {
    rootEl.querySelector('#st-sched-level').addEventListener('change', e => {
        state.scheduleLevel = e.target.value;
        renderSchedules();
    });

    rootEl.querySelector('#st-add-class-btn').addEventListener('click', addManualClass);
    rootEl.querySelector('#st-add-single-btn').addEventListener('click', addSingleStudent);
    rootEl.querySelector('#st-bulk-file').addEventListener('change', e => handleBulkFileChange(e.target.files[0]));
    rootEl.querySelector('#st-bulk-import-btn').addEventListener('click', importBulkStudents);
    rootEl.querySelector('#st-export-btn').addEventListener('click', () => {
        appRef.exportTableToExcel('students-export-table', 'لائحة_التلاميذ');
    });
    rootEl.querySelector('#st-delete-class-btn').addEventListener('click', deleteSelectedClass);

    rootEl.querySelector('#st-filter-level').addEventListener('change', e => {
        state.filterLevel = e.target.value;
        populateClassFilter();
        renderStudentsTable();
    });
    rootEl.querySelector('#st-filter-class').addEventListener('change', e => {
        state.filterClass = e.target.value;
        renderStudentsTable();
    });
    rootEl.querySelector('#st-filter-status').addEventListener('change', e => {
        state.filterStatus = e.target.value;
        renderStudentsTable();
    });
    rootEl.querySelector('#st-search').addEventListener('input', e => {
        state.search = e.target.value;
        renderStudentsTable();
    });

    rootEl.addEventListener('click', e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        if (action === 'toggle-day') {
            toggleClassDay(
                btn.getAttribute('data-level'),
                btn.getAttribute('data-class'),
                Number(btn.getAttribute('data-day'))
            );
        } else {
            handleStudentAction(action, btn.getAttribute('data-id'));
        }
    });
}