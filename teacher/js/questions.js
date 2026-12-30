import {
    db, collection, getDocs, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, escapeHTML, formatRelativeDate
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');

let appRef = null;
let rootEl = null;
let allQuestions = [];

let state = {
    status: 'pending', // 'pending' | 'answered' | 'all'
    level: 'all',
    className: 'all'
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
        <div class="space-y-5">
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h2 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>💬</span><span>استفسارات التلاميذ (اسأل أستاذك)</span>
                    </h2>
                    <span id="tq-summary" class="text-xs font-bold text-slate-500"></span>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select id="tq-status" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="pending" selected>⏳ قيد الانتظار فقط</option>
                        <option value="answered">✅ المُجاب عنها</option>
                        <option value="all">الكل</option>
                    </select>
                    <select id="tq-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">جميع المستويات</option>
                        ${levelOptions}
                    </select>
                    <select id="tq-class" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">جميع الأقسام</option>
                    </select>
                </div>
            </div>

            <div id="tq-list" class="space-y-4"></div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const snap = await getDocs(collection(db, 'questions'));
        allQuestions = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

        populateClassFilter();
        renderList();
    } catch {
        appRef.showToast('تعذر تحميل استفسارات التلاميذ.', 'error');
    }
}

function populateClassFilter() {
    const sel = rootEl.querySelector('#tq-class');
    const set = new Set();
    allQuestions.forEach(q => {
        if ((state.level === 'all' || q.level === state.level) && q.className) {
            set.add(q.className.trim());
        }
    });
    const list = Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
    sel.innerHTML = `<option value="all">جميع الأقسام</option>` +
        list.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
    sel.value = list.includes(state.className) ? state.className : 'all';
    state.className = sel.value;
}

function renderList() {
    const listEl = rootEl.querySelector('#tq-list');
    const filtered = allQuestions.filter(q => {
        if (state.status !== 'all' && q.status !== state.status) return false;
        if (state.level !== 'all' && q.level !== state.level) return false;
        if (state.className !== 'all' && (q.className || '').trim() !== state.className) return false;
        return true;
    });

    const pendingTotal = allQuestions.filter(q => q.status === 'pending').length;
    rootEl.querySelector('#tq-summary').textContent = `المعروض: ${filtered.length} • قيد الانتظار بالمنصة: ${pendingTotal}`;

    if (filtered.length === 0) {
        listEl.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                <div class="text-4xl">✨</div>
                <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">
                    ${state.status === 'pending' ? 'لا توجد استفسارات معلقة حالياً!' : 'لا توجد استفسارات مطابقة للتصفية.'}
                </p>
            </div>`;
        return;
    }

    listEl.innerHTML = filtered.map(q => {
        const isAnswered = q.status === 'answered';
        return `
            <article class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border ${isAnswered ? 'border-emerald-200/80 dark:border-emerald-900/60' : 'border-sky-200/80 dark:border-sky-900/60'} shadow-sm space-y-4">
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${isAnswered ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : 'bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300'}">
                                ${isAnswered ? '✅ مجاب عنه' : '⏳ ينتظر الرد'}
                            </span>
                            ${q.isPublic ? `<span class="px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold">🌐 منشور للفائدة العامة</span>` : ''}
                            <span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(LEVELS[q.level] || q.level)} • ${escapeHTML(q.className || '—')}</span>
                            <span class="px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-bold">${escapeHTML(q.component || 'عام')}</span>
                            <span class="text-[11px] font-bold text-slate-400">${formatRelativeDate(q.createdAt)}</span>
                        </div>
                        <h4 class="font-extrabold text-sm text-slate-900 dark:text-white">
                            السائل: ${escapeHTML(q.studentName)} <span class="font-mono text-xs text-slate-400" dir="ltr">(${escapeHTML(q.studentCode)})</span>
                            ${q.topic ? `<span class="text-indigo-600 dark:text-indigo-400 mr-2">• الدرس: ${escapeHTML(q.topic)}</span>` : ''}
                        </h4>
                    </div>
                    <button data-action="delete-q" data-id="${q.id}" class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold">حذف 🗑️</button>
                </div>

                <!-- نص السؤال قابل للتنقيح قبل النشر العام -->
                <div class="space-y-1">
                    <label class="block text-[11px] font-bold text-slate-500">نص السؤال (يمكنك تنقيح الصياغة الإملائية قبل النشر العام):</label>
                    <textarea id="tq-qtext-${q.id}" rows="2" class="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500">${escapeHTML(q.question)}</textarea>
                </div>

                <!-- مربع الرد -->
                <div class="space-y-1">
                    <label class="block text-[11px] font-bold text-emerald-700 dark:text-emerald-400">✍️ جواب الأستاذ:</label>
                    <textarea id="tq-ans-${q.id}" rows="3" placeholder="اكتب جوابك الواضح والموجز هنا..." class="w-full p-3.5 rounded-2xl border border-emerald-200 dark:border-slate-700 bg-emerald-50/30 dark:bg-slate-800 text-xs sm:text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500">${escapeHTML(q.answer || '')}</textarea>
                </div>

                <div class="flex flex-wrap items-center gap-2 pt-1">
                    <button data-action="reply-private" data-id="${q.id}" class="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-extrabold transition-all">
                        🔒 رد خاص للتلميذ فقط
                    </button>
                    <button data-action="reply-public" data-id="${q.id}" class="px-4 py-2.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition-all">
                        💡 رد ونشر للفائدة العامة (مجهول الاسم)
                    </button>
                </div>
            </article>`;
    }).join('');
}

function bindEvents() {
    rootEl.querySelector('#tq-status').addEventListener('change', e => {
        state.status = e.target.value;
        renderList();
    });
    rootEl.querySelector('#tq-level').addEventListener('change', e => {
        state.level = e.target.value;
        populateClassFilter();
        renderList();
    });
    rootEl.querySelector('#tq-class').addEventListener('change', e => {
        state.className = e.target.value;
        renderList();
    });

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const id = btn.getAttribute('data-id');

        if (action === 'reply-private' || action === 'reply-public') {
            const isPublic = action === 'reply-public';
            const refinedQ = (rootEl.querySelector(`#tq-qtext-${id}`)?.value || '').trim();
            const answer = (rootEl.querySelector(`#tq-ans-${id}`)?.value || '').trim();

            if (!answer) return appRef.showToast('اكتب الجواب أولاً قبل الإرسال.', 'error');
            if (!refinedQ) return appRef.showToast('لا يمكن ترك نص السؤال فارغاً.', 'error');

            btn.disabled = true;
            try {
                await updateDoc(doc(db, 'questions', id), {
                    question: refinedQ,
                    answer,
                    isPublic,
                    status: 'answered',
                    answeredAt: new Date().toISOString()
                });
                await loadAllData();
                appRef.refreshStats();
                appRef.showToast(isPublic ? 'تم حفظ الجواب ونشره للفائدة العامة 💡' : 'تم إرسال الرد الخاص للتلميذ ✓');
            } catch {
                btn.disabled = false;
                appRef.showToast('تعذر حفظ الرد.', 'error');
            }
        } else if (action === 'delete-q') {
            if (!confirm('هل تريد حذف هذا الاستفسار نهائياً؟')) return;
            try {
                await deleteDoc(doc(db, 'questions', id));
                await loadAllData();
                appRef.refreshStats();
                appRef.showToast('تم حذف الاستفسار.');
            } catch {
                appRef.showToast('تعذر حذف الاستفسار.', 'error');
            }
        }
    });
}