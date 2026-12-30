import {
    db, collection, addDoc, getDocs, query, where
} from '../../assets/js/firebase-config.js';
import {
    escapeHTML, formatRelativeDate
} from '../../assets/js/utils.js';

const QUESTION_COMPONENTS = [
    'النصوص',
    'الدرس اللغوي',
    'التعبير والإنشاء',
    'المؤلفات',
    'استفسار تنظيمي حول المنصة'
];

const MAX_CHARS = 350;
const MAX_PENDING = 2;

let appRef = null;
let rootEl = null;
let eventsBound = false;

let myQuestions = [];
let publicQuestions = [];

let state = {
    view: 'mine',      // 'mine' | 'public'
    publicComp: 'all',
    showForm: false
};

export async function init(app, container) {
    appRef = app;
    rootEl = container;
    await fetchQuestions(app);
    markAnsweredAsSeen(app);
    render();
    if (!eventsBound) {
        bindEvents();
        eventsBound = true;
    }
}

export async function onShow(app, container) {
    appRef = app;
    rootEl = container;
    await fetchQuestions(app);
    markAnsweredAsSeen(app);
    render();
}

export async function updateBadge(app) {
    appRef = app;
    await fetchQuestions(app);
    refreshBadge(app);
}

function getSeenKey(app) {
    return `student_seen_q_ans_${app?.user?.code || 'guest'}`;
}

function getSeenIds(app) {
    try {
        const raw = localStorage.getItem(getSeenKey(app));
        return new Set(raw ? JSON.parse(raw) : []);
    } catch {
        return new Set();
    }
}

function refreshBadge(app) {
    const seen = getSeenIds(app);
    const unreadAnswered = myQuestions.filter(q => q.status === 'answered' && !seen.has(q.id)).length;
    app.setBadge('questions', unreadAnswered);
}

function markAnsweredAsSeen(app) {
    const seen = getSeenIds(app);
    myQuestions.forEach(q => {
        if (q.status === 'answered') seen.add(q.id);
    });
    try {
        localStorage.setItem(getSeenKey(app), JSON.stringify(Array.from(seen)));
    } catch {}
    refreshBadge(app);
}

async function fetchQuestions(app) {
    const { code, level } = app.user;
    const strCode = String(code);

    const [mineSnap, pubSnap] = await Promise.all([
        getDocs(query(collection(db, 'questions'), where('studentCode', '==', strCode))),
        getDocs(query(collection(db, 'questions'), where('isPublic', '==', true)))
    ]);

    myQuestions = mineSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    publicQuestions = pubSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(q => q.status === 'answered' && (q.level === level || q.level === 'all'))
        .sort((a, b) => new Date(b.answeredAt || b.createdAt || 0) - new Date(a.answeredAt || a.createdAt || 0));
}

function render() {
    if (!rootEl) return;

    const pendingCount = myQuestions.filter(q => q.status === 'pending').length;
    const canAskMore = pendingCount < MAX_PENDING;

    const compOptions = QUESTION_COMPONENTS
        .map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`)
        .join('');

    const formHtml = state.showForm ? `
        <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-emerald-300/80 dark:border-emerald-800 shadow-md space-y-4 fade-in">
            <div class="flex items-center justify-between gap-2">
                <h3 class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <span>✍️</span><span>اطرح سؤالك للأستاذ</span>
                </h3>
                <button type="button" data-action="toggle-form" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold">✕</button>
            </div>

            ${!canAskMore ? `
                <div class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-extrabold text-amber-800 dark:text-amber-200">
                    ⏳ لديك حالياً سؤالان في انتظار رد الأستاذ. يرجى انتظار الإجابة عن أحدهما قبل إرسال سؤال جديد.
                </div>
            ` : `
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">المكون</label>
                        <select id="sq-comp" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500">
                            ${compOptions}
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">اسم الدرس أو الموضوع (اختياري)</label>
                        <input type="text" id="sq-topic" maxlength="80" placeholder="مثال: التمييز / مهارة توسيع فكرة" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500">
                    </div>
                </div>

                <div class="space-y-1.5">
                    <div class="flex items-center justify-between text-[11px] font-bold">
                        <label class="text-slate-500">نص السؤال بوضوح وإيجاز</label>
                        <span id="sq-char-counter" class="text-slate-400">0 / ${MAX_CHARS} حرف</span>
                    </div>
                    <textarea id="sq-text" rows="4" maxlength="${MAX_CHARS}" placeholder="اكتب سؤالك الدراسي هنا..." class="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"></textarea>
                    <p class="text-[11px] font-semibold text-slate-400">📌 هذا الفضاء مخصص للاستفسارات الدراسية والمنهجية فقط.</p>
                </div>

                <div class="flex flex-wrap justify-end gap-2">
                    <button type="button" data-action="toggle-form" class="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold">إلغاء</button>
                    <button type="button" id="sq-submit-btn" data-action="submit-question" class="px-6 py-2.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-sm transition-all">إرسال السؤال للأستاذ 📤</button>
                </div>
            `}
        </div>` : '';

    let contentHtml = '';
    if (state.view === 'mine') {
        contentHtml = myQuestions.length === 0
            ? `<div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                   <div class="text-4xl">💬</div>
                   <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">لم ترسل أي استفسار بعد.</p>
                   <p class="text-xs font-semibold text-slate-400">اضغط على «اطرح سؤالك» متى احتجت توضيحاً حول أي درس أو تكليف.</p>
               </div>`
            : `<div class="space-y-4">
                ${myQuestions.map(q => {
                    const isAnswered = q.status === 'answered';
                    return `
                        <article class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border ${isAnswered ? 'border-emerald-200/80 dark:border-emerald-900/60' : 'border-amber-200/80 dark:border-amber-900/60'} shadow-sm space-y-3">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex flex-wrap items-center gap-1.5">
                                    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${isAnswered ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'}">
                                        ${isAnswered ? '✅ تمت الإجابة' : '⏳ في انتظار رد الأستاذ'}
                                    </span>
                                    <span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(q.component || 'عام')}</span>
                                    ${q.topic ? `<span class="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">• ${escapeHTML(q.topic)}</span>` : ''}
                                    ${q.isPublic ? `<span class="px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px] font-extrabold">💡 نُشر للفائدة العامة</span>` : ''}
                                </div>
                                <span class="text-[11px] font-bold text-slate-400">${formatRelativeDate(q.createdAt)}</span>
                            </div>

                            <p class="text-sm font-extrabold text-slate-900 dark:text-white whitespace-pre-line leading-relaxed">${escapeHTML(q.question)}</p>

                            ${isAnswered && q.answer ? `
                                <div class="p-4 rounded-2xl bg-emerald-50/75 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-900/70 space-y-1.5">
                                    <div class="flex items-center justify-between text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
                                        <span>👨‍🏫 جواب الأستاذ:</span>
                                        <span class="text-slate-400 font-bold">${formatRelativeDate(q.answeredAt)}</span>
                                    </div>
                                    <p class="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 whitespace-pre-line leading-relaxed">${escapeHTML(q.answer)}</p>
                                </div>` : ''}
                        </article>`;
                }).join('')}
            </div>`;
    } else {
        const filteredPub = publicQuestions.filter(q => state.publicComp === 'all' || q.component === state.publicComp);
        const compChips = [{ key: 'all', label: 'الكل' }, ...QUESTION_COMPONENTS.map(c => ({ key: c, label: c }))]
            .map(c => `
                <button data-action="pub-comp" data-key="${escapeHTML(c.key)}" class="whitespace-nowrap px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                    state.publicComp === c.key
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                }">${escapeHTML(c.label)}</button>`).join('');

        contentHtml = `
            <div class="space-y-4">
                <div class="flex gap-2 overflow-x-auto hide-scrollbar pb-1">${compChips}</div>
                ${filteredPub.length === 0
                    ? `<div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                           <div class="text-4xl">💡</div>
                           <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">لا توجد أسئلة منشورة للفائدة العامة في هذا المكون بعد.</p>
                       </div>`
                    : `<div class="space-y-4">
                        ${filteredPub.map(q => `
                            <article class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-indigo-200/70 dark:border-slate-800 shadow-sm space-y-3">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                    <div class="flex flex-wrap items-center gap-1.5">
                                        <span class="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold">💡 سؤال مفيد</span>
                                        <span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(q.component || 'عام')}</span>
                                        ${q.topic ? `<span class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">• ${escapeHTML(q.topic)}</span>` : ''}
                                    </div>
                                    <span class="text-[11px] font-bold text-slate-400">${formatRelativeDate(q.answeredAt || q.createdAt)}</span>
                                </div>
                                <p class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white whitespace-pre-line leading-relaxed">❓ ${escapeHTML(q.question)}</p>
                                <div class="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/70 space-y-1">
                                    <p class="text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">👨‍🏫 جواب الأستاذ:</p>
                                    <p class="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 whitespace-pre-line leading-relaxed">${escapeHTML(q.answer)}</p>
                                </div>
                            </article>`).join('')}
                    </div>`}
            </div>`;
    }

    rootEl.innerHTML = `
        <div class="space-y-5">
            <!-- الشريط العلوي للتبويب -->
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap gap-2">
                    <button data-action="switch-view" data-view="mine" class="px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all ${
                        state.view === 'mine'
                            ? 'bg-[#0f8a5a] text-white shadow-sm'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                    }">📩 استفساراتي (${myQuestions.length})</button>
                    <button data-action="switch-view" data-view="public" class="px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all ${
                        state.view === 'public'
                            ? 'bg-[#0f8a5a] text-white shadow-sm'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                    }">💡 أسئلة مفيدة (${publicQuestions.length})</button>
                </div>

                <button data-action="toggle-form" class="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-extrabold shadow-md transition-all">
                    ✍️ اطرح سؤالك
                </button>
            </div>

            ${formHtml}
            ${contentHtml}
        </div>`;
}

function bindEvents() {
    rootEl.addEventListener('input', e => {
        if (e.target.id === 'sq-text') {
            const len = e.target.value.length;
            const counter = rootEl.querySelector('#sq-char-counter');
            if (counter) {
                counter.textContent = `${len} / ${MAX_CHARS} حرف`;
                counter.className = len >= MAX_CHARS ? 'text-rose-600 font-extrabold' : 'text-slate-400';
            }
        }
    });

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');

        if (action === 'switch-view') {
            state.view = btn.getAttribute('data-view');
            render();
        } else if (action === 'pub-comp') {
            state.publicComp = btn.getAttribute('data-key');
            render();
        } else if (action === 'toggle-form') {
            state.showForm = !state.showForm;
            render();
        } else if (action === 'submit-question') {
            const component = rootEl.querySelector('#sq-comp')?.value || QUESTION_COMPONENTS[0];
            const topic = (rootEl.querySelector('#sq-topic')?.value || '').trim();
            const question = (rootEl.querySelector('#sq-text')?.value || '').trim();

            if (question.length < 6) {
                return appRef.showToast('اكتب سؤالك بوضوح قبل الإرسال.', 'error');
            }
            if (question.length > MAX_CHARS) {
                return appRef.showToast(`الحد الأقصى للسؤال هو ${MAX_CHARS} حرفاً.`, 'warning');
            }

            btn.disabled = true;
            btn.textContent = 'جاري الإرسال... ⏳';

            try {
                await addDoc(collection(db, 'questions'), {
                    level: appRef.user.level,
                    className: appRef.user.className || '',
                    studentCode: String(appRef.user.code),
                    studentName: appRef.user.name || '',
                    component,
                    topic,
                    question,
                    answer: '',
                    status: 'pending',
                    isPublic: false,
                    createdAt: new Date().toISOString()
                });
                state.showForm = false;
                state.view = 'mine';
                await fetchQuestions(appRef);
                render();
                appRef.showToast('تم إرسال سؤالك إلى الأستاذ بنجاح، وسيظهر الرد هنا فور الإجابة عنه ✓');
            } catch {
                btn.disabled = false;
                btn.textContent = 'إرسال السؤال للأستاذ 📤';
                appRef.showToast('تعذر إرسال السؤال حالياً. تحقق من اتصالك بالإنترنت.', 'error');
            }
        }
    });
}