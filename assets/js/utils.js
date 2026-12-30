// الدوال والثوابت المشتركة في منصة اللغة العربية

export const LEVELS = {
    'common-sci': 'جذع مشترك علوم',
    'common-lit': 'جذع مشترك آداب',
    '1bac-sci': 'الأولى باكلوريا علوم',
    '1bac-lit': 'الأولى باكلوريا آداب',
    '2bac-sci': 'الثانية باكلوريا علوم',
    '2bac-lit': 'الثانية باكلوريا آداب',
    'all': 'جميع المستويات'
};

export const COMPONENTS = [
    'النصوص',
    'الدرس اللغوي',
    'التعبير والإنشاء',
    'المؤلفات',
    'فروض وامتحانات',
    'أنشطة داعمة'
];

// ترقيم أيام الأسبوع مطابق لـ JavaScript Date.getDay()
export const WEEKDAYS_AR = {
    1: 'الإثنين',
    2: 'الثلاثاء',
    3: 'الأربعاء',
    4: 'الخميس',
    5: 'الجمعة',
    6: 'السبت',
    0: 'الأحد'
};

export const SCHOOL_DAYS_ORDER = [1, 2, 3, 4, 5, 6];

export const MONTHS_AR = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'دجنبر'
];

// حماية النصوص من حقن HTML عند عرض كتابات التلاميذ
export function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// إشعارات عائمة موحدة
export function showToast(msg, type = 'success') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'fixed top-5 left-1/2 transform -translate-x-1/2 z-[140] flex flex-col gap-2 pointer-events-none w-full max-w-sm px-4';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    const color = type === 'error'
        ? 'bg-rose-600'
        : type === 'warning'
            ? 'bg-amber-600'
            : 'bg-emerald-600';
    toast.className = `${color} text-white px-5 py-3 rounded-xl shadow-xl font-bold text-sm text-center transition-all duration-300 opacity-0 transform -translate-y-4`;
    toast.textContent = msg;
    container.appendChild(toast);

    requestAnimationFrame(() => {
        toast.classList.remove('opacity-0', '-translate-y-4');
    });
    setTimeout(() => {
        toast.classList.add('opacity-0', '-translate-y-2');
        setTimeout(() => toast.remove(), 350);
    }, 3600);
}

// الوضع الليلي المتزامن مع بقية صفحات المنصة
export function toggleTheme() {
    document.documentElement.classList.toggle('dark');
    localStorage.setItem('theme', document.documentElement.classList.contains('dark') ? 'dark' : 'light');
}

// تطبيع النص العربي للمقارنة المرنة
export function normalizeArabicName(text) {
    if (!text) return '';
    return String(text)
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/\s+/g, ' ')
        .trim();
}

// مطابقة اسم التلميذ حتى لو عكس ترتيب الاسم واللقب (بشرط وجود كلمتين على الأقل)
export function isMatchingStudentName(inputName, storedName) {
    const normInput = normalizeArabicName(inputName);
    const normStored = normalizeArabicName(storedName);
    if (!normInput || !normStored) return false;
    if (normInput === normStored) return true;

    const inputTokens = normInput.split(' ').filter(Boolean).sort();
    const storedTokens = normStored.split(' ').filter(Boolean).sort();
    if (inputTokens.length < 2 || inputTokens.length !== storedTokens.length) return false;
    return inputTokens.every((token, idx) => token === storedTokens[idx]);
}

// تشفير كلمة مرور التلميذ (PBKDF2 + SHA-256) مطابق للنسخة السابقة دون كسر الحسابات الحالية
export async function hashPassword(password, studentCode) {
    if (!window.crypto || !window.crypto.subtle) {
        throw new Error('Web Crypto API غير متاحة إلا عبر رابط HTTPS.');
    }
    const encoder = new TextEncoder();
    const cleanCode = (studentCode || '').trim().toUpperCase();
    const salt = encoder.encode(`arabic-platform-v1:${cleanCode}`);

    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        encoder.encode(password),
        { name: 'PBKDF2' },
        false,
        ['deriveBits']
    );

    const derivedBits = await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            salt,
            iterations: 100000,
            hash: 'SHA-256'
        },
        keyMaterial,
        256
    );

    const hashHex = Array.from(new Uint8Array(derivedBits))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');

    return `pbkdf2:${hashHex}`;
}

// توليد معرّف آمن وموحّد لوثائق الأقسام في مجموعة classes
export function makeClassDocId(level, className) {
    const clean = `${level}__${(className || '').trim()}`
        .replace(/[\/.#$\[\]\s]+/g, '_');
    return clean;
}

// تنسيق تاريخ بصيغة YYYY-MM-DD إلى صيغة عربية واضحة
export function formatArabicDate(dateStr) {
    if (!dateStr) return null;
    const clean = String(dateStr).split('T')[0];
    const parts = clean.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return clean;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return `${WEEKDAYS_AR[d.getDay()]} ${d.getDate()} ${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
}

// تنسيق وقت نسبي (منذ دقيقتين / منذ ساعتين / التاريخ العربي)
export function formatRelativeDate(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    const diffMs = Date.now() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'الآن';
    if (diffMin < 60) return `منذ ${diffMin} د`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `منذ ${diffHr} س`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays === 1) return 'أمس';
    if (diffDays <= 6) return `منذ ${diffDays} أيام`;
    return `${d.getDate()} ${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
}

// حساب حالة الأجل المتبقي للتكليفات والاختبارات
export function getCountdownInfo(dateStr) {
    if (!dateStr) {
        return { state: 'open', label: 'أجل مفتوح 🟢', daysLeft: null };
    }
    const clean = String(dateStr).split('T')[0];
    const parts = clean.split('-').map(Number);
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return { state: 'expired', label: 'انتهى الأجل المحدد', daysLeft: diffDays };
    if (diffDays === 0) return { state: 'today', label: 'موعد الإنجاز اليوم 🔴', daysLeft: 0 };
    if (diffDays === 1) return { state: 'soon', label: 'بقي يوم واحد ⏳', daysLeft: 1 };
    if (diffDays === 2) return { state: 'soon', label: 'بقي يومان ⏳', daysLeft: 2 };
    return { state: 'upcoming', label: `بقي ${diffDays} أيام ⏳`, daysLeft: diffDays };
}

// عدّاد الكلمات (لركن المشاركة الإبداعية بسقف 40 كلمة)
export function countWords(text) {
    if (!text) return 0;
    return String(text)
        .trim()
        .split(/\s+/)
        .filter(word => word.replace(/[.,،؛:!؟«»"'\(\)\-\[\]]/g, '').length > 0)
        .length;
}

// تحويل روابط YouTube و Google Drive إلى رابط معاينة مدمجة آمن داخل المكتبة
export function getEmbedPreviewUrl(rawUrl) {
    if (!rawUrl) return null;
    try {
        const url = new URL(rawUrl.trim());
        const host = url.hostname.replace(/^www\./, '');

        // روابط يوتيوب
        if (host === 'youtu.be') {
            const id = url.pathname.replace('/', '').trim();
            return id ? { type: 'video', embedUrl: `https://www.youtube.com/embed/${id}` } : null;
        }
        if (host === 'youtube.com' || host === 'm.youtube.com') {
            const v = url.searchParams.get('v');
            if (v) return { type: 'video', embedUrl: `https://www.youtube.com/embed/${v}` };
            const shortsMatch = url.pathname.match(/\/shorts\/([a-zA-Z0-9_-]+)/);
            if (shortsMatch) return { type: 'video', embedUrl: `https://www.youtube.com/embed/${shortsMatch[1]}` };
            const embedMatch = url.pathname.match(/\/embed\/([a-zA-Z0-9_-]+)/);
            if (embedMatch) return { type: 'video', embedUrl: rawUrl.trim() };
        }

        // روابط Google Drive و Docs / Slides
        if (host === 'drive.google.com') {
            const fileMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
            const id = fileMatch ? fileMatch[1] : url.searchParams.get('id');
            if (id) return { type: 'doc', embedUrl: `https://drive.google.com/file/d/${id}/preview` };
        }
        if (host === 'docs.google.com') {
            const docMatch = url.pathname.match(/\/(document|presentation|spreadsheets)\/d\/([a-zA-Z0-9_-]+)/);
            if (docMatch) {
                return { type: 'doc', embedUrl: `https://docs.google.com/${docMatch[1]}/d/${docMatch[2]}/preview` };
            }
        }
        return null;
    } catch (e) {
        return null;
    }
}

// توليد أقرب حصص قادمة لقسم معين بناءً على أيامه الأسبوعية (مثال: [1, 4])
export function getUpcomingClassDates(allowedDays = [], count = 4) {
    if (!Array.isArray(allowedDays) || allowedDays.length === 0) return [];
    const results = [];
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);

    for (let i = 0; i < 60 && results.length < count; i++) {
        if (allowedDays.includes(cursor.getDay())) {
            const y = cursor.getFullYear();
            const m = String(cursor.getMonth() + 1).padStart(2, '0');
            const d = String(cursor.getDate()).padStart(2, '0');
            const iso = `${y}-${m}-${d}`;
            results.push({
                iso,
                label: `${WEEKDAYS_AR[cursor.getDay()]} ${cursor.getDate()} ${MONTHS_AR[cursor.getMonth()]}`
            });
        }
        cursor.setDate(cursor.getDate() + 1);
    }
    return results;
}