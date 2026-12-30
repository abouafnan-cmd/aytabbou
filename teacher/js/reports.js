import {
    db, collection, getDocs, setDoc, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, escapeHTML, makeClassDocId
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');
const TERM_LABELS = { s1: 'الدورة الأولى', s2: 'الدورة الثانية' };

let appRef = null;
let rootEl = null;

let allStudents = [];
let allResults = [];
let allSubmissions = [];
let allNotebookChecks = [];
let allQuizzes = [];
let allAssignments = [];
let allContinuousGrades = [];

let state = {
    view: 'overview', // 'overview' | 'missing' | 'continuous'
    level: 'common-sci',
    className: 'all',
    missType: 'quiz', // 'quiz' | 'assignment'
    missActivityId: '',
    cgLevel: 'common-sci',
    cgClass: '',
    cgTerm: 's1',
    cgLabel: 'الفرض المحروس 1',
    cgPublished: true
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

function getScore20(res) {
    if (typeof res.score20 === 'number') return res.score20;
    const tot = Number(res.total) || 1;
    return Math.round(((Number(res.score) || 0) / tot) * 20 * 100) / 100;
}

function makeGradeDocId(level, term, label, code) {
    const cleanLabel = String(label || '').trim().replace(/[\/.#$\[\]\s]+/g, '_');
    return `${makeClassDocId(level, term)}__${cleanLabel}__${String(code || '').toUpperCase()}`;
}

function renderShell() {
    const levelOptions = EDITABLE_LEVELS
        .map(([k, v]) => `<option value="${k}">${escapeHTML(v)}</option>`)
        .join('');

    rootEl.innerHTML = `
        <div class="space-y-6">
            <!-- شريط التبديل بين الأقسام الثلاثة للتقارير -->
            <div class="flex flex-wrap gap-2">
                <button data-action="switch-view" data-view="overview" class="rp-tab px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-indigo-600 text-white shadow-sm">
                    📊 المعدلات والتقرير الشامل
                </button>
                <button data-action="switch-view" data-view="missing" class="rp-tab px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
                    ⏳ كشف غير المنجزين
                </button>
                <button data-action="switch-view" data-view="continuous" class="rp-tab px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
                    📋 نقط المراقبة المستمرة (اختياري)
                </button>
            </div>

            <!-- 1. التقرير الشامل والمعدلات (حصري للأستاذ) -->
            <div id="rp-view-overview" class="space-y-5">
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3">
                    <div class="flex flex-wrap gap-2.5">
                        <select id="rp-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">${levelOptions}</select>
                        <select id="rp-class" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">جميع أقسام المستوى</option>
                        </select>
                    </div>
                    <button id="rp-export-overview" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">تصدير التقرير إلى Excel 📥</button>
                </div>

                <div id="rp-overview-kpis" class="grid grid-cols-2 lg:grid-cols-4 gap-3"></div>

                <div class="bg-white/95 dark:bg-slate-900/90 p-4 sm:p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-x-auto">
                    <table id="teacher-full-report-table" class="w-full text-right text-xs sm:text-sm">
                        <thead class="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-extrabold">
                            <tr>
                                <th class="p-3">#</th>
                                <th class="p-3">المعرّف</th>
                                <th class="p-3">الاسم الكامل</th>
                                <th class="p-3">القسم</th>
                                <th class="p-3 text-center">الاختبارات</th>
                                <th class="p-3 text-center">معدل الاختبارات</th>
                                <th class="p-3 text-center">الواجبات</th>
                                <th class="p-3 text-center">معدل الواجبات</th>
                                <th class="p-3 text-center">الدفتر</th>
                                <th class="p-3 text-center">المعدل العام /20</th>
                            </tr>
                        </thead>
                        <tbody id="rp-overview-tbody" class="divide-y divide-slate-100 dark:divide-slate-800"></tbody>
                    </table>
                </div>
            </div>

            <!-- 2. كشف غير المنجزين -->
            <div id="rp-view-missing" class="hidden space-y-5">
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <select id="rp-miss-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">${levelOptions}</select>
                        <select id="rp-miss-class" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">جميع الأقسام</option>
                        </select>
                        <select id="rp-miss-type" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="quiz">📝 اختبار إلكتروني</option>
                            <option value="assignment">📌 تكليف / واجب</option>
                        </select>
                        <select id="rp-miss-activity" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="">اختر النشاط...</option>
                        </select>
                    </div>
                </div>
                <div id="rp-missing-container"></div>
            </div>

            <!-- 3. إدارة نقط المراقبة المستمرة والأنشطة المندمجة -->
            <div id="rp-view-continuous" class="hidden space-y-5">
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                    <div>
                        <h3 class="text-base font-extrabold text-slate-900 dark:text-white">📋 إدراج نقط المراقبة المستمرة والأنشطة المندمجة</h3>
                        <p class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">خدمة اختيارية تتيح لكل تلميذ الاطلاع على نقطته بسرية تامة في تبويب «نتائجي» فقط إذا اخترت نشرها.</p>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <select id="cg-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">${levelOptions}</select>
                        <select id="cg-class" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none"></select>
                        <select id="cg-term" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="s1">الدورة الأولى</option>
                            <option value="s2">الدورة الثانية</option>
                        </select>
                        <input type="text" id="cg-label" list="cg-label-presets" value="الفرض المحروس 1" placeholder="اسم الفرض أو النشاط" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                        <datalist id="cg-label-presets">
                            <option value="الفرض المحروس 1"></option>
                            <option value="الفرض المحروس 2"></option>
                            <option value="الفرض المحروس 3"></option>
                            <option value="الأنشطة المندمجة"></option>
                        </datalist>
                    </div>

                    <!-- استيراد سريع من Excel أو لصق لتعبئة الجدول -->
                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="text-xs font-extrabold text-slate-700 dark:text-slate-200">📥 تعبئة تلقائية من Excel (العمود 1: المعرّف، العمود 2: النقطة، العمود 3: ملاحظة اختيارية):</span>
                            <input type="file" id="cg-excel-file" accept=".xlsx,.xls,.csv,.txt" class="text-xs file:ml-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-emerald-50 dark:file:bg-emerald-950/60 file:text-emerald-700 dark:file:text-emerald-300 file:font-bold">
                        </div>
                        <label class="flex items-center gap-2 cursor-pointer text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                            <input type="checkbox" id="cg-published" checked class="w-4 h-4 accent-[#0f8a5a] rounded">
                            <span>نشر النقط للتلاميذ في «نتائجي»</span>
                        </label>
                    </div>

                    <div id="cg-entry-table-wrap"></div>

                    <div class="flex flex-wrap justify-between items-center gap-3 pt-2">
                        <button id="cg-save-batch" class="px-6 py-3 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-md transition-all">حفظ النقط المرصودة ✓</button>
                    </div>
                </div>

                <!-- النقط المحفوظة سابقاً لهذا القسم -->
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                    <h4 class="text-sm font-extrabold text-slate-900 dark:text-white">🗂️ الفروض المحفوظة لهذا القسم</h4>
                    <div id="cg-saved-batches" class="space-y-2"></div>
                </div>
            </div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const [stSnap, resSnap, subSnap, nbSnap, qzSnap, asgSnap, cgSnap] = await Promise.all([
            getDocs(collection(db, 'students')),
            getDocs(collection(db, 'results')),
            getDocs(collection(db, 'submissions')),
            getDocs(collection(db, 'notebook_checks')),
            getDocs(collection(db, 'quizzes')),
            getDocs(collection(db, 'assignments')),
            getDocs(collection(db, 'continuous_grades'))
        ]);

        allStudents = stSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (a.className || '').localeCompare(b.className || '', 'ar') || (a.name || '').localeCompare(b.name || '', 'ar'));
        allResults = resSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        allSubmissions = subSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        allNotebookChecks = nbSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        allQuizzes = qzSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        allAssignments = asgSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        allContinuousGrades = cgSnap.docs.map(d => ({ id: d.id, ...d.data() }));

        populateAllDropdowns();
        renderOverview();
        renderMissingReport();
        renderContinuousTable();
        renderSavedBatches();
    } catch {
        appRef.showToast('تعذر تحميل بيانات التقارير.', 'error');
    }
}

function getClassesFor(level) {
    const set = new Set();
    allStudents.forEach(s => {
        if (s.level === level && s.className) set.add(s.className.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
}

function populateAllDropdowns() {
    // 1. التقرير الشامل
    const ovCls = getClassesFor(state.level);
    const rpClassEl = rootEl.querySelector('#rp-class');
    rpClassEl.innerHTML = `<option value="all">جميع أقسام المستوى</option>` +
        ovCls.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    if (!ovCls.includes(state.className)) state.className = 'all';
    rpClassEl.value = state.className;

    // 2. كشف غير المنجزين
    const missLevel = rootEl.querySelector('#rp-miss-level').value;
    const missCls = getClassesFor(missLevel);
    const missClassEl = rootEl.querySelector('#rp-miss-class');
    const prevMissCls = missClassEl.value;
    missClassEl.innerHTML = `<option value="all">جميع أقسام المستوى</option>` +
        missCls.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    missClassEl.value = missCls.includes(prevMissCls) ? prevMissCls : 'all';

    populateMissingActivities();

    // 3. المراقبة المستمرة
    const cgCls = getClassesFor(state.cgLevel);
    const cgClassEl = rootEl.querySelector('#cg-class');
    cgClassEl.innerHTML = cgCls.length === 0
        ? `<option value="">لا توجد أقسام</option>`
        : cgCls.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    if (!cgCls.includes(state.cgClass)) state.cgClass = cgCls[0] || '';
    cgClassEl.value = state.cgClass;
}

function populateMissingActivities() {
    const missLevel = rootEl.querySelector('#rp-miss-level').value;
    const actEl = rootEl.querySelector('#rp-miss-activity');
    const items = state.missType === 'quiz'
        ? allQuizzes.filter(q => q.level === missLevel)
        : allAssignments.filter(a => a.level === missLevel);

    actEl.innerHTML = items.length === 0
        ? `<option value="">لا توجد أنشطة في هذا المستوى</option>`
        : items.map(i => `<option value="${i.id}">${escapeHTML(i.title)}</option>`).join('');

    if (items.some(i => i.id === state.missActivityId)) {
        actEl.value = state.missActivityId;
    } else {
        state.missActivityId = items[0]?.id || '';
        actEl.value = state.missActivityId;
    }
}

// ================== 1. التقرير الشامل والمعدل العام ==================
function renderOverview() {
    const students = allStudents.filter(s =>
        s.level === state.level &&
        (state.className === 'all' || (s.className || '').trim() === state.className)
    );

    // تجميع المحاولة الأولى لكل (studentCode + quizId)
    const firstQuizByStudent = new Map(); // code -> Map(quizId -> score20)
    allResults
        .slice()
        .sort((a, b) => new Date(a.submittedAt || a.date || 0) - new Date(b.submittedAt || b.date || 0))
        .forEach(r => {
            const code = String(r.code || r.studentCode || '').toUpperCase();
            if (!code || !r.quizId) return;
            if (!firstQuizByStudent.has(code)) firstQuizByStudent.set(code, new Map());
            const qMap = firstQuizByStudent.get(code);
            if (!qMap.has(r.quizId)) qMap.set(r.quizId, getScore20(r));
        });

    const gradedSubsByStudent = new Map();
    allSubmissions.forEach(s => {
        if (s.status !== 'graded') return;
        const code = String(s.studentCode || '').toUpperCase();
        if (!gradedSubsByStudent.has(code)) gradedSubsByStudent.set(code, []);
        gradedSubsByStudent.get(code).push(Number(s.score) || 0);
    });

    const nbCountByStudent = new Map();
    allNotebookChecks.forEach(n => {
        const code = String(n.studentCode || '').toUpperCase();
        nbCountByStudent.set(code, (nbCountByStudent.get(code) || 0) + 1);
    });

    const allOveralls = [];
    const allQuizAvgs = [];
    const allSubAvgs = [];
    let engagedCount = 0;

    const rowsHtml = students.map((st, idx) => {
        const code = String(st.code || '').toUpperCase();
        const qScores = Array.from((firstQuizByStudent.get(code) || new Map()).values());
        const sScores = gradedSubsByStudent.get(code) || [];
        const nbCount = nbCountByStudent.get(code) || 0;

        if (qScores.length > 0 || sScores.length > 0 || nbCount > 0) engagedCount++;

        const qAvg = qScores.length > 0 ? qScores.reduce((a, b) => a + b, 0) / qScores.length : null;
        const sAvg = sScores.length > 0 ? sScores.reduce((a, b) => a + b, 0) / sScores.length : null;
        const combined = [...qScores, ...sScores];
        const overall = combined.length > 0 ? combined.reduce((a, b) => a + b, 0) / combined.length : null;

        if (qAvg !== null) allQuizAvgs.push(qAvg);
        if (sAvg !== null) allSubAvgs.push(sAvg);
        if (overall !== null) allOveralls.push(overall);

        const overallBadge = overall === null
            ? `<span class="text-slate-400">—</span>`
            : `<span class="px-2.5 py-1 rounded-lg font-extrabold ${
                overall >= 15 ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                : overall >= 10 ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
            }">${overall.toFixed(2)}</span>`;

        return `
            <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                <td class="p-3 font-bold text-slate-400">${idx + 1}</td>
                <td class="p-3 font-mono font-bold text-indigo-700 dark:text-indigo-400" dir="ltr">${escapeHTML(st.code)}</td>
                <td class="p-3 font-extrabold text-slate-900 dark:text-white">${escapeHTML(st.name)}</td>
                <td class="p-3 text-xs font-bold">${escapeHTML(st.className || '—')}</td>
                <td class="p-3 text-center font-bold">${qScores.length}</td>
                <td class="p-3 text-center font-bold">${qAvg !== null ? qAvg.toFixed(2) : '—'}</td>
                <td class="p-3 text-center font-bold">${sScores.length}</td>
                <td class="p-3 text-center font-bold">${sAvg !== null ? sAvg.toFixed(2) : '—'}</td>
                <td class="p-3 text-center font-bold">${nbCount}</td>
                <td class="p-3 text-center">${overallBadge}</td>
            </tr>`;
    }).join('');

    const avgOf = arr => arr.length > 0 ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2) : '—';
    const engPct = students.length > 0 ? Math.round((engagedCount / students.length) * 100) : 0;

    rootEl.querySelector('#rp-overview-kpis').innerHTML = `
        <div class="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-center">
            <p class="text-[11px] font-bold text-slate-500">المعدل العام للقسم</p>
            <p class="text-xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-0.5">${avgOf(allOveralls)} / 20</p>
        </div>
        <div class="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-center">
            <p class="text-[11px] font-bold text-slate-500">معدل الاختبارات</p>
            <p class="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">${avgOf(allQuizAvgs)} / 20</p>
        </div>
        <div class="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-center">
            <p class="text-[11px] font-bold text-slate-500">معدل الواجبات</p>
            <p class="text-xl font-extrabold text-sky-600 dark:text-sky-400 mt-0.5">${avgOf(allSubAvgs)} / 20</p>
        </div>
        <div class="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-center">
            <p class="text-[11px] font-bold text-slate-500">نسبة الانخراط النشط</p>
            <p class="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-0.5">${engPct}% <span class="text-xs text-slate-400">(${engagedCount}/${students.length})</span></p>
        </div>`;

    rootEl.querySelector('#rp-overview-tbody').innerHTML = students.length === 0
        ? `<tr><td colspan="10" class="p-8 text-center text-slate-400 font-bold">لا يوجد تلاميذ في هذا المستوى/القسم.</td></tr>`
        : rowsHtml;
}

// ================== 2. كشف غير المنجزين ==================
function renderMissingReport() {
    const wrap = rootEl.querySelector('#rp-missing-container');
    const missLevel = rootEl.querySelector('#rp-miss-level').value;
    const missClass = rootEl.querySelector('#rp-miss-class').value;

    const activity = state.missType === 'quiz'
        ? allQuizzes.find(q => q.id === state.missActivityId)
        : allAssignments.find(a => a.id === state.missActivityId);

    if (!activity) {
        wrap.innerHTML = `<div class="bg-white/90 dark:bg-slate-900/85 p-8 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center text-xs font-bold text-slate-400">اختر اختباراً أو تكليفاً لاستخراج لائحة غير المنجزين.</div>`;
        return;
    }

    const targetStudents = allStudents.filter(st => {
        if (st.level !== missLevel) return false;
        if (Array.isArray(activity.targetClasses) && activity.targetClasses.length > 0) {
            if (!activity.targetClasses.map(c => c.trim()).includes((st.className || '').trim())) return false;
        }
        if (missClass !== 'all' && (st.className || '').trim() !== missClass) return false;
        return true;
    });

    const doneCodes = new Set();
    if (state.missType === 'quiz') {
        allResults.forEach(r => {
            if (r.quizId === activity.id) doneCodes.add(String(r.code || r.studentCode || '').toUpperCase());
        });
    } else if (activity.submissionType === 'notebook') {
        allNotebookChecks.forEach(n => {
            if (n.assignmentId === activity.id) doneCodes.add(String(n.studentCode || '').toUpperCase());
        });
    } else {
        allSubmissions.forEach(s => {
            if (s.assignmentId === activity.id) doneCodes.add(String(s.studentCode || '').toUpperCase());
        });
    }

    const missing = targetStudents.filter(st => !doneCodes.has(String(st.code || '').toUpperCase()));

    wrap.innerHTML = `
        <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHTML(activity.title)}</h4>
                    <p class="text-xs font-bold text-rose-600 dark:text-rose-400 mt-0.5">غير المنجزين: ${missing.length} من أصل ${targetStudents.length} تلميذاً</p>
                </div>
                ${missing.length > 0 ? `<button data-action="export-missing" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">تصدير اللائحة Excel 📥</button>` : ''}
            </div>

            ${missing.length === 0
                ? `<div class="p-6 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-center text-xs font-extrabold">أنجز جميع التلاميذ المستهدفين هذا النشاط! 🎉</div>`
                : `<div class="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                    <table id="non-submitters-report-table" class="w-full text-right text-xs sm:text-sm">
                        <thead class="bg-slate-100 dark:bg-slate-800 font-extrabold">
                            <tr><th class="p-3">#</th><th class="p-3">المعرّف</th><th class="p-3">الاسم الكامل</th><th class="p-3">القسم</th></tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                            ${missing.map((st, idx) => `
                                <tr>
                                    <td class="p-3 text-slate-400 font-bold">${idx + 1}</td>
                                    <td class="p-3 font-mono font-bold text-indigo-700 dark:text-indigo-400" dir="ltr">${escapeHTML(st.code)}</td>
                                    <td class="p-3 font-extrabold">${escapeHTML(st.name)}</td>
                                    <td class="p-3 font-bold">${escapeHTML(st.className || '—')}</td>
                                </tr>`).join('')}
                        </tbody>
                    </table>
                </div>`}
        </div>`;
}

// ================== 3. نقط المراقبة المستمرة والأنشطة المندمجة ==================
function renderContinuousTable(prefillMap = null) {
    const wrap = rootEl.querySelector('#cg-entry-table-wrap');
    const students = allStudents.filter(s =>
        s.level === state.cgLevel &&
        (s.className || '').trim() === state.cgClass
    );

    if (!state.cgClass || students.length === 0) {
        wrap.innerHTML = `<div class="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-center text-xs font-bold text-slate-400">لا يوجد تلاميذ مسجلون في القسم المحدد.</div>`;
        return;
    }

    const existingMap = new Map();
    allContinuousGrades.forEach(g => {
        if (g.level === state.cgLevel && (g.className || '').trim() === state.cgClass &&
            g.term === state.cgTerm && (g.label || '').trim() === state.cgLabel.trim()) {
            existingMap.set(String(g.studentCode || '').toUpperCase(), g);
        }
    });

    wrap.innerHTML = `
        <div class="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 max-h-[420px] overflow-y-auto">
            <table class="w-full text-right text-xs">
                <thead class="bg-slate-100 dark:bg-slate-800 font-extrabold sticky top-0">
                    <tr>
                        <th class="p-2.5">#</th>
                        <th class="p-2.5">المعرّف</th>
                        <th class="p-2.5">الاسم الكامل</th>
                        <th class="p-2.5 w-28 text-center">النقطة /20</th>
                        <th class="p-2.5">ملاحظة قصيرة (اختياري)</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                    ${students.map((st, idx) => {
                        const code = String(st.code || '').toUpperCase();
                        const pre = prefillMap?.get(code);
                        const ex = existingMap.get(code);
                        const scoreVal = pre ? pre.score : (ex ? ex.score : '');
                        const noteVal = pre ? (pre.note || '') : (ex ? (ex.note || '') : '');
                        return `
                            <tr class="cg-row" data-code="${escapeHTML(st.code)}" data-name="${escapeHTML(st.name)}">
                                <td class="p-2.5 text-slate-400 font-bold">${idx + 1}</td>
                                <td class="p-2.5 font-mono font-bold text-indigo-700 dark:text-indigo-400" dir="ltr">${escapeHTML(st.code)}</td>
                                <td class="p-2.5 font-extrabold">${escapeHTML(st.name)}</td>
                                <td class="p-2">
                                    <input type="number" min="0" max="20" step="0.25" value="${scoreVal}" class="cg-score-input w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-center font-mono font-extrabold outline-none focus:ring-2 focus:ring-emerald-500">
                                </td>
                                <td class="p-2">
                                    <input type="text" value="${escapeHTML(noteVal)}" placeholder="توجيه مختصر..." class="cg-note-input w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold outline-none focus:ring-2 focus:ring-emerald-500">
                                </td>
                            </tr>`;
                    }).join('')}
                </tbody>
            </table>
        </div>`;
}

async function handleContinuousFile(file) {
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    const map = new Map();

    try {
        let rows = [];
        if (ext === 'xlsx' || ext === 'xls') {
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: 'array' });
            rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
        } else {
            const text = await file.text();
            rows = text.split(/\r?\n/).map(l => l.split(/[|,;\t]+/).map(x => x.trim()));
        }

        rows.forEach(r => {
            if (!Array.isArray(r) || r.length < 2) return;
            const code = String(r[0] ?? '').trim().toUpperCase();
            const score = Number(String(r[1] ?? '').replace(',', '.'));
            const note = String(r[2] ?? '').trim();
            if (code && !isNaN(score) && score >= 0 && score <= 20) {
                map.set(code, { score, note });
            }
        });

        renderContinuousTable(map);
        appRef.showToast(`تمت تعبئة ${map.size} نقطة في الجدول. راجعها ثم اضغط «حفظ النقط المرصودة».`);
    } catch {
        appRef.showToast('تعذر قراءة الملف المرفوع.', 'error');
    }
}

async function saveContinuousBatch() {
    const label = rootEl.querySelector('#cg-label').value.trim();
    const term = rootEl.querySelector('#cg-term').value;
    const published = rootEl.querySelector('#cg-published').checked;
    if (!state.cgClass) return appRef.showToast('اختر قسماً أولاً.', 'error');
    if (!label) return appRef.showToast('أدخل اسم الفرض أو النشاط (مثال: الفرض المحروس 1).', 'error');

    const rows = Array.from(rootEl.querySelectorAll('.cg-row'));
    const toSave = [];
    rows.forEach(row => {
        const rawScore = row.querySelector('.cg-score-input').value.trim();
        if (rawScore === '') return;
        const score = Number(rawScore);
        if (isNaN(score) || score < 0 || score > 20) return;
        toSave.push({
            code: row.getAttribute('data-code'),
            name: row.getAttribute('data-name'),
            score,
            note: row.querySelector('.cg-note-input').value.trim()
        });
    });

    if (toSave.length === 0) return appRef.showToast('أدخل نقطة واحدة على الأقل قبل الحفظ.', 'warning');

    const btn = rootEl.querySelector('#cg-save-batch');
    btn.disabled = true;
    btn.textContent = `جاري حفظ ${toSave.length} نقطة... ⏳`;

    try {
        const now = new Date().toISOString();
        for (const item of toSave) {
            const docId = makeGradeDocId(state.cgLevel, term, label, item.code);
            await setDoc(doc(db, 'continuous_grades', docId), {
                level: state.cgLevel,
                className: state.cgClass,
                term,
                label,
                studentCode: String(item.code),
                studentName: item.name,
                score: item.score,
                note: item.note,
                published,
                updatedAt: now
            }, { merge: true });
        }
        state.cgLabel = label;
        await loadAllData();
        appRef.showToast(`تم حفظ ${toSave.length} نقطة بنجاح${published ? ' ونشرها للتلاميذ' : ' (مخفية عن التلاميذ)'} ✓`);
    } catch {
        appRef.showToast('حدث خطأ أثناء حفظ النقط.', 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = 'حفظ النقط المرصودة ✓';
    }
}

function renderSavedBatches() {
    const wrap = rootEl.querySelector('#cg-saved-batches');
    const grouped = new Map();

    allContinuousGrades
        .filter(g => g.level === state.cgLevel && (g.className || '').trim() === state.cgClass)
        .forEach(g => {
            const key = `${g.term}__${g.label}`;
            if (!grouped.has(key)) grouped.set(key, { term: g.term, label: g.label, items: [] });
            grouped.get(key).items.push(g);
        });

    if (grouped.size === 0) {
        wrap.innerHTML = `<p class="text-xs font-bold text-slate-400">لم تُسجل نقط مراقبة مستمرة لهذا القسم بعد.</p>`;
        return;
    }

    wrap.innerHTML = Array.from(grouped.values()).map(b => {
        const allPub = b.items.every(i => i.published);
        const avg = (b.items.reduce((s, i) => s + (Number(i.score) || 0), 0) / b.items.length).toFixed(2);
        return `
            <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                <div>
                    <p class="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">${escapeHTML(b.label)} <span class="text-indigo-600 dark:text-indigo-400">(${TERM_LABELS[b.term] || b.term})</span></p>
                    <p class="text-[11px] font-bold text-slate-500">${b.items.length} تلميذ • المعدل: ${avg}/20 • ${allPub ? '👁️ منشورة للتلاميذ' : '🔒 مخفية عن التلاميذ'}</p>
                </div>
                <div class="flex flex-wrap gap-1.5">
                    <button data-action="cg-load-batch" data-term="${escapeHTML(b.term)}" data-label="${escapeHTML(b.label)}" class="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-xs font-bold">تعديل ✏️</button>
                    <button data-action="cg-toggle-batch" data-term="${escapeHTML(b.term)}" data-label="${escapeHTML(b.label)}" data-pub="${!allPub}" class="px-3 py-1.5 rounded-xl text-xs font-bold ${allPub ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                        ${allPub ? 'إخفاء عن التلاميذ' : 'نشر للتلاميذ 🚀'}
                    </button>
                    <button data-action="cg-delete-batch" data-term="${escapeHTML(b.term)}" data-label="${escapeHTML(b.label)}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold">حذف 🗑️</button>
                </div>
            </div>`;
    }).join('');
}

function bindEvents() {
    rootEl.querySelector('#rp-level').addEventListener('change', e => {
        state.level = e.target.value;
        populateAllDropdowns();
        renderOverview();
    });
    rootEl.querySelector('#rp-class').addEventListener('change', e => {
        state.className = e.target.value;
        renderOverview();
    });
    rootEl.querySelector('#rp-export-overview').addEventListener('click', () => {
        appRef.exportTableToExcel('teacher-full-report-table', `تقرير_النقط_${state.level}`);
    });

    rootEl.querySelector('#rp-miss-level').addEventListener('change', () => {
        populateAllDropdowns();
        renderMissingReport();
    });
    rootEl.querySelector('#rp-miss-class').addEventListener('change', renderMissingReport);
    rootEl.querySelector('#rp-miss-type').addEventListener('change', e => {
        state.missType = e.target.value;
        populateMissingActivities();
        renderMissingReport();
    });
    rootEl.querySelector('#rp-miss-activity').addEventListener('change', e => {
        state.missActivityId = e.target.value;
        renderMissingReport();
    });

    rootEl.querySelector('#cg-level').addEventListener('change', e => {
        state.cgLevel = e.target.value;
        populateAllDropdowns();
        renderContinuousTable();
        renderSavedBatches();
    });
    rootEl.querySelector('#cg-class').addEventListener('change', e => {
        state.cgClass = e.target.value;
        renderContinuousTable();
        renderSavedBatches();
    });
    rootEl.querySelector('#cg-term').addEventListener('change', e => {
        state.cgTerm = e.target.value;
        renderContinuousTable();
    });
    rootEl.querySelector('#cg-label').addEventListener('change', e => {
        state.cgLabel = e.target.value;
        renderContinuousTable();
    });
    rootEl.querySelector('#cg-excel-file').addEventListener('change', e => handleContinuousFile(e.target.files[0]));
    rootEl.querySelector('#cg-save-batch').addEventListener('click', saveContinuousBatch);

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');

        if (action === 'switch-view') {
            state.view = btn.getAttribute('data-view');
            ['overview', 'missing', 'continuous'].forEach(v => {
                rootEl.querySelector(`#rp-view-${v}`).classList.toggle('hidden', state.view !== v);
            });
            rootEl.querySelectorAll('.rp-tab').forEach(t => {
                const isTarget = t.getAttribute('data-view') === state.view;
                t.className = isTarget
                    ? 'rp-tab px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-indigo-600 text-white shadow-sm'
                    : 'rp-tab px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800';
            });
        } else if (action === 'export-missing') {
            appRef.exportTableToExcel('non-submitters-report-table', 'غير_المنجزين');
        } else if (action === 'cg-load-batch') {
            state.cgTerm = btn.getAttribute('data-term');
            state.cgLabel = btn.getAttribute('data-label');
            rootEl.querySelector('#cg-term').value = state.cgTerm;
            rootEl.querySelector('#cg-label').value = state.cgLabel;
            renderContinuousTable();
            appRef.showToast('تم تحميل نقط الفرض في الجدول أعلاه للتعديل.');
        } else if (action === 'cg-toggle-batch') {
            const term = btn.getAttribute('data-term');
            const label = btn.getAttribute('data-label');
            const nextPub = btn.getAttribute('data-pub') === 'true';
            const targets = allContinuousGrades.filter(g =>
                g.level === state.cgLevel && (g.className || '').trim() === state.cgClass &&
                g.term === term && g.label === label
            );
            try {
                for (const g of targets) {
                    await updateDoc(doc(db, 'continuous_grades', g.id), { published: nextPub });
                }
                await loadAllData();
                appRef.showToast(nextPub ? 'تم نشر النقط للتلاميذ 🚀' : 'تم إخفاء النقط عن التلاميذ 🔒');
            } catch {
                appRef.showToast('تعذر تحديث حالة النشر.', 'error');
            }
        } else if (action === 'cg-delete-batch') {
            const term = btn.getAttribute('data-term');
            const label = btn.getAttribute('data-label');
            if (!confirm(`هل تريد حذف جميع نقط «${label}» لهذا القسم نهائياً؟`)) return;
            const targets = allContinuousGrades.filter(g =>
                g.level === state.cgLevel && (g.className || '').trim() === state.cgClass &&
                g.term === term && g.label === label
            );
            try {
                for (const g of targets) {
                    await deleteDoc(doc(db, 'continuous_grades', g.id));
                }
                await loadAllData();
                appRef.showToast('تم حذف دفعة النقط بنجاح.');
            } catch {
                appRef.showToast('تعذر حذف النقط.', 'error');
            }
        }
    });
}