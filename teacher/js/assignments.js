import {
    db, collection, addDoc, getDocs, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, COMPONENTS, WEEKDAYS_AR, MONTHS_AR,
    escapeHTML, makeClassDocId, formatArabicDate, getUpcomingClassDates
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');
const TYPE_LABELS = {
    notebook: '📓 في دفتر الإعداد القبلي',
    text: '✍️ إجابة نصية بالمنصة',
    link: '🔗 إرفاق رابط (Drive/ملف)'
};

let appRef = null;
let rootEl = null;

let assignments = [];
let studentsByLevel = {};
let classSchedules = {};

// حالة النموذج الحالي
let editingId = null;
let formState = {
    level: 'common-sci',
    selectedClasses: {}, // { [className]: { checked: true, open: false, date: 'YYYY-MM-DD' } }
    openCalendarClass: null,
    calendarMonth: new Date().getMonth(),
    calendarYear: new Date().getFullYear(),
    archiveLevel: 'all'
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

    rootEl.innerHTML = `
        <div class="space-y-6">
            <!-- نموذج إنشاء / تعديل التكليف -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
                <div class="flex items-center justify-between gap-3">
                    <h2 id="asg-form-title" class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>📌</span><span>إضافة تكليف جديد</span>
                    </h2>
                    <button id="asg-cancel-edit" class="hidden px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 text-xs font-bold">إلغاء التعديل ✕</button>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">المستوى الدراسي</label>
                        <select id="asg-level" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${levelOptions}
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">المكون</label>
                        <select id="asg-component" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${compOptions}
                        </select>
                    </div>
                    <div class="sm:col-span-2 lg:col-span-1">
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">طريقة الإنجاز</label>
                        <select id="asg-type" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            <option value="notebook">📓 إنجاز في دفتر الإعداد القبلي</option>
                            <option value="text">✍️ إجابة نصية داخل المنصة</option>
                            <option value="link">🔗 إرفاق رابط ملف أو وثيقة</option>
                        </select>
                    </div>
                </div>

                <div id="asg-late-policy-wrap" class="hidden p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <span class="text-xs font-bold text-slate-700 dark:text-slate-200">بعد مرور الموعد المحدد (للواجبات الإلكترونية):</span>
                    <select id="asg-allow-late" class="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none">
                        <option value="true">السماح بالإرسال المتأخر (مع شارة «متأخر» في التصحيح)</option>
                        <option value="false">إغلاق زر الإرسال تلقائياً فور انتهاء اليوم</option>
                    </select>
                </div>

                <div class="space-y-3">
                    <input type="text" id="asg-title" placeholder="عنوان التكليف (مثال: الإعداد القبلي لنص: الخطاب الإشهاري)" class="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    <textarea id="asg-instructions" rows="4" placeholder="الأسئلة والتوجيهات المطلوبة من التلميذ..." class="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-semibold outline-none focus:ring-2 focus:ring-indigo-500"></textarea>
                </div>

                <!-- اختيار الأقسام المستهدفة واليومية الذكية -->
                <div class="p-4 sm:p-5 rounded-2xl bg-indigo-50/50 dark:bg-slate-800/50 border border-indigo-200/70 dark:border-slate-700 space-y-4">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">🎯 الأقسام المستهدفة وموعد الإنجاز</h3>
                            <p class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">حدّد قسماً أو أكثر، ثم اختر موعده من حصصه الأسبوعية أو اتركه مفتوحاً.</p>
                        </div>
                        <div class="flex gap-2">
                            <button type="button" id="asg-select-all-cls" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold">تحديد كل أقسام المستوى</button>
                            <button type="button" id="asg-clear-all-cls" class="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold">إلغاء الكل</button>
                        </div>
                    </div>
                    <div id="asg-classes-picker" class="space-y-3"></div>
                </div>

                <div class="flex flex-wrap gap-3">
                    <button type="button" id="asg-save-publish" class="flex-1 min-w-[180px] py-3.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-sm font-extrabold shadow-md transition-all">حفظ ونشر للتلاميذ 🚀</button>
                    <button type="button" id="asg-save-draft" class="px-6 py-3.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-sm font-bold transition-all">حفظ كمسودة 📝</button>
                </div>
            </div>

            <!-- أرشيف التكليفات -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">🗂️ أرشيف التكليفات</h3>
                    <select id="asg-archive-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">جميع المستويات</option>
                        ${levelOptions}
                    </select>
                </div>
                <div id="asg-archive-list" class="space-y-3"></div>
            </div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const [asgSnap, stSnap, clsSnap] = await Promise.all([
            getDocs(collection(db, 'assignments')),
            getDocs(collection(db, 'students')),
            getDocs(collection(db, 'classes'))
        ]);

        assignments = asgSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

        studentsByLevel = {};
        stSnap.docs.forEach(d => {
            const st = d.data();
            if (!st.level || !st.className) return;
            if (!studentsByLevel[st.level]) studentsByLevel[st.level] = new Set();
            studentsByLevel[st.level].add(st.className.trim());
        });

        classSchedules = {};
        clsSnap.docs.forEach(d => {
            const data = d.data();
            classSchedules[d.id] = data;
            if (data.level && data.className) {
                if (!studentsByLevel[data.level]) studentsByLevel[data.level] = new Set();
                studentsByLevel[data.level].add(data.className.trim());
            }
        });

        renderClassPicker();
        renderArchive();
    } catch {
        appRef.showToast('تعذر تحميل بيانات التكليفات.', 'error');
    }
}

function getClassesForLevel(level) {
    return Array.from(studentsByLevel[level] || []).sort((a, b) => a.localeCompare(b, 'ar'));
}

function getAllowedDays(level, className) {
    const docId = makeClassDocId(level, className);
    const days = classSchedules[docId]?.days;
    return Array.isArray(days) ? days : [];
}

function ensureClassEntry(clsName) {
    if (!formState.selectedClasses[clsName]) {
        formState.selectedClasses[clsName] = { checked: false, open: false, date: '' };
    }
    return formState.selectedClasses[clsName];
}

function renderMiniCalendar(clsName, allowedDays, selectedIso) {
    const year = formState.calendarYear;
    const month = formState.calendarMonth;
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // نبدأ الأسبوع بالإثنين (0 = الإثنين ... 6 = الأحد)
    const startOffset = (firstDay.getDay() + 6) % 7;

    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const headers = ['إث', 'ثل', 'أر', 'خم', 'جم', 'سب', 'أح']
        .map(h => `<div class="text-center text-[10px] font-extrabold text-slate-400 py-1">${h}</div>`)
        .join('');

    let cells = '';
    for (let i = 0; i < startOffset; i++) {
        cells += `<div></div>`;
    }

    const restrictDays = allowedDays.length > 0;
    for (let day = 1; day <= daysInMonth; day++) {
        const dObj = new Date(year, month, day);
        const dow = dObj.getDay();
        const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const isAllowed = restrictDays ? allowedDays.includes(dow) : (dow !== 0);
        const isSelected = selectedIso === iso;
        const isToday = iso === todayIso;

        if (isAllowed) {
            cells += `
                <button type="button"
                    data-action="pick-cal-date"
                    data-class="${escapeHTML(clsName)}"
                    data-date="${iso}"
                    class="h-8 rounded-lg text-xs font-extrabold transition-all ${
                        isSelected
                            ? 'bg-[#0f8a5a] text-white shadow'
                            : isToday
                                ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-200 ring-1 ring-indigo-400'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200 dark:hover:bg-emerald-800'
                    }">
                    ${day}
                </button>`;
        } else {
            cells += `<div class="h-8 rounded-lg text-xs font-semibold text-slate-300 dark:text-slate-700 flex items-center justify-center select-none">${day}</div>`;
        }
    }

    return `
        <div class="mt-3 p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-slate-700 shadow-sm max-w-xs space-y-2.5">
            <div class="flex items-center justify-between gap-2">
                <button type="button" data-action="cal-prev" class="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold text-xs">‹</button>
                <span class="text-xs font-extrabold text-slate-800 dark:text-white">${MONTHS_AR[month]} ${year}</span>
                <button type="button" data-action="cal-next" class="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold text-xs">›</button>
            </div>
            <div class="grid grid-cols-7 gap-1">${headers}${cells}</div>
            <p class="text-[10px] font-bold text-slate-400 text-center">
                ${restrictDays ? `الأيام المفعّلة: ${allowedDays.map(d => WEEKDAYS_AR[d]).join('، ')}` : 'لم يُضبط جدول هذا القسم بعد (كل أيام الأسبوع متاحة مؤقتاً).'}
            </p>
        </div>`;
}

function renderClassPicker() {
    const wrap = rootEl.querySelector('#asg-classes-picker');
    const level = formState.level;
    const classes = getClassesForLevel(level);

    if (classes.length === 0) {
        wrap.innerHTML = `
            <div class="p-4 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs font-bold text-slate-500">
                لا توجد أقسام مسجّلة في «${escapeHTML(LEVELS[level] || level)}». سجّل التلاميذ أو الأقسام من تبويب «التلاميذ والأقسام» أولاً.
            </div>`;
        return;
    }

    wrap.innerHTML = classes.map(clsName => {
        const entry = ensureClassEntry(clsName);
        const allowedDays = getAllowedDays(level, clsName);
        const upcoming = getUpcomingClassDates(allowedDays, 4);
        const isCalOpen = formState.openCalendarClass === clsName;

        const quickDatesHtml = upcoming.length > 0
            ? upcoming.map(u => `
                <button type="button"
                    data-action="pick-quick-date"
                    data-class="${escapeHTML(clsName)}"
                    data-date="${u.iso}"
                    class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                        entry.date === u.iso && !entry.open
                            ? 'bg-[#0f8a5a] text-white border-[#0f8a5a] shadow-sm'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }">
                    ${escapeHTML(u.label)}
                </button>`).join('')
            : `<button type="button" data-action="go-schedules" class="text-[11px] font-bold text-amber-600 dark:text-amber-400 underline">اضبط أيام حصص هذا القسم لتفعيل الاختصارات 🗓️</button>`;

        return `
            <div class="p-4 rounded-2xl bg-white dark:bg-slate-900 border transition-all ${entry.checked ? 'border-emerald-400 dark:border-emerald-700 shadow-sm' : 'border-slate-200/80 dark:border-slate-800'}">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <label class="flex items-center gap-2.5 cursor-pointer select-none">
                        <input type="checkbox" data-action="toggle-class" data-class="${escapeHTML(clsName)}" ${entry.checked ? 'checked' : ''} class="w-4 h-4 accent-[#0f8a5a] rounded">
                        <span class="font-extrabold text-sm text-slate-900 dark:text-white">${escapeHTML(clsName)}</span>
                        ${allowedDays.length > 0 ? `<span class="text-[10px] font-bold text-slate-400">(${allowedDays.map(d => WEEKDAYS_AR[d]).join(' - ')})</span>` : ''}
                    </label>
                    ${entry.checked ? `
                        <div class="flex items-center gap-2">
                            <span class="text-[11px] font-extrabold ${entry.open ? 'text-emerald-600 dark:text-emerald-400' : entry.date ? 'text-indigo-700 dark:text-indigo-300' : 'text-amber-600'}">
                                ${entry.open ? '🟢 أجل مفتوح' : entry.date ? `📅 ${formatArabicDate(entry.date)}` : '⚠️ اختر موعداً أو فعّل الأجل المفتوح'}
                            </span>
                        </div>
                    ` : ''}
                </div>

                ${entry.checked ? `
                    <div class="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div class="flex flex-wrap items-center gap-2">
                            <button type="button"
                                data-action="toggle-open"
                                data-class="${escapeHTML(clsName)}"
                                class="px-3 py-1.5 rounded-xl text-[11px] font-extrabold border transition-all ${
                                    entry.open
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                }">
                                ${entry.open ? '✓ أجل مفتوح' : 'تركه مفتوحاً'}
                            </button>
                            ${!entry.open ? `
                                <button type="button"
                                    data-action="toggle-cal"
                                    data-class="${escapeHTML(clsName)}"
                                    class="px-3 py-1.5 rounded-xl text-[11px] font-extrabold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                    📅 ${isCalOpen ? 'إغلاق اليومية' : 'يومية القسم'}
                                </button>
                            ` : ''}
                        </div>
                        ${!entry.open ? `<div class="flex flex-wrap items-center gap-1.5">${quickDatesHtml}</div>` : ''}
                        ${!entry.open && isCalOpen ? renderMiniCalendar(clsName, allowedDays, entry.date) : ''}
                    </div>
                ` : ''}
            </div>`;
    }).join('');
}

async function saveAssignment(published) {
    const level = rootEl.querySelector('#asg-level').value;
    const component = rootEl.querySelector('#asg-component').value;
    const submissionType = rootEl.querySelector('#asg-type').value;
    const allowLate = rootEl.querySelector('#asg-allow-late').value === 'true';
    const title = rootEl.querySelector('#asg-title').value.trim();
    const instructions = rootEl.querySelector('#asg-instructions').value.trim();

    if (!title) return appRef.showToast('أدخل عنوان التكليف أولاً.', 'error');

    const classes = getClassesForLevel(level);
    const targetClasses = [];
    const deadlines = {};

    for (const clsName of classes) {
        const entry = formState.selectedClasses[clsName];
        if (entry && entry.checked) {
            if (!entry.open && !entry.date) {
                return appRef.showToast(`حدّد موعداً لقسم «${clsName}» أو اختر «تركه مفتوحاً».`, 'warning');
            }
            targetClasses.push(clsName);
            deadlines[clsName] = entry.open ? '' : entry.date;
        }
    }

    if (targetClasses.length === 0) {
        return appRef.showToast('اختر قسماً واحداً على الأقل لاستهدافه بهذا التكليف.', 'error');
    }

    const payload = {
        level,
        component,
        submissionType,
        allowLate: submissionType === 'notebook' ? true : allowLate,
        title,
        instructions,
        targetClasses,
        deadlines,
        published,
        updatedAt: new Date().toISOString()
    };

    try {
        if (editingId) {
            await updateDoc(doc(db, 'assignments', editingId), payload);
            appRef.showToast(published ? 'تم تحديث ونشر التكليف بنجاح ✓' : 'تم حفظ التعديلات كمسودة.');
        } else {
            payload.createdAt = new Date().toISOString();
            await addDoc(collection(db, 'assignments'), payload);
            appRef.showToast(published ? 'تم نشر التكليف للأقسام المحددة 🚀' : 'تم حفظ التكليف كمسودة 📝');
        }
        resetForm();
        await loadAllData();
    } catch {
        appRef.showToast('حدث خطأ أثناء حفظ التكليف.', 'error');
    }
}

function resetForm() {
    editingId = null;
    rootEl.querySelector('#asg-form-title').innerHTML = `<span>📌</span><span>إضافة تكليف جديد</span>`;
    rootEl.querySelector('#asg-cancel-edit').classList.add('hidden');
    rootEl.querySelector('#asg-title').value = '';
    rootEl.querySelector('#asg-instructions').value = '';
    formState.selectedClasses = {};
    formState.openCalendarClass = null;
    renderClassPicker();
}

function startEdit(id) {
    const asg = assignments.find(a => a.id === id);
    if (!asg) return;

    editingId = id;
    formState.level = asg.level || 'common-sci';
    rootEl.querySelector('#asg-level').value = formState.level;
    rootEl.querySelector('#asg-component').value = asg.component || COMPONENTS[0];
    rootEl.querySelector('#asg-type').value = asg.submissionType || 'notebook';
    rootEl.querySelector('#asg-allow-late').value = String(asg.allowLate !== false);
    rootEl.querySelector('#asg-title').value = asg.title || '';
    rootEl.querySelector('#asg-instructions').value = asg.instructions || '';
    toggleLatePolicyVisibility();

    formState.selectedClasses = {};
    formState.openCalendarClass = null;
    const targets = Array.isArray(asg.targetClasses) ? asg.targetClasses : getClassesForLevel(formState.level);
    targets.forEach(clsName => {
        const d = asg.deadlines?.[clsName] ?? asg.dueDate ?? '';
        formState.selectedClasses[clsName] = {
            checked: true,
            open: !d,
            date: d || ''
        };
    });

    rootEl.querySelector('#asg-form-title').innerHTML = `<span>✏️</span><span>تعديل التكليف</span>`;
    rootEl.querySelector('#asg-cancel-edit').classList.remove('hidden');
    renderClassPicker();
    rootEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderArchive() {
    const listEl = rootEl.querySelector('#asg-archive-list');
    const filtered = assignments.filter(a => formState.archiveLevel === 'all' || a.level === formState.archiveLevel);

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="p-8 text-center text-xs font-bold text-slate-400">لا توجد تكليفات في الأرشيف بعد.</div>`;
        return;
    }

    listEl.innerHTML = filtered.map(a => {
        const targets = Array.isArray(a.targetClasses) ? a.targetClasses : [];
        const badges = targets.length > 0
            ? targets.map(cls => {
                const d = a.deadlines?.[cls];
                return `<span class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    ${escapeHTML(cls)}: ${d ? formatArabicDate(d) : 'أجل مفتوح 🟢'}
                </span>`;
            }).join('')
            : `<span class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-500">جميع أقسام المستوى</span>`;

        return `
            <div class="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${a.published ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'}">
                                ${a.published ? 'منشور ✓' : 'مسودة 📝'}
                            </span>
                            <span class="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">${escapeHTML(LEVELS[a.level] || a.level)}</span>
                            ${a.component ? `<span class="px-2.5 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-700 text-[11px] font-bold">${escapeHTML(a.component)}</span>` : ''}
                            <span class="text-[11px] font-bold text-slate-500">${TYPE_LABELS[a.submissionType] || TYPE_LABELS.notebook}</span>
                        </div>
                        <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHTML(a.title)}</h4>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <button data-action="toggle-pub" data-id="${a.id}" class="px-3 py-1.5 rounded-xl text-[11px] font-bold ${a.published ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                            ${a.published ? 'إخفاء كمسودة' : 'نشر الآن 🚀'}
                        </button>
                        <button data-action="edit-asg" data-id="${a.id}" class="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold">تعديل ✏️</button>
                        <button data-action="delete-asg" data-id="${a.id}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[11px] font-bold">حذف 🗑️</button>
                    </div>
                </div>
                <div class="flex flex-wrap gap-1.5">${badges}</div>
            </div>`;
    }).join('');
}

function toggleLatePolicyVisibility() {
    const type = rootEl.querySelector('#asg-type').value;
    const wrap = rootEl.querySelector('#asg-late-policy-wrap');
    wrap.classList.toggle('hidden', type === 'notebook');
}

function bindEvents() {
    rootEl.querySelector('#asg-level').addEventListener('change', e => {
        formState.level = e.target.value;
        formState.selectedClasses = {};
        formState.openCalendarClass = null;
        renderClassPicker();
    });
    rootEl.querySelector('#asg-type').addEventListener('change', toggleLatePolicyVisibility);
    rootEl.querySelector('#asg-cancel-edit').addEventListener('click', resetForm);
    rootEl.querySelector('#asg-save-publish').addEventListener('click', () => saveAssignment(true));
    rootEl.querySelector('#asg-save-draft').addEventListener('click', () => saveAssignment(false));

    rootEl.querySelector('#asg-select-all-cls').addEventListener('click', () => {
        getClassesForLevel(formState.level).forEach(clsName => {
            const entry = ensureClassEntry(clsName);
            entry.checked = true;
        });
        renderClassPicker();
    });
    rootEl.querySelector('#asg-clear-all-cls').addEventListener('click', () => {
        formState.selectedClasses = {};
        formState.openCalendarClass = null;
        renderClassPicker();
    });
    rootEl.querySelector('#asg-archive-level').addEventListener('change', e => {
        formState.archiveLevel = e.target.value;
        renderArchive();
    });

    rootEl.addEventListener('change', e => {
        const cb = e.target.closest('input[data-action="toggle-class"]');
        if (!cb) return;
        const clsName = cb.getAttribute('data-class');
        const entry = ensureClassEntry(clsName);
        entry.checked = cb.checked;
        if (!cb.checked && formState.openCalendarClass === clsName) {
            formState.openCalendarClass = null;
        }
        renderClassPicker();
    });

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const clsName = btn.getAttribute('data-class');

        if (action === 'toggle-open') {
            const entry = ensureClassEntry(clsName);
            entry.open = !entry.open;
            if (entry.open) {
                entry.date = '';
                if (formState.openCalendarClass === clsName) formState.openCalendarClass = null;
            }
            renderClassPicker();
        } else if (action === 'pick-quick-date' || action === 'pick-cal-date') {
            const entry = ensureClassEntry(clsName);
            entry.open = false;
            entry.date = btn.getAttribute('data-date');
            formState.openCalendarClass = null;
            renderClassPicker();
        } else if (action === 'toggle-cal') {
            formState.openCalendarClass = formState.openCalendarClass === clsName ? null : clsName;
            renderClassPicker();
        } else if (action === 'cal-prev') {
            formState.calendarMonth--;
            if (formState.calendarMonth < 0) { formState.calendarMonth = 11; formState.calendarYear--; }
            renderClassPicker();
        } else if (action === 'cal-next') {
            formState.calendarMonth++;
            if (formState.calendarMonth > 11) { formState.calendarMonth = 0; formState.calendarYear++; }
            renderClassPicker();
        } else if (action === 'go-schedules') {
            appRef.switchTab('students');
        } else if (action === 'edit-asg') {
            startEdit(btn.getAttribute('data-id'));
        } else if (action === 'toggle-pub') {
            const id = btn.getAttribute('data-id');
            const asg = assignments.find(a => a.id === id);
            if (!asg) return;
            await updateDoc(doc(db, 'assignments', id), { published: !asg.published });
            await loadAllData();
            appRef.showToast(!asg.published ? 'تم نشر التكليف 🚀' : 'تم تحويله إلى مسودة.');
        } else if (action === 'delete-asg') {
            const id = btn.getAttribute('data-id');
            if (!confirm('هل تريد حذف هذا التكليف نهائياً؟')) return;
            await deleteDoc(doc(db, 'assignments', id));
            await loadAllData();
            appRef.showToast('تم حذف التكليف.');
        }
    });
}