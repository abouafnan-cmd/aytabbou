import {
    db, collection, getDocs, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, escapeHTML, formatRelativeDate
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');

const QUICK_FEEDBACKS = [
    'عمل متقن ومميز، أحسنت! 🌟',
    'تحليل موفق، انتبه لبعض الأخطاء الإملائية والهمزات ✍️',
    'محاولة جيدة، تحتاج إلى توسيع أكثر وتوظيف شواهد 📌',
    'إجابة مختصرة جداً، يُرجى مراجعة الدرس وإثراء التحليل 📖'
];

let appRef = null;
let rootEl = null;

let submissions = [];
let assignments = [];
let notebookChecks = [];
let allStudents = [];

let state = {
    view: 'submissions', // 'submissions' | 'notebook'
    status: 'pending',   // 'pending' | 'graded' | 'all'
    level: 'all',
    className: 'all',
    assignmentId: 'all',
    nbLevel: 'common-sci',
    nbClass: 'all',
    nbAssignmentId: ''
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
            <!-- شريط التبديل بين الواجبات الإلكترونية ومتابعة الدفتر -->
            <div class="flex flex-wrap gap-2">
                <button data-action="switch-view" data-view="submissions" id="gr-btn-sub" class="px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-indigo-600 text-white shadow-sm">
                    ✔️ تصحيح الواجبات الإلكترونية
                </button>
                <button data-action="switch-view" data-view="notebook" id="gr-btn-nb" class="px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
                    📓 متابعة الإعداد القبلي (الدفتر)
                </button>
            </div>

            <!-- 1. قسم تصحيح الواجبات الإلكترونية -->
            <div id="gr-view-submissions" class="space-y-4">
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <select id="gr-filter-status" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="pending" selected>⏳ تنتظر التصحيح فقط</option>
                            <option value="graded">✅ المُصحَّحة</option>
                            <option value="all">الكل</option>
                        </select>
                        <select id="gr-filter-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">جميع المستويات</option>
                            ${levelOptions}
                        </select>
                        <select id="gr-filter-class" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">جميع الأقسام</option>
                        </select>
                        <select id="gr-filter-asg" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">جميع التكليفات</option>
                        </select>
                    </div>
                    <p id="gr-count-summary" class="text-xs font-bold text-slate-500 dark:text-slate-400"></p>
                </div>

                <div id="gr-submissions-list" class="space-y-4"></div>
            </div>

            <!-- 2. قسم متابعة الإعداد القبلي في الدفتر -->
            <div id="gr-view-notebook" class="hidden space-y-4">
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <select id="gr-nb-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            ${levelOptions}
                        </select>
                        <select id="gr-nb-class" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="all">جميع أقسام المستوى</option>
                        </select>
                        <select id="gr-nb-asg" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            <option value="">اختر تكليف الإعداد القبلي...</option>
                        </select>
                    </div>
                </div>

                <div id="gr-notebook-report" class="space-y-4"></div>
            </div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const [subSnap, asgSnap, nbSnap, stSnap] = await Promise.all([
            getDocs(collection(db, 'submissions')),
            getDocs(collection(db, 'assignments')),
            getDocs(collection(db, 'notebook_checks')),
            getDocs(collection(db, 'students'))
        ]);

        submissions = subSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));
        assignments = asgSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        notebookChecks = nbSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        allStudents = stSnap.docs.map(d => ({ id: d.id, ...d.data() }));

        populateSubmissionFilters();
        populateNotebookFilters();
        renderSubmissions();
        renderNotebookReport();
    } catch {
        appRef.showToast('تعذر تحميل بيانات التصحيح.', 'error');
    }
}

function populateSubmissionFilters() {
    const clsSelect = rootEl.querySelector('#gr-filter-class');
    const asgSelect = rootEl.querySelector('#gr-filter-asg');

    const clsSet = new Set();
    submissions.forEach(s => {
        if ((state.level === 'all' || s.level === state.level) && s.className) {
            clsSet.add(s.className.trim());
        }
    });
    const clsList = Array.from(clsSet).sort((a, b) => a.localeCompare(b, 'ar'));
    clsSelect.innerHTML = `<option value="all">جميع الأقسام</option>` +
        clsList.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    clsSelect.value = clsList.includes(state.className) ? state.className : 'all';
    state.className = clsSelect.value;

    const elecAsgs = assignments.filter(a =>
        a.submissionType !== 'notebook' &&
        (state.level === 'all' || a.level === state.level)
    );
    asgSelect.innerHTML = `<option value="all">جميع التكليفات</option>` +
        elecAsgs.map(a => `<option value="${a.id}">${escapeHTML(a.title)}</option>`).join('');
    asgSelect.value = elecAsgs.some(a => a.id === state.assignmentId) ? state.assignmentId : 'all';
    state.assignmentId = asgSelect.value;
}

function populateNotebookFilters() {
    const clsSelect = rootEl.querySelector('#gr-nb-class');
    const asgSelect = rootEl.querySelector('#gr-nb-asg');

    const clsSet = new Set();
    allStudents.forEach(st => {
        if (st.level === state.nbLevel && st.className) clsSet.add(st.className.trim());
    });
    const clsList = Array.from(clsSet).sort((a, b) => a.localeCompare(b, 'ar'));
    clsSelect.innerHTML = `<option value="all">جميع أقسام المستوى</option>` +
        clsList.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    clsSelect.value = clsList.includes(state.nbClass) ? state.nbClass : 'all';
    state.nbClass = clsSelect.value;

    const nbAsgs = assignments.filter(a => a.submissionType === 'notebook' && a.level === state.nbLevel);
    asgSelect.innerHTML = nbAsgs.length === 0
        ? `<option value="">لا توجد تكليفات دفتر في هذا المستوى</option>`
        : nbAsgs.map(a => `<option value="${a.id}">${escapeHTML(a.title)}</option>`).join('');

    if (nbAsgs.some(a => a.id === state.nbAssignmentId)) {
        asgSelect.value = state.nbAssignmentId;
    } else {
        state.nbAssignmentId = nbAsgs[0]?.id || '';
        asgSelect.value = state.nbAssignmentId;
    }
}

function renderSubmissions() {
    const listEl = rootEl.querySelector('#gr-submissions-list');
    const summaryEl = rootEl.querySelector('#gr-count-summary');

    const filtered = submissions.filter(s => {
        if (state.status !== 'all' && s.status !== state.status) return false;
        if (state.level !== 'all' && s.level !== state.level) return false;
        if (state.className !== 'all' && (s.className || '').trim() !== state.className) return false;
        if (state.assignmentId !== 'all' && s.assignmentId !== state.assignmentId) return false;
        return true;
    });

    const pendingTotal = submissions.filter(s => s.status === 'pending').length;
    summaryEl.textContent = `المعروض حالياً: ${filtered.length} واجب • إجمالي المنتظر للتصحيح بالمنصة: ${pendingTotal}`;

    if (filtered.length === 0) {
        listEl.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                <div class="text-4xl">✨</div>
                <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">
                    ${state.status === 'pending' ? 'لا توجد واجبات معلقة تنتظر التصحيح حالياً!' : 'لا توجد واجبات مطابقة للتصفية.'}
                </p>
            </div>`;
        return;
    }

    listEl.innerHTML = filtered.map(sub => {
        const isGraded = sub.status === 'graded';
        const contentHtml = sub.submissionType === 'link'
            ? `<a href="${escapeHTML(sub.content)}" target="_blank" rel="noopener" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-extrabold break-all">
                   🔗 فتح رابط الإجابة المرفق ↗
               </a>`
            : `<div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 whitespace-pre-line leading-relaxed max-h-60 overflow-y-auto">${escapeHTML(sub.content)}</div>`;

        return `
            <article class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border ${isGraded ? 'border-emerald-200/80 dark:border-emerald-900/60' : 'border-amber-200/80 dark:border-amber-900/60'} shadow-sm space-y-4">
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${isGraded ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'}">
                                ${isGraded ? `✅ مُصحَّح (${sub.score} / 20)` : '⏳ ينتظر التصحيح'}
                            </span>
                            ${sub.isLate ? `<span class="px-2.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-extrabold">أُرسل متأخراً ⚠️</span>` : ''}
                            <span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(sub.className || '—')}</span>
                            <span class="text-[11px] font-bold text-slate-400">${formatRelativeDate(sub.submittedAt)}</span>
                        </div>
                        <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
                            ${escapeHTML(sub.studentName)} <span class="font-mono text-xs text-slate-400" dir="ltr">(${escapeHTML(sub.studentCode)})</span>
                        </h4>
                        <p class="text-xs font-bold text-indigo-700 dark:text-indigo-400">📌 ${escapeHTML(sub.assignmentTitle || 'واجب منزلي')}</p>
                    </div>
                    <button data-action="delete-sub" data-id="${sub.id}" class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold">حذف 🗑️</button>
                </div>

                ${contentHtml}

                <!-- منطقة رصد النقطة والملاحظة التوجيهية -->
                <div class="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 space-y-3">
                    <div class="flex flex-wrap gap-1.5">
                        ${QUICK_FEEDBACKS.map(fb => `
                            <button type="button" data-action="quick-fb" data-id="${sub.id}" data-text="${escapeHTML(fb)}" class="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 transition-colors">
                                + ${escapeHTML(fb)}
                            </button>`).join('')}
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                        <div class="sm:col-span-3">
                            <label class="block text-[10px] font-bold text-slate-500 mb-1">النقطة (على 20)</label>
                            <input type="number" id="score-${sub.id}" min="0" max="20" step="0.25" value="${isGraded ? sub.score : ''}" placeholder="مثال: 16.5" class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono font-extrabold text-center outline-none focus:ring-2 focus:ring-emerald-500">
                        </div>
                        <div class="sm:col-span-6">
                            <label class="block text-[10px] font-bold text-slate-500 mb-1">ملاحظة توجيهية للتلميذ (اختياري)</label>
                            <input type="text" id="fb-${sub.id}" value="${escapeHTML(sub.feedback || '')}" placeholder="اكتب توجيهاً موجزاً يظهر للتلميذ..." class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500">
                        </div>
                        <div class="sm:col-span-3 sm:pt-4">
                            <button data-action="save-grade" data-id="${sub.id}" class="w-full py-2.5 px-4 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition-all">
                                ${isGraded ? 'تحديث التصحيح ✓' : 'اعتماد النقطة ✓'}
                            </button>
                        </div>
                    </div>
                </div>
            </article>`;
    }).join('');
}

function renderNotebookReport() {
    const wrap = rootEl.querySelector('#gr-notebook-report');
    const asg = assignments.find(a => a.id === state.nbAssignmentId);

    if (!asg) {
        wrap.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center text-xs font-bold text-slate-400">
                اختر تكليف إعداد قبلي لعرض تتبع إنجاز التلاميذ في دفاترهم.
            </div>`;
        return;
    }

    const targets = allStudents.filter(st => {
        if (st.level !== asg.level) return false;
        if (Array.isArray(asg.targetClasses) && asg.targetClasses.length > 0) {
            if (!asg.targetClasses.map(c => c.trim()).includes((st.className || '').trim())) return false;
        }
        if (state.nbClass !== 'all' && (st.className || '').trim() !== state.nbClass) return false;
        return true;
    }).sort((a, b) => (a.className || '').localeCompare(b.className || '', 'ar') || (a.name || '').localeCompare(b.name || '', 'ar'));

    const checkedCodes = new Set(
        notebookChecks
            .filter(c => c.assignmentId === asg.id)
            .map(c => String(c.studentCode || '').toUpperCase())
    );

    const doneList = targets.filter(s => checkedCodes.has(String(s.code || '').toUpperCase()));
    const pendingList = targets.filter(s => !checkedCodes.has(String(s.code || '').toUpperCase()));
    const pct = targets.length > 0 ? Math.round((doneList.length / targets.length) * 100) : 0;

    wrap.innerHTML = `
        <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHTML(asg.title)}</h4>
                    <p class="text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">أكّدوا الإنجاز في الدفتر: ${doneList.length} من ${targets.length} (${pct}%)</p>
                </div>
                <div class="w-full sm:w-56 h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div class="h-full bg-[#0f8a5a] rounded-full" style="width:${pct}%"></div>
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-2">
                    <h5 class="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">✅ أنجزوه في الدفتر (${doneList.length})</h5>
                    <div class="max-h-72 overflow-y-auto space-y-1.5 text-xs">
                        ${doneList.length === 0
                            ? `<p class="text-slate-400 font-bold">لا يوجد تلاميذ بعد.</p>`
                            : doneList.map(st => `
                                <div class="p-2 rounded-xl bg-white dark:bg-slate-900 flex justify-between gap-2">
                                    <span class="font-bold">${escapeHTML(st.name)}</span>
                                    <span class="text-[10px] font-bold text-slate-400">${escapeHTML(st.className || '')}</span>
                                </div>`).join('')}
                    </div>
                </div>

                <div class="p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-2">
                    <h5 class="text-xs font-extrabold text-amber-800 dark:text-amber-300">⏳ لم يُسجلوا الإنجاز بعد (${pendingList.length})</h5>
                    <div class="max-h-72 overflow-y-auto space-y-1.5 text-xs">
                        ${pendingList.length === 0
                            ? `<p class="text-emerald-600 font-bold">أنجز جميع التلاميذ هذا التكليف! 🎉</p>`
                            : pendingList.map(st => `
                                <div class="p-2 rounded-xl bg-white dark:bg-slate-900 flex justify-between gap-2">
                                    <span class="font-bold">${escapeHTML(st.name)}</span>
                                    <span class="text-[10px] font-bold text-slate-400">${escapeHTML(st.className || '')}</span>
                                </div>`).join('')}
                    </div>
                </div>
            </div>
        </div>`;
}

function bindEvents() {
    rootEl.querySelector('#gr-filter-status').addEventListener('change', e => {
        state.status = e.target.value;
        renderSubmissions();
    });
    rootEl.querySelector('#gr-filter-level').addEventListener('change', e => {
        state.level = e.target.value;
        populateSubmissionFilters();
        renderSubmissions();
    });
    rootEl.querySelector('#gr-filter-class').addEventListener('change', e => {
        state.className = e.target.value;
        renderSubmissions();
    });
    rootEl.querySelector('#gr-filter-asg').addEventListener('change', e => {
        state.assignmentId = e.target.value;
        renderSubmissions();
    });

    rootEl.querySelector('#gr-nb-level').addEventListener('change', e => {
        state.nbLevel = e.target.value;
        populateNotebookFilters();
        renderNotebookReport();
    });
    rootEl.querySelector('#gr-nb-class').addEventListener('change', e => {
        state.nbClass = e.target.value;
        renderNotebookReport();
    });
    rootEl.querySelector('#gr-nb-asg').addEventListener('change', e => {
        state.nbAssignmentId = e.target.value;
        renderNotebookReport();
    });

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');

        if (action === 'switch-view') {
            state.view = btn.getAttribute('data-view');
            const isSub = state.view === 'submissions';
            rootEl.querySelector('#gr-view-submissions').classList.toggle('hidden', !isSub);
            rootEl.querySelector('#gr-view-notebook').classList.toggle('hidden', isSub);

            rootEl.querySelector('#gr-btn-sub').className = isSub
                ? 'px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-indigo-600 text-white shadow-sm'
                : 'px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800';
            rootEl.querySelector('#gr-btn-nb').className = !isSub
                ? 'px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-indigo-600 text-white shadow-sm'
                : 'px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800';
            return;
        }

        const id = btn.getAttribute('data-id');
        if (action === 'quick-fb') {
            const input = rootEl.querySelector(`#fb-${id}`);
            if (input) input.value = btn.getAttribute('data-text');
        } else if (action === 'save-grade') {
            const scoreVal = Number(rootEl.querySelector(`#score-${id}`)?.value);
            const feedback = (rootEl.querySelector(`#fb-${id}`)?.value || '').trim();
            if (isNaN(scoreVal) || rootEl.querySelector(`#score-${id}`)?.value === '' || scoreVal < 0 || scoreVal > 20) {
                return appRef.showToast('أدخل نقطة صالحة بين 0 و 20.', 'error');
            }
            btn.disabled = true;
            btn.textContent = 'جاري الحفظ... ⏳';
            try {
                await updateDoc(doc(db, 'submissions', id), {
                    score: scoreVal,
                    feedback,
                    status: 'graded',
                    gradedAt: new Date().toISOString()
                });
                const sub = submissions.find(s => s.id === id);
                if (sub) {
                    sub.score = scoreVal;
                    sub.feedback = feedback;
                    sub.status = 'graded';
                }
                renderSubmissions();
                appRef.refreshStats();
                appRef.showToast('تم حفظ النقطة والملاحظة بنجاح ✓');
            } catch {
                btn.disabled = false;
                btn.textContent = 'اعتماد النقطة ✓';
                appRef.showToast('تعذر حفظ التصحيح.', 'error');
            }
        } else if (action === 'delete-sub') {
            if (!confirm('هل تريد حذف هذه الإجابة نهائياً؟')) return;
            try {
                await deleteDoc(doc(db, 'submissions', id));
                submissions = submissions.filter(s => s.id !== id);
                renderSubmissions();
                appRef.refreshStats();
                appRef.showToast('تم حذف الإجابة.');
            } catch {
                appRef.showToast('تعذر حذف الإجابة.', 'error');
            }
        }
    });
}