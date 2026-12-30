import {
    db, collection, addDoc, getDocs, query, where
} from '../../assets/js/firebase-config.js';
import {
    escapeHTML, formatArabicDate, getCountdownInfo
} from '../../assets/js/utils.js';

let appRef = null;
let rootEl = null;
let eventsBound = false;
let modalEventsBound = false;

let myQuizzes = [];
let myResults = [];

// حالة الجلسة الجارية أثناء اجتياز الاختبار
let activeQuiz = null;
let activeSession = null; // { quizId, qOrder, optOrders, answers, currentStep, startedAt, showPassage }
let timerInterval = null;

export async function init(app, container) {
    appRef = app;
    rootEl = container;
    app.openQuizReview = openReviewByAttempt;
    await fetchStudentQuizzes(app);
    renderList();
    if (!eventsBound) {
        bindListEvents();
        eventsBound = true;
    }
    if (!modalEventsBound) {
        bindModalEvents();
        modalEventsBound = true;
    }
}

export async function onShow(app, container) {
    appRef = app;
    rootEl = container;
    app.openQuizReview = openReviewByAttempt;
    await fetchStudentQuizzes(app);
    renderList();
}

export async function updateBadge(app) {
    appRef = app;
    app.openQuizReview = openReviewByAttempt;
    await fetchStudentQuizzes(app);
}

function normalizeQuizQuestions(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList.map(item => ({
        text: item.text || item.q || item.question || '',
        options: Array.isArray(item.options) ? item.options : [],
        correctIndex: typeof item.correctIndex === 'number'
            ? item.correctIndex
            : (typeof item.correct === 'number' ? item.correct : Number(item.answer ?? 0)),
        explanation: item.explanation || ''
    }));
}

function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function getAttemptsForQuiz(quizId) {
    return myResults
        .filter(r => r.quizId === quizId)
        .sort((a, b) => new Date(a.submittedAt || a.date || 0) - new Date(b.submittedAt || b.date || 0));
}

function canViewReview(quiz) {
    if (quiz.reviewTiming !== 'after_deadline' || !quiz.deadline) return true;
    const cd = getCountdownInfo(quiz.deadline);
    return cd.state === 'expired';
}

async function fetchStudentQuizzes(app) {
    const { level, className, code } = app.user;
    const cleanClass = (className || '').trim();

    const [qzSnap, resSnap] = await Promise.all([
        getDocs(query(collection(db, 'quizzes'), where('level', '==', level))),
        getDocs(query(collection(db, 'results'), where('code', '==', String(code))))
    ]);

    myResults = resSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    myQuizzes = qzSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(q => {
            if (!q.published) return false;
            if (Array.isArray(q.targetClasses) && q.targetClasses.length > 0) {
                return q.targetClasses.map(c => c.trim()).includes(cleanClass);
            }
            return true;
        })
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    const pendingCount = myQuizzes.filter(q => {
        const attempts = getAttemptsForQuiz(q.id);
        if (attempts.length > 0) return false;
        const cd = getCountdownInfo(q.deadline);
        return cd.state !== 'expired';
    }).length;
    app.setBadge('quizzes', pendingCount);
}

function renderList() {
    if (!rootEl) return;

    if (myQuizzes.length === 0) {
        rootEl.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                <div class="text-4xl">📝</div>
                <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">لا توجد اختبارات منشورة لقسمك حالياً.</p>
            </div>`;
        return;
    }

    rootEl.innerHTML = `
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            ${myQuizzes.map(qz => {
                const qs = normalizeQuizQuestions(qz.questions);
                const attempts = getAttemptsForQuiz(qz.id);
                const firstAtt = attempts[0] || null;
                const bestAtt = attempts.length > 0
                    ? attempts.reduce((best, cur) => ((cur.score20 ?? 0) > (best.score20 ?? 0) ? cur : best), attempts[0])
                    : null;
                const cd = getCountdownInfo(qz.deadline);
                const isExpired = Boolean(qz.deadline) && cd.state === 'expired';
                const isPractice = qz.mode === 'practice';
                const reviewReady = canViewReview(qz);

                const firstScore20 = firstAtt
                    ? (typeof firstAtt.score20 === 'number' ? firstAtt.score20 : Math.round(((firstAtt.score || 0) / (firstAtt.total || qs.length || 1)) * 20 * 100) / 100)
                    : null;

                return `
                    <article class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-4">
                        <div class="space-y-3">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex flex-wrap items-center gap-1.5">
                                    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${isPractice ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300' : 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300'}">
                                        ${isPractice ? '🔁 اختبار تدريبي' : '🎯 اختبار تقويمي'}
                                    </span>
                                    ${qz.component ? `<span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(qz.component)}</span>` : ''}
                                </div>
                                ${qz.deadline ? `
                                    <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${isExpired ? 'bg-slate-100 dark:bg-slate-800 text-slate-400' : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'}">
                                        ${escapeHTML(cd.label)}
                                    </span>` : ''}
                            </div>

                            <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">${escapeHTML(qz.title)}</h3>

                            <div class="flex flex-wrap gap-3 text-xs font-bold text-slate-500 dark:text-slate-400">
                                <span>❓ ${qs.length} أسئلة</span>
                                <span>⏱️ ${qz.durationMin > 0 ? `${qz.durationMin} دقيقة` : 'وقت مفتوح'}</span>
                                ${qz.passage ? `<span>📜 يتضمن نص انطلاق</span>` : ''}
                            </div>

                            ${firstAtt ? `
                                <div class="p-3.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 space-y-1 text-xs">
                                    <div class="flex items-center justify-between font-extrabold text-emerald-800 dark:text-emerald-300">
                                        <span>✅ النقطة المعتمدة (المحاولة الأولى):</span>
                                        <span class="text-sm">${firstScore20} / 20</span>
                                    </div>
                                    ${isPractice && attempts.length > 1 && bestAtt ? `
                                        <p class="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                                            🌟 أفضل محاولة بعد التدريب (${attempts.length} محاولات): ${bestAtt.score20} / 20
                                        </p>` : ''}
                                </div>` : ''}
                        </div>

                        <div class="flex flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                            ${!firstAtt ? (
                                isExpired
                                    ? `<div class="w-full py-2.5 text-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 text-xs font-bold">🔒 انتهى أجل هذا الاختبار</div>`
                                    : `<button data-action="intro-quiz" data-id="${qz.id}" class="w-full py-3 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-sm transition-all">بدء الاختبار الآن ←</button>`
                            ) : `
                                ${reviewReady
                                    ? `<button data-action="review-quiz" data-id="${qz.id}" data-attempt="${attempts[attempts.length - 1].id}" class="flex-1 py-2.5 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-extrabold transition-colors">مراجعة ورقة التصحيح 📄</button>`
                                    : `<span class="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 text-[11px] font-bold text-center">🔒 التصحيح متاح بعد ${formatArabicDate(qz.deadline)}</span>`
                                }
                                ${isPractice && !isExpired ? `
                                    <button data-action="intro-quiz" data-id="${qz.id}" class="py-2.5 px-4 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors">إعادة التدريب 🔁</button>
                                ` : ''}
                            `}
                        </div>
                    </article>`;
            }).join('')}
        </div>`;
}

// ================== شاشة التمهيد قبل بدء الاختبار ==================
function openIntroModal(quizId) {
    const qz = myQuizzes.find(q => q.id === quizId);
    if (!qz) return;
    const qs = normalizeQuizQuestions(qz.questions);
    const prevCount = getAttemptsForQuiz(qz.id).length;
    const isPractice = qz.mode === 'practice';

    const modal = document.getElementById('quiz-taking-modal');
    const body = document.getElementById('quiz-modal-body');

    body.innerHTML = `
        <div class="space-y-5 text-center py-2">
            <div class="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-3xl flex items-center justify-center mx-auto border border-emerald-200 dark:border-emerald-800">📝</div>
            <div class="space-y-1.5">
                <span class="px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-600 dark:text-slate-300">
                    ${isPractice ? '🔁 اختبار تدريبي' : '🎯 اختبار تقويمي رسمي'}
                </span>
                <h3 class="text-xl font-extrabold text-slate-900 dark:text-white">${escapeHTML(qz.title)}</h3>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs font-bold max-w-lg mx-auto">
                <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <p class="text-slate-400">عدد الأسئلة</p>
                    <p class="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">${qs.length}</p>
                </div>
                <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <p class="text-slate-400">المدة الزمنية</p>
                    <p class="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">${qz.durationMin > 0 ? `${qz.durationMin} د` : 'مفتوح'}</p>
                </div>
                <div class="col-span-2 sm:col-span-1 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <p class="text-slate-400">المحاولة</p>
                    <p class="text-base font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">${prevCount === 0 ? 'الأولى' : `رقم ${prevCount + 1}`}</p>
                </div>
            </div>

            <div class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-right text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200 space-y-1.5 max-w-lg mx-auto leading-relaxed">
                <p>📌 <b>توجيه هام قبل البدء:</b></p>
                ${isPractice
                    ? `<p>• <b>تُعتمد نقطتك في المحاولة الأولى</b> في سجل التتبع، بينما تبقى المحاولات الموالية للتدريب والتمكّن؛ لذا يُنصح بمراجعة الدرس جيداً قبل البدء.</p>`
                    : `<p>• يُسمح بمحاولة <b>واحدة فقط</b> في هذا الاختبار؛ راجع درسك وتأكّد من استقرار اتصالك بالإنترنت قبل البدء.</p>`
                }
                <p>• ستُعرض الأسئلة <b>سؤالاً بسؤال</b> ويمكنك التنقّل بينها ومراجعتها قبل الضغط على «إنهاء وتسليم».</p>
            </div>

            <div class="flex flex-wrap justify-center gap-3 pt-2">
                <button data-maction="start-now" data-id="${qz.id}" class="px-8 py-3.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-sm font-extrabold shadow-lg shadow-emerald-700/20 transition-all">أنا مستعد، ابدأ الآن 🚀</button>
                <button data-maction="close-modal" class="px-6 py-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-bold">إلغاء</button>
            </div>
        </div>
    `;
    modal.classList.remove('hidden');
}

// ================== إدارة جلسة الاختبار سؤالاً بسؤال ==================
function getSessionStorageKey(quizId) {
    return `quiz_sess_${appRef?.user?.code || 'st'}_${quizId}`;
}

function saveSessionLocal() {
    if (!activeSession) return;
    try {
        sessionStorage.setItem(getSessionStorageKey(activeSession.quizId), JSON.stringify(activeSession));
    } catch {}
}

function clearActiveTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

function startQuizSession(quizId) {
    const qz = myQuizzes.find(q => q.id === quizId);
    if (!qz) return;
    activeQuiz = { ...qz, questions: normalizeQuizQuestions(qz.questions) };

    // استرجاع جلسة سابقة إن وُجدت (في حال أُعيد تحميل الصفحة سهواً)
    let restored = null;
    try {
        const raw = sessionStorage.getItem(getSessionStorageKey(quizId));
        if (raw) restored = JSON.parse(raw);
    } catch {}

    if (restored && Array.isArray(restored.qOrder) && restored.qOrder.length === activeQuiz.questions.length) {
        activeSession = restored;
    } else {
        const indices = activeQuiz.questions.map((_, i) => i);
        const qOrder = activeQuiz.shuffleQuestions !== false ? shuffleArray(indices) : indices;
        const optOrders = {};
        activeQuiz.questions.forEach((q, idx) => {
            const oIdx = q.options.map((_, oi) => oi);
            optOrders[idx] = activeQuiz.shuffleOptions !== false ? shuffleArray(oIdx) : oIdx;
        });

        activeSession = {
            quizId: activeQuiz.id,
            qOrder,
            optOrders,
            answers: {},
            currentStep: 0,
            startedAt: Date.now(),
            showPassage: Boolean(activeQuiz.passage)
        };
        saveSessionLocal();
    }

    renderQuestionStep();
    startTimerIfNeeded();
}

function startTimerIfNeeded() {
    clearActiveTimer();
    const mins = Number(activeQuiz?.durationMin) || 0;
    if (mins <= 0) return;

    const totalMs = mins * 60 * 1000;
    const updateTick = () => {
        const elapsed = Date.now() - activeSession.startedAt;
        const remainingSec = Math.max(0, Math.ceil((totalMs - elapsed) / 1000));
        const m = String(Math.floor(remainingSec / 60)).padStart(2, '0');
        const s = String(remainingSec % 60).padStart(2, '0');

        const el = document.getElementById('quiz-timer-badge');
        if (el) {
            el.textContent = `⏱️ ${m}:${s}`;
            if (remainingSec <= 120) {
                el.className = 'px-3 py-1.5 rounded-xl bg-rose-600 text-white font-mono font-extrabold text-xs animate-pulse';
            }
        }
        if (remainingSec <= 0) {
            clearActiveTimer();
            appRef.showToast('انتهى الوقت المحدد، جاري تسليم إجاباتك تلقائياً... ⏱️', 'warning');
            submitActiveQuiz(true);
        }
    };

    updateTick();
    timerInterval = setInterval(updateTick, 1000);
}

function renderQuestionStep() {
    if (!activeQuiz || !activeSession) return;
    const total = activeSession.qOrder.length;
    const step = activeSession.currentStep;
    const origQIdx = activeSession.qOrder[step];
    const q = activeQuiz.questions[origQIdx];
    const optOrder = activeSession.optOrders[origQIdx] || q.options.map((_, i) => i);
    const chosenOrigOpt = activeSession.answers[origQIdx];

    const answeredCount = Object.keys(activeSession.answers).length;
    const pct = Math.round((answeredCount / total) * 100);

    const navDots = activeSession.qOrder.map((origIdx, i) => {
        const isCurrent = i === step;
        const isAnswered = activeSession.answers[origIdx] !== undefined;
        return `
            <button data-maction="goto-step" data-step="${i}" class="w-8 h-8 rounded-xl text-xs font-extrabold transition-all shrink-0 ${
                isCurrent
                    ? 'bg-indigo-600 text-white ring-2 ring-indigo-300 dark:ring-indigo-800 shadow'
                    : isAnswered
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
            }">${i + 1}</button>`;
    }).join('');

    const body = document.getElementById('quiz-modal-body');
    body.innerHTML = `
        <div class="space-y-5">
            <!-- الشريط العلوي للاختبار -->
            <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div class="min-w-0">
                    <h3 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate">${escapeHTML(activeQuiz.title)}</h3>
                    <p class="text-[11px] font-bold text-slate-500">السؤال ${step + 1} من ${total} • أجبت عن ${answeredCount} من ${total}</p>
                </div>
                <div class="flex items-center gap-2">
                    ${activeQuiz.durationMin > 0 ? `<span id="quiz-timer-badge" class="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white font-mono font-extrabold text-xs">⏱️ --:--</span>` : ''}
                    <button data-maction="abort-quiz" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold">خروج ✕</button>
                </div>
            </div>

            <!-- شريط التقدم -->
            <div class="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div class="h-full bg-[#0f8a5a] transition-all duration-300" style="width:${pct}%"></div>
            </div>

            <!-- نص الانطلاق القابل للطي والفتح -->
            ${activeQuiz.passage ? `
                <div class="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 overflow-hidden">
                    <button data-maction="toggle-passage" class="w-full px-4 py-2.5 flex items-center justify-between text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                        <span>📜 نص الانطلاق</span>
                        <span>${activeSession.showPassage ? 'إخفاء ▲' : 'عرض النص ▼'}</span>
                    </button>
                    ${activeSession.showPassage ? `
                        <div class="px-4 pb-4 pt-1 text-sm sm:text-base font-art leading-loose text-slate-800 dark:text-slate-100 whitespace-pre-line border-t border-emerald-200/60 dark:border-emerald-900/60 max-h-52 overflow-y-auto">
                            ${escapeHTML(activeQuiz.passage)}
                        </div>` : ''}
                </div>` : ''}

            <!-- بطاقة السؤال الحالي -->
            <div class="p-5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 space-y-4">
                <p class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-relaxed">
                    <span class="text-emerald-700 dark:text-emerald-400 ml-1">${step + 1}.</span>${escapeHTML(q.text)}
                </p>

                <div class="space-y-2.5">
                    ${optOrder.map(origOptIdx => {
                        const isSelected = chosenOrigOpt === origOptIdx;
                        return `
                            <button data-maction="choose-opt" data-q="${origQIdx}" data-opt="${origOptIdx}" class="w-full text-right p-4 rounded-2xl border-2 text-xs sm:text-sm font-bold transition-all flex items-center gap-3 ${
                                isSelected
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-[#0f8a5a] text-emerald-900 dark:text-emerald-100 shadow-sm'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                            }">
                                <span class="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                    isSelected ? 'border-[#0f8a5a] bg-[#0f8a5a] text-white text-[10px]' : 'border-slate-300 dark:border-slate-600'
                                }">${isSelected ? '✓' : ''}</span>
                                <span class="leading-relaxed">${escapeHTML(q.options[origOptIdx])}</span>
                            </button>`;
                    }).join('')}
                </div>
            </div>

            <!-- أرقام الأسئلة للتنقل السريع -->
            <div class="flex gap-1.5 overflow-x-auto hide-scrollbar py-1">${navDots}</div>

            <!-- أزرار السابق / التالي / تسليم -->
            <div class="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button data-maction="prev-step" ${step === 0 ? 'disabled' : ''} class="px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-xs sm:text-sm font-bold transition-all">
                    → السابق
                </button>
                ${step < total - 1
                    ? `<button data-maction="next-step" class="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-extrabold shadow-sm transition-all">التالي ←</button>`
                    : `<button data-maction="finish-quiz" class="px-6 py-3 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-md transition-all">إنهاء وتسليم الإجابات ✓</button>`
                }
            </div>
        </div>
    `;
}

async function submitActiveQuiz(forcedByTimer = false) {
    if (!activeQuiz || !activeSession) return;
    const total = activeQuiz.questions.length;
    const answeredCount = Object.keys(activeSession.answers).length;

    if (!forcedByTimer && answeredCount < total) {
        if (!confirm(`بقيت ${total - answeredCount} أسئلة لم تُجب عنها. هل تريد تسليم الاختبار الآن؟`)) return;
    }

    clearActiveTimer();

    let correctCount = 0;
    activeQuiz.questions.forEach((q, idx) => {
        if (Number(activeSession.answers[idx]) === q.correctIndex) correctCount++;
    });

    const score20 = Math.round((correctCount / (total || 1)) * 20 * 100) / 100;
    const prevAttempts = getAttemptsForQuiz(activeQuiz.id);
    const attemptNumber = prevAttempts.length + 1;

    const payload = {
        quizId: activeQuiz.id,
        quizTitle: activeQuiz.title || '',
        component: activeQuiz.component || '',
        mode: activeQuiz.mode || 'official',
        level: appRef.user.level,
        className: appRef.user.className || '',
        code: String(appRef.user.code),
        studentName: appRef.user.name || '',
        score: correctCount,
        total,
        score20,
        attemptNumber,
        isFirstAttempt: attemptNumber === 1,
        answers: activeSession.answers,
        submittedAt: new Date().toISOString()
    };

    const body = document.getElementById('quiz-modal-body');
    body.innerHTML = `<div class="p-10 text-center font-extrabold text-sm text-slate-500">جاري حفظ نتيجتك وتجهيز التصحيح... ⏳</div>`;

    try {
        const docRef = await addDoc(collection(db, 'results'), payload);
        try { sessionStorage.removeItem(getSessionStorageKey(activeQuiz.id)); } catch {}

        const savedAttempt = { id: docRef.id, ...payload };
        const finishedQuiz = activeQuiz;
        activeQuiz = null;
        activeSession = null;

        await fetchStudentQuizzes(appRef);
        renderList();

        if (score20 >= 14 && typeof window.confetti === 'function') {
            window.confetti({ particleCount: 70, spread: 65, origin: { y: 0.6 } });
        }

        renderReviewModal(finishedQuiz, savedAttempt);
    } catch {
        appRef.showToast('حدث خطأ أثناء حفظ النتيجة. تأكد من اتصالك بالإنترنت وحاول مرة أخرى.', 'error');
        renderQuestionStep();
    }
}

// ================== ورقة التصحيح التربوي ==================
export async function openReviewByAttempt(quizId, attemptId) {
    if (myQuizzes.length === 0 && appRef) {
        await fetchStudentQuizzes(appRef);
    }
    const qz = myQuizzes.find(q => q.id === quizId);
    const att = myResults.find(r => r.id === attemptId) || getAttemptsForQuiz(quizId).slice(-1)[0];
    if (!qz || !att) {
        appRef?.showToast('تعذر فتح ورقة التصحيح لهذا الاختبار.', 'error');
        return;
    }
    renderReviewModal({ ...qz, questions: normalizeQuizQuestions(qz.questions) }, att);
}

function renderReviewModal(quiz, attempt) {
    const modal = document.getElementById('quiz-taking-modal');
    const body = document.getElementById('quiz-modal-body');
    const qs = normalizeQuizQuestions(quiz.questions);
    const score20 = typeof attempt.score20 === 'number'
        ? attempt.score20
        : Math.round(((attempt.score || 0) / (attempt.total || qs.length || 1)) * 20 * 100) / 100;

    const allowDetails = canViewReview(quiz);

    const detailsHtml = !allowDetails
        ? `<div class="p-6 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-center space-y-2">
               <p class="text-2xl">🔒</p>
               <p class="font-extrabold text-sm text-amber-900 dark:text-amber-200">تُفتح ورقة التصحيح التفصيلية فور انتهاء آخر أجل للاختبار</p>
               <p class="text-xs font-bold text-amber-700 dark:text-amber-300">تاريخ الإتاحة: ${formatArabicDate(quiz.deadline)}</p>
           </div>`
        : `<div class="space-y-3">
               ${qs.map((q, idx) => {
                   const chosen = attempt.answers ? (attempt.answers[idx] ?? attempt.answers[String(idx)]) : undefined;
                   const isRight = Number(chosen) === q.correctIndex;
                   return `
                       <div class="p-4 rounded-2xl border ${isRight ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900' : 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900'} space-y-2.5">
                           <div class="flex items-start justify-between gap-2">
                               <p class="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">${idx + 1}. ${escapeHTML(q.text)}</p>
                               <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${isRight ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}">
                                   ${isRight ? 'إجابة صحيحة ✓' : 'تحتاج مراجعة ✕'}
                               </span>
                           </div>
                           <div class="space-y-1.5 text-xs font-bold">
                               ${q.options.map((opt, oi) => {
                                   const isCorrectOpt = oi === q.correctIndex;
                                   const isChosenOpt = Number(chosen) === oi;
                                   let cls = 'bg-white/70 dark:bg-slate-900/60 text-slate-500 border-slate-200/70 dark:border-slate-800';
                                   let tag = '';
                                   if (isCorrectOpt) {
                                       cls = 'bg-emerald-100/90 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-200 border-emerald-400 dark:border-emerald-700';
                                       tag = isChosenOpt ? '✓ إجابتك (صحيحة)' : '✓ الجواب الصواب';
                                   } else if (isChosenOpt) {
                                       cls = 'bg-rose-100/90 dark:bg-rose-950/80 text-rose-900 dark:text-rose-200 border-rose-400 dark:border-rose-700';
                                       tag = '✕ إجابتك';
                                   }
                                   return `
                                       <div class="p-2.5 rounded-xl border ${cls} flex items-center justify-between gap-2">
                                           <span>${escapeHTML(opt)}</span>
                                           ${tag ? `<span class="text-[10px] font-extrabold shrink-0">${tag}</span>` : ''}
                                       </div>`;
                               }).join('')}
                           </div>
                           ${q.explanation ? `
                               <div class="p-3 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200/70 dark:border-indigo-900 text-xs font-bold text-indigo-800 dark:text-indigo-300 leading-relaxed">
                                   💡 التعليل: ${escapeHTML(q.explanation)}
                               </div>` : ''}
                       </div>`;
               }).join('')}
           </div>`;

    body.innerHTML = `
        <div class="space-y-5">
            <div class="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <h3 class="font-extrabold text-base text-slate-900 dark:text-white">📄 ورقة التصحيح التربوي</h3>
                <button data-maction="close-modal" class="px-3.5 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 text-xs font-bold">إغلاق ✕</button>
            </div>

            <div class="p-5 rounded-2xl bg-gradient-to-l from-[#0f8a5a] to-emerald-700 text-white flex flex-wrap items-center justify-between gap-4">
                <div>
                    <p class="text-xs font-bold text-emerald-100">${escapeHTML(quiz.title)}</p>
                    <p class="text-2xl sm:text-3xl font-extrabold mt-1">${score20} / 20</p>
                    <p class="text-xs font-bold text-emerald-100 mt-0.5">
                        أصبتَ في ${attempt.score} من أصل ${attempt.total} أسئلة
                        ${attempt.attemptNumber > 1 ? ` • (المحاولة رقم ${attempt.attemptNumber} للتدريب)` : ' • (المحاولة الأولى المعتمدة)'}
                    </p>
                </div>
                <div class="text-5xl">${score20 >= 16 ? '🏆' : score20 >= 10 ? '👏' : '💪'}</div>
            </div>

            ${detailsHtml}

            <div class="text-center pt-2">
                <button data-maction="close-modal" class="px-8 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold">العودة إلى فضاء الاختبارات</button>
            </div>
        </div>
    `;
    modal.classList.remove('hidden');
}

function closeModalSafely() {
    clearActiveTimer();
    activeQuiz = null;
    activeSession = null;
    document.getElementById('quiz-taking-modal').classList.add('hidden');
}

function bindListEvents() {
    rootEl.addEventListener('click', e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        if (action === 'intro-quiz') {
            openIntroModal(btn.getAttribute('data-id'));
        } else if (action === 'review-quiz') {
            openReviewByAttempt(btn.getAttribute('data-id'), btn.getAttribute('data-attempt'));
        }
    });
}

function bindModalEvents() {
    const body = document.getElementById('quiz-modal-body');
    if (!body) return;
    body.addEventListener('click', e => {
        const btn = e.target.closest('button[data-maction]');
        if (!btn) return;
        const act = btn.getAttribute('data-maction');

        if (act === 'close-modal') {
            closeModalSafely();
        } else if (act === 'abort-quiz') {
            if (!confirm('هل تريد إغلاق نافذة الاختبار الآن؟ (ستبقى إجاباتك محفوظة مؤقتاً في هذه الجلسة)')) return;
            closeModalSafely();
        } else if (act === 'start-now') {
            startQuizSession(btn.getAttribute('data-id'));
        } else if (act === 'toggle-passage') {
            activeSession.showPassage = !activeSession.showPassage;
            saveSessionLocal();
            renderQuestionStep();
        } else if (act === 'choose-opt') {
            const qIdx = Number(btn.getAttribute('data-q'));
            const optIdx = Number(btn.getAttribute('data-opt'));
            activeSession.answers[qIdx] = optIdx;
            saveSessionLocal();
            renderQuestionStep();
        } else if (act === 'goto-step') {
            activeSession.currentStep = Number(btn.getAttribute('data-step'));
            saveSessionLocal();
            renderQuestionStep();
        } else if (act === 'prev-step') {
            if (activeSession.currentStep > 0) {
                activeSession.currentStep--;
                saveSessionLocal();
                renderQuestionStep();
            }
        } else if (act === 'next-step') {
            if (activeSession.currentStep < activeSession.qOrder.length - 1) {
                activeSession.currentStep++;
                saveSessionLocal();
                renderQuestionStep();
            }
        } else if (act === 'finish-quiz') {
            submitActiveQuiz(false);
        }
    });
}