/**
 * Interview question pool builder.
 *
 * This file is the "question plan engine" for both:
 *   - GET  /api/ai/interview-pool
 *   - POST /api/interview/sessions
 *
 * Flow:
 *   1. Resolve request settings: level, count, language, tiers.
 *   2. Sample questions by named stages: intro, structured core, role-specific,
 *      closing, company-understanding, filler.
 *   3. If the DB pool is empty, return a clearly marked synthetic fallback so
 *      device setup, admin demos, and sessions remain usable. The trace still
 *      exposes that the database needs seeding.
 *   4. Normalize each DB/synthetic document into the API/session question shape.
 */
const InterviewQuestion = require('../models/InterviewQuestion');

const QUESTION_MODES = Object.freeze([
    'technical',
    'behavioral_experience',
    'growth_mindset',
    'company_understanding',
]);

const EVALUATION_MODES = Object.freeze([
    'keyword_depth',
    'star_impact',
    'mindset_signal',
    'motivation_fit',
]);

const EVALUATION_MODE_BY_QUESTION_MODE = Object.freeze({
    technical: 'keyword_depth',
    behavioral_experience: 'star_impact',
    growth_mindset: 'mindset_signal',
    company_understanding: 'motivation_fit',
});

const ACTIVE_POOL_SOURCE_TAGS = Object.freeze([
    'seed-category-aware',
    'admin',
    'admin-bulk',
]);

const DEFAULT_SIGNALS_BY_QUESTION_MODE = Object.freeze({
    technical: ['core concepts', 'role keywords', 'trade-offs', 'correct terminology'],
    behavioral_experience: ['situation', 'task', 'action', 'measurable result'],
    growth_mindset: ['ownership', 'learning', 'specific improvement', 'problem-solving'],
    company_understanding: ['role motivation', 'business understanding', 'expectations', 'fit'],
});

/**
 * Difficulty is now depth-based, not timer/camera-based.
 *
 * beginner:
 *   Intro + light behavioral / communication checks.
 * intermediate:
 *   STAR-shaped behavioral, problem solving, and role technical depth.
 * professional:
 *   Hard problem solving / technical depth + strategic close.
 */
const LEVEL_PLAN = Object.freeze({
    beginner: {
        coreTiers: ['easy', 'medium'],
        coreFocus: ['communication', 'teamwork', 'behavioral', 'technical', 'problemSolving', 'vision'],
        closeFocus: 'behavioral',
        closeTier: 'easy',
        defaultCount: 4,
        maxRoleSpecific: 1,
    },
    intermediate: {
        coreTiers: ['medium', 'hard'],
        coreFocus: ['behavioral', 'teamwork', 'problemSolving', 'technical'],
        closeFocus: 'problemSolving',
        closeTier: 'medium',
        defaultCount: 5,
        maxRoleSpecific: 2,
    },
    professional: {
        coreTiers: ['hard', 'medium'],
        coreFocus: ['problemSolving', 'behavioral', 'technical'],
        closeFocus: 'vision',
        closeTier: 'hard',
        defaultCount: 6,
        maxRoleSpecific: 2,
    },
});

function resolveLevelPlan(raw) {
    const key = String(raw || '').toLowerCase();
    return LEVEL_PLAN[key] || null;
}

function resolveLanguage(raw) {
    return raw === 'en' ? 'en' : 'th';
}

function resolveCount(raw, plan) {
    const requested = parseInt(raw, 10);
    const fallback = plan?.defaultCount || 5;
    return Math.max(3, Math.min(Number.isFinite(requested) ? requested : fallback, 8));
}

function resolveAllowedTiers(raw, plan) {
    const tiersRaw = Array.isArray(raw) ? raw.join(',') : String(raw || '').trim();
    if (!tiersRaw) return plan ? plan.coreTiers : ['easy', 'medium', 'hard'];
    const tiers = tiersRaw
        .split(',')
        .map((t) => t.trim())
        .filter((t) => ['easy', 'medium', 'hard'].includes(t));
    return tiers.length ? tiers : (plan ? plan.coreTiers : ['easy', 'medium', 'hard']);
}

function inferQuestionMode(q = {}) {
    if (QUESTION_MODES.includes(q.questionMode)) return q.questionMode;

    const focus = String(q.focusArea || '').toLowerCase();
    const category = String(q.category || '').toLowerCase();

    if (focus === 'technical' || category === 'unstructured') return 'technical';
    if (focus === 'vision' || focus === 'intro') return 'company_understanding';
    if (focus === 'problemsolving' || focus === 'teamwork') return 'growth_mindset';
    return 'behavioral_experience';
}

function evaluationModeFor(questionMode) {
    return EVALUATION_MODE_BY_QUESTION_MODE[questionMode] || 'star_impact';
}

function defaultSignalsFor(questionMode, q = {}) {
    if (Array.isArray(q.expectedSignals) && q.expectedSignals.length) return q.expectedSignals;
    return DEFAULT_SIGNALS_BY_QUESTION_MODE[questionMode] || DEFAULT_SIGNALS_BY_QUESTION_MODE.behavioral_experience;
}

function roleScopeMatch(jobTitle) {
    if (!jobTitle) return { $or: [{ jobTitles: { $exists: false } }, { jobTitles: { $size: 0 } }] };
    return {
        $or: [
            { jobTitles: { $exists: false } },
            { jobTitles: { $size: 0 } },
            { jobTitles: jobTitle },
        ],
    };
}

function makeCompanyUnderstandingQuestion(lang, tier = 'medium') {
    return {
        _id: `synthetic-company-${tier}`,
        category: 'structured',
        text: 'ทำไมคุณถึงสนใจตำแหน่งนี้ และคุณคาดว่าจะสร้างคุณค่าให้ทีมหรือบริษัทได้อย่างไร?',
        textTh: 'ทำไมคุณถึงสนใจตำแหน่งนี้ และคุณคาดว่าจะสร้างคุณค่าให้ทีมหรือบริษัทได้อย่างไร?',
        textEn: 'Why are you interested in this role, and how do you expect to create value for the team or company?',
        guidelines: ['เหตุผลที่สนใจตำแหน่งนี้', 'ความเข้าใจในบทบาทงาน', 'คุณค่าที่คาดว่าจะสร้างได้', 'ความคาดหวังที่สมเหตุสมผล'],
        guidelinesTh: ['เหตุผลที่สนใจตำแหน่งนี้', 'ความเข้าใจในบทบาทงาน', 'คุณค่าที่คาดว่าจะสร้างได้', 'ความคาดหวังที่สมเหตุสมผล'],
        guidelinesEn: ['Motivation to apply', 'Role understanding', 'Expected value contribution', 'Realistic expectations'],
        focusArea: 'vision',
        tier,
        questionMode: 'company_understanding',
        evaluationMode: 'motivation_fit',
        expectedSignals: ['role motivation', 'business understanding', 'value contribution', 'expectation clarity'],
        strategicQuestionEligible: false,
        isSynthetic: true,
        poolStage: 'company_understanding_synthetic',
    };
}

function makeStrategicQuestion(lang, tier = 'medium') {
    return {
        _id: `synthetic-strategic-${tier}`,
        category: 'structured',
        text: 'ก่อนจบการสัมภาษณ์ คุณมีคำถามเชิงกลยุทธ์อะไร 1-2 ข้อเกี่ยวกับตำแหน่งนี้ ทีม หรือเป้าหมายของบริษัทไหมครับ?',
        textTh: 'ก่อนจบการสัมภาษณ์ คุณมีคำถามเชิงกลยุทธ์อะไร 1-2 ข้อเกี่ยวกับตำแหน่งนี้ ทีม หรือเป้าหมายของบริษัทไหมครับ?',
        textEn: 'Before we end, what 1-2 strategic questions would you ask the interviewer about this role, team, or company goals?',
        guidelines: ['ถามคำถามที่เป็นประโยชน์ต่อการตัดสินใจ', 'เชื่อมกับเป้าหมายของตำแหน่ง', 'แสดงความเข้าใจธุรกิจหรือทีม', 'หลีกเลี่ยงการถามเฉพาะเงินเดือน'],
        guidelinesTh: ['ถามคำถามที่เป็นประโยชน์ต่อการตัดสินใจ', 'เชื่อมกับเป้าหมายของตำแหน่ง', 'แสดงความเข้าใจธุรกิจหรือทีม', 'หลีกเลี่ยงการถามเฉพาะเงินเดือน'],
        guidelinesEn: ['Ask useful questions', 'Connect to role goals', 'Show business curiosity', 'Avoid salary-only questions'],
        focusArea: 'vision',
        tier,
        questionMode: 'company_understanding',
        evaluationMode: 'motivation_fit',
        expectedSignals: ['strategic question', 'role success', 'team goals', 'business priorities'],
        strategicQuestionEligible: true,
        isSynthetic: true,
        poolStage: 'strategic_questioning_synthetic',
    };
}

function makeSyntheticModeQuestion({ mode, lang, tier = 'medium', jobTitle = '' }) {
    const roleEn = jobTitle || 'this role';
    const roleTh = jobTitle || 'ตำแหน่งนี้';
    const specs = {
        technical: {
            id: `synthetic-technical-${tier}`,
            focusArea: 'technical',
            category: 'unstructured',
            evaluationMode: 'keyword_depth',
            textEn: `Explain one core technical concept or workflow that is important for ${roleEn}. Include the trade-offs, failure cases, and how you would measure success.`,
            textTh: `อธิบายแนวคิดหรือ workflow ทางเทคนิคที่สำคัญสำหรับ ${roleTh} 1 เรื่อง พร้อม trade-off จุดที่อาจพัง และวิธีวัดว่าทำได้ดี`,
            guidelinesEn: ['Correct concept', 'Role keywords', 'Trade-offs', 'Success metric'],
            guidelinesTh: ['แนวคิดถูกต้อง', 'keyword ของสายงาน', 'trade-off', 'วิธีวัดผล'],
        },
        behavioral_experience: {
            id: `synthetic-behavioral-${tier}`,
            focusArea: 'behavioral',
            category: 'structured',
            evaluationMode: 'star_impact',
            textEn: `Tell me about a real experience that shows you can do ${roleEn}. Cover the context, your responsibility, what you did, and the result.`,
            textTh: `เล่าประสบการณ์จริงที่แสดงว่าคุณทำงาน ${roleTh} ได้ โดยเล่าบริบท หน้าที่ของคุณ สิ่งที่ทำ และผลลัพธ์`,
            guidelinesEn: ['Real example', 'Context', 'Action ownership', 'Measurable result'],
            guidelinesTh: ['ตัวอย่างจริง', 'บริบท', 'สิ่งที่รับผิดชอบและลงมือทำ', 'ผลลัพธ์ที่เห็นชัด'],
        },
        growth_mindset: {
            id: `synthetic-growth-${tier}`,
            focusArea: 'problemSolving',
            category: 'structured',
            evaluationMode: 'mindset_signal',
            textEn: `Describe a time you made a mistake or faced pressure at work. What did you own, learn, and change afterward?`,
            textTh: `เล่าครั้งที่คุณเคยผิดพลาดหรือเจอสถานการณ์กดดัน คุณรับผิดชอบอะไร เรียนรู้อะไร และปรับอะไรหลังจากนั้น`,
            guidelinesEn: ['Ownership', 'Learning', 'Concrete change', 'No blaming'],
            guidelinesTh: ['รับผิดชอบต่อสิ่งที่เกิดขึ้น', 'บทเรียน', 'การปรับปรุงที่ชัดเจน', 'ไม่โทษผู้อื่น'],
        },
        company_understanding: {
            id: `synthetic-company-fit-${tier}`,
            focusArea: 'vision',
            category: 'structured',
            evaluationMode: 'motivation_fit',
            textEn: `Why does ${roleEn} fit your goals, and what value would you try to create in the first 90 days?`,
            textTh: `ทำไม ${roleTh} ถึงเหมาะกับเป้าหมายของคุณ และคุณอยากสร้างคุณค่าอะไรใน 90 วันแรก`,
            guidelinesEn: ['Motivation', 'Role fit', 'Business understanding', '90-day value'],
            guidelinesTh: ['แรงจูงใจ', 'ความเหมาะสมกับบทบาท', 'ความเข้าใจธุรกิจ/ทีม', 'คุณค่าใน 90 วันแรก'],
        },
    };
    const spec = specs[mode] || specs.behavioral_experience;
    return {
        _id: spec.id,
        category: spec.category,
        text: spec.textTh,
        textTh: spec.textTh,
        textEn: spec.textEn,
        guidelines: spec.guidelinesTh,
        guidelinesTh: spec.guidelinesTh,
        guidelinesEn: spec.guidelinesEn,
        focusArea: spec.focusArea,
        tier,
        questionMode: mode,
        evaluationMode: spec.evaluationMode,
        expectedSignals: DEFAULT_SIGNALS_BY_QUESTION_MODE[mode] || DEFAULT_SIGNALS_BY_QUESTION_MODE.behavioral_experience,
        strategicQuestionEligible: false,
        isSynthetic: true,
        poolStage: `empty_pool_${mode}_synthetic`,
    };
}

function buildEmptyPoolFallback({ jobTitle, count, plan, lang, allowedTiers }) {
    const closeTier = plan?.closeTier || allowedTiers?.[0] || 'medium';
    const orderedModes = ['company_understanding', 'technical', 'behavioral_experience', 'growth_mindset'];
    const base = orderedModes.map((mode, index) => makeSyntheticModeQuestion({
        mode,
        lang,
        tier: allowedTiers?.[index % Math.max(1, allowedTiers.length)] || closeTier,
        jobTitle,
    }));
    const planned = base.slice(0, Math.max(1, count - 1));
    return ensureStrategicQuestion(planned, { count, plan, lang }, []);
}

function buildSessionShape({ count, plan, jobTitle }) {
    const introCount = 1;
    const closeCount = plan ? 1 : 0;
    // Reserve one final slot for the explicit Strategic Questioning trigger.
    // Difficulty must change question depth, not mechanics like answer time or camera.
    const strategicCount = plan ? 1 : 0;
    const coreRemaining = Math.max(0, count - introCount - closeCount - strategicCount);
    const roleCount = jobTitle ? Math.min(plan?.maxRoleSpecific || 2, coreRemaining) : 0;
    const structuredCore = Math.max(0, coreRemaining - roleCount);

    return { introCount, closeCount, strategicCount, coreRemaining, roleCount, structuredCore };
}

async function sampleStage(stage, match, size, trace) {
    if (!size || size <= 0) {
        trace.push({ stage, requested: 0, returned: 0, skipped: true, match });
        return [];
    }

    const sourceScope = {
        $or: [
            { sourceTag: { $in: ACTIVE_POOL_SOURCE_TAGS } },
            { sourceTag: { $exists: false } },
        ],
    };
    let scopedMatch = match;
    if (!match.sourceTag) {
        const { $or: roleScope, ...rest } = match;
        scopedMatch = roleScope
            ? { ...rest, $and: [{ $or: roleScope }, sourceScope] }
            : { ...match, ...sourceScope };
    }

    const rows = await InterviewQuestion.aggregate([
        { $match: scopedMatch },
        { $sample: { size } },
    ]);

    trace.push({ stage, requested: size, returned: rows.length, match: scopedMatch });
    return rows.map((q) => ({ ...q, poolStage: stage }));
}

async function sampleIntro(shape, jobTitle, trace) {
    return sampleStage('intro', {
        isActive: true,
        category: 'structured',
        focusArea: 'intro',
        tier: 'easy',
        ...roleScopeMatch(jobTitle),
    }, shape.introCount, trace);
}

async function sampleStructuredCore({ shape, plan, allowedTiers, jobTitle }, trace) {
    const focusFilter = plan ? { focusArea: { $in: plan.coreFocus } } : {};
    return sampleStage('structured_core', {
        isActive: true,
        category: 'structured',
        tier: { $in: allowedTiers },
        ...focusFilter,
        ...roleScopeMatch(jobTitle),
    }, shape.structuredCore, trace);
}

async function sampleRoleSpecific({ shape, jobTitle, allowedTiers }, trace) {
    return sampleStage('role_specific', {
        isActive: true,
        category: 'unstructured',
        jobTitles: jobTitle,
        tier: { $in: allowedTiers },
    }, shape.roleCount, trace);
}

async function sampleClosing({ shape, plan, allowedTiers, jobTitle }, trace) {
    if (!plan || shape.closeCount <= 0) {
        trace.push({ stage: 'closing', requested: 0, returned: 0, skipped: true });
        return [];
    }

    const close = await sampleStage('closing', {
        isActive: true,
        focusArea: plan.closeFocus,
        tier: { $in: [plan.closeTier, ...allowedTiers] },
        ...roleScopeMatch(jobTitle),
    }, shape.closeCount, trace);

    if (close.length || plan.closeFocus !== 'vision') return close;

    return sampleStage('closing_fallback_problem_solving', {
        isActive: true,
        focusArea: 'problemSolving',
        tier: { $in: ['hard', 'medium'] },
        ...roleScopeMatch(jobTitle),
    }, shape.closeCount, trace);
}

function ensureCompanyUnderstanding(planned, { count, plan, lang }, trace) {
    if (!plan || planned.length === 0) {
        trace.push({
            stage: 'company_understanding_guard',
            action: 'skip',
            reason: plan ? 'db_pool_empty' : 'no_level_plan',
        });
        return planned;
    }

    const alreadyHasCompanyMode = planned.some((q) => inferQuestionMode(q) === 'company_understanding' && !q.strategicQuestionEligible);
    if (alreadyHasCompanyMode) {
        trace.push({ stage: 'company_understanding_guard', action: 'keep_existing' });
        return planned;
    }

    const companyQuestion = makeCompanyUnderstandingQuestion(lang, plan.closeTier || 'medium');
    const next = planned.slice();
    const maxBeforeStrategic = Math.max(1, count - 1);
    if (next.length < maxBeforeStrategic) {
        next.push(companyQuestion);
        trace.push({ stage: 'company_understanding_guard', action: 'append_before_strategic' });
    } else {
        next[maxBeforeStrategic - 1] = companyQuestion;
        trace.push({ stage: 'company_understanding_guard', action: 'replace_pre_strategic_slot' });
    }
    return next;
}

function ensureStrategicQuestion(planned, { count, plan, lang }, trace) {
    if (!plan || planned.length === 0) {
        trace.push({
            stage: 'strategic_questioning_guard',
            action: 'skip',
            reason: plan ? 'db_pool_empty' : 'no_level_plan',
        });
        return planned;
    }

    const alreadyHasStrategic = planned.some((q) => Boolean(q.strategicQuestionEligible));
    if (alreadyHasStrategic) {
        const strategic = planned.find((q) => Boolean(q.strategicQuestionEligible));
        const rest = planned.filter((q) => !q.strategicQuestionEligible);
        trace.push({ stage: 'strategic_questioning_guard', action: 'move_existing_to_end' });
        return [...rest.slice(0, Math.max(0, count - 1)), strategic];
    }

    const strategicQuestion = makeStrategicQuestion(lang, plan.closeTier || 'medium');
    const next = planned.slice();
    if (next.length >= count) {
        next[count - 1] = strategicQuestion;
        trace.push({ stage: 'strategic_questioning_guard', action: 'replace_last' });
    } else {
        next.push(strategicQuestion);
        trace.push({ stage: 'strategic_questioning_guard', action: 'append' });
    }
    return next;
}

function dedupePlannedQuestions(planned, trace) {
    const seen = new Set();
    const deduped = [];
    for (const q of planned) {
        const key = q?._id ? String(q._id) : `${q?.questionMode || ''}:${q?.text || q?.question || ''}`;
        if (!key || !seen.has(key)) {
            if (key) seen.add(key);
            deduped.push(q);
        }
    }
    const removed = planned.length - deduped.length;
    if (removed > 0) {
        trace.push({ stage: 'dedupe_questions', action: 'remove_duplicates', removed });
    }
    return deduped;
}

async function topUpWithFiller(planned, { count, allowedTiers, plan, jobTitle }, trace) {
    if (planned.length >= count) return planned;

    const need = count - planned.length;
    const usedIds = planned.map((p) => p._id).filter(Boolean);
    const focusFilter = plan ? { focusArea: { $in: [...plan.coreFocus, plan.closeFocus, 'intro'] } } : {};
    const filler = await sampleStage('filler_structured', {
        isActive: true,
        category: 'structured',
        tier: { $in: allowedTiers },
        ...focusFilter,
        ...roleScopeMatch(jobTitle),
        _id: { $nin: usedIds },
    }, need, trace);

    return [...planned, ...filler];
}

function assertPoolNotEmpty(planned) {
    if (planned.length > 0) return;
    const err = new Error('Question pool is empty - seed InterviewQuestion collection (admin -> seed-defaults)');
    err.code = 'QUESTION_POOL_EMPTY';
    throw err;
}

function normalizeQuestion(q, lang) {
    const questionMode = inferQuestionMode(q);
    const evaluationMode = EVALUATION_MODES.includes(q.evaluationMode)
        ? q.evaluationMode
        : evaluationModeFor(questionMode);

    const textTh = q.textTh || (q.text && !q.textEn ? q.text : '') || q.text || '';
    const textEn = q.textEn || q.text || '';
    const gTh = q.guidelinesTh || q.guidelines || [];
    const gEn = q.guidelinesEn && q.guidelinesEn.length ? q.guidelinesEn : (q.guidelines || []);

    return {
        id: String(q._id),
        question: lang === 'en' && textEn ? textEn : (textTh || q.text),
        questionTh: textTh || q.text,
        questionEn: textEn,
        guidelines: lang === 'en' && gEn.length ? gEn : gTh,
        guidelinesTh: gTh,
        guidelinesEn: gEn,
        category: q.category,
        focusArea: q.focusArea || 'behavioral',
        difficultyTier: q.tier || 'medium',
        questionMode,
        evaluationMode,
        expectedSignals: defaultSignalsFor(questionMode, q),
        strategicQuestionEligible: Boolean(q.strategicQuestionEligible),
        questionRefId: q.isSynthetic ? null : String(q._id),
        poolStage: q.poolStage || 'unknown',
    };
}

/**
 * @param {Object} params
 * @param {string} [params.jobTitle]
 * @param {number} [params.count]
 * @param {'beginner'|'intermediate'|'professional'} [params.level]
 * @param {string[]} [params.tiers] - optional tier override
 * @param {'th'|'en'} [params.language]
 * @returns {Promise<{ items: Array, level: string|null, totalInPool: number, planTrace: Array }>}
 */
async function buildInterviewQuestionPool(params = {}) {
    const jobTitle = String(params.jobTitle || '').trim();
    const lang = resolveLanguage(params.language);
    const level = String(params.level || '').toLowerCase();
    const plan = resolveLevelPlan(level);
    const count = resolveCount(params.count, plan);
    const allowedTiers = resolveAllowedTiers(params.tiers, plan);
    const shape = buildSessionShape({ count, plan, jobTitle });
    const planTrace = [{
        stage: 'resolve_request',
        jobTitle,
        level: plan ? level : null,
        language: lang,
        count,
        allowedTiers,
        shape,
    }];

    const intro = await sampleIntro(shape, jobTitle, planTrace);
    const core = await sampleStructuredCore({ shape, plan, allowedTiers, jobTitle }, planTrace);
    const role = await sampleRoleSpecific({ shape, jobTitle, allowedTiers }, planTrace);
    const close = await sampleClosing({ shape, plan, allowedTiers, jobTitle }, planTrace);

    let planned = dedupePlannedQuestions([...intro, ...core, ...role, ...close], planTrace);
    const dbPoolQuestionCount = planned.length;
    let usedEmptyPoolFallback = false;
    if (planned.length === 0) {
        usedEmptyPoolFallback = true;
        planned = buildEmptyPoolFallback({ jobTitle, count, plan, lang, allowedTiers });
        planTrace.push({
            stage: 'empty_pool_synthetic_fallback',
            reason: 'InterviewQuestion collection returned no matching rows. Seed defaults for production-quality curated questions.',
            returned: planned.length,
            modes: planned.map((q) => q.questionMode),
        });
    }
    assertPoolNotEmpty(planned);

    // Fill only the non-strategic part with level-appropriate questions.
    // The explicit strategic closing question is appended after company guard.
    planned = await topUpWithFiller(planned, { count: Math.max(1, count - 1), allowedTiers, plan, jobTitle }, planTrace);
    planned = dedupePlannedQuestions(planned, planTrace);
    planned = ensureCompanyUnderstanding(planned, { count, plan, lang }, planTrace);
    planned = ensureStrategicQuestion(planned, { count, plan, lang }, planTrace);
    planned = await topUpWithFiller(planned, { count, allowedTiers, plan, jobTitle }, planTrace);
    planned = dedupePlannedQuestions(planned, planTrace);
    planned = ensureStrategicQuestion(planned, { count, plan, lang }, planTrace);

    const items = planned.slice(0, count).map((q) => normalizeQuestion(q, lang));
    planTrace.push({
        stage: 'normalize_output',
        returned: items.length,
        modes: items.map((q) => q.questionMode),
        stages: items.map((q) => q.poolStage),
    });

    return {
        items,
        level: plan ? level : null,
        totalInPool: usedEmptyPoolFallback ? 0 : dbPoolQuestionCount,
        fallbackInUse: usedEmptyPoolFallback,
        planTrace,
    };
}

module.exports = {
    LEVEL_PLAN,
    QUESTION_MODES,
    EVALUATION_MODES,
    inferQuestionMode,
    evaluationModeFor,
    resolveLevelPlan,
    buildInterviewQuestionPool,
    _internal: {
        resolveLanguage,
        resolveCount,
        resolveAllowedTiers,
        buildSessionShape,
        defaultSignalsFor,
        normalizeQuestion,
        makeCompanyUnderstandingQuestion,
        makeStrategicQuestion,
        makeSyntheticModeQuestion,
        buildEmptyPoolFallback,
        roleScopeMatch,
    },
};
