import {
    db, collection, addDoc, getDocs, query, where
} from '../../assets/js/firebase-config.js';
import {
    escapeHTML, formatArabicDate, formatRelativeDate
} from '../../assets/js/utils.js';

const TYPE_STYLES = {
    urgent: {
        label: '🔴 عاجل / تنبيه هام',
        border: 'border-r-4 border-r-rose-500 border-rose-200/80 dark:border-rose-900/70',
        badge: 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
    },
    exam: {
        label: '📅 موعد فرض محروس',
        border: 'border-r-4 border-r-amber-500 border-amber-200/80 dark:border-amber-900/70',
        badge: 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300'
    },
    activity: {
        label: '🏛️ نشاط ثقافي / تظاهرة',
        border: 'border-r-4 border-r-emerald-500 border-emerald-200/80 dark:border-emerald-900/70',
        badge: 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
    },
    general: {
        label: '📢 إخبار عام / توجيه',
        border: 'border-r-4 border-r-indigo-500 border-slate-200/80 dark:border-slate-800',
        badge: 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
    }
};

let appRef = null;
let rootEl = null;
let eventsBound = false;

let myAnnouncements = [];
let ackedIds = new Set();

let activeFilter = 'all'; // 'all' | 'important' | 'general'
let showExpiredArchive = false;

export async function init(app, container) {
    appRef = app;
    rootEl = container;
    await fetchAnnouncements(app);
    markNonAckAsSeen(app);
    render();
    if (!eventsBound) {
        bindEvents();
        eventsBound = true;
    }
}

export async function onShow(app, container) {
    appRef = app;
    rootEl = container;
    await fetchAnnouncements(app);
    markNonAckAsSeen(app);
    render();
}

export async function updateBadge(app) {
    appRef = app;
    await fetchAnnouncements(app);
    updateBadgeAndBanner(app);
}

function getSeenKey(app) {
    return `student_seen_ann_${app?.user?.code || 'guest'}`;
}

function getSeenIds(app) {
    try {
        const raw = localStorage.getItem(getSeenKey(app));
        return new Set(raw ? JSON.parse(raw) : []);
    } catch {
        return new Set();
    }
}

function markNonAckAsSeen(app) {
    const seen = getSeenIds(app);
    myAnnouncements.forEach(a => {
        if (!a.requireAck) seen.add(a.id);
    });
    try {
        localStorage.setItem(getSeenKey(app), JSON.stringify(Array.from(seen)));
    } catch {}
    updateBadgeAndBanner(app);
}

function isExpired(expiresAt) {
    if (!expiresAt) return false;
    const today = new Date().toISOString().split('T')[0];
    return today > String(expiresAt).split('T')[0];
}

async function fetchAnnouncements(app) {
    const { level, className, code } = app.user;
    const cleanClass = (className || '').trim();

    const [annSnap, readSnap] = await Promise.all([
        getDocs(collection(db, 'announcements')),
        getDocs(query(collection(db, 'announcement_reads'), where('studentCode', '==', String(code))))
    ]);

    ackedIds = new Set(readSnap.docs.map(d => d.data().announcementId));

    myAnnouncements = annSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(a => {
            if (!a.published) return false;
            const scope = a.scope || (a.level === 'all' ? 'all' : 'level');
            if (scope === 'all' || a.level === 'all') return true;
            if (a.level !== level) return false;
            if (scope === 'classes' && Array.isArray(a.targetClasses) && a.targetClasses.length > 0) {
                return a.targetClasses.map(c => c.trim()).includes(cleanClass);
            }
            return true;
        })
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
}

function updateBadgeAndBanner(app) {
    const seen = getSeenIds(app);
    const activeList = myAnnouncements.filter(a => !isExpired(a.expiresAt));

    const unreadCount = activeList.filter(a => {
        if (a.requireAck) return !ackedIds.has(a.id);
        return !seen.has(a.id);
    }).length;

    app.setBadge('announcements', unreadCount);

    // شريط التنبيه العاجل أعلى فضاء التلميذ
    const bannerWrap = document.getElementById('urgent-banner-container');
    if (!bannerWrap) return;

    const topAlert = activeList.find(a =>
        (a.type === 'urgent' || a.type === 'exam') &&
        ((a.requireAck && !ackedIds.has(a.id)) || (!a.requireAck && !seen.has(a.id)))
    );

    if (!topAlert) {
        bannerWrap.classList.add('hidden');
        bannerWrap.innerHTML = '';
        return;
    }

    const isUrgent = topAlert.type === 'urgent';
    bannerWrap.classList.remove('hidden');
    bannerWrap.innerHTML = `
        <div class="p-4 rounded-2xl ${isUrgent ? 'bg-rose-600' : 'bg-amber-600'} text-white shadow-lg flex flex-wrap items-center justify-between gap-3 fade-in">
            <div class="flex items-center gap-3 min-w-0">
                <span class="text-2xl shrink-0">${isUrgent ? '🔴' : '📅'}</span>
                <div class="min-w-0">
                    <p class="text-[11px] font-bold text-white/85">${isUrgent ? 'إعلان عاجل من الأستاذ' : 'موعد فرض محروس'}</p>
                    <p class="text-sm font-extrabold truncate">${escapeHTML(topAlert.title)}</p>
                </div>
            </div>
            <button id="btn-jump-urgent-ann" class="px-4 py-2 rounded-xl bg-white text-slate-900 text-xs font-extrabold hover:bg-slate-100 transition-colors shrink-0">
                قراءة الإعلان ←
            </button>
        </div>`;

    const jumpBtn = document.getElementById('btn-jump-urgent-ann');
    if (jumpBtn) {
        jumpBtn.onclick = () => app.switchTab('announcements');
    }
}

function render() {
    if (!rootEl) return;

    const seen = getSeenIds(appRef);
    const activeAll = myAnnouncements.filter(a => !isExpired(a.expiresAt));
    const expiredAll = myAnnouncements.filter(a => isExpired(a.expiresAt));

    const sourceList = showExpiredArchive ? expiredAll : activeAll;
    const filtered = sourceList.filter(a => {
        const t = a.type || 'general';
        if (activeFilter === 'important') return t === 'urgent' || t === 'exam';
        if (activeFilter === 'general') return t === 'general' || t === 'activity';
        return true;
    });

    const filters = [
        { key: 'all', label: 'الكل' },
        { key: 'important', label: '🔴 عاجل وفروض' },
        { key: 'general', label: '📢 إخبارات وأنشطة' }
    ].map(f => `
        <button data-action="filter" data-key="${f.key}" class="px-4 py-2 rounded-xl text-xs font-extrabold transition-all ${
            activeFilter === f.key && !showExpiredArchive
                ? 'bg-[#0f8a5a] text-white shadow-sm'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-emerald-400'
        }">${f.label}</button>`).join('');

    const cardsHtml = filtered.length === 0
        ? `<div class="bg-white/90 dark:bg-slate-900/85 p-10 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center space-y-2">
                <div class="text-4xl">📢</div>
                <p class="font-extrabold text-slate-700 dark:text-slate-200 text-sm">${showExpiredArchive ? 'لا توجد إعلانات منتهية في الأرشيف.' : 'لا توجد إعلانات جديدة حالياً.'}</p>
           </div>`
        : filtered.map(a => {
            const meta = TYPE_STYLES[a.type] || TYPE_STYLES.general;
            const isAcked = ackedIds.has(a.id);
            const isNew = a.requireAck ? !isAcked : !seen.has(a.id);

            return `
                <article class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border ${meta.border} shadow-sm space-y-3.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-1.5">
                            ${a.pinned ? `<span class="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold">📌 مثبّت</span>` : ''}
                            <span class="px-3 py-0.5 rounded-full text-[11px] font-extrabold ${meta.badge}">${meta.label}</span>
                            ${isNew && !showExpiredArchive ? `<span class="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold">جديد ✨</span>` : ''}
                        </div>
                        <span class="text-[11px] font-bold text-slate-400">${formatRelativeDate(a.createdAt)}</span>
                    </div>

                    <div class="space-y-2">
                        <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">${escapeHTML(a.title)}</h3>
                        <p class="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">${escapeHTML(a.body || a.content || '')}</p>
                    </div>

                    ${a.expiresAt ? `<p class="text-[11px] font-bold text-slate-400">صالح إلى غاية: ${formatArabicDate(a.expiresAt)}</p>` : ''}

                    <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div class="flex flex-wrap items-center gap-2">
                            ${a.linkUrl ? `
                                <a href="${escapeHTML(a.linkUrl)}" target="_blank" rel="noopener" class="px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-extrabold transition-colors">
                                    ${escapeHTML(a.linkLabel || 'فتح الرابط المرفق')} ↗
                                </a>` : ''}
                        </div>

                        ${a.requireAck ? (
                            isAcked
                                ? `<span class="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-extrabold">✅ تم تسجيل اطلاعك</span>`
                                : `<button data-action="ack-ann" data-id="${a.id}" class="px-4 py-2 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition-all">قرأت الإعلان وتم الاطلاع ✓</button>`
                        ) : ''}
                    </div>
                </article>`;
        }).join('');

    rootEl.innerHTML = `
        <div class="space-y-5">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap gap-2">${filters}</div>
                ${expiredAll.length > 0 ? `
                    <button data-action="toggle-archive" class="px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                        showExpiredArchive
                            ? 'bg-slate-800 text-white border-slate-800'
                            : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800'
                    }">
                        🗂️ الأرشيف (${expiredAll.length})
                    </button>` : ''}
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
            showExpiredArchive = false;
            activeFilter = btn.getAttribute('data-key');
            render();
        } else if (action === 'toggle-archive') {
            showExpiredArchive = !showExpiredArchive;
            render();
        } else if (action === 'ack-ann') {
            const annId = btn.getAttribute('data-id');
            if (ackedIds.has(annId)) return;
            btn.disabled = true;
            btn.textContent = 'جاري التسجيل... ⏳';
            try {
                await addDoc(collection(db, 'announcement_reads'), {
                    announcementId: annId,
                    studentCode: String(appRef.user.code),
                    studentName: appRef.user.name || '',
                    level: appRef.user.level,
                    className: appRef.user.className || '',
                    readAt: new Date().toISOString()
                });
                ackedIds.add(annId);
                updateBadgeAndBanner(appRef);
                render();
                appRef.showToast('تم تأكيد اطلاعك على الإعلان بنجاح ✓');
            } catch {
                btn.disabled = false;
                btn.textContent = 'قرأت الإعلان وتم الاطلاع ✓';
                appRef.showToast('تعذر تسجيل الاطلاع حالياً.', 'error');
            }
        }
    });
}