import {
    db, collection, getDocs, query, where
} from '../../assets/js/firebase-config.js';
import {
    escapeHTML, formatRelativeDate
} from '../../assets/js/utils.js';

const CORE_COMPONENTS = ['النصوص', 'الدرس اللغوي', 'التعبير والإنشاء', 'المؤلفات'];
const TERM_LABELS = { s1: 'الدورة الأولى', s2: 'الدورة الثانية' };

let appRef = null;
let rootEl = null;
let eventsBound = false;

let activeFilter = 'all'; // 'all' | 'quizzes' | 'assignments'

let dataCache = {
    quizItems: [],        // [{ quizId, title, component, mode, firstAttempt, bestAttempt, attemptCount, latestAttempt }]
    submissions: [],      // graded + pending electronic assignments
    notebookChecks: [],
    continuousGrades: [], // published only
    publishedCreativeCount: 0,
    publicQuestionsCount: 0,
    totalClassActivities: 0
};

export async function init(app, container) {
    appRef = app;
    rootEl = container;
    await fetchStudentProgress(app);
    render();
    if (!eventsBound) {
        bindEvents();
        eventsBound = true;
    }
}

export async function onShow(app, container) {
    appRef = app;
    rootEl = container;
    await fetchStudentProgress(app);
    render();
}

function getScore20(res) {
    if (typeof res.score20 === 'number') return res.score20;
    const tot = Number(res.total) || 1;
    return Math.round(((Number(res.score) || 0) / tot) * 20 * 100) / 100;
}

function getMasteryMeta(avg20) {
    if (avg20 >= 16) return { label: 'تحكّم ممتاز', bar: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-300' };
    if (avg20 >= 12) return { label: 'تحكّم جيد', bar: 'bg-sky-500', text: 'text-sky-700 dark:text-sky-300' };
    if (avg20 >= 10) return { label: 'تحكّم متوسط', bar: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' };
    return { label: 'يحتاج دعماً ومراجعة', bar: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-300' };
}

function getScoreBadgeClass(score) {
    if (score >= 15) return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    if (score >= 10) return 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800';
    return 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
}

async function fetchStudentProgress(app) {
    const { level, className, code } = app.user;
    const cleanClass = (className || '').trim();
    const strCode = String(code);

    const [resSnap, subSnap, nbSnap, qzSnap, asgSnap, cgSnap, crSnap, qSnap] = await Promise.all([
        getDocs(query(collection(db, 'results'), where('code', '==', strCode))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'submissions'), where('studentCode', '==', strCode))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'notebook_checks'), where('studentCode', '==', strCode))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'quizzes'), where('level', '==', level))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'assignments'), where('level', '==', level))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'continuous_grades'), where('studentCode', '==', strCode))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'creative_posts'), where('studentCode', '==', strCode))).catch(() => ({ docs: [] })),
        getDocs(query(collection(db, 'questions'), where('studentCode', '==', strCode))).catch(() => ({ docs: [] }))
    ]);

    // خريطة الاختبارات المنشورة لقسم التلميذ
    const quizzesMap = new Map();
    let classQuizCount = 0;
    qzSnap.docs.forEach(d => {
        const q = { id: d.id, ...d.data() };
        quizzesMap.set(q.id, q);
        if (q.published && (!Array.isArray(q.targetClasses) || q.targetClasses.length === 0 || q.targetClasses.map(c => c.trim()).includes(cleanClass))) {
            classQuizCount++;
        }
    });

    let classAsgCount = 0;
    asgSnap.docs.forEach(d => {
        const a = d.data();
        if (a.published && (!Array.isArray(a.targetClasses) || a.targetClasses.length === 0 || a.targetClasses.map(c => c.trim()).includes(cleanClass))) {
            classAsgCount++;
        }
    });

    // تجميع محاولات الاختبارات حسب quizId
    const byQuiz = new Map();
    resSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => new Date(a.submittedAt || a.date || 0) - new Date(b.submittedAt || b.date || 0))
        .forEach(r => {
            if (!r.quizId) return;
            if (!byQuiz.has(r.quizId)) byQuiz.set(r.quizId, []);
            byQuiz.get(r.quizId).push(r);
        });

    const quizItems = [];
    byQuiz.forEach((attempts, quizId) => {
        const firstAttempt = attempts.find(a => a.isFirstAttempt === true) || attempts[0];
        const latestAttempt = attempts[attempts.length - 1];
        const bestAttempt = attempts.reduce((b, cur) => (getScore20(cur) > getScore20(b) ? cur : b), attempts[0]);
        const meta = quizzesMap.get(quizId);

        quizItems.push({
            quizId,
            title: meta?.title || firstAttempt.quizTitle || 'اختبار إلكتروني',
            component: meta?.component || firstAttempt.component || '',
            mode: meta?.mode || firstAttempt.mode || 'official',
            firstAttempt,
            bestAttempt,
            latestAttempt,
            attemptCount: attempts.length,
            firstScore20: getScore20(firstAttempt),
            bestScore20: getScore20(bestAttempt),
            date: firstAttempt.submittedAt || firstAttempt.date || ''
        });
    });
    quizItems.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

    const submissions = subSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));

    const notebookChecks = nbSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    const continuousGrades = cgSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(g => g.published === true)
        .sort((a, b) => (a.term || '').localeCompare(b.term || '') || (a.label || '').localeCompare(b.label || '', 'ar'));

    const publishedCreativeCount = crSnap.docs.filter(d => d.data().status === 'published').length;
    const publicQuestionsCount = qSnap.docs.filter(d => d.data().isPublic === true).length;

    dataCache = {
        quizItems,
        submissions,
        notebookChecks,
        continuousGrades,
        publishedCreativeCount,
        publicQuestionsCount,
        totalClassActivities: classQuizCount + classAsgCount
    };
}

function computeBadges() {
    const { quizItems, submissions, notebookChecks, publishedCreativeCount, publicQuestionsCount } = dataCache;

    // 1. مواظب: 3 أنشطة منجزة في وقتها
    const onTimeCount = quizItems.length +
        submissions.filter(s => !s.isLate).length +
        notebookChecks.length;
    const isPunctual = onTimeCount >= 3;

    // 2. متألق في التقويمات: معدل اختبارات >= 16 (يُحسب داخلياً للشارة دون عرض معدل عام)
    const quizAvg = quizItems.length > 0
        ? quizItems.reduce((sum, q) => sum + q.firstScore20, 0) / quizItems.length
        : 0;
    const isQuizStar = quizItems.length >= 1 && quizAvg >= 16;

    // 3. مسار تصاعدي: تحسّن بين آخر اختبارين
    const chronoQuizzes = [...quizItems].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
    const isImproving = chronoQuizzes.length >= 2 &&
        chronoQuizzes[chronoQuizzes.length - 1].firstScore20 > chronoQuizzes[chronoQuizzes.length - 2].firstScore20;

    // 4. قلم مبدع
    const isCreative = publishedCreativeCount >= 1;

    // 5. مبادر بالعلم
    const isCurious = publicQuestionsCount >= 1;

    return [
        { icon: '🌟', title: 'مواظب', unlocked: isPunctual, hint: 'أنجز 3 تكليفات أو اختبارات في آجالها' },
        { icon: '🏆', title: 'متألق في التقويمات', unlocked: isQuizStar, hint: 'حقّق تميّزاً (16/20 فما فوق) في الاختبارات' },
        { icon: '📈', title: 'مسار تصاعدي', unlocked: isImproving, hint: 'طوّر نقطتك في اختبارين متتاليين' },
        { icon: '✒️', title: 'قلم مبدع', unlocked: isCreative, hint: 'انشر مشاركة في ركن الإبداع' },
        { icon: '💡', title: 'مبادر بالعلم', unlocked: isCurious, hint: 'اطرح استفساراً يُنشر للفائدة العامة' }
    ];
}

function computeComponentLevels() {
    const scoresByComp = {};
    CORE_COMPONENTS.forEach(c => { scoresByComp[c] = []; });

    dataCache.quizItems.forEach(q => {
        if (!q.component) return;
        if (!scoresByComp[q.component]) scoresByComp[q.component] = [];
        scoresByComp[q.component].push(q.firstScore20);
    });

    dataCache.submissions.forEach(s => {
        if (s.status !== 'graded' || !s.component) return;
        if (!scoresByComp[s.component]) scoresByComp[s.component] = [];
        scoresByComp[s.component].push(Number(s.score) || 0);
    });

    return Object.entries(scoresByComp).map(([comp, list]) => {
        if (list.length === 0) return { comp, count: 0, avg: null };
        const avg = Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 100) / 100;
        return { comp, count: list.length, avg };
    });
}

function render() {
    if (!rootEl) return;

    const { quizItems, submissions, notebookChecks, continuousGrades, totalClassActivities } = dataCache;
    const badges = computeBadges();
    const unlockedCount = badges.filter(b => b.unlocked).length;
    const compStats = computeComponentLevels();

    const completedCount = quizItems.length + submissions.length + notebookChecks.length;

    // مؤشر التطور من آخر اختبارين
    const chronoQ = [...quizItems].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
    let trendLabel = 'بداية موفقة 🌱';
    let trendColor = 'text-emerald-700 dark:text-emerald-400';
    if (chronoQ.length >= 2) {
        const diff = chronoQ[chronoQ.length - 1].firstScore20 - chronoQ[chronoQ.length - 2].firstScore20;
        if (diff > 0) { trendLabel = 'في تقدّم مستمر ↗'; trendColor = 'text-emerald-600 dark:text-emerald-400'; }
        else if (diff === 0) { trendLabel = 'أداء مستقر ↔'; trendColor = 'text-sky-600 dark:text-sky-400'; }
        else { trendLabel = 'فرصة للمراجعة 💪'; trendColor = 'text-amber-600 dark:text-amber-400'; }
    }

    // بناء قائمة البطاقات حسب التصفية
    const activityCards = [];
    if (activeFilter === 'all' || activeFilter === 'quizzes') {
        quizItems.forEach(q => {
            activityCards.push({
                kind: 'quiz',
                date: q.date,
                html: `
                    <article class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                        <div class="flex flex-wrap items-start justify-between gap-2">
                            <div class="space-y-1">
                                <div class="flex flex-wrap items-center gap-1.5">
                                    <span class="px-2.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-[11px] font-extrabold">
                                        ${q.mode === 'practice' ? '🔁 اختبار تدريبي' : '📝 اختبار تقويمي'}
                                    </span>
                                    ${q.component ? `<span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(q.component)}</span>` : ''}
                                    <span class="text-[11px] font-bold text-slate-400">${formatRelativeDate(q.date)}</span>
                                </div>
                                <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHTML(q.title)}</h4>
                            </div>
                            <span class="px-3.5 py-1.5 rounded-2xl border font-extrabold text-sm shrink-0 ${getScoreBadgeClass(q.firstScore20)}">
                                ${q.firstScore20} / 20
                            </span>
                        </div>

                        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                            <div class="flex flex-wrap items-center gap-2 font-bold text-slate-500 dark:text-slate-400">
                                <span>المحاولة الأولى (المعتمدة): ${q.firstAttempt.score}/${q.firstAttempt.total}</span>
                                ${q.mode === 'practice' && q.attemptCount > 1 ? `
                                    <span class="px-2.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold">
                                        🌟 أفضل محاولة بالتدريب: ${q.bestScore20}/20
                                    </span>` : ''}
                            </div>
                            <button data-action="open-review" data-quiz="${q.quizId}" data-attempt="${q.latestAttempt.id}" class="px-3.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-extrabold transition-colors">
                                مراجعة ورقة التصحيح 📄
                            </button>
                        </div>
                    </article>`
            });
        });
    }

    if (activeFilter === 'all' || activeFilter === 'assignments') {
        submissions.forEach(s => {
            const isGraded = s.status === 'graded';
            activityCards.push({
                kind: 'assignment',
                date: s.submittedAt || '',
                html: `
                    <article class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                        <div class="flex flex-wrap items-start justify-between gap-2">
                            <div class="space-y-1">
                                <div class="flex flex-wrap items-center gap-1.5">
                                    <span class="px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold">📌 واجب منزلي</span>
                                    ${s.component ? `<span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(s.component)}</span>` : ''}
                                    <span class="text-[11px] font-bold text-slate-400">${formatRelativeDate(s.submittedAt)}</span>
                                </div>
                                <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHTML(s.assignmentTitle || 'واجب')}</h4>
                            </div>
                            ${isGraded
                                ? `<span class="px-3.5 py-1.5 rounded-2xl border font-extrabold text-sm shrink-0 ${getScoreBadgeClass(Number(s.score) || 0)}">${s.score} / 20</span>`
                                : `<span class="px-3 py-1.5 rounded-2xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-xs font-extrabold shrink-0">⏳ قيد التصحيح</span>`
                            }
                        </div>
                        ${s.feedback ? `
                            <div class="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-xs font-bold text-slate-700 dark:text-slate-200 leading-relaxed">
                                💬 ملاحظة الأستاذ: ${escapeHTML(s.feedback)}
                            </div>` : ''}
                    </article>`
            });
        });
    }

    activityCards.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

    rootEl.innerHTML = `
        <div class="space-y-6">
            <!-- 1. بطاقات التتبع الشخصي (دون معدل عام) -->
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between gap-3">
                    <div>
                        <p class="text-xs font-bold text-slate-500 dark:text-slate-400">الأنشطة المُنجَزة</p>
                        <p class="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">${completedCount} <span class="text-xs font-bold text-slate-400">/ ${Math.max(totalClassActivities, completedCount)}</span></p>
                    </div>
                    <span class="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-2xl flex items-center justify-center">✅</span>
                </div>
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between gap-3">
                    <div>
                        <p class="text-xs font-bold text-slate-500 dark:text-slate-400">مؤشر التطور</p>
                        <p class="text-lg font-extrabold ${trendColor} mt-1">${trendLabel}</p>
                    </div>
                    <span class="w-12 h-12 rounded-2xl bg-sky-50 dark:bg-sky-950/50 text-2xl flex items-center justify-center">📈</span>
                </div>
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between gap-3">
                    <div>
                        <p class="text-xs font-bold text-slate-500 dark:text-slate-400">أوسمتي التشجيعية</p>
                        <p class="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">${unlockedCount} <span class="text-xs font-bold text-slate-400">/ 5</span></p>
                    </div>
                    <span class="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-2xl flex items-center justify-center">🏅</span>
                </div>
            </div>

            <!-- 2. مستوى الأداء حسب مكونات اللغة العربية -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div>
                    <h3 class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">📊 مستوى تحكّمك حسب مكونات اللغة العربية</h3>
                    <p class="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">يُساعدك على معرفة المكون الذي تتقنه والمكون الذي يحتاج مراجعة أكبر قبل الفرض.</p>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    ${compStats.map(c => {
                        if (c.avg === null) {
                            return `
                                <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2">
                                    <div class="flex justify-between text-xs font-extrabold">
                                        <span>${escapeHTML(c.comp)}</span>
                                        <span class="text-slate-400">لا توجد نقط بعد</span>
                                    </div>
                                    <div class="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full"></div>
                                </div>`;
                        }
                        const meta = getMasteryMeta(c.avg);
                        const pct = Math.min(100, Math.round((c.avg / 20) * 100));
                        return `
                            <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2">
                                <div class="flex items-center justify-between gap-2 text-xs">
                                    <span class="font-extrabold text-slate-800 dark:text-white">${escapeHTML(c.comp)}</span>
                                    <span class="font-extrabold ${meta.text}">${meta.label} (${c.avg}/20)</span>
                                </div>
                                <div class="w-full h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                    <div class="h-full ${meta.bar} rounded-full transition-all duration-500" style="width:${pct}%"></div>
                                </div>
                            </div>`;
                    }).join('')}
                </div>
            </div>

            <!-- 3. نظام الشارات التحفيزية الخاصة -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div class="flex items-center justify-between gap-2">
                    <h3 class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">🏅 شاراتي التشجيعية الخاصة</h3>
                    <span class="text-[11px] font-bold text-slate-400">تظهر لك وحدك فقط</span>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    ${badges.map(b => `
                        <div class="p-3.5 rounded-2xl border text-center space-y-1.5 transition-all ${
                            b.unlocked
                                ? 'bg-gradient-to-b from-amber-50/90 to-emerald-50/60 dark:from-amber-950/30 dark:to-emerald-950/30 border-amber-300/80 dark:border-amber-700/70 shadow-sm'
                                : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/70 dark:border-slate-800 opacity-55 grayscale'
                        }">
                            <div class="text-3xl">${b.icon}</div>
                            <p class="text-xs font-extrabold text-slate-900 dark:text-white">${escapeHTML(b.title)}</p>
                            <p class="text-[10px] font-bold text-slate-500 dark:text-slate-400 leading-snug">${b.unlocked ? '✓ مُكتسبة' : escapeHTML(b.hint)}</p>
                        </div>`).join('')}
                </div>
            </div>

            <!-- 4. نقط المراقبة المستمرة والأنشطة المندمجة (تظهر فقط إن نشرها الأستاذ) -->
            ${continuousGrades.length > 0 ? `
                <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-indigo-200/80 dark:border-indigo-900/70 shadow-sm space-y-4">
                    <h3 class="text-sm sm:text-base font-extrabold text-indigo-800 dark:text-indigo-300 flex items-center gap-2">
                        <span>📋</span><span>نقط المراقبة المستمرة والأنشطة المندمجة</span>
                    </h3>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        ${continuousGrades.map(g => `
                            <div class="p-4 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900 flex items-center justify-between gap-3">
                                <div class="space-y-0.5">
                                    <span class="text-[10px] font-extrabold text-indigo-600 dark:text-indigo-400">${escapeHTML(TERM_LABELS[g.term] || '')}</span>
                                    <p class="text-sm font-extrabold text-slate-900 dark:text-white">${escapeHTML(g.label)}</p>
                                    ${g.note ? `<p class="text-[11px] font-bold text-slate-500 dark:text-slate-400">💬 ${escapeHTML(g.note)}</p>` : ''}
                                </div>
                                <span class="px-3.5 py-1.5 rounded-2xl border font-extrabold text-sm shrink-0 ${getScoreBadgeClass(Number(g.score) || 0)}">
                                    ${g.score} / 20
                                </span>
                            </div>`).join('')}
                    </div>
                </div>` : ''}

            <!-- 5. السجل التفصيلي للأنشطة -->
            <div class="space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap gap-2">
                        ${[
                            { key: 'all', label: 'الكل' },
                            { key: 'quizzes', label: `📝 الاختبارات (${quizItems.length})` },
                            { key: 'assignments', label: `📌 الواجبات (${submissions.length})` }
                        ].map(f => `
                            <button data-action="filter" data-key="${f.key}" class="px-4 py-2 rounded-xl text-xs font-extrabold transition-all ${
                                activeFilter === f.key
                                    ? 'bg-[#0f8a5a] text-white shadow-sm'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                            }">${f.label}</button>`).join('')}
                    </div>
                    <button data-action="print-sheet" class="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold transition-colors">
                        طباعة كشف تتبعي 🖨️
                    </button>
                </div>

                ${activityCards.length === 0
                    ? `<div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                           <div class="text-4xl">🎯</div>
                           <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">لم تُسجّل لك نتائج في هذا القسم بعد.</p>
                       </div>`
                    : `<div class="space-y-3">${activityCards.map(c => c.html).join('')}</div>`}
            </div>
        </div>`;
}

function printPersonalReport() {
    const u = appRef.user;
    const rows = [
        ...dataCache.continuousGrades.map(g => `<tr><td>${escapeHTML(g.label)} (${TERM_LABELS[g.term] || ''})</td><td>مراقبة مستمرة</td><td><b>${g.score} / 20</b></td><td>${escapeHTML(g.note || '—')}</td></tr>`),
        ...dataCache.quizItems.map(q => `<tr><td>${escapeHTML(q.title)}</td><td>${escapeHTML(q.component || 'اختبار')}</td><td><b>${q.firstScore20} / 20</b></td><td>المحاولة الأولى (${q.firstAttempt.score}/${q.firstAttempt.total})</td></tr>`),
        ...dataCache.submissions.filter(s => s.status === 'graded').map(s => `<tr><td>${escapeHTML(s.assignmentTitle || 'واجب')}</td><td>${escapeHTML(s.component || 'واجب')}</td><td><b>${s.score} / 20</b></td><td>${escapeHTML(s.feedback || '—')}</td></tr>`)
    ].join('');

    const w = window.open('', '_blank', 'width=800,height=700');
    if (!w) return appRef.showToast('يرجى السماح بفتح النوافذ المنبثقة للطباعة.', 'warning');
    w.document.write(`
        <!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>كشف تتبع التلميذ</title>
        <style>
            body { font-family: 'Cairo', Tahoma, sans-serif; padding: 28px; color: #0f172a; }
            h2 { margin: 0 0 6px; color: #0f8a5a; }
            p { margin: 0 0 18px; font-size: 13px; color: #475569; }
            table { width: 100%; border-collapse: collapse; font-size: 13px; }
            th, td { border: 1px solid #cbd5e1; padding: 9px 10px; text-align: right; }
            th { background: #f1f5f9; }
        </style></head><body>
        <h2>كشف التتبع الشخصي — منصة اللغة العربية</h2>
        <p>التلميذ(ة): <b>${escapeHTML(u.name)}</b> | القسم: <b>${escapeHTML(u.className || '—')}</b> | المعرّف: <b>${escapeHTML(u.code)}</b></p>
        <table>
            <thead><tr><th>النشاط / الفرض</th><th>المكون / النوع</th><th>النقطة</th><th>ملاحظات</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="4" style="text-align:center;">لا توجد نقط مسجلة بعد.</td></tr>'}</tbody>
        </table>
        <script>window.onload = () => window.print();</script>
        </body></html>
    `);
    w.document.close();
}

function bindEvents() {
    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');

        if (action === 'filter') {
            activeFilter = btn.getAttribute('data-key');
            render();
        } else if (action === 'print-sheet') {
            printPersonalReport();
        } else if (action === 'open-review') {
            const quizId = btn.getAttribute('data-quiz');
            const attemptId = btn.getAttribute('data-attempt');
            try {
                if (typeof appRef.openQuizReview === 'function') {
                    await appRef.openQuizReview(quizId, attemptId);
                } else {
                    const mod = await import('./quizzes.js');
                    await mod.updateBadge(appRef);
                    await mod.openReviewByAttempt(quizId, attemptId);
                }
                // ضمان عمل زر الإغلاق حتى لو لم يفتح التلميذ تبويب الاختبارات مسبقاً
                const body = document.getElementById('quiz-modal-body');
                if (body && !body.dataset.closeBound) {
                    body.dataset.closeBound = '1';
                    body.addEventListener('click', ev => {
                        if (ev.target.closest('button[data-maction="close-modal"]')) {
                            document.getElementById('quiz-taking-modal')?.classList.add('hidden');
                        }
                    });
                }
            } catch {
                appRef.showToast('تعذر فتح ورقة التصحيح حالياً.', 'error');
            }
        }
    });
}