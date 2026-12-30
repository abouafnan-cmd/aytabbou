import {
    db, auth, signInWithEmailAndPassword, onAuthStateChanged, signOut,
    collection, getDocs, query, where
} from '../../assets/js/firebase-config.js';
import {
    isBiometricSupported, registerBiometric, verifyBiometric
} from '../../assets/js/biometric.js';
import { showToast, toggleTheme } from '../../assets/js/utils.js';

const TEACHER_BIO_KEY = 'teacher_bio_lock_v1';
const loadedModules = {};

let justLoggedInWithPassword = false;
let dashboardInitialized = false;
let teacherBioSupported = false;
let activeTab = 'students';

const bioSupportReady = isBiometricSupported()
    .then(res => { teacherBioSupported = res; return res; })
    .catch(() => { teacherBioSupported = false; return false; });

// كائن مشترك تستعمله جميع وحدات التبويبات داخل teacher/js/
const TeacherApp = {
    user: null,
    showToast,
    setBadge(key, count) {
        const el = document.getElementById(`t-badge-${key}`);
        if (!el) return;
        const num = Number(count) || 0;
        if (num > 0) {
            el.textContent = num > 99 ? '99+' : String(num);
            el.classList.remove('hidden');
        } else {
            el.classList.add('hidden');
        }
    },
    async switchTab(tabKey) {
        return switchTeacherTab(tabKey);
    },
    async refreshStats() {
        return loadQuickStats();
    },
    openModal(title, htmlContent) {
        document.getElementById('teacher-modal-title').textContent = title;
        document.getElementById('teacher-modal-content').innerHTML = htmlContent;
        document.getElementById('teacher-modal').classList.remove('hidden');
    },
    closeModal() {
        document.getElementById('teacher-modal').classList.add('hidden');
    },
    exportTableToExcel(tableId, filename = 'تقرير') {
        const table = document.getElementById(tableId);
        if (!table || table.rows.length <= 1) return showToast('الجدول فارغ!', 'error');
        const wb = XLSX.utils.table_to_book(table, { sheet: 'النتائج' });
        XLSX.writeFile(wb, `${filename}_${new Date().toISOString().split('T')[0]}.xlsx`);
    }
};
window.TeacherApp = TeacherApp;
window.showToast = showToast;

// ================== قفل البصمة السريع للأستاذ ==================
function getSavedTeacherBio() {
    try {
        const raw = localStorage.getItem(TEACHER_BIO_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function updateTeacherBioButton(user) {
    const btn = document.getElementById('btn-teacher-toggle-bio');
    if (!btn || !teacherBioSupported || !user) return;
    const saved = getSavedTeacherBio();
    const isEnabled = saved && saved.credId && saved.uid === user.uid;
    btn.classList.remove('hidden');
    if (isEnabled) {
        btn.textContent = 'إلغاء قفل البصمة 🔓';
        btn.className = 'px-3 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white transition-colors';
    } else {
        btn.textContent = 'قفل بالبصمة 👆';
        btn.className = 'px-3 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors';
    }
}

async function toggleTeacherBiometric() {
    const user = auth.currentUser;
    if (!user) return;
    const saved = getSavedTeacherBio();
    const isEnabled = saved && saved.credId && saved.uid === user.uid;

    if (isEnabled) {
        if (!confirm('هل تريد إلغاء قفل البصمة السريع على هذا الجهاز؟')) return;
        localStorage.removeItem(TEACHER_BIO_KEY);
        updateTeacherBioButton(user);
        showToast('تم إلغاء قفل البصمة على هذا الجهاز.');
        return;
    }

    if (!confirm('تنبيه: فعّل قفل البصمة على جهازك الشخصي فقط.\nهل تريد التفعيل الآن؟')) return;

    const btn = document.getElementById('btn-teacher-toggle-bio');
    btn.disabled = true;
    btn.textContent = 'جاري التسجيل... ⏳';

    try {
        const credId = await registerBiometric({
            userId: user.uid,
            userName: user.email || user.uid,
            displayName: 'الأستاذ عبد المجيد أيت عبو'
        });
        localStorage.setItem(TEACHER_BIO_KEY, JSON.stringify({
            credId,
            uid: user.uid,
            email: user.email || ''
        }));
        showToast('تم تفعيل قفل البصمة السريع بنجاح! 👆');
    } catch (e) {
        showToast(e?.name === 'NotAllowedError' ? 'تم إلغاء تسجيل البصمة.' : 'تعذر تفعيل البصمة على هذا الجهاز.', 'error');
    } finally {
        btn.disabled = false;
        updateTeacherBioButton(user);
    }
}

async function unlockTeacherWithBiometric() {
    const user = auth.currentUser;
    const saved = getSavedTeacherBio();
    if (!user || !saved || !saved.credId || saved.uid !== user.uid) {
        return fallbackToPasswordLogin();
    }

    const btn = document.getElementById('teacher-bio-unlock-btn');
    btn.disabled = true;
    btn.innerHTML = '<span>جاري التحقق من البصمة... ⏳</span>';

    try {
        const verified = await verifyBiometric(saved.credId);
        if (!verified) throw new Error('فشل التحقق.');
        openTeacherDashboard(user);
        showToast('مرحباً بك أستاذ عبد المجيد 🌟');
    } catch (e) {
        showToast(e?.name === 'NotAllowedError' ? 'تم إلغاء التحقق.' : 'تعذر التحقق بالبصمة، يمكنك الدخول بكلمة المرور.', 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<span>👆</span><span>فتح اللوحة بالبصمة</span>';
    }
}

async function fallbackToPasswordLogin() {
    try { await signOut(auth); } catch {}
    document.getElementById('teacher-bio-lock-modal').classList.add('hidden');
    document.getElementById('main-teacher-content').classList.add('hidden');
    document.getElementById('teacher-login-modal').classList.remove('hidden');
}

// ================== المصادقة ==================
async function verifyTeacher() {
    const email = document.getElementById('teacher-email-input').value.trim();
    const pass = document.getElementById('teacher-password-input').value;
    const errEl = document.getElementById('login-error-msg');
    const btn = document.getElementById('teacher-login-btn');

    errEl.classList.add('hidden');
    if (!email || !pass) {
        errEl.textContent = 'المرجو إدخال البريد الإلكتروني وكلمة المرور.';
        errEl.classList.remove('hidden');
        return;
    }

    btn.disabled = true;
    btn.textContent = 'جاري التحقق... ⏳';
    justLoggedInWithPassword = true;

    try {
        await signInWithEmailAndPassword(auth, email, pass);
        document.getElementById('teacher-password-input').value = '';
        showToast('مرحباً بك أستاذ عبد المجيد 🌟');
    } catch (error) {
        justLoggedInWithPassword = false;
        let msg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
        if (error.code === 'auth/too-many-requests') msg = 'تم تعليق الدخول مؤقتاً لكثرة المحاولات الخاطئة.';
        else if (error.code === 'auth/network-request-failed') msg = 'تعذر الاتصال بالإنترنت. تحقق من الشبكة.';
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
        showToast(msg, 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = 'تسجيل الدخول 🔐';
    }
}

async function logoutTeacher() {
    if (!confirm('هل تريد تسجيل الخروج من لوحة الأستاذ؟')) return;
    try {
        await signOut(auth);
        window.location.href = '../index.html';
    } catch {
        showToast('حدث خطأ أثناء تسجيل الخروج.', 'error');
    }
}

// ================== لوحة الإحصائيات والتحميل الديناميكي ==================
async function loadQuickStats() {
    try {
        const [subSnap, qSnap, crSnap, stSnap] = await Promise.all([
            getDocs(query(collection(db, 'submissions'), where('status', '==', 'pending'))).catch(() => ({ size: 0 })),
            getDocs(query(collection(db, 'questions'), where('status', '==', 'pending'))).catch(() => ({ size: 0 })),
            getDocs(query(collection(db, 'creative_posts'), where('status', '==', 'pending'))).catch(() => ({ size: 0 })),
            getDocs(collection(db, 'students')).catch(() => ({ size: 0, forEach: () => {} }))
        ]);

        const pendingSub = subSnap.size || 0;
        const pendingQ = qSnap.size || 0;
        const pendingCr = crSnap.size || 0;

        let activeSt = 0;
        const totalSt = stSnap.size || 0;
        stSnap.forEach(d => {
            const p = d.data().password;
            if (p && p !== '0000') activeSt++;
        });

        document.getElementById('stat-pending-submissions').textContent = pendingSub;
        document.getElementById('stat-pending-questions').textContent = pendingQ;
        document.getElementById('stat-pending-creative').textContent = pendingCr;
        document.getElementById('stat-active-students').textContent = `${activeSt} / ${totalSt}`;

        TeacherApp.setBadge('grading', pendingSub);
        TeacherApp.setBadge('questions', pendingQ);
        TeacherApp.setBadge('creative', pendingCr);
    } catch {
        // تجاهل صامت إن تعذر جلب الإحصاء
    }
}

async function openTeacherDashboard(user) {
    TeacherApp.user = user;
    document.getElementById('teacher-login-modal').classList.add('hidden');
    document.getElementById('teacher-bio-lock-modal').classList.add('hidden');
    document.getElementById('main-teacher-content').classList.remove('hidden');
    updateTeacherBioButton(user);

    if (!dashboardInitialized) {
        dashboardInitialized = true;
        loadQuickStats();
        await switchTeacherTab('students');
    }
}

async function switchTeacherTab(tabKey) {
    activeTab = tabKey;

    document.querySelectorAll('.t-sec').forEach(sec => sec.classList.add('hidden'));
    const targetSec = document.getElementById(`t-sec-${tabKey}`);
    if (targetSec) targetSec.classList.remove('hidden');

    document.querySelectorAll('.t-tab-btn').forEach(btn => {
        const isTarget = btn.getAttribute('data-tab') === tabKey;
        const flexCls = ['grading', 'questions', 'creative'].includes(btn.getAttribute('data-tab')) ? ' flex items-center gap-1.5' : '';
        if (isTarget) {
            btn.className = `t-tab-btn whitespace-nowrap px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all bg-indigo-600 text-white shadow-md${flexCls}`;
        } else {
            btn.className = `t-tab-btn whitespace-nowrap px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400${flexCls}`;
        }
    });

    if (!targetSec) return;

    if (!loadedModules[tabKey]) {
        targetSec.innerHTML = `<div class="bg-white dark:bg-slate-900 p-8 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center text-sm font-bold text-slate-500">جاري تحميل القسم... ⏳</div>`;
        try {
            const mod = await import(`./${tabKey}.js`);
            loadedModules[tabKey] = mod;
            if (typeof mod.init === 'function') {
                await mod.init(TeacherApp, targetSec);
            } else if (typeof mod.render === 'function') {
                await mod.render(TeacherApp, targetSec);
            }
        } catch {
            targetSec.innerHTML = `
                <div class="bg-white/90 dark:bg-slate-900/85 p-8 rounded-3xl border border-dashed border-indigo-300 dark:border-indigo-800 text-center space-y-2">
                    <div class="text-3xl">🛠️</div>
                    <p class="font-extrabold text-slate-800 dark:text-white text-sm">هذا القسم جاهز للربط</p>
                    <p class="text-xs font-semibold text-slate-500 dark:text-slate-400">سيشتغل تلقائياً فور إضافة ملف <span dir="ltr" class="font-mono text-indigo-600 dark:text-indigo-400">teacher/js/${tabKey}.js</span>.</p>
                </div>`;
        }
    } else if (typeof loadedModules[tabKey].onShow === 'function') {
        await loadedModules[tabKey].onShow(TeacherApp, targetSec);
    }
}

onAuthStateChanged(auth, async (user) => {
    await bioSupportReady;
    document.getElementById('auth-loading').classList.add('hidden');
    if (user) {
        const savedBio = getSavedTeacherBio();
        const shouldLock = !justLoggedInWithPassword && teacherBioSupported && savedBio && savedBio.credId && savedBio.uid === user.uid;
        if (shouldLock) {
            document.getElementById('teacher-login-modal').classList.add('hidden');
            document.getElementById('main-teacher-content').classList.add('hidden');
            document.getElementById('bio-lock-email').textContent = user.email ? `الحساب النشط: ${user.email}` : 'أكّد هويتك لفتح لوحة الإدارة التربوية';
            document.getElementById('teacher-bio-lock-modal').classList.remove('hidden');
        } else {
            justLoggedInWithPassword = false;
            openTeacherDashboard(user);
        }
    } else {
        justLoggedInWithPassword = false;
        dashboardInitialized = false;
        document.getElementById('main-teacher-content').classList.add('hidden');
        document.getElementById('teacher-bio-lock-modal').classList.add('hidden');
        document.getElementById('teacher-login-modal').classList.remove('hidden');
    }
});

// ================== ربط الأحداث ==================
document.getElementById('btn-teacher-theme').addEventListener('click', toggleTheme);
document.getElementById('btn-teacher-toggle-bio').addEventListener('click', toggleTeacherBiometric);
document.getElementById('btn-teacher-logout').addEventListener('click', logoutTeacher);
document.getElementById('teacher-login-btn').addEventListener('click', verifyTeacher);
document.getElementById('teacher-bio-unlock-btn').addEventListener('click', unlockTeacherWithBiometric);
document.getElementById('teacher-bio-fallback-btn').addEventListener('click', fallbackToPasswordLogin);
document.getElementById('close-teacher-modal').addEventListener('click', TeacherApp.closeModal);

document.querySelectorAll('.t-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTeacherTab(btn.getAttribute('data-tab')));
});
document.querySelectorAll('.stat-jump').forEach(btn => {
    btn.addEventListener('click', () => switchTeacherTab(btn.getAttribute('data-jump')));
});

['teacher-email-input', 'teacher-password-input'].forEach(id => {
    document.getElementById(id).addEventListener('keypress', e => {
        if (e.key === 'Enter') verifyTeacher();
    });
});