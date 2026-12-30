import {
    db, collection, getDocs, query, where
} from '../../assets/js/firebase-config.js';
import {
    COMPONENTS, escapeHTML, getEmbedPreviewUrl
} from '../../assets/js/utils.js';

const TYPE_META = {
    pdf: { icon: '📄', label: 'وثيقة PDF', badge: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300' },
    video: { icon: '▶️', label: 'فيديو تعليمي', badge: 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300' },
    slides: { icon: '📊', label: 'عرض شرائح', badge: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300' },
    exam: { icon: '🎓', label: 'فرض / امتحان', badge: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300' },
    link: { icon: '🔗', label: 'مورد رقمي', badge: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' }
};

const TERM_LABELS = { s1: 'الدورة الأولى', s2: 'الدورة الثانية' };

let appRef = null;
let rootEl = null;
let myLessons = [];
let eventsBound = false;

let state = {
    component: 'all',
    term: 'all',
    personal: 'all', // 'all' | 'fav' | 'reviewed' | 'unreviewed'
    search: ''
};

export async function init(app, container) {
    appRef = app;
    rootEl = container;
    await fetchLessons(app);
    renderShellAndList();
    if (!eventsBound) {
        bindEvents();
        eventsBound = true;
    }
}

export async function onShow(app, container) {
    appRef = app;
    rootEl = container;
    await fetchLessons(app);
    renderListOnly();
}

function getProgressKey() {
    return `student_lib_progress_${appRef?.user?.code || 'guest'}`;
}

function getLocalProgress() {
    try {
        const raw = localStorage.getItem(getProgressKey());
        const parsed = raw ? JSON.parse(raw) : {};
        return {
            reviewed: Array.isArray(parsed.reviewed) ? parsed.reviewed : [],
            favorites: Array.isArray(parsed.favorites) ? parsed.favorites : []
        };
    } catch {
        return { reviewed: [], favorites: [] };
    }
}

function saveLocalProgress(prog) {
    try {
        localStorage.setItem(getProgressKey(), JSON.stringify(prog));
    } catch {}
}

async function fetchLessons(app) {
    const { level, className } = app.user;
    const cleanClass = (className || '').trim();

    const snap = await getDocs(query(collection(db, 'lessons'), where('level', '==', level)));
    myLessons = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(l => {
            if (!l.published) return false;
            if (Array.isArray(l.targetClasses) && l.targetClasses.length > 0) {
                return l.targetClasses.map(c => c.trim()).includes(cleanClass);
            }
            return true;
        })
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

function renderShellAndList() {
    rootEl.innerHTML = `
        <div class="space-y-5">
            <!-- شريط التقدم والبحث والفلاتر -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-4 sm:p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 class="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                            <span>📚</span><span>المكتبة الرقمية</span>
                        </h3>
                        <p id="lib-progress-text" class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mt-0.5"></p>
                    </div>
                    <div class="w-full sm:w-52 h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div id="lib-progress-bar" class="h-full bg-[#0f8a5a] rounded-full transition-all duration-300" style="width:0%"></div>
                    </div>
                </div>

                <!-- أزرار المكونات -->
                <div id="lib-comp-chips" class="flex gap-2 overflow-x-auto hide-scrollbar pb-1"></div>

                <!-- بحث + تصفية بالدورة والمراجعة -->
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input type="text" id="lib-search" value="${escapeHTML(state.search)}" placeholder="🔍 ابحث بعنوان درس أو كلمة مفتاحية..." class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500">
                    <select id="lib-term-filter" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">جميع الدورات</option>
                        <option value="s1">الدورة الأولى</option>
                        <option value="s2">الدورة الثانية</option>
                    </select>
                    <select id="lib-personal-filter" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">عرض: كل الموارد</option>
                        <option value="fav">⭐ المفضلة فقط</option>
                        <option value="reviewed">✅ تمت مراجعتها</option>
                        <option value="unreviewed">⏳ لم تُراجع بعد</option>
                    </select>
                </div>
            </div>

            <!-- قائمة بطاقات الدروس -->
            <div id="lib-cards-grid" class="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
        </div>
    `;
    renderListOnly();
}

function renderListOnly() {
    if (!rootEl) return;
    const prog = getLocalProgress();
    const reviewedSet = new Set(prog.reviewed);
    const favSet = new Set(prog.favorites);

    const total = myLessons.length;
    const doneCount = myLessons.filter(l => reviewedSet.has(l.id)).length;
    const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

    const progText = rootEl.querySelector('#lib-progress-text');
    const progBar = rootEl.querySelector('#lib-progress-bar');
    if (progText) progText.textContent = `تتبعك الشخصي: راجعتَ ${doneCount} من أصل ${total} مورداً (${pct}%)`;
    if (progBar) progBar.style.width = `${pct}%`;

    // أزرار المكونات
    const chipsWrap = rootEl.querySelector('#lib-comp-chips');
    if (chipsWrap) {
        const allItems = [{ key: 'all', label: 'الكل' }, ...COMPONENTS.map(c => ({ key: c, label: c }))];
        chipsWrap.innerHTML = allItems.map(item => `
            <button data-action="comp-filter" data-key="${escapeHTML(item.key)}" class="whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all ${
                state.component === item.key
                    ? 'bg-[#0f8a5a] text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
            }">${escapeHTML(item.label)}</button>`).join('');
    }

    const q = state.search.trim().toLowerCase();
    const filtered = myLessons.filter(l => {
        if (state.component !== 'all' && l.component !== state.component) return false;
        if (state.term !== 'all' && l.term !== state.term) return false;
        if (state.personal === 'fav' && !favSet.has(l.id)) return false;
        if (state.personal === 'reviewed' && !reviewedSet.has(l.id)) return false;
        if (state.personal === 'unreviewed' && reviewedSet.has(l.id)) return false;
        if (q) {
            const hay = `${l.title || ''} ${l.note || ''} ${l.component || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const grid = rootEl.querySelector('#lib-cards-grid');
    if (!grid) return;

    if (filtered.length === 0) {
        grid.innerHTML = `
            <div class="col-span-full bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                <div class="text-4xl">📚</div>
                <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">لا توجد دروس مطابقة لاختيارك حالياً.</p>
            </div>`;
        return;
    }

    grid.innerHTML = filtered.map(l => {
        const meta = TYPE_META[l.resourceType] || TYPE_META.pdf;
        const mainUrl = l.url || l.link || '';
        const canEmbedMain = Boolean(getEmbedPreviewUrl(mainUrl));
        const canEmbedSec = Boolean(l.secondaryUrl && getEmbedPreviewUrl(l.secondaryUrl));
        const isRev = reviewedSet.has(l.id);
        const isFav = favSet.has(l.id);

        return `
            <article class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border ${l.pinned ? 'border-emerald-400/80 dark:border-emerald-700' : 'border-slate-200/80 dark:border-slate-800'} shadow-sm flex flex-col justify-between gap-4">
                <div class="space-y-3">
                    <div class="flex items-start justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-1.5">
                            ${l.pinned ? `<span class="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold">📌 مرجع مثبّت</span>` : ''}
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${meta.badge}">${meta.icon} ${meta.label}</span>
                            ${l.component ? `<span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(l.component)}</span>` : ''}
                            ${l.term && TERM_LABELS[l.term] ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">${TERM_LABELS[l.term]}</span>` : ''}
                        </div>
                        <button data-action="toggle-fav" data-id="${l.id}" title="حفظ في المفضلة" class="text-lg leading-none transition-transform hover:scale-110">
                            ${isFav ? '⭐' : '☆'}
                        </button>
                    </div>

                    <h4 class="text-base font-extrabold text-slate-900 dark:text-white leading-snug">${escapeHTML(l.title)}</h4>

                    ${l.note ? `
                        <p class="text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/60 p-3 rounded-2xl leading-relaxed">
                            💡 ${escapeHTML(l.note)}
                        </p>` : ''}
                </div>

                <div class="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div class="flex flex-wrap gap-2">
                        ${canEmbedMain ? `
                            <button data-action="preview" data-title="${escapeHTML(l.title)}" data-url="${escapeHTML(mainUrl)}" class="flex-1 py-2.5 px-3 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition-colors">
                                معاينة داخل المنصة 👁️
                            </button>
                            <a href="${escapeHTML(mainUrl)}" target="_blank" rel="noopener" class="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors">
                                فتح ↗
                            </a>
                        ` : `
                            <a href="${escapeHTML(mainUrl)}" target="_blank" rel="noopener" class="flex-1 text-center py-2.5 px-3 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition-colors">
                                فتح المورد الآن ↗
                            </a>
                        `}
                    </div>

                    ${l.secondaryUrl ? `
                        <div class="flex gap-2">
                            ${canEmbedSec ? `
                                <button data-action="preview" data-title="${escapeHTML(l.secondaryLabel || 'عناصر الإجابة')}" data-url="${escapeHTML(l.secondaryUrl)}" class="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-extrabold transition-colors">
                                    📎 ${escapeHTML(l.secondaryLabel || 'عناصر الإجابة / مرفق')} (معاينة 👁️)
                                </button>
                            ` : `
                                <a href="${escapeHTML(l.secondaryUrl)}" target="_blank" rel="noopener" class="w-full text-center py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-extrabold transition-colors">
                                    📎 ${escapeHTML(l.secondaryLabel || 'عناصر الإجابة / مرفق')} ↗
                                </a>
                            `}
                        </div>` : ''}

                    <button data-action="toggle-reviewed" data-id="${l.id}" class="w-full py-2 rounded-xl text-[11px] font-extrabold border transition-all ${
                        isRev
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }">
                        ${isRev ? '✅ تمت مراجعة هذا الدرس' : 'تعليم بـ «تمت مراجعته ✓»'}
                    </button>
                </div>
            </article>`;
    }).join('');
}

function bindEvents() {
    rootEl.addEventListener('input', e => {
        if (e.target.id === 'lib-search') {
            state.search = e.target.value;
            renderListOnly();
        }
    });

    rootEl.addEventListener('change', e => {
        if (e.target.id === 'lib-term-filter') {
            state.term = e.target.value;
            renderListOnly();
        } else if (e.target.id === 'lib-personal-filter') {
            state.personal = e.target.value;
            renderListOnly();
        }
    });

    rootEl.addEventListener('click', e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');

        if (action === 'comp-filter') {
            state.component = btn.getAttribute('data-key');
            renderListOnly();
        } else if (action === 'preview') {
            appRef.openPreview(btn.getAttribute('data-title'), btn.getAttribute('data-url'));
        } else if (action === 'toggle-reviewed') {
            const id = btn.getAttribute('data-id');
            const prog = getLocalProgress();
            const idx = prog.reviewed.indexOf(id);
            if (idx >= 0) prog.reviewed.splice(idx, 1);
            else prog.reviewed.push(id);
            saveLocalProgress(prog);
            renderListOnly();
        } else if (action === 'toggle-fav') {
            const id = btn.getAttribute('data-id');
            const prog = getLocalProgress();
            const idx = prog.favorites.indexOf(id);
            if (idx >= 0) prog.favorites.splice(idx, 1);
            else prog.favorites.push(id);
            saveLocalProgress(prog);
            renderListOnly();
        }
    });
}