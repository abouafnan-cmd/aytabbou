import {
    db, collection, addDoc, getDocs, query, where
} from '../../assets/js/firebase-config.js';
import {
    escapeHTML, countWords, formatRelativeDate
} from '../../assets/js/utils.js';

const MAX_WORDS = 40;

const CATEGORIES = {
    khatera: {
        label: 'خاطرة',
        icon: '🌿',
        bg: 'from-emerald-50/90 via-white to-teal-50/60 dark:from-emerald-950/35 dark:via-slate-900 dark:to-teal-950/25',
        border: 'border-emerald-200/90 dark:border-emerald-800/70',
        pill: 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300',
        quote: 'text-emerald-300 dark:text-emerald-800',
        sig: 'text-emerald-800 dark:text-emerald-300'
    },
    hikma: {
        label: 'حكمة',
        icon: '💡',
        bg: 'from-amber-50/90 via-white to-orange-50/50 dark:from-amber-950/30 dark:via-slate-900 dark:to-orange-950/20',
        border: 'border-amber-200/90 dark:border-amber-800/70',
        pill: 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300',
        quote: 'text-amber-300 dark:text-amber-800',
        sig: 'text-amber-800 dark:text-amber-300'
    },
    wamda: {
        label: 'ومضة قصصية',
        icon: '✨',
        bg: 'from-indigo-50/90 via-white to-sky-50/60 dark:from-indigo-950/35 dark:via-slate-900 dark:to-sky-950/25',
        border: 'border-indigo-200/90 dark:border-indigo-800/70',
        pill: 'bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300',
        quote: 'text-indigo-300 dark:text-indigo-800',
        sig: 'text-indigo-800 dark:text-indigo-300'
    },
    poetry: {
        label: 'بيت شعري',
        icon: '📜',
        bg: 'from-rose-50/90 via-white to-pink-50/50 dark:from-rose-950/30 dark:via-slate-900 dark:to-pink-950/20',
        border: 'border-rose-200/90 dark:border-rose-800/70',
        pill: 'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300',
        quote: 'text-rose-300 dark:text-rose-800',
        sig: 'text-rose-800 dark:text-rose-300'
    }
};

let appRef = null;
let rootEl = null;
let eventsBound = false;

let publishedPosts = [];
let myPosts = [];

let state = {
    view: 'gallery', // 'gallery' | 'mine'
    catFilter: 'all',
    showForm: false,
    showSubmittedNotice: false
};

export async function init(app, container) {
    appRef = app;
    rootEl = container;
    await fetchPosts(app);
    render();
    if (!eventsBound) {
        bindEvents();
        eventsBound = true;
    }
}

export async function onShow(app, container) {
    appRef = app;
    rootEl = container;
    await fetchPosts(app);
    render();
}

function getStudentClassKey(level, className) {
    return `${level}::${(className || '').trim()}`;
}

async function fetchPosts(app) {
    const { code, level, className } = app.user;
    const strCode = String(code);
    const myKey = getStudentClassKey(level, className);

    const [pubSnap, mineSnap] = await Promise.all([
        getDocs(query(collection(db, 'creative_posts'), where('status', '==', 'published'))),
        getDocs(query(collection(db, 'creative_posts'), where('studentCode', '==', strCode)))
    ]);

    publishedPosts = pubSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(p => {
            if (p.targetScope === 'all') return true;
            if (p.level === level && (p.className || '').trim() === (className || '').trim()) return true;
            if (Array.isArray(p.targetClassKeys) && p.targetClassKeys.includes(myKey)) return true;
            return false;
        })
        .sort((a, b) => new Date(b.publishedAt || b.createdAt || 0) - new Date(a.publishedAt || a.createdAt || 0));

    myPosts = mineSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

function render() {
    if (!rootEl) return;

    const hasPending = myPosts.some(p => p.status === 'pending');

    const noticeModalHtml = state.showSubmittedNotice ? `
        <div class="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-[85] flex items-center justify-center p-4">
            <div class="bg-white dark:bg-slate-900 max-w-sm w-full p-7 rounded-3xl shadow-2xl border-t-4 border-t-[#0f8a5a] text-center space-y-4 fade-in">
                <div class="text-5xl">✒️</div>
                <h3 class="text-lg font-extrabold text-slate-900 dark:text-white">شكراً على إبداعك!</h3>
                <p class="text-sm font-bold text-emerald-700 dark:text-emerald-300 leading-relaxed">
                    ستتم مراجعة مشاركتك قبل نشرها.
                </p>
                <button data-action="close-notice" class="w-full py-3 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-sm">حسناً</button>
            </div>
        </div>` : '';

    const formHtml = state.showForm ? `
        <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-emerald-300/80 dark:border-emerald-800 shadow-md space-y-4 fade-in">
            <div class="flex items-center justify-between gap-2">
                <h3 class="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <span>✒️</span><span>اكتب مشاركتك الإبداعية</span>
                </h3>
                <button type="button" data-action="toggle-form" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold">✕</button>
            </div>

            ${hasPending ? `
                <div class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-extrabold text-amber-800 dark:text-amber-200 leading-relaxed">
                    ⏳ لديك مشاركة قيد المراجعة حالياً من طرف الأستاذ. فور البتّ فيها يمكنك إرسال مشاركة إبداعية جديدة.
                </div>
            ` : `
                <div class="space-y-1.5">
                    <label class="block text-[11px] font-bold text-slate-500">نوع المشاركة الإبداعية</label>
                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        ${Object.entries(CATEGORIES).map(([k, v], idx) => `
                            <label class="cursor-pointer">
                                <input type="radio" name="cr-cat" value="${k}" ${idx === 0 ? 'checked' : ''} class="peer hidden">
                                <div class="p-2.5 rounded-xl border text-center text-xs font-extrabold transition-all border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 peer-checked:bg-[#0f8a5a] peer-checked:text-white peer-checked:border-[#0f8a5a] peer-checked:shadow-sm">
                                    ${v.icon} ${v.label}
                                </div>
                            </label>`).join('')}
                    </div>
                </div>

                <div class="space-y-1.5">
                    <div class="flex items-center justify-between text-[11px] font-bold">
                        <label class="text-slate-500">نص التدوينة (لا يتجاوز ${MAX_WORDS} كلمة)</label>
                        <span id="cr-word-counter" class="text-emerald-700 dark:text-emerald-400 font-extrabold">0 / ${MAX_WORDS} كلمة</span>
                    </div>
                    <textarea id="cr-text" rows="4" placeholder="أبدع بأسلوبك الخاص في حدود 40 كلمة..." class="w-full p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm sm:text-base font-art leading-loose outline-none focus:ring-2 focus:ring-emerald-500"></textarea>
                </div>

                <div class="flex flex-wrap justify-end gap-2">
                    <button type="button" data-action="toggle-form" class="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold">إلغاء</button>
                    <button type="button" id="cr-submit-btn" data-action="submit-creative" class="px-6 py-2.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-sm transition-all">إرسال للمراجعة ✨</button>
                </div>
            `}
        </div>` : '';

    let mainContent = '';
    if (state.view === 'gallery') {
        const filtered = publishedPosts.filter(p => state.catFilter === 'all' || p.category === state.catFilter);
        const catChips = [
            { key: 'all', label: 'الكل' },
            ...Object.entries(CATEGORIES).map(([k, v]) => ({ key: k, label: `${v.icon} ${v.label}` }))
        ].map(c => `
            <button data-action="cat-filter" data-key="${c.key}" class="whitespace-nowrap px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                state.catFilter === c.key
                    ? 'bg-[#0f8a5a] text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
            }">${c.label}</button>`).join('');

        mainContent = `
            <div class="space-y-4">
                <div class="flex gap-2 overflow-x-auto hide-scrollbar pb-1">${catChips}</div>
                ${filtered.length === 0
                    ? `<div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                           <div class="text-4xl">✒️</div>
                           <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">واحة الإبداع بانتظار أولى تدويناتكم الجميلة!</p>
                       </div>`
                    : `<div class="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                        ${filtered.map(p => {
                            const cat = CATEGORIES[p.category] || CATEGORIES.khatera;
                            return `
                                <article class="relative overflow-hidden rounded-3xl bg-gradient-to-br ${cat.bg} border ${cat.border} p-6 sm:p-7 shadow-sm flex flex-col justify-between gap-5">
                                    <!-- زخرفة اقتباس ناعمة في الخلفية -->
                                    <span class="pointer-events-none select-none absolute top-2 left-5 font-art text-7xl leading-none opacity-45 ${cat.quote}">“</span>

                                    <div class="flex items-center justify-between gap-2 relative z-10">
                                        <span class="px-3 py-1 rounded-full text-[11px] font-extrabold ${cat.pill}">${cat.icon} ${cat.label}</span>
                                        <span class="text-[10px] font-bold text-slate-400">${formatRelativeDate(p.publishedAt || p.createdAt)}</span>
                                    </div>

                                    <p class="relative z-10 font-art text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-100 leading-loose whitespace-pre-line text-center px-2 py-2">
                                        « ${escapeHTML(p.content)} »
                                    </p>

                                    <!-- التوقيع الفني لاسم التلميذ المدوّن -->
                                    <div class="relative z-10 pt-3 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-2">
                                        <div class="flex items-center gap-2">
                                            <span class="text-base">✒️</span>
                                            <span class="font-art text-lg font-bold ${cat.sig}">${escapeHTML(p.studentName)}</span>
                                        </div>
                                        <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400">${escapeHTML(p.className || '')}</span>
                                    </div>
                                </article>`;
                        }).join('')}
                    </div>`}
            </div>`;
    } else {
        mainContent = myPosts.length === 0
            ? `<div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                   <div class="text-4xl">📝</div>
                   <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">لم ترسل أي مشاركة إبداعية بعد.</p>
               </div>`
            : `<div class="space-y-3">
                ${myPosts.map(p => {
                    const cat = CATEGORIES[p.category] || CATEGORIES.khatera;
                    const statusBadge = p.status === 'published'
                        ? `<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold">✨ تم النشر</span>`
                        : p.status === 'needs_revision'
                            ? `<span class="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[11px] font-extrabold">📝 تحتاج تنقيحاً</span>`
                            : `<span class="px-2.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold">⏳ قيد المراجعة</span>`;

                    return `
                        <article class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex items-center gap-2">
                                    ${statusBadge}
                                    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${cat.pill}">${cat.icon} ${cat.label}</span>
                                </div>
                                <span class="text-[11px] font-bold text-slate-400">${formatRelativeDate(p.createdAt)}</span>
                            </div>
                            <p class="font-art text-base sm:text-lg font-bold text-slate-800 dark:text-slate-100 leading-loose whitespace-pre-line">${escapeHTML(p.content)}</p>
                            ${p.teacherNote ? `
                                <div class="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-900 dark:text-amber-200">
                                    💬 توجيه الأستاذ: ${escapeHTML(p.teacherNote)}
                                </div>` : ''}
                        </article>`;
                }).join('')}
            </div>`;
    }

    rootEl.innerHTML = `
        ${noticeModalHtml}
        <div class="space-y-5">
            <!-- شريط علوي أنيق -->
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex flex-wrap gap-2">
                    <button data-action="switch-view" data-view="gallery" class="px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all ${
                        state.view === 'gallery'
                            ? 'bg-[#0f8a5a] text-white shadow-sm'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                    }">✨ واحة الإبداع (${publishedPosts.length})</button>
                    <button data-action="switch-view" data-view="mine" class="px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold transition-all ${
                        state.view === 'mine'
                            ? 'bg-[#0f8a5a] text-white shadow-sm'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                    }">📝 مشاركاتي (${myPosts.length})</button>
                </div>

                <button data-action="toggle-form" class="px-5 py-2.5 rounded-2xl bg-gradient-to-l from-[#0f8a5a] to-emerald-600 hover:from-emerald-700 hover:to-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-md transition-all">
                    ✒️ اكتب مشاركتك الإبداعية
                </button>
            </div>

            ${formHtml}
            ${mainContent}
        </div>`;
}

function bindEvents() {
    rootEl.addEventListener('input', e => {
        if (e.target.id === 'cr-text') {
            const wc = countWords(e.target.value);
            const counter = rootEl.querySelector('#cr-word-counter');
            if (counter) {
                counter.textContent = `${wc} / ${MAX_WORDS} كلمة`;
                counter.className = wc > MAX_WORDS
                    ? 'text-rose-600 font-extrabold'
                    : 'text-emerald-700 dark:text-emerald-400 font-extrabold';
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
        } else if (action === 'cat-filter') {
            state.catFilter = btn.getAttribute('data-key');
            render();
        } else if (action === 'toggle-form') {
            state.showForm = !state.showForm;
            render();
        } else if (action === 'close-notice') {
            state.showSubmittedNotice = false;
            render();
        } else if (action === 'submit-creative') {
            const text = (rootEl.querySelector('#cr-text')?.value || '').trim();
            const cat = rootEl.querySelector('input[name="cr-cat"]:checked')?.value || 'khatera';
            const wc = countWords(text);

            if (wc < 3) return appRef.showToast('اكتب تدوينة من 3 كلمات على الأقل.', 'error');
            if (wc > MAX_WORDS) {
                return appRef.showToast(`تجاوزتَ الحد المسموح (${wc} كلمة). يرجى الاختصار إلى ${MAX_WORDS} كلمة أو أقل.`, 'warning');
            }

            btn.disabled = true;
            btn.textContent = 'جاري الإرسال... ⏳';

            try {
                const authorKey = getStudentClassKey(appRef.user.level, appRef.user.className);
                await addDoc(collection(db, 'creative_posts'), {
                    level: appRef.user.level,
                    className: appRef.user.className || '',
                    studentCode: String(appRef.user.code),
                    studentName: appRef.user.name || '',
                    category: cat,
                    content: text,
                    wordCount: wc,
                    status: 'pending',
                    targetScope: 'classes',
                    targetClassKeys: [authorKey],
                    teacherNote: '',
                    createdAt: new Date().toISOString()
                });

                state.showForm = false;
                state.showSubmittedNotice = true;
                state.view = 'mine';
                await fetchPosts(appRef);
                render();
            } catch {
                btn.disabled = false;
                btn.textContent = 'إرسال للمراجعة ✨';
                appRef.showToast('تعذر إرسال مشاركتك حالياً.', 'error');
            }
        }
    });
}