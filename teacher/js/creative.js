import {
    db, collection, getDocs, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, escapeHTML, countWords, formatRelativeDate
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');

const CATEGORIES = {
    khatera: '🌿 خاطرة',
    hikma: '💡 حكمة',
    wamda: '✨ ومضة قصصية',
    poetry: '📜 بيت شعري'
};

let appRef = null;
let rootEl = null;

let allPosts = [];
let classesByLevel = {}; // level -> [className, ...]

let state = {
    status: 'pending', // 'pending' | 'published' | 'needs_revision' | 'all'
    level: 'all'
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

function makeKey(level, className) {
    return `${level}::${(className || '').trim()}`;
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
                        <span>✒️</span><span>مراجعة المشاركات الإبداعية</span>
                    </h2>
                    <span id="tc-summary" class="text-xs font-bold text-slate-500"></span>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select id="tc-status" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="pending" selected>⏳ تنتظر المراجعة فقط</option>
                        <option value="published">✨ المنشورة</option>
                        <option value="needs_revision">📝 أُعيدت للتنقيح</option>
                        <option value="all">الكل</option>
                    </select>
                    <select id="tc-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">جميع المستويات</option>
                        ${levelOptions}
                    </select>
                </div>
            </div>

            <div id="tc-list" class="space-y-4"></div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const [postsSnap, stSnap, clsSnap] = await Promise.all([
            getDocs(collection(db, 'creative_posts')),
            getDocs(collection(db, 'students')),
            getDocs(collection(db, 'classes'))
        ]);

        allPosts = postsSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

        const map = {};
        const addCls = (lvl, cls) => {
            if (!lvl || !cls) return;
            if (!map[lvl]) map[lvl] = new Set();
            map[lvl].add(cls.trim());
        };
        stSnap.docs.forEach(d => addCls(d.data().level, d.data().className));
        clsSnap.docs.forEach(d => addCls(d.data().level, d.data().className));

        classesByLevel = {};
        Object.entries(map).forEach(([lvl, set]) => {
            classesByLevel[lvl] = Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
        });

        renderList();
    } catch {
        appRef.showToast('تعذر تحميل المشاركات الإبداعية.', 'error');
    }
}

function renderTargetSelector(post) {
    const authorKey = makeKey(post.level, post.className);
    const isAll = post.targetScope === 'all';
    const existingKeys = new Set(Array.isArray(post.targetClassKeys) ? post.targetClassKeys : [authorKey]);
    existingKeys.add(authorKey);

    const groupsHtml = EDITABLE_LEVELS.map(([lvlKey, lvlLabel]) => {
        const classes = classesByLevel[lvlKey] || [];
        if (classes.length === 0) return '';

        const items = classes.map(cls => {
            const key = makeKey(lvlKey, cls);
            const isAuthorClass = key === authorKey;
            const checked = isAuthorClass || existingKeys.has(key);
            return `
                <label class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer ${
                    isAuthorClass
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }">
                    <input type="checkbox"
                        class="tc-cls-cb-${post.id} w-3.5 h-3.5 accent-[#0f8a5a]"
                        value="${escapeHTML(key)}"
                        ${checked ? 'checked' : ''}
                        ${isAuthorClass ? 'disabled' : ''}>
                    <span>${escapeHTML(cls)}${isAuthorClass ? ' (قسم التلميذ)' : ''}</span>
                </label>`;
        }).join('');

        return `
            <div class="space-y-1.5">
                <p class="text-[10px] font-extrabold text-slate-400">${escapeHTML(lvlLabel)}</p>
                <div class="flex flex-wrap gap-1.5">${items}</div>
            </div>`;
    }).filter(Boolean).join('');

    return `
        <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-extrabold text-slate-800 dark:text-white">🎯 الأقسام التي ستظهر لها التدوينة:</span>
                <label class="inline-flex items-center gap-2 cursor-pointer text-xs font-extrabold text-indigo-700 dark:text-indigo-400">
                    <input type="checkbox" id="tc-all-${post.id}" data-action="toggle-all-scope" data-id="${post.id}" ${isAll ? 'checked' : ''} class="w-4 h-4 accent-indigo-600 rounded">
                    <span>🌐 تعميم على جميع أقسام المنصة</span>
                </label>
            </div>
            <div id="tc-classes-box-${post.id}" class="${isAll ? 'hidden' : 'space-y-2.5'}">
                ${groupsHtml || `<p class="text-xs font-bold text-slate-400">سيُعرض في قسم التلميذ (${escapeHTML(post.className || '—')}).</p>`}
            </div>
        </div>`;
}

function renderList() {
    const listEl = rootEl.querySelector('#tc-list');
    const filtered = allPosts.filter(p => {
        if (state.status !== 'all' && p.status !== state.status) return false;
        if (state.level !== 'all' && p.level !== state.level) return false;
        return true;
    });

    const pendingTotal = allPosts.filter(p => p.status === 'pending').length;
    rootEl.querySelector('#tc-summary').textContent = `المعروض: ${filtered.length} • تنتظر المراجعة: ${pendingTotal}`;

    if (filtered.length === 0) {
        listEl.innerHTML = `
            <div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                <div class="text-4xl">✒️</div>
                <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">
                    ${state.status === 'pending' ? 'لا توجد مشاركات تنتظر المراجعة حالياً!' : 'لا توجد مشاركات مطابقة للتصفية.'}
                </p>
            </div>`;
        return;
    }

    listEl.innerHTML = filtered.map(p => {
        const isPublished = p.status === 'published';
        const isRevision = p.status === 'needs_revision';
        const wc = countWords(p.content);

        const catOptions = Object.entries(CATEGORIES)
            .map(([k, label]) => `<option value="${k}" ${(p.category || 'khatera') === k ? 'selected' : ''}>${label}</option>`)
            .join('');

        return `
            <article class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border ${isPublished ? 'border-emerald-200/80 dark:border-emerald-900/60' : isRevision ? 'border-amber-200/80 dark:border-amber-900/60' : 'border-indigo-200/80 dark:border-indigo-900/60'} shadow-sm space-y-4">
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                                isPublished
                                    ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                    : isRevision
                                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                        : 'bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300'
                            }">
                                ${isPublished ? '✨ منشورة' : isRevision ? '📝 أُعيدت للتنقيح' : '⏳ تنتظر المراجعة'}
                            </span>
                            <span class="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">${escapeHTML(LEVELS[p.level] || p.level)} • ${escapeHTML(p.className || '—')}</span>
                            <span id="tc-wc-${p.id}" class="text-[11px] font-bold text-slate-400">${wc} كلمة • ${formatRelativeDate(p.createdAt)}</span>
                        </div>
                        <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
                            بقلم: <span class="font-art text-lg text-emerald-700 dark:text-emerald-400">${escapeHTML(p.studentName)}</span>
                            <span class="font-mono text-xs text-slate-400 mr-1" dir="ltr">(${escapeHTML(p.studentCode)})</span>
                        </h4>
                    </div>
                    <div class="flex items-center gap-2">
                        <select id="tc-cat-${p.id}" class="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                            ${catOptions}
                        </select>
                        <button data-action="delete-post" data-id="${p.id}" class="px-2.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold">حذف 🗑️</button>
                    </div>
                </div>

                <!-- نص التدوينة قابل للتصويب اللغوي المباشر -->
                <div class="space-y-1">
                    <label class="block text-[11px] font-bold text-slate-500">نص المشاركة (يمكنك تصويب الإملاء والهمزات مباشرة قبل النشر):</label>
                    <textarea id="tc-text-${p.id}" data-post-wc="${p.id}" rows="3" class="w-full p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-art text-base sm:text-lg font-bold leading-loose outline-none focus:ring-2 focus:ring-emerald-500">${escapeHTML(p.content)}</textarea>
                </div>

                <!-- اختيار الأقسام المستهدفة -->
                ${renderTargetSelector(p)}

                <!-- توجيه اختياري عند طلب التنقيح -->
                <div>
                    <input type="text" id="tc-note-${p.id}" value="${escapeHTML(p.teacherNote || '')}" placeholder="توجيه قصير للتلميذ (اختياري — يظهر في «مشاركاتي» خاصة عند طلب التنقيح)" class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                </div>

                <div class="flex flex-wrap items-center gap-2 pt-1">
                    <button data-action="approve-post" data-id="${p.id}" class="px-5 py-2.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold shadow-sm transition-all">
                        ${isPublished ? 'حفظ التعديلات على المنشور ✓' : 'موافقة ونشر ✨'}
                    </button>
                    <button data-action="revise-post" data-id="${p.id}" class="px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-extrabold transition-all">
                        📝 طلب تنقيح (عدم النشر)
                    </button>
                </div>
            </article>`;
    }).join('');
}

function bindEvents() {
    rootEl.querySelector('#tc-status').addEventListener('change', e => {
        state.status = e.target.value;
        renderList();
    });
    rootEl.querySelector('#tc-level').addEventListener('change', e => {
        state.level = e.target.value;
        renderList();
    });

    rootEl.addEventListener('input', e => {
        const postId = e.target.getAttribute('data-post-wc');
        if (postId) {
            const wcEl = rootEl.querySelector(`#tc-wc-${postId}`);
            if (wcEl) wcEl.textContent = `${countWords(e.target.value)} كلمة`;
        }
    });

    rootEl.addEventListener('change', e => {
        const cb = e.target.closest('input[data-action="toggle-all-scope"]');
        if (!cb) return;
        const id = cb.getAttribute('data-id');
        const box = rootEl.querySelector(`#tc-classes-box-${id}`);
        if (box) box.classList.toggle('hidden', cb.checked);
    });

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const id = btn.getAttribute('data-id');
        const post = allPosts.find(p => p.id === id);

        if (action === 'approve-post' && post) {
            const content = (rootEl.querySelector(`#tc-text-${id}`)?.value || '').trim();
            const category = rootEl.querySelector(`#tc-cat-${id}`)?.value || 'khatera';
            const teacherNote = (rootEl.querySelector(`#tc-note-${id}`)?.value || '').trim();
            const isAll = Boolean(rootEl.querySelector(`#tc-all-${id}`)?.checked);

            if (!content) return appRef.showToast('لا يمكن نشر مشاركة فارغة.', 'error');

            const authorKey = makeKey(post.level, post.className);
            const selectedKeys = new Set([authorKey]);
            if (!isAll) {
                rootEl.querySelectorAll(`.tc-cls-cb-${id}:checked`).forEach(cb => selectedKeys.add(cb.value));
            }

            btn.disabled = true;
            try {
                await updateDoc(doc(db, 'creative_posts', id), {
                    content,
                    category,
                    wordCount: countWords(content),
                    teacherNote,
                    targetScope: isAll ? 'all' : 'classes',
                    targetClassKeys: isAll ? [] : Array.from(selectedKeys),
                    status: 'published',
                    publishedAt: post.publishedAt || new Date().toISOString()
                });
                await loadAllData();
                appRef.refreshStats();
                appRef.showToast('تمت الموافقة ونشر المشاركة في ركن الإبداع! ✨');
            } catch {
                btn.disabled = false;
                appRef.showToast('تعذر نشر المشاركة.', 'error');
            }
        } else if (action === 'revise-post' && post) {
            const teacherNote = (rootEl.querySelector(`#tc-note-${id}`)?.value || '').trim();
            btn.disabled = true;
            try {
                await updateDoc(doc(db, 'creative_posts', id), {
                    status: 'needs_revision',
                    teacherNote: teacherNote || 'يرجى مراجعة الصياغة والإملاء وإعادة الإرسال.'
                });
                await loadAllData();
                appRef.refreshStats();
                appRef.showToast('أُعيدت المشاركة للتلميذ مع التوجيه للتنقيح 📝');
            } catch {
                btn.disabled = false;
                appRef.showToast('تعذر تحديث حالة المشاركة.', 'error');
            }
        } else if (action === 'delete-post') {
            if (!confirm('هل تريد حذف هذه المشاركة نهائياً؟')) return;
            try {
                await deleteDoc(doc(db, 'creative_posts', id));
                await loadAllData();
                appRef.refreshStats();
                appRef.showToast('تم حذف المشاركة.');
            } catch {
                appRef.showToast('تعذر حذف المشاركة.', 'error');
            }
        }
    });
}