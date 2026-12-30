import {
    db, collection, addDoc, getDocs, updateDoc, deleteDoc, doc
} from '../../assets/js/firebase-config.js';
import {
    LEVELS, COMPONENTS, escapeHTML, formatArabicDate
} from '../../assets/js/utils.js';

const EDITABLE_LEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'all');

const SAMPLE_TXT = `[نص]
إِذَا الشَّعْبُ يَوْماً أَرَادَ الحَيَاةَ ... فَلَا بُدَّ أَنْ يَسْتَجِيبَ القَدَرْ
[/نص]

1. ما دلالة «إذا» في البيت الشعري؟
- ظرف لما مضى من الزمان
- ظرف لما يستقبل من الزمان متضمن معنى الشرط *
- حرف شرط جازم
> لأن «إذا» ظرف غير جازم يدل على المستقبل ويحمل معنى الشرط.

2. ما نوع الصورة البيانية في قول الشاعر «يستجيب القدر»؟
- تشبيه بليغ
- استعارة مكنية *
- مجاز مرسل
> شُبّه القدر بإنسان يُنادى فيستجيب، وحُذف المشبه به ورُمز له بلازمه (الاستجابة).`;

let appRef = null;
let rootEl = null;

let quizzes = [];
let allStudents = [];
let allResults = [];
let classesByLevel = {};

let editingId = null;
let parsedPreview = { passage: '', questions: [], warnings: [] };

let formState = {
    level: 'common-sci',
    limitToClasses: false,
    selectedClasses: new Set(),
    archiveLevel: 'all'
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

// توحيد بنية الأسئلة للتوافق مع أي اختبارات قديمة
function normalizeQuizQuestions(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList.map(item => ({
        text: item.text || item.q || item.question || '',
        options: Array.isArray(item.options) ? item.options : [],
        correctIndex: typeof item.correctIndex === 'number'
            ? item.correctIndex
            : (typeof item.correct === 'number' ? item.correct : Number(item.answer ?? 0)),
        explanation: item.explanation || ''
    }));
}

// تحليل نص الاختبار (TXT) مع دعم [نص]...[/نص] والتعليل >
function parseQuizTxt(rawText) {
    const text = String(rawText || '').replace(/\r\n/g, '\n');
    let passage = '';
    let body = text;

    const passageMatch = text.match(/\[نص\]([\s\S]*?)\[\/نص\]/);
    if (passageMatch) {
        passage = passageMatch[1].trim();
        body = text.replace(passageMatch[0], '').trim();
    }

    const lines = body.split('\n').map(l => l.trim()).filter(Boolean);
    const questions = [];
    const warnings = [];
    let current = null;

    const pushCurrent = () => {
        if (!current) return;
        if (current.options.length < 2) {
            warnings.push(`السؤال «${current.text.slice(0, 35)}...» يحتوي على أقل من خيارين.`);
        }
        if (current.correctIndex === -1) {
            warnings.push(`السؤال «${current.text.slice(0, 35)}...» لا يحتوي على علامة (*) للجواب الصحيح.`);
        }
        questions.push(current);
        current = null;
    };

    for (const line of lines) {
        if (line.startsWith('>')) {
            if (current) {
                const exp = line.replace(/^>\s*/, '').trim();
                current.explanation = current.explanation ? `${current.explanation}\n${exp}` : exp;
            }
            continue;
        }

        if (/^[-•]\s*/.test(line)) {
            if (!current) continue;
            let optText = line.replace(/^[-•]\s*/, '').trim();
            let isCorrect = false;
            if (optText.endsWith('*')) {
                isCorrect = true;
                optText = optText.slice(0, -1).trim();
            } else if (optText.startsWith('*')) {
                isCorrect = true;
                optText = optText.slice(1).trim();
            }
            if (optText) {
                if (isCorrect) current.correctIndex = current.options.length;
                current.options.push(optText);
            }
            continue;
        }

        // بداية سؤال جديد
        pushCurrent();
        const cleanQ = line.replace(/^(\d+[\.\-\)]\s*|س\d*\s*[:\-]\s*)/, '').trim();
        if (cleanQ) {
            current = { text: cleanQ, options: [], correctIndex: -1, explanation: '' };
        }
    }
    pushCurrent();

    return { passage, questions, warnings };
}

// إعادة بناء النص عند تعديل اختبار سابق
function serializeQuizToTxt(quiz) {
    const parts = [];
    if (quiz.passage) {
        parts.push(`[نص]\n${quiz.passage}\n[/نص]`);
    }
    const qs = normalizeQuizQuestions(quiz.questions);
    qs.forEach((q, idx) => {
        const qLines = [`${idx + 1}. ${q.text}`];
        q.options.forEach((opt, oi) => {
            qLines.push(`- ${opt}${oi === q.correctIndex ? ' *' : ''}`);
        });
        if (q.explanation) {
            qLines.push(`> ${q.explanation}`);
        }
        parts.push(qLines.join('\n'));
    });
    return parts.join('\n\n');
}

function renderShell() {
    const levelOptions = EDITABLE_LEVELS
        .map(([k, v]) => `<option value="${k}">${escapeHTML(v)}</option>`)
        .join('');
    const compOptions = COMPONENTS
        .map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`)
        .join('');

    rootEl.innerHTML = `
        <div class="space-y-6">
            <!-- نموذج إنشاء / تعديل اختبار -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <h2 id="qz-form-title" class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>📝</span><span>إنشاء اختبار إلكتروني جديد</span>
                    </h2>
                    <div class="flex items-center gap-2">
                        <button type="button" id="qz-load-sample" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold">إدراج نموذج جاهز 📋</button>
                        <button type="button" id="qz-cancel-edit" class="hidden px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 text-xs font-bold">إلغاء التعديل ✕</button>
                    </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">المستوى الدراسي</label>
                        <select id="qz-level" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${levelOptions}
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">المكون</label>
                        <select id="qz-component" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            ${compOptions}
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">نوع الاختبار</label>
                        <select id="qz-mode" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                            <option value="official">🎯 تقويمي رسمي (محاولة واحدة)</option>
                            <option value="practice">🔁 تدريبي (متعدد المحاولات — تُعتمد الأولى)</option>
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">آخر أجل للإنجاز (اختياري)</label>
                        <input type="date" id="qz-deadline" class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div class="sm:col-span-2">
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">عنوان الاختبار</label>
                        <input type="text" id="qz-title" placeholder="مثال: تقويم تكويني في درس التمييز والاستعارة" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500">
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-slate-500 mb-1">مدة الاختبار بالدقائق (0 = بدون مؤقت)</label>
                        <input type="number" id="qz-duration" min="0" max="120" value="0" class="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono font-bold text-center outline-none focus:ring-2 focus:ring-indigo-500">
                    </div>
                </div>

                <!-- ضوابط النزاهة والتصحيح وتخصيص الأقسام -->
                <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-3">
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                        <div class="flex flex-wrap gap-4">
                            <label class="flex items-center gap-2 cursor-pointer text-xs font-extrabold text-slate-700 dark:text-slate-200">
                                <input type="checkbox" id="qz-shuffle-q" checked class="w-4 h-4 accent-indigo-600 rounded">
                                <span>🔀 ترتيب عشوائي للأسئلة</span>
                            </label>
                            <label class="flex items-center gap-2 cursor-pointer text-xs font-extrabold text-slate-700 dark:text-slate-200">
                                <input type="checkbox" id="qz-shuffle-opt" checked class="w-4 h-4 accent-indigo-600 rounded">
                                <span>🔀 ترتيب عشوائي للخيارات</span>
                            </label>
                        </div>
                        <div class="flex items-center gap-2">
                            <label class="text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">إظهار ورقة التصحيح:</label>
                            <select id="qz-review-timing" class="flex-1 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none">
                                <option value="immediate">فوراً بعد تسليم الاختبار</option>
                                <option value="after_deadline">بعد انتهاء آخر أجل للاختبار فقط</option>
                            </select>
                        </div>
                    </div>

                    <div class="pt-2 border-t border-slate-200/70 dark:border-slate-700 space-y-2">
                        <label class="flex items-center gap-2 cursor-pointer text-xs font-extrabold text-slate-700 dark:text-slate-200">
                            <input type="checkbox" id="qz-limit-cls" class="w-4 h-4 accent-[#0f8a5a] rounded">
                            <span>🎯 تخصيص لأقسام محددة فقط (الافتراضي: جميع أقسام المستوى)</span>
                        </label>
                        <div id="qz-classes-list" class="hidden flex-wrap gap-2"></div>
                    </div>
                </div>

                <!-- رفع أو لصق نص الأسئلة + المعاينة الفورية -->
                <div class="space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <label class="text-xs font-extrabold text-slate-800 dark:text-white">
                            📄 ملف الأسئلة (صيغة TXT — ضع <code class="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">*</code> أمام الجواب الصحيح، و <code class="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">&gt;</code> للتعليل الاختياري)
                        </label>
                        <input type="file" id="qz-file-input" accept=".txt" class="text-xs file:ml-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-indigo-50 dark:file:bg-indigo-950/60 file:text-indigo-700 dark:file:text-indigo-300 file:font-bold">
                    </div>
                    <textarea id="qz-raw-txt" rows="8" placeholder="ارفع ملف TXT أو اكتب الأسئلة مباشرة هنا، أو اضغط «إدراج نموذج جاهز» لرؤية التنسيق..." class="w-full p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm font-semibold leading-relaxed outline-none focus:ring-2 focus:ring-indigo-500"></textarea>

                    <!-- صندوق المعاينة والتدقيق الفوري -->
                    <div id="qz-live-preview" class="hidden p-4 rounded-2xl bg-emerald-50/70 dark:bg-slate-800/80 border border-emerald-200 dark:border-slate-700 space-y-2 text-xs"></div>
                </div>

                <div class="flex flex-wrap gap-3">
                    <button type="button" id="qz-save-publish" class="flex-1 min-w-[180px] py-3.5 rounded-xl bg-[#0f8a5a] hover:bg-emerald-700 text-white text-sm font-extrabold shadow-md transition-all">حفظ ونشر الاختبار 🚀</button>
                    <button type="button" id="qz-save-draft" class="px-6 py-3.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-sm font-bold transition-all">حفظ كمسودة 📝</button>
                </div>
            </div>

            <!-- أرشيف الاختبارات والتحليل -->
            <div class="bg-white/95 dark:bg-slate-900/90 p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <h3 class="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">🗂️ الاختبارات المسجلة والتحليل التربوي</h3>
                    <select id="qz-archive-level" class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none">
                        <option value="all">جميع المستويات</option>
                        ${levelOptions}
                    </select>
                </div>
                <div id="qz-archive-list" class="space-y-3"></div>
            </div>
        </div>
    `;
}

async function loadAllData() {
    try {
        const [qzSnap, stSnap, clsSnap, resSnap] = await Promise.all([
            getDocs(collection(db, 'quizzes')),
            getDocs(collection(db, 'students')),
            getDocs(collection(db, 'classes')),
            getDocs(collection(db, 'results'))
        ]);

        quizzes = qzSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

        allStudents = stSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        allResults = resSnap.docs.map(d => ({ id: d.id, ...d.data() }));

        classesByLevel = {};
        allStudents.forEach(st => {
            if (!st.level || !st.className) return;
            if (!classesByLevel[st.level]) classesByLevel[st.level] = new Set();
            classesByLevel[st.level].add(st.className.trim());
        });
        clsSnap.docs.forEach(d => {
            const c = d.data();
            if (!c.level || !c.className) return;
            if (!classesByLevel[c.level]) classesByLevel[c.level] = new Set();
            classesByLevel[c.level].add(c.className.trim());
        });

        renderClassCheckboxes();
        renderArchive();
    } catch {
        appRef.showToast('تعذر تحميل بيانات الاختبارات.', 'error');
    }
}

function renderClassCheckboxes() {
    const wrap = rootEl.querySelector('#qz-classes-list');
    if (!formState.limitToClasses) {
        wrap.classList.add('hidden');
        wrap.classList.remove('flex');
        return;
    }
    wrap.classList.remove('hidden');
    wrap.classList.add('flex');

    const classes = Array.from(classesByLevel[formState.level] || []).sort((a, b) => a.localeCompare(b, 'ar'));
    if (classes.length === 0) {
        wrap.innerHTML = `<span class="text-xs font-bold text-slate-400">لا توجد أقسام مسجلة في هذا المستوى.</span>`;
        return;
    }

    wrap.innerHTML = classes.map(cls => {
        const checked = formState.selectedClasses.has(cls);
        return `
            <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border cursor-pointer text-xs font-bold transition-all ${
                checked
                    ? 'bg-[#0f8a5a] text-white border-[#0f8a5a]'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
            }">
                <input type="checkbox" data-action="toggle-qz-cls" data-class="${escapeHTML(cls)}" ${checked ? 'checked' : ''} class="hidden">
                <span>${checked ? '✓ ' : ''}${escapeHTML(cls)}</span>
            </label>`;
    }).join('');
}

function updateLivePreview() {
    const raw = rootEl.querySelector('#qz-raw-txt').value;
    const box = rootEl.querySelector('#qz-live-preview');
    if (!raw.trim()) {
        parsedPreview = { passage: '', questions: [], warnings: [] };
        box.classList.add('hidden');
        return;
    }

    parsedPreview = parseQuizTxt(raw);
    box.classList.remove('hidden');

    const warnHtml = parsedPreview.warnings.length > 0
        ? `<div class="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 space-y-1">
               <p class="font-extrabold">⚠️ تنبيهات قبل الحفظ:</p>
               ${parsedPreview.warnings.map(w => `<p>• ${escapeHTML(w)}</p>`).join('')}
           </div>`
        : `<p class="font-extrabold text-emerald-700 dark:text-emerald-300">✅ الصيغة سليمة وجاهزة للنشر!</p>`;

    const qCount = parsedPreview.questions.length;
    const expCount = parsedPreview.questions.filter(q => q.explanation).length;

    box.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-extrabold text-slate-800 dark:text-white">
                📊 المعاينة الفورية: ${qCount} ${qCount === 1 ? 'سؤال' : 'أسئلة'}
                ${parsedPreview.passage ? ' • 📜 يتضمن نص انطلاق' : ''}
                ${expCount > 0 ? ` • 💡 ${expCount} تعليل` : ''}
            </span>
        </div>
        ${warnHtml}
    `;
}

async function saveQuiz(published) {
    const level = rootEl.querySelector('#qz-level').value;
    const component = rootEl.querySelector('#qz-component').value;
    const mode = rootEl.querySelector('#qz-mode').value;
    const deadline = rootEl.querySelector('#qz-deadline').value || '';
    const title = rootEl.querySelector('#qz-title').value.trim();
    const durationMin = Math.max(0, Number(rootEl.querySelector('#qz-duration').value) || 0);
    const shuffleQuestions = rootEl.querySelector('#qz-shuffle-q').checked;
    const shuffleOptions = rootEl.querySelector('#qz-shuffle-opt').checked;
    const reviewTiming = rootEl.querySelector('#qz-review-timing').value;

    updateLivePreview();

    if (!title) return appRef.showToast('أدخل عنوان الاختبار أولاً.', 'error');
    if (parsedPreview.questions.length === 0) {
        return appRef.showToast('لم يُتعرف على أي سؤال! تأكد من تنسيق الأسئلة والخيارات.', 'error');
    }
    if (parsedPreview.warnings.length > 0) {
        return appRef.showToast('صحّح التنبيهات الظاهرة في صندوق المعاينة قبل الحفظ.', 'warning');
    }
    if (reviewTiming === 'after_deadline' && !deadline) {
        return appRef.showToast('حدّد «آخر أجل للإنجاز» إذا اخترت إظهار التصحيح بعد انتهاء الأجل.', 'warning');
    }

    const targetClasses = formState.limitToClasses ? Array.from(formState.selectedClasses) : [];
    if (formState.limitToClasses && targetClasses.length === 0) {
        return appRef.showToast('اختر قسماً واحداً على الأقل أو ألغِ خيار التخصيص.', 'warning');
    }

    const payload = {
        level,
        component,
        mode,
        deadline,
        title,
        durationMin,
        shuffleQuestions,
        shuffleOptions,
        reviewTiming,
        targetClasses,
        passage: parsedPreview.passage,
        questions: parsedPreview.questions,
        published,
        updatedAt: new Date().toISOString()
    };

    try {
        if (editingId) {
            await updateDoc(doc(db, 'quizzes', editingId), payload);
            appRef.showToast('تم تحديث الاختبار بنجاح ✓');
        } else {
            payload.createdAt = new Date().toISOString();
            await addDoc(collection(db, 'quizzes'), payload);
            appRef.showToast(published ? 'تم نشر الاختبار للتلاميذ 🚀' : 'تم حفظ الاختبار كمسودة 📝');
        }
        resetForm();
        await loadAllData();
    } catch {
        appRef.showToast('تعذر حفظ الاختبار في قاعدة البيانات.', 'error');
    }
}

function resetForm() {
    editingId = null;
    rootEl.querySelector('#qz-form-title').innerHTML = `<span>📝</span><span>إنشاء اختبار إلكتروني جديد</span>`;
    rootEl.querySelector('#qz-cancel-edit').classList.add('hidden');
    rootEl.querySelector('#qz-title').value = '';
    rootEl.querySelector('#qz-deadline').value = '';
    rootEl.querySelector('#qz-duration').value = '0';
    rootEl.querySelector('#qz-raw-txt').value = '';
    rootEl.querySelector('#qz-file-input').value = '';
    rootEl.querySelector('#qz-limit-cls').checked = false;
    formState.limitToClasses = false;
    formState.selectedClasses = new Set();
    renderClassCheckboxes();
    updateLivePreview();
}

function startEdit(id) {
    const qz = quizzes.find(q => q.id === id);
    if (!qz) return;

    editingId = id;
    formState.level = qz.level || 'common-sci';
    const hasTargets = Array.isArray(qz.targetClasses) && qz.targetClasses.length > 0;
    formState.limitToClasses = hasTargets;
    formState.selectedClasses = new Set(hasTargets ? qz.targetClasses : []);

    rootEl.querySelector('#qz-level').value = formState.level;
    rootEl.querySelector('#qz-component').value = qz.component || COMPONENTS[0];
    rootEl.querySelector('#qz-mode').value = qz.mode || 'official';
    rootEl.querySelector('#qz-deadline').value = qz.deadline || '';
    rootEl.querySelector('#qz-title').value = qz.title || '';
    rootEl.querySelector('#qz-duration').value = String(qz.durationMin || 0);
    rootEl.querySelector('#qz-shuffle-q').checked = qz.shuffleQuestions !== false;
    rootEl.querySelector('#qz-shuffle-opt').checked = qz.shuffleOptions !== false;
    rootEl.querySelector('#qz-review-timing').value = qz.reviewTiming || 'immediate';
    rootEl.querySelector('#qz-limit-cls').checked = hasTargets;
    rootEl.querySelector('#qz-raw-txt').value = serializeQuizToTxt(qz);

    rootEl.querySelector('#qz-form-title').innerHTML = `<span>✏️</span><span>تعديل الاختبار</span>`;
    rootEl.querySelector('#qz-cancel-edit').classList.remove('hidden');
    renderClassCheckboxes();
    updateLivePreview();
    rootEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// استخراج المحاولة الأولى المعتمدة لكل تلميذ في اختبار محدد
function getFirstAttemptsByStudent(quizId) {
    const byCode = new Map();
    allResults
        .filter(r => r.quizId === quizId)
        .sort((a, b) => new Date(a.submittedAt || a.date || 0) - new Date(b.submittedAt || b.date || 0))
        .forEach(r => {
            const key = String(r.code || r.studentCode || '').toUpperCase();
            if (!key) return;
            if (!byCode.has(key) || r.isFirstAttempt === true) {
                if (!byCode.has(key)) byCode.set(key, r);
            }
        });
    return byCode;
}

function getTargetStudentsForQuiz(qz) {
    const byLvl = allStudents.filter(s => s.level === qz.level);
    if (Array.isArray(qz.targetClasses) && qz.targetClasses.length > 0) {
        const cleanSet = new Set(qz.targetClasses.map(c => c.trim()));
        return byLvl.filter(s => cleanSet.has((s.className || '').trim()));
    }
    return byLvl;
}

// لوحة التحليل التربوي وخريطة التعثرات
function openAnalyticsModal(quizId, filterClass = 'all') {
    const qz = quizzes.find(q => q.id === quizId);
    if (!qz) return;

    const questions = normalizeQuizQuestions(qz.questions);
    const targetStudentsAll = getTargetStudentsForQuiz(qz);
    const distinctClasses = Array.from(new Set(targetStudentsAll.map(s => (s.className || '').trim()).filter(Boolean)))
        .sort((a, b) => a.localeCompare(b, 'ar'));

    const firstAttemptsMap = getFirstAttemptsByStudent(quizId);

    // تصفية حسب القسم المختار داخل نافذة التحليل
    const scopedStudents = filterClass === 'all'
        ? targetStudentsAll
        : targetStudentsAll.filter(s => (s.className || '').trim() === filterClass);

    const scopedStudentCodes = new Set(scopedStudents.map(s => String(s.code || '').toUpperCase()));
    const scopedAttempts = [];
    const nonSubmitters = [];

    scopedStudents
        .sort((a, b) => (a.className || '').localeCompare(b.className || '', 'ar') || (a.name || '').localeCompare(b.name || '', 'ar'))
        .forEach(st => {
            const key = String(st.code || '').toUpperCase();
            if (firstAttemptsMap.has(key)) scopedAttempts.push({ st, res: firstAttemptsMap.get(key) });
            else nonSubmitters.push(st);
        });

    // حساب النقط على 20
    const scores20 = scopedAttempts.map(({ res }) => {
        if (typeof res.score20 === 'number') return res.score20;
        const tot = Number(res.total) || questions.length || 1;
        return Math.round(((Number(res.score) || 0) / tot) * 20 * 100) / 100;
    });

    const totalTarget = scopedStudents.length;
    const partCount = scopedAttempts.length;
    const partPct = totalTarget > 0 ? Math.round((partCount / totalTarget) * 100) : 0;
    const avg20 = scores20.length > 0 ? (scores20.reduce((a, b) => a + b, 0) / scores20.length).toFixed(2) : '—';
    const max20 = scores20.length > 0 ? Math.max(...scores20).toFixed(2) : '—';
    const min20 = scores20.length > 0 ? Math.min(...scores20).toFixed(2) : '—';
    const masteryPct = scores20.length > 0 ? Math.round((scores20.filter(s => s >= 10).length / scores20.length) * 100) : 0;

    // خريطة التعثرات لكل سؤال
    const questionStats = questions.map((q, qIdx) => {
        let answered = 0;
        let wrong = 0;
        const wrongChoices = {};

        scopedAttempts.forEach(({ res }) => {
            if (!res.answers || typeof res.answers !== 'object') return;
            const chosen = res.answers[qIdx] ?? res.answers[String(qIdx)];
            if (chosen === undefined || chosen === null || chosen === -1) return;
            answered++;
            if (Number(chosen) !== q.correctIndex) {
                wrong++;
                wrongChoices[chosen] = (wrongChoices[chosen] || 0) + 1;
            }
        });

        let topDistractor = '';
        let topDistCount = 0;
        Object.entries(wrongChoices).forEach(([optIdx, cnt]) => {
            if (cnt > topDistCount) {
                topDistCount = cnt;
                topDistractor = q.options[Number(optIdx)] || '';
            }
        });

        const errPct = answered > 0 ? Math.round((wrong / answered) * 100) : 0;
        return { qIdx, q, answered, wrong, errPct, topDistractor, topDistCount };
    }).sort((a, b) => b.errPct - a.errPct);

    // مقارنة الأقسام
    const classCompRows = distinctClasses.map(cls => {
        const clsStudents = targetStudentsAll.filter(s => (s.className || '').trim() === cls);
        const clsScores = [];
        clsStudents.forEach(st => {
            const res = firstAttemptsMap.get(String(st.code || '').toUpperCase());
            if (!res) return;
            const sc = typeof res.score20 === 'number'
                ? res.score20
                : ((Number(res.score) || 0) / (Number(res.total) || questions.length || 1)) * 20;
            clsScores.push(sc);
        });
        const avg = clsScores.length > 0 ? (clsScores.reduce((a, b) => a + b, 0) / clsScores.length).toFixed(2) : '—';
        const pct = clsStudents.length > 0 ? Math.round((clsScores.length / clsStudents.length) * 100) : 0;
        return `
            <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="p-2.5 font-extrabold">${escapeHTML(cls)}</td>
                <td class="p-2.5 font-bold">${clsScores.length} / ${clsStudents.length} (${pct}%)</td>
                <td class="p-2.5 font-extrabold text-indigo-700 dark:text-indigo-400">${avg} / 20</td>
            </tr>`;
    }).join('');

    const html = `
        <div class="space-y-5">
            <!-- شريط تصفية القسم -->
            <div class="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <div>
                    <p class="font-extrabold text-sm text-slate-900 dark:text-white">${escapeHTML(qz.title)}</p>
                    <p class="text-[11px] font-bold text-slate-500">تُحتسب نتائج المحاولة الأولى لكل تلميذ.</p>
                </div>
                <select id="analytics-class-filter" class="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none">
                    <option value="all" ${filterClass === 'all' ? 'selected' : ''}>جميع الأقسام المستهدفة</option>
                    ${distinctClasses.map(c => `<option value="${escapeHTML(c)}" ${filterClass === c ? 'selected' : ''}>${escapeHTML(c)}</option>`).join('')}
                </select>
            </div>

            <!-- 4 مؤشرات رئيسة -->
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div class="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-900">
                    <p class="text-[11px] font-bold text-slate-500">نسبة المشاركة</p>
                    <p class="text-lg font-extrabold text-indigo-700 dark:text-indigo-300 mt-0.5">${partPct}%</p>
                    <p class="text-[10px] font-bold text-slate-400">${partCount} / ${totalTarget}</p>
                </div>
                <div class="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-900">
                    <p class="text-[11px] font-bold text-slate-500">المعدل العام</p>
                    <p class="text-lg font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">${avg20} / 20</p>
                    <p class="text-[10px] font-bold text-slate-400">نسبة التحكم: ${masteryPct}%</p>
                </div>
                <div class="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200/70 dark:border-sky-900">
                    <p class="text-[11px] font-bold text-slate-500">أعلى نقطة</p>
                    <p class="text-lg font-extrabold text-sky-700 dark:text-sky-300 mt-0.5">${max20}</p>
                </div>
                <div class="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-900">
                    <p class="text-[11px] font-bold text-slate-500">أدنى نقطة</p>
                    <p class="text-lg font-extrabold text-amber-700 dark:text-amber-300 mt-0.5">${min20}</p>
                </div>
            </div>

            <!-- خريطة التعثرات -->
            <div class="space-y-2.5">
                <h4 class="text-sm font-extrabold text-slate-900 dark:text-white">🧭 خريطة التعثرات (الأسئلة مرتّبة من الأكثر إخفاقاً)</h4>
                ${partCount === 0
                    ? `<p class="text-xs font-bold text-slate-400 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-center">لم يُنجز أي تلميذ هذا الاختبار بعد.</p>`
                    : `<div class="space-y-2">
                        ${questionStats.map(item => `
                            <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2">
                                <div class="flex items-start justify-between gap-2">
                                    <p class="text-xs sm:text-sm font-bold text-slate-800 dark:text-white">س${item.qIdx + 1}: ${escapeHTML(item.q.text)}</p>
                                    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold shrink-0 ${
                                        item.errPct >= 50 ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                                        : item.errPct >= 25 ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                                        : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                    }">خطأ: ${item.errPct}%</span>
                                </div>
                                <div class="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                    <div class="h-full ${item.errPct >= 50 ? 'bg-rose-500' : item.errPct >= 25 ? 'bg-amber-500' : 'bg-emerald-500'}" style="width:${item.errPct}%"></div>
                                </div>
                                <div class="flex flex-wrap justify-between gap-2 text-[11px] font-bold">
                                    <span class="text-emerald-700 dark:text-emerald-400">✓ الصواب: ${escapeHTML(item.q.options[item.q.correctIndex] || '')}</span>
                                    ${item.topDistractor ? `<span class="text-rose-600 dark:text-rose-400">✕ أكثر خطأ شائع (${item.topDistCount}): ${escapeHTML(item.topDistractor)}</span>` : ''}
                                </div>
                            </div>`).join('')}
                    </div>`}
            </div>

            <!-- مقارنة الأقسام -->
            ${distinctClasses.length > 1 ? `
                <div class="space-y-2">
                    <h4 class="text-sm font-extrabold text-slate-900 dark:text-white">🏫 مقارنة أداء الأقسام</h4>
                    <div class="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
                        <table class="w-full text-right text-xs">
                            <thead class="bg-slate-100 dark:bg-slate-800 font-extrabold">
                                <tr><th class="p-2.5">القسم</th><th class="p-2.5">المشاركة</th><th class="p-2.5">المعدل</th></tr>
                            </thead>
                            <tbody>${classCompRows}</tbody>
                        </table>
                    </div>
                </div>` : ''}

            <!-- كشف غير المنجزين -->
            <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                    <h4 class="text-sm font-extrabold text-rose-700 dark:text-rose-400">⏳ كشف غير المُنجِزين (${nonSubmitters.length})</h4>
                    ${nonSubmitters.length > 0 ? `<button id="btn-export-non-submitters" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">تصدير Excel 📥</button>` : ''}
                </div>
                ${nonSubmitters.length === 0
                    ? `<p class="text-xs font-bold text-emerald-600 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">أنجز جميع التلاميذ المستهدفين هذا الاختبار! 🎉</p>`
                    : `<div class="max-h-56 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700">
                        <table id="quiz-non-submitters-table" class="w-full text-right text-xs">
                            <thead class="bg-slate-100 dark:bg-slate-800 font-extrabold">
                                <tr><th class="p-2.5">المعرّف</th><th class="p-2.5">الاسم الكامل</th><th class="p-2.5">القسم</th></tr>
                            </thead>
                            <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                                ${nonSubmitters.map(st => `
                                    <tr>
                                        <td class="p-2.5 font-mono font-bold" dir="ltr">${escapeHTML(st.code)}</td>
                                        <td class="p-2.5 font-bold">${escapeHTML(st.name)}</td>
                                        <td class="p-2.5">${escapeHTML(st.className || '')}</td>
                                    </tr>`).join('')}
                            </tbody>
                        </table>
                    </div>`}
            </div>
        </div>
    `;

    appRef.openModal('📊 التحليل التربوي وخريطة التعثرات', html);

    const modalContent = document.getElementById('teacher-modal-content');
    const clsFilter = modalContent.querySelector('#analytics-class-filter');
    if (clsFilter) {
        clsFilter.addEventListener('change', e => openAnalyticsModal(quizId, e.target.value));
    }
    const expBtn = modalContent.querySelector('#btn-export-non-submitters');
    if (expBtn) {
        expBtn.addEventListener('click', () => {
            appRef.exportTableToExcel('quiz-non-submitters-table', `غير_المنجزين_${qz.title.slice(0, 20)}`);
        });
    }
}

function renderArchive() {
    const listEl = rootEl.querySelector('#qz-archive-list');
    const filtered = quizzes.filter(q => formState.archiveLevel === 'all' || q.level === formState.archiveLevel);

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="p-8 text-center text-xs font-bold text-slate-400">لا توجد اختبارات مسجلة بعد.</div>`;
        return;
    }

    listEl.innerHTML = filtered.map(qz => {
        const qCount = normalizeQuizQuestions(qz.questions).length;
        const targets = getTargetStudentsForQuiz(qz);
        const firstMap = getFirstAttemptsByStudent(qz.id);
        const targetCodes = new Set(targets.map(s => String(s.code || '').toUpperCase()));
        let doneCount = 0;
        firstMap.forEach((_, code) => { if (targetCodes.has(code)) doneCount++; });

        const targetLabel = Array.isArray(qz.targetClasses) && qz.targetClasses.length > 0
            ? qz.targetClasses.join('، ')
            : 'كل أقسام المستوى';

        return `
            <div class="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="space-y-1">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${qz.published ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'}">
                                ${qz.published ? 'منشور ✓' : 'مسودة 📝'}
                            </span>
                            <span class="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">${escapeHTML(LEVELS[qz.level] || qz.level)}</span>
                            ${qz.component ? `<span class="px-2.5 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-700 text-[11px] font-bold">${escapeHTML(qz.component)}</span>` : ''}
                            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${qz.mode === 'practice' ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300' : 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300'}">
                                ${qz.mode === 'practice' ? '🔁 تدريبي' : '🎯 تقويمي'}
                            </span>
                        </div>
                        <h4 class="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">${escapeHTML(qz.title)}</h4>
                        <p class="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            ${qCount} أسئلة • ${qz.durationMin > 0 ? `⏱️ ${qz.durationMin} د` : 'بدون مؤقت'} • ${escapeHTML(targetLabel)}
                            ${qz.deadline ? ` • الأجل: ${formatArabicDate(qz.deadline)}` : ''}
                        </p>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5">
                        <button data-action="analyze-qz" data-id="${qz.id}" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
                            📊 تحليل النتائج (${doneCount}/${targets.length})
                        </button>
                        <button data-action="toggle-pub" data-id="${qz.id}" class="px-3 py-1.5 rounded-xl text-[11px] font-bold ${qz.published ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                            ${qz.published ? 'إخفاء' : 'نشر 🚀'}
                        </button>
                        <button data-action="edit-qz" data-id="${qz.id}" class="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold">تعديل ✏️</button>
                        <button data-action="delete-qz" data-id="${qz.id}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[11px] font-bold">حذف 🗑️</button>
                    </div>
                </div>
            </div>`;
    }).join('');
}

function bindEvents() {
    rootEl.querySelector('#qz-level').addEventListener('change', e => {
        formState.level = e.target.value;
        formState.selectedClasses = new Set();
        renderClassCheckboxes();
    });
    rootEl.querySelector('#qz-limit-cls').addEventListener('change', e => {
        formState.limitToClasses = e.target.checked;
        renderClassCheckboxes();
    });
    rootEl.querySelector('#qz-file-input').addEventListener('change', async e => {
        const file = e.target.files[0];
        if (!file) return;
        const txt = await file.text();
        rootEl.querySelector('#qz-raw-txt').value = txt;
        updateLivePreview();
    });
    rootEl.querySelector('#qz-raw-txt').addEventListener('input', updateLivePreview);
    rootEl.querySelector('#qz-load-sample').addEventListener('click', () => {
        rootEl.querySelector('#qz-raw-txt').value = SAMPLE_TXT;
        updateLivePreview();
        appRef.showToast('أُدرج نموذج جاهز يوضح الصيغة.');
    });
    rootEl.querySelector('#qz-cancel-edit').addEventListener('click', resetForm);
    rootEl.querySelector('#qz-save-publish').addEventListener('click', () => saveQuiz(true));
    rootEl.querySelector('#qz-save-draft').addEventListener('click', () => saveQuiz(false));
    rootEl.querySelector('#qz-archive-level').addEventListener('change', e => {
        formState.archiveLevel = e.target.value;
        renderArchive();
    });

    rootEl.addEventListener('change', e => {
        const cb = e.target.closest('input[data-action="toggle-qz-cls"]');
        if (!cb) return;
        const cls = cb.getAttribute('data-class');
        if (cb.checked) formState.selectedClasses.add(cls);
        else formState.selectedClasses.delete(cls);
        renderClassCheckboxes();
    });

    rootEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const id = btn.getAttribute('data-id');

        if (action === 'analyze-qz') {
            openAnalyticsModal(id, 'all');
        } else if (action === 'edit-qz') {
            startEdit(id);
        } else if (action === 'toggle-pub') {
            const qz = quizzes.find(q => q.id === id);
            if (!qz) return;
            await updateDoc(doc(db, 'quizzes', id), { published: !qz.published });
            await loadAllData();
            appRef.showToast(!qz.published ? 'تم نشر الاختبار 🚀' : 'تم إخفاء الاختبار كمسودة.');
        } else if (action === 'delete-qz') {
            if (!confirm('هل أنت متأكد من حذف هذا الاختبار؟')) return;
            await deleteDoc(doc(db, 'quizzes', id));
            await loadAllData();
            appRef.showToast('تم حذف الاختبار.');
        }
    });
}