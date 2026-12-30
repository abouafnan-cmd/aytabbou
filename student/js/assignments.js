import {
    db, collection, addDoc, getDocs, query, where
} from '../../assets/js/firebase-config.js';
import {
    escapeHTML, formatArabicDate, getCountdownInfo
} from '../../assets/js/utils.js';

let appRef = null;
let rootEl = null;
let activeFilter = 'all';

let myAssignments = [];
let submissionsMap = {}; // assignmentId -> submission doc
let notebookMap = {};    // assignmentId -> notebook_check doc

export async function init(app, container) {
    appRef = app;
    rootEl = container;
    await fetchStudentAssignments(app);
    render();
    bindEvents();
}

export async function onShow(app, container) {
    appRef = app;
    rootEl = container;
    await fetchStudentAssignments(app);
    render();
}

export async function updateBadge(app) {
    await fetchStudentAssignments(app);
    const pendingCount = computePendingCount();
    app.setBadge('assignments', pendingCount);
}

async function fetchStudentAssignments(app) {
    const { level, code, className } = app.user;
    const cleanClass = (className || '').trim();

    const [asgSnap, subSnap, nbSnap] = await Promise.all([
        getDocs(query(collection(db, 'assignments'), where('level', '==', level))),
        getDocs(query(collection(db, 'submissions'), where('studentCode', '==', code))),
        getDocs(query(collection(db, 'notebook_checks'), where('studentCode', '==', code)))
    ]);

    submissionsMap = {};
    subSnap.docs.forEach(d => {
        const data = d.data();
        if (data.assignmentId) submissionsMap[data.assignmentId] = { id: d.id, ...data };
    });

    notebookMap = {};
    nbSnap.docs.forEach(d => {
        const data = d.data();
        if (data.assignmentId) notebookMap[data.assignmentId] = { id: d.id, ...data };
    });

    myAssignments = asgSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(a => {
            if (!a.published) return false;
            if (Array.isArray(a.targetClasses) && a.targetClasses.length > 0) {
                return a.targetClasses.map(c => c.trim()).includes(cleanClass);
            }
            return true; // توافق مع التكليفات القديمة
        })
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    app.setBadge('assignments', computePendingCount());
}

function getDeadlineForStudent(asg) {
    const cleanClass = (appRef?.user?.className || '').trim();
    if (asg.deadlines && Object.prototype.hasOwnProperty.call(asg.deadlines, cleanClass)) {
        return asg.deadlines[cleanClass];
    }
    return asg.dueDate || '';
}

function isAssignmentDone(asg) {
    if (asg.submissionType === 'notebook') return Boolean(notebookMap[asg.id]);
    return Boolean(submissionsMap[asg.id]);
}

function computePendingCount() {
    return myAssignments.filter(a => {
        if (isAssignmentDone(a)) return false;
        const cd = getCountdownInfo(getDeadlineForStudent(a));
        if (cd.state === 'expired' && a.allowLate === false) return false;
        return true;
    }).length;
}

function renderCountdownBadge(cd, deadlineStr) {
    const styles = {
        open: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
        upcoming: 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
        soon: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
        today: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 animate-pulse',
        expired: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
    };
    const dateText = deadlineStr ? `موعد الحصة: ${formatArabicDate(deadlineStr)} • ` : '';
    return `
        <span class="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-extrabold border ${styles[cd.state] || styles.open}">
            ${escapeHTML(dateText)}${escapeHTML(cd.label)}
        </span>`;
}

function render() {
    if (!rootEl) return;

    const total = myAssignments.length;
    const doneCount = myAssignments.filter(isAssignmentDone).length;
    const pendingCount = total - doneCount;

    const list = myAssignments.filter(a => {
        if (activeFilter === 'pending') return !isAssignmentDone(a);
        if (activeFilter === 'done') return isAssignmentDone(a);
        return true;
    });

    const filterBtns = [
        { key: 'all', label: `الكل (${total})` },
        { key: 'pending', label: `قيد الإنجاز (${pendingCount})` },
        { key: 'done', label: `المُنجَزة (${doneCount})` }
    ].map(f => `
        <button data-action="filter" data-key="${f.key}" class="px-4 py-2 rounded-xl text-xs font-extrabold transition-all ${
            activeFilter === f.key
                ? 'bg-[#0f8a5a] text-white shadow-sm'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-emerald-400'
        }">${f.label}</button>`).join('');

    const cardsHtml = list.length === 0
        ? `<div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                <div class="text-4xl">📌</div>
                <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">لا توجد تكليفات في هذا القسم حالياً.</p>
           </div>`
        : list.map(a => {
            const deadline = getDeadlineForStudent(a);
            const cd = getCountdownInfo(deadline);
            const sub = submissionsMap[a.id];
            const nb = notebookMap[a.id];

            let actionArea = '';
            if (a.submissionType === 'notebook') {
                actionArea = nb
                    ? `<div class="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold flex items-center gap-2">
                           <span>✅</span><span>تم تسجيل إنجازك لهذا التكليف في دفتر الإعداد القبلي.</span>
                       </div>`
                    : `<button data-action="check-notebook" data-id="${a.id}" class="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition-all">
                           أنجزته في دفتري ✓
                       </button>`;
            } else if (sub) {
                const isGraded = sub.status === 'graded';
                actionArea = `
                    <div class="p-4 rounded-2xl ${isGraded ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800' : 'bg-sky-50/80 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800'} border space-y-2.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="text-xs font-extrabold ${isGraded ? 'text-emerald-800 dark:text-emerald-300' : 'text-sky-800 dark:text-sky-300'}">
                                ${isGraded ? `✅ تم التصحيح — النقطة: ${sub.score} / 20` : '⏳ تم إرسال إجابتك وهي في انتظار تصحيح الأستاذ'}
                            </span>
                            ${sub.isLate ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold">أُرسل بعد الموعد</span>` : ''}
                        </div>
                        ${sub.feedback ? `
                            <div class="p-3 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-emerald-200/70 dark:border-emerald-900 text-xs font-bold text-slate-700 dark:text-slate-200">
                                💬 ملاحظة الأستاذ: ${escapeHTML(sub.feedback)}
                            </div>` : ''}
                        <div class="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line bg-white/60 dark:bg-slate-900/50 p-3 rounded-xl">
                            ${a.submissionType === 'link'
                                ? `<a href="${escapeHTML(sub.content)}" target="_blank" rel="noopener" class="text-emerald-700 dark:text-emerald-400 underline font-bold break-all">${escapeHTML(sub.content)}</a>`
                                : escapeHTML(sub.content)}
                        </div>
                    </div>`;
            } else if (cd.state === 'expired' && a.allowLate === false) {
                actionArea = `
                    <div class="p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-xs font-bold">
                        🔒 انتهى الأجل المحدد وأُغلق تسليم هذا الواجب.
                    </div>`;
            } else {
                const isLateNow = cd.state === 'expired';
                actionArea = `
                    <div class="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                        ${isLateNow ? `<p class="text-[11px] font-bold text-amber-600 dark:text-amber-400">⚠️ انتهى الموعد الأصلي؛ لا يزال بإمكانك الإرسال وسيصل للأستاذ بشارة «متأخر».</p>` : ''}
                        ${a.submissionType === 'link'
                            ? `<input type="url" id="sub-input-${a.id}" dir="ltr" placeholder="https://drive.google.com/..." class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono outline-none focus:ring-2 focus:ring-emerald-500">`
                            : `<textarea id="sub-input-${a.id}" rows="4" placeholder="اكتب إجابتك هنا بوضوح..." class="w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"></textarea>`
                        }
                        <button data-action="submit-work" data-id="${a.id}" data-late="${isLateNow}" class="px-6 py-2.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition-all">
                            ${isLateNow ? 'إرسال الإجابة (متأخر) 📤' : 'إرسال الإجابة للأستاذ 📤'}
                        </button>
                    </div>`;
            }

            return `
                <article class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-2">
                            ${a.component ? `<span class="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold">${escapeHTML(a.component)}</span>` : ''}
                            <span class="px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">
                                ${a.submissionType === 'notebook' ? '📓 إعداد قبلي في الدفتر' : a.submissionType === 'link' ? '🔗 إرفاق رابط' : '✍️ إجابة نصية'}
                            </span>
                        </div>
                        ${renderCountdownBadge(cd, deadline)}
                    </div>

                    <div class="space-y-2">
                        <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">${escapeHTML(a.title)}</h3>
                        ${a.instructions ? `<p class="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed bg-slate-50/80 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">${escapeHTML(a.instructions)}</p>` : ''}
                    </div>

                    ${actionArea}
                </article>`;
        }).join('');

    rootEl.innerHTML = `
        <div class="space-y-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap gap-2">${filterBtns}</div>
                <span class="text-xs font-bold text-slate-500 dark:text-slate-400">نسبة الإنجاز: ${total > 0 ? Math.round((doneCount / total) * 100) : 0}%</span>
            </div>
            <div class="space-y-4">${cardsHtml}</div>
        </div>`;
}

function bindEvents() {
    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');

        if (action === 'filter') {
            activeFilter = btn.getAttribute('data-key');
            render();
            return;
        }

        const asgId = btn.getAttribute('data-id');
        const asg = myAssignments.find(a => a.id === asgId);
        if (!asg) return;

        if (action === 'check-notebook') {
            btn.disabled = true;
            try {
                await addDoc(collection(db, 'notebook_checks'), {
                    assignmentId: asg.id,
                    assignmentTitle: asg.title || '',
                    studentCode: String(appRef.user.code),
                    studentName: appRef.user.name || '',
                    level: appRef.user.level,
                    className: appRef.user.className || '',
                    checkedAt: new Date().toISOString()
                });
                await fetchStudentAssignments(appRef);
                render();
                appRef.showToast('أحسنت! تم تسجيل إنجازك في الدفتر ✓');
            } catch {
                btn.disabled = false;
                appRef.showToast('تعذر تسجيل الإنجاز حالياً.', 'error');
            }
        } else if (action === 'submit-work') {
            const input = rootEl.querySelector(`#sub-input-${asg.id}`);
            const content = (input?.value || '').trim();
            if (!content) return appRef.showToast('المرجو كتابة إجابتك أو لصق الرابط أولاً.', 'error');
            if (asg.submissionType === 'link' && !/^https?:\/\//i.test(content)) {
                return appRef.showToast('تأكد أن الرابط يبدأ بـ http:// أو https://', 'warning');
            }

            btn.disabled = true;
            btn.textContent = 'جاري الإرسال... ⏳';
            try {
                await addDoc(collection(db, 'submissions'), {
                    assignmentId: asg.id,
                    assignmentTitle: asg.title || '',
                    component: asg.component || '',
                    submissionType: asg.submissionType,
                    studentCode: String(appRef.user.code),
                    studentName: appRef.user.name || '',
                    level: appRef.user.level,
                    className: appRef.user.className || '',
                    content,
                    status: 'pending',
                    score: 0,
                    feedback: '',
                    isLate: btn.getAttribute('data-late') === 'true',
                    submittedAt: new Date().toISOString()
                });
                await fetchStudentAssignments(appRef);
                render();
                appRef.showToast('تم إرسال إجابتك للأستاذ بنجاح! 🎉');
            } catch {
                btn.disabled = false;
                btn.textContent = 'إرسال الإجابة للأستاذ 📤';
                appRef.showToast('تعذر إرسال الإجابة. تحقق من اتصالك بالإنترنت.', 'error');
            }
        }
    });
}