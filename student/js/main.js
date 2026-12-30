import {
    db, collection, getDocs, query, where, updateDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    isBiometricSupported, registerBiometric, verifyBiometric
} from '../../assets/js/biometric.js';
import {
    LEVELS, showToast, toggleTheme, isMatchingStudentName,
    hashPassword, getEmbedPreviewUrl
} from '../../assets/js/utils.js';

const currentLevel = new URLSearchParams(window.location.search).get('level') || 'common-sci';
const BIO_STORAGE_KEY = `student_bio_${currentLevel}`;

const loadedModules = {};
const initializedTabs = new Set();
let activeTab = 'library';
let bioSupported = false;

// كائن مشترك تستعمله جميع وحدات التبويبات داخل student/js/
const StudentApp = {
    user: null,
    level: currentLevel,
    showToast,
    setBadge(tabKey, count) {
        const el = document.getElementById(`badge-${tabKey}`);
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
        return switchStudentTab(tabKey);
    },
    async refreshTab(tabKey = activeTab) {
        const mod = loadedModules[tabKey];
        if (mod && typeof mod.render === 'function') {
            await mod.render(StudentApp);
        }
    },
    openPreview(title, rawUrl) {
        const preview = getEmbedPreviewUrl(rawUrl);
        if (!preview) {
            window.open(rawUrl, '_blank', 'noopener');
            return;
        }
        document.getElementById('preview-modal-title').textContent = title || 'معاينة المورد';
        document.getElementById('preview-external-link').href = rawUrl;
        document.getElementById('preview-iframe').src = preview.embedUrl;
        document.getElementById('preview-modal').classList.remove('hidden');
    }
};
window.StudentApp = StudentApp;
window.showToast = showToast;

// إظهار اسم المستوى في نافذة الدخول
const levelName = LEVELS[currentLevel] || currentLevel;
const loginLevelBadge = document.getElementById('login-level-badge');
if (loginLevelBadge) loginLevelBadge.textContent = levelName;

// ================== أدوات البصمة ==================
function getSavedBio() {
    try {
        const raw = localStorage.getItem(BIO_STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function updateBioAccountButton() {
    const bioSection = document.getElementById('acc-bio-section');
    const btn = document.getElementById('btn-toggle-bio');
    if (!bioSection || !btn || !bioSupported || !StudentApp.user) return;

    bioSection.classList.remove('hidden');
    const saved = getSavedBio();
    const isLinkedToMe = saved && saved.code === StudentApp.user.code;
    if (isLinkedToMe) {
        btn.textContent = 'إلغاء البصمة 🔓';
        btn.className = 'px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white transition-colors shrink-0';
    } else {
        btn.textContent = 'تفعيل البصمة 👆';
        btn.className = 'px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0f8a5a] hover:bg-emerald-700 text-white transition-colors shrink-0';
    }
}

async function initBiometricUI() {
    bioSupported = await isBiometricSupported();
    const saved = getSavedBio();
    const bioBox = document.getElementById('biometric-login-box');
    if (bioSupported && saved && saved.credId && saved.code) {
        document.getElementById('bio-saved-name').textContent = `الدخول السريع لحساب: ${saved.name || saved.code}`;
        bioBox.classList.remove('hidden');
    } else {
        bioBox.classList.add('hidden');
    }
}
initBiometricUI();

async function toggleStudentBiometric() {
    if (!StudentApp.user) return;
    const saved = getSavedBio();
    const isLinkedToMe = saved && saved.code === StudentApp.user.code;

    if (isLinkedToMe) {
        if (!confirm('هل تريد إلغاء الدخول بالبصمة على هذا الجهاز؟')) return;
        localStorage.removeItem(BIO_STORAGE_KEY);
        updateBioAccountButton();
        showToast('تم إلغاء ربط البصمة بهذا الجهاز.');
        return;
    }

    if (!confirm('تنبيه: فعّل البصمة على هاتفك أو جهازك الشخصي فقط.\nهل تريد تفعيل الدخول السريع بالبصمة الآن؟')) return;

    const btn = document.getElementById('btn-toggle-bio');
    btn.disabled = true;
    btn.textContent = 'جاري التسجيل... ⏳';

    try {
        const credId = await registerBiometric({
            userId: StudentApp.user.code,
            userName: StudentApp.user.code,
            displayName: StudentApp.user.name
        });
        const passSig = (StudentApp.user.password || '').slice(-12);
        localStorage.setItem(BIO_STORAGE_KEY, JSON.stringify({
            credId,
            code: StudentApp.user.code,
            name: StudentApp.user.name,
            level: StudentApp.user.level,
            passSig
        }));
        showToast('تم تفعيل الدخول بالبصمة على هذا الجهاز بنجاح! 👆');
    } catch (e) {
        showToast(e?.name === 'NotAllowedError' ? 'تم إلغاء عملية تسجيل البصمة.' : 'تعذر تفعيل البصمة على هذا الجهاز.', 'error');
    } finally {
        btn.disabled = false;
        updateBioAccountButton();
    }
}

async function loginWithBiometric() {
    const saved = getSavedBio();
    if (!saved || !saved.credId || !saved.code) {
        document.getElementById('biometric-login-box').classList.add('hidden');
        return showToast('لا توجد بصمة محفوظة لهذا الجهاز.', 'error');
    }

    const btn = document.getElementById('bio-login-btn');
    btn.disabled = true;
    btn.innerHTML = '<span>جاري التحقق من البصمة... ⏳</span>';

    try {
        const verified = await verifyBiometric(saved.credId);
        if (!verified) throw new Error('فشل التحقق.');

        const qCode = query(collection(db, 'students'), where('level', '==', currentLevel), where('code', '==', saved.code));
        const snapCode = await getDocs(qCode);
        if (snapCode.empty) {
            localStorage.removeItem(BIO_STORAGE_KEY);
            document.getElementById('biometric-login-box').classList.add('hidden');
            return showToast('لم يعد هذا الحساب موجوداً في اللائحة.', 'error');
        }

        const userDoc = snapCode.docs[0];
        const stData = userDoc.data();
        const actualPassword = stData.password || '0000';

        if (actualPassword === '0000') {
            localStorage.removeItem(BIO_STORAGE_KEY);
            document.getElementById('biometric-login-box').classList.add('hidden');
            return showToast('أعاد الأستاذ تعيين كلمة مرورك إلى 0000، ادخل بها لتعيين كلمة جديدة.', 'error');
        }
        if (saved.passSig && saved.passSig !== actualPassword.slice(-12)) {
            localStorage.removeItem(BIO_STORAGE_KEY);
            document.getElementById('biometric-login-box').classList.add('hidden');
            return showToast('تغيّرت كلمة مرور حسابك، يرجى الدخول بكلمة المرور وإعادة تفعيل البصمة.', 'error');
        }

        StudentApp.user = { id: userDoc.id, ...stData, password: actualPassword };
        await openStudentWorkspace();
        showToast(`أهلاً بك ${StudentApp.user.name} عبر البصمة! 🌟`);
    } catch (e) {
        showToast(e?.name === 'NotAllowedError' ? 'تم إلغاء التحقق بالبصمة.' : 'تعذر الدخول بالبصمة، جرّب الدخول بكلمة المرور.', 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<span>👆</span><span>الدخول بالبصمة</span>';
    }
}

// ================== تسجيل الدخول وتحديث كلمة المرور ==================
async function verifyPasswordMatch(inputPass, storedPass, studentCode) {
    if (storedPass === '0000') return inputPass === '0000';
    if (storedPass.startsWith('pbkdf2:')) {
        const hashed = await hashPassword(inputPass, studentCode);
        return hashed === storedPass;
    }
    return inputPass === storedPass;
}

async function loginStudent() {
    const rawInput = document.getElementById('student-code-input').value.trim();
    const passwordInput = document.getElementById('student-password-input').value.trim();

    if (!rawInput) return showToast('أدخل المعرف الشخصي أو اسمك الكامل', 'error');
    if (!passwordInput) return showToast('أدخل كلمة المرور أولاً', 'error');

    const btn = document.getElementById('login-btn');
    btn.disabled = true;
    btn.textContent = 'جاري التحقق... ⏳';

    try {
        let userDoc = null;
        const qCode = query(collection(db, 'students'), where('level', '==', currentLevel), where('code', '==', rawInput.toUpperCase()));
        const snapCode = await getDocs(qCode);

        if (!snapCode.empty) {
            userDoc = snapCode.docs[0];
        } else {
            const qAll = query(collection(db, 'students'), where('level', '==', currentLevel));
            const snapAll = await getDocs(qAll);
            for (const d of snapAll.docs) {
                if (isMatchingStudentName(rawInput, d.data().name)) {
                    userDoc = d;
                    break;
                }
            }
        }

        if (!userDoc) {
            return showToast('لم نعثر على هذا المعرف أو الاسم في لوائح هذا المستوى!', 'error');
        }

        const stData = userDoc.data();
        const actualPassword = stData.password || '0000';
        const valid = await verifyPasswordMatch(passwordInput, actualPassword, stData.code);

        if (!valid) {
            return showToast('كلمة المرور غير صحيحة!', 'error');
        }

        StudentApp.user = { id: userDoc.id, ...stData, password: actualPassword };
        document.getElementById('login-modal').classList.add('hidden');

        if (actualPassword === '0000') {
            document.getElementById('change-password-modal').classList.remove('hidden');
        } else {
            await openStudentWorkspace();
            showToast(`أهلاً بك ${StudentApp.user.name} في فضاء اللغة العربية! 🌟`);
        }
    } catch (e) {
        showToast('تعذر الاتصال بالمنصة أو تهيئة التشفير.', 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = 'تأكيد الدخول';
    }
}

async function saveInitialPassword() {
    const newPass = document.getElementById('new-password').value.trim();
    if (newPass.length < 6) return showToast('كلمة المرور يجب أن تتكون من 6 رموز على الأقل', 'error');
    if (newPass === '0000' || newPass === '000000') return showToast('المرجو اختيار كلمة مرور جديدة ومختلفة!', 'error');

    const btn = document.getElementById('save-pass-btn');
    btn.disabled = true;
    btn.textContent = 'جاري التشفير والحفظ... ⏳';

    try {
        const hashedPass = await hashPassword(newPass, StudentApp.user.code);
        await updateDoc(doc(db, 'students', StudentApp.user.id), { password: hashedPass });
        StudentApp.user.password = hashedPass;
        document.getElementById('new-password').value = '';
        await openStudentWorkspace();
        showToast('تم تشفير وحفظ كلمة المرور بنجاح! 🎉');
    } catch (e) {
        showToast('حدث خطأ أثناء التحديث، تأكد من فتح المنصة عبر رابط HTTPS.', 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = 'حفظ ومتابعة';
    }
}

async function changePasswordVoluntarily() {
    const currentPass = document.getElementById('acc-current-pass').value.trim();
    const newPass = document.getElementById('acc-new-pass').value.trim();
    if (!currentPass || !newPass) return showToast('أدخل كلمة المرور الحالية والجديدة.', 'error');
    if (newPass.length < 6) return showToast('كلمة المرور الجديدة يجب أن تتكون من 6 رموز على الأقل.', 'error');
    if (newPass === '0000' || newPass === '000000') return showToast('اختر كلمة مرور أقوى ومختلفة.', 'error');

    const btn = document.getElementById('acc-save-pass-btn');
    btn.disabled = true;
    btn.textContent = 'جاري التحديث... ⏳';

    try {
        const ok = await verifyPasswordMatch(currentPass, StudentApp.user.password, StudentApp.user.code);
        if (!ok) return showToast('كلمة المرور الحالية غير صحيحة.', 'error');

        const hashedPass = await hashPassword(newPass, StudentApp.user.code);
        await updateDoc(doc(db, 'students', StudentApp.user.id), { password: hashedPass });
        StudentApp.user.password = hashedPass;

        const saved = getSavedBio();
        if (saved && saved.code === StudentApp.user.code) {
            saved.passSig = hashedPass.slice(-12);
            localStorage.setItem(BIO_STORAGE_KEY, JSON.stringify(saved));
        }

        document.getElementById('acc-current-pass').value = '';
        document.getElementById('acc-new-pass').value = '';
        document.getElementById('account-modal').classList.add('hidden');
        showToast('تم تحديث كلمة المرور بنجاح! 🔒');
    } catch {
        showToast('تعذر تحديث كلمة المرور حالياً.', 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = 'تحديث كلمة المرور';
    }
}

// ================== فتح الفضاء وتحميل التبويبات ديناميكياً ==================
async function openStudentWorkspace() {
    document.getElementById('login-modal').classList.add('hidden');
    document.getElementById('change-password-modal').classList.add('hidden');
    document.getElementById('main-student-content').classList.remove('hidden');

    document.getElementById('welcome-level-pill').textContent = LEVELS[StudentApp.user.level] || levelName;
    document.getElementById('welcome-msg').textContent = `مرحباً بالتلميذ(ة): ${StudentApp.user.name}`;
    document.getElementById('welcome-class').textContent = `القسم: ${StudentApp.user.className || 'غير محدد'} • المعرف: ${StudentApp.user.code}`;

    document.getElementById('acc-name').textContent = StudentApp.user.name;
    document.getElementById('acc-meta').textContent = `${StudentApp.user.className || 'غير محدد'} • ${StudentApp.user.code}`;
    updateBioAccountButton();

    await switchStudentTab('library');
    preloadBackgroundBadges();
}

async function preloadBackgroundBadges() {
    const badgeTabs = ['announcements', 'assignments', 'quizzes', 'questions'];
    for (const key of badgeTabs) {
        try {
            const mod = loadedModules[key] || await import(`./${key}.js`);
            loadedModules[key] = mod;
            if (typeof mod.updateBadge === 'function') {
                await mod.updateBadge(StudentApp);
            }
        } catch {
            // الملف لم يُرفع بعد — يُتجاوز بهدوء
        }
    }
}

async function switchStudentTab(tabKey) {
    activeTab = tabKey;

    document.querySelectorAll('.std-sec').forEach(sec => sec.classList.add('hidden'));
    const targetSec = document.getElementById(`sec-${tabKey}`);
    if (targetSec) targetSec.classList.remove('hidden');

    document.querySelectorAll('.std-tab-btn').forEach(btn => {
        const isTarget = btn.getAttribute('data-tab') === tabKey;
        const base = 'std-tab-btn relative flex items-center justify-center gap-1.5 p-3 rounded-2xl font-bold text-xs sm:text-sm transition-all';
        const extra = btn.getAttribute('data-tab') === 'creative' ? ' col-span-2 sm:col-span-2 lg:col-span-1' : '';
        if (isTarget) {
            btn.className = `${base}${extra} bg-[#0f8a5a] text-white shadow-md shadow-emerald-700/20`;
        } else {
            btn.className = `${base}${extra} bg-white/90 dark:bg-slate-900/85 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-700`;
        }
    });

    if (!targetSec) return;

    if (!initializedTabs.has(tabKey)) {
        targetSec.innerHTML = `<div class="bg-white dark:bg-slate-900 p-8 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-center text-sm font-bold text-slate-500">جاري تحميل القسم... ⏳</div>`;
        try {
            const mod = loadedModules[tabKey] || await import(`./${tabKey}.js`);
            loadedModules[tabKey] = mod;
            initializedTabs.add(tabKey);
            if (typeof mod.init === 'function') {
                await mod.init(StudentApp, targetSec);
            } else if (typeof mod.render === 'function') {
                await mod.render(StudentApp, targetSec);
            }
        } catch {
            initializedTabs.delete(tabKey);
            targetSec.innerHTML = `
                <div class="bg-white/90 dark:bg-slate-900/85 p-8 rounded-3xl border border-dashed border-emerald-300 dark:border-emerald-800 text-center space-y-2">
                    <div class="text-3xl">🛠️</div>
                    <p class="font-extrabold text-slate-800 dark:text-white text-sm">هذا التبويب جاهز للربط</p>
                    <p class="text-xs font-semibold text-slate-500 dark:text-slate-400">سيشتغل تلقائياً فور إضافة ملف <span dir="ltr" class="font-mono text-emerald-600 dark:text-emerald-400">student/js/${tabKey}.js</span>.</p>
                </div>`;
        }
    } else if (typeof loadedModules[tabKey]?.onShow === 'function') {
        await loadedModules[tabKey].onShow(StudentApp, targetSec);
    }
}

// ================== ربط الأحداث ==================
document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);
document.getElementById('login-btn').addEventListener('click', loginStudent);
document.getElementById('bio-login-btn').addEventListener('click', loginWithBiometric);
document.getElementById('bio-clear-btn').addEventListener('click', () => {
    if (!confirm('هل تريد إزالة البصمة المحفوظة على هذا الجهاز؟')) return;
    localStorage.removeItem(BIO_STORAGE_KEY);
    document.getElementById('biometric-login-box').classList.add('hidden');
    showToast('تم إلغاء ربط البصمة.');
});
document.getElementById('forgot-pass-btn').addEventListener('click', () => {
    showToast('المرجو التواصل مع الأستاذ لإعادة تعيين كلمة المرور الخاصة بك.', 'warning');
});
document.getElementById('save-pass-btn').addEventListener('click', saveInitialPassword);
document.getElementById('open-account-btn').addEventListener('click', () => {
    updateBioAccountButton();
    document.getElementById('account-modal').classList.remove('hidden');
});
document.getElementById('close-account-modal').addEventListener('click', () => {
    document.getElementById('account-modal').classList.add('hidden');
});
document.getElementById('btn-toggle-bio').addEventListener('click', toggleStudentBiometric);
document.getElementById('acc-save-pass-btn').addEventListener('click', changePasswordVoluntarily);

document.getElementById('close-preview-modal').addEventListener('click', () => {
    document.getElementById('preview-iframe').src = 'about:blank';
    document.getElementById('preview-modal').classList.add('hidden');
});

document.querySelectorAll('.std-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchStudentTab(btn.getAttribute('data-tab')));
});

['student-code-input', 'student-password-input'].forEach(id => {
    document.getElementById(id).addEventListener('keypress', e => {
        if (e.key === 'Enter') loginStudent();
    });
});
document.getElementById('new-password').addEventListener('keypress', e => {
    if (e.key === 'Enter') saveInitialPassword();
});
