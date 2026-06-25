const express = require('express');
const router = express.Router();
const { buildInterviewQuestionPool } = require('../../services/interviewQuestionPool');
const InterviewQuestion = require('../../models/InterviewQuestion');
const User = require('../../models/User');
const { requireAuth, isDevAuthBypassEnabled } = require('../../middleware/auth');
const { DEFAULT_QUESTIONS } = require('../../data/defaultInterviewQuestions');
const { CATEGORY_AWARE_QUESTIONS } = require('../../data/categoryAwareInterviewQuestions');
const { INTERVIEW_BENCHMARKS } = require('../../data/interviewBenchmarkAnswers');

// Admin role check helper
async function requireAdminUser(req, res, next) {
    try {
        if (isDevAuthBypassEnabled()) {
            req.user = req.user || { _id: req.userId, role: 'admin', email: 'dev-admin@nexlabs.local' };
            return next();
        }
        const user = await User.findById(req.userId);
        if (!user) return res.status(404).json({ success: false, message: 'User not found' });
        if (String(user.role).toLowerCase() !== 'admin') {
            return res.status(403).json({ success: false, message: 'Admin access required' });
        }
        req.user = user;
        next();
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
}

router.get('/interview-pool', requireAuth, async (req, res) => {
    try {
        const jobTitle = String(req.query.jobTitle || '').trim();
        const lang = req.query.language === 'en' ? 'en' : 'th';
        const tiersRaw = String(req.query.tiers || '').trim();
        const requestedCount = parseInt(req.query.count, 10);

        const { items, totalInPool, level, planTrace, fallbackInUse } = await buildInterviewQuestionPool({
            jobTitle,
            count: Number.isFinite(requestedCount) ? requestedCount : undefined,
            level: req.query.level,
            tiers: tiersRaw || undefined,
            language: lang,
        });

        res.json({
            success: true,
            data: { items, totalInPool, level, planTrace, fallbackInUse },
        });
    } catch (err) {
        console.error('interview-pool error:', err);
        const status = err.code === 'QUESTION_POOL_EMPTY' ? 503 : 500;
        res.status(status).json({ success: false, message: err.message });
    }
});

router.get('/admin/questions', async (req, res) => {
    try {
        const category = String(req.query.category || '').trim();
        const jobTitle = String(req.query.jobTitle || '').trim();
        const query = {};
        if (category) query.category = category;
        if (jobTitle) query.jobTitles = jobTitle;
        const items = await InterviewQuestion.find(query).sort({ category: 1, tier: 1, createdAt: -1 }).lean();
        res.json({ success: true, data: { items, total: items.length } });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

function inferQuestionMetadata(input = {}) {
    const explicitMode = ['technical', 'behavioral_experience', 'growth_mindset', 'company_understanding'].includes(input.questionMode)
        ? input.questionMode
        : null;
    const focus = String(input.focusArea || '').toLowerCase();
    const category = String(input.category || '').toLowerCase();
    const questionMode = explicitMode
        || (focus === 'technical' || category === 'unstructured' ? 'technical'
            : focus === 'intro' || focus === 'vision' ? 'company_understanding'
                : focus === 'problemsolving' || focus === 'teamwork' ? 'growth_mindset'
                    : 'behavioral_experience');
    const evaluationMode = input.evaluationMode || ({
        technical: 'keyword_depth',
        behavioral_experience: 'star_impact',
        growth_mindset: 'mindset_signal',
        company_understanding: 'motivation_fit',
    }[questionMode] || 'star_impact');
    const expectedSignals = Array.isArray(input.expectedSignals) && input.expectedSignals.length
        ? input.expectedSignals
        : ({
            technical: ['core concept', 'role keyword', 'trade-off', 'success metric'],
            behavioral_experience: ['real example', 'context', 'action ownership', 'measurable result'],
            growth_mindset: ['ownership', 'learning', 'reflection', 'specific improvement'],
            company_understanding: ['role motivation', 'role understanding', 'value contribution', 'expectation clarity'],
        }[questionMode] || []);
    return {
        questionMode,
        evaluationMode,
        expectedSignals,
        strategicQuestionEligible: Boolean(input.strategicQuestionEligible),
    };
}

async function buildQuestionPoolHealth() {
    const [total, active, byMode, byRoleMode, byTier, fallbackPreview] = await Promise.all([
        InterviewQuestion.countDocuments({}),
        InterviewQuestion.countDocuments({ isActive: true }),
        InterviewQuestion.aggregate([
            { $match: { isActive: true } },
            { $group: { _id: { mode: '$questionMode', strategic: '$strategicQuestionEligible' }, count: { $sum: 1 } } },
            { $sort: { '_id.mode': 1 } },
        ]),
        InterviewQuestion.aggregate([
            { $match: { isActive: true } },
            { $unwind: { path: '$jobTitles', preserveNullAndEmptyArrays: true } },
            { $group: { _id: { role: { $ifNull: ['$jobTitles', 'All roles'] }, mode: '$questionMode' }, count: { $sum: 1 } } },
            { $sort: { '_id.role': 1, '_id.mode': 1 } },
        ]),
        InterviewQuestion.aggregate([
            { $match: { isActive: true } },
            { $group: { _id: '$tier', count: { $sum: 1 } } },
        ]),
        buildInterviewQuestionPool({ jobTitle: 'Frontend Developer', count: 5, level: 'intermediate', language: 'en' })
            .then((plan) => ({ fallbackInUse: Boolean(plan.fallbackInUse), modes: plan.items.map((q) => q.strategicQuestionEligible ? 'strategic_closing' : q.questionMode) }))
            .catch((err) => ({ fallbackInUse: true, error: err.message })),
    ]);

    const modes = {
        technical: 0,
        behavioral_experience: 0,
        growth_mindset: 0,
        company_understanding: 0,
        strategic_closing: 0,
        missing_mode: 0,
    };
    for (const row of byMode) {
        const key = row._id?.strategic ? 'strategic_closing' : (row._id?.mode || 'missing_mode');
        modes[key] = (modes[key] || 0) + row.count;
    }

    const roleRows = byRoleMode.map((row) => ({
        role: row._id?.role || 'All roles',
        mode: row._id?.mode || 'missing_mode',
        count: row.count,
    }));
    const roles = [...new Set(roleRows.map((r) => r.role).filter((r) => r && r !== 'All roles'))];
    const missing = [];
    for (const role of roles) {
        for (const mode of ['technical', 'behavioral_experience', 'growth_mindset', 'company_understanding']) {
            const hasRoleSpecific = roleRows.some((r) => r.role === role && r.mode === mode && r.count > 0);
            if (!hasRoleSpecific) missing.push({ role, mode });
        }
    }

    return {
        total,
        active,
        modes,
        byTier: byTier.reduce((acc, row) => ({ ...acc, [row._id || 'unknown']: row.count }), {}),
        byRoleMode: roleRows,
        missingRoleModes: missing,
        fallbackPreview,
        status: active === 0 ? 'empty'
            : fallbackPreview.fallbackInUse ? 'fallback_active'
                : missing.length ? 'needs_coverage'
                    : 'healthy',
    };
}

router.get('/admin/questions/health', async (_req, res) => {
    try {
        res.json({ success: true, data: await buildQuestionPoolHealth() });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get('/admin/interview-benchmarks', async (_req, res) => {
    res.json({
        success: true,
        data: {
            benchmarks: INTERVIEW_BENCHMARKS,
            note: 'Benchmarks are calibration examples. They do not replace AI scoring, but define expected score bands per questionMode for audits.',
        },
    });
});

router.get('/admin/interview-presentation-pack', async (_req, res) => {
    try {
        const health = await buildQuestionPoolHealth();
        const lines = [];
        lines.push('# NexLabs Interview AI Presentation Pack');
        lines.push('');
        lines.push(`Generated: ${new Date().toISOString()}`);
        lines.push('');
        lines.push('## Method');
        lines.push('- Coaching-first system, not an automated hiring decision.');
        lines.push('- Structured interview approach: competency-linked questions, consistent rubric, evidence quotes, and documented score caps.');
        lines.push('- Difficulty changes question depth, not answer time or camera pressure.');
        lines.push('- Camera is optional UX/diagnostics only and is not part of core scoring.');
        lines.push('');
        lines.push('## Question Pool Health');
        lines.push(`- Status: ${health.status}`);
        lines.push(`- Active questions: ${health.active}/${health.total}`);
        lines.push(`- Modes: ${Object.entries(health.modes).map(([k, v]) => `${k}=${v}`).join(', ')}`);
        lines.push(`- Fallback in use: ${health.fallbackPreview?.fallbackInUse ? 'yes' : 'no'}`);
        if (health.missingRoleModes.length) {
            lines.push(`- Missing role/mode pairs: ${health.missingRoleModes.map((m) => `${m.role}:${m.mode}`).join(', ')}`);
        }
        lines.push('');
        lines.push('## Score Cap Examples');
        lines.push('- Technical quality below 40 caps the answer because growth/communication cannot replace core technical correctness.');
        lines.push('- Behavioral answers without measurable result are capped because the core competency is evidence-backed experience.');
        lines.push('- Growth questions cap answers that blame others without ownership or learning.');
        lines.push('- Strategic Questioning is scored only on the explicit closing question.');
        lines.push('');
        lines.push('## Benchmark Answers');
        for (const bm of INTERVIEW_BENCHMARKS) {
            lines.push(`### ${bm.questionMode} (${bm.coreMetric})`);
            lines.push(`Question: ${bm.question}`);
            for (const [level, answer] of Object.entries(bm.answers)) {
                lines.push(`- ${level} expected ${answer.expectedBand[0]}-${answer.expectedBand[1]}: ${answer.transcript}`);
            }
            lines.push('');
        }
        lines.push('## References');
        lines.push('- U.S. OPM Structured Interviews: competency-linked structured questions and rating standards.');
        lines.push('- SHRM interview question categories: behavioral questions use past behavior, skills, and abilities as evidence.');
        lines.push('- Campion, Palmer & Campion: interview structure improves reliability and validity.');

        const stamp = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="interview-presentation-pack-${stamp}.md"`);
        res.send(lines.join('\n'));
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post('/admin/questions', async (req, res) => {
    try {
        const { category, text, textEn, guidelines, guidelinesEn, jobTitles, tier, focusArea, isActive } = req.body || {};
        if (!category || !text) {
            return res.status(400).json({ success: false, message: 'category and text are required' });
        }
        const metadata = inferQuestionMetadata(req.body || {});
        const doc = await InterviewQuestion.create({
            category,
            text: String(text).trim(),
            textEn: String(textEn || '').trim(),
            guidelines: Array.isArray(guidelines) ? guidelines : [],
            guidelinesEn: Array.isArray(guidelinesEn) ? guidelinesEn : [],
            jobTitles: Array.isArray(jobTitles) ? jobTitles : [],
            tier: tier || 'medium',
            focusArea: focusArea || 'behavioral',
            ...metadata,
            isActive: isActive !== false,
            sourceTag: 'admin'
        });
        res.status(201).json({ success: true, data: doc });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.put('/admin/questions/:id', async (req, res) => {
    try {
        const updates = {};
        const { category, text, textEn, guidelines, guidelinesEn, jobTitles, tier, focusArea, isActive, questionMode, evaluationMode, expectedSignals, strategicQuestionEligible } = req.body || {};
        if (category !== undefined) updates.category = category;
        if (text !== undefined) updates.text = String(text).trim();
        if (textEn !== undefined) updates.textEn = String(textEn).trim();
        if (guidelines !== undefined) updates.guidelines = Array.isArray(guidelines) ? guidelines : [];
        if (guidelinesEn !== undefined) updates.guidelinesEn = Array.isArray(guidelinesEn) ? guidelinesEn : [];
        if (jobTitles !== undefined) updates.jobTitles = Array.isArray(jobTitles) ? jobTitles : [];
        if (tier !== undefined) updates.tier = tier;
        if (focusArea !== undefined) updates.focusArea = focusArea;
        if (questionMode !== undefined) updates.questionMode = questionMode || null;
        if (evaluationMode !== undefined) updates.evaluationMode = evaluationMode || null;
        if (expectedSignals !== undefined) updates.expectedSignals = Array.isArray(expectedSignals) ? expectedSignals : [];
        if (strategicQuestionEligible !== undefined) updates.strategicQuestionEligible = !!strategicQuestionEligible;
        if (isActive !== undefined) updates.isActive = !!isActive;
        Object.assign(updates, inferQuestionMetadata({ ...req.body, ...updates }));

        const doc = await InterviewQuestion.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true });
        if (!doc) return res.status(404).json({ success: false, message: 'Question not found' });
        res.json({ success: true, data: doc });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.delete('/admin/questions/:id', async (req, res) => {
    try {
        const doc = await InterviewQuestion.findByIdAndDelete(req.params.id);
        if (!doc) return res.status(404).json({ success: false, message: 'Question not found' });
        res.json({ success: true, data: { deletedId: doc._id } });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post('/admin/questions/seed-defaults', async (req, res) => {
    try {
        const replace = req.query.replace === '1' || req.body?.replace === true;
        let removed = 0;
        if (replace) {
            const r = await InterviewQuestion.deleteMany({ sourceTag: { $in: ['seed', 'seed-category-aware'] } });
            removed = r.deletedCount;
        }
        let inserted = 0;
        let skipped = 0;
        let updated = 0;
        const seedQuestions = [...DEFAULT_QUESTIONS, ...CATEGORY_AWARE_QUESTIONS];
        for (const q of seedQuestions) {
            const exists = await InterviewQuestion.findOne({ text: q.text });
            const metadata = inferQuestionMetadata(q);
            if (exists) {
                const patch = { ...metadata };
                if (!exists.textEn && q.textEn) patch.textEn = q.textEn;
                if ((!exists.guidelinesEn || exists.guidelinesEn.length === 0) && q.guidelinesEn?.length) {
                    patch.guidelinesEn = q.guidelinesEn;
                }
                if (q.sourceTag && exists.sourceTag !== q.sourceTag) patch.sourceTag = q.sourceTag;
                if (Object.keys(patch).length > 0) {
                    await InterviewQuestion.updateOne({ _id: exists._id }, { $set: patch });
                    updated += 1;
                } else {
                    skipped += 1;
                }
                continue;
            }
            await InterviewQuestion.create({
                category: q.category,
                text: q.text,
                textEn: q.textEn || '',
                guidelines: q.guidelines || [],
                guidelinesEn: q.guidelinesEn || [],
                jobTitles: q.jobTitles || [],
                tier: q.tier || 'medium',
                focusArea: q.focusArea || 'behavioral',
                ...metadata,
                isActive: true,
                sourceTag: q.sourceTag || 'seed'
            });
            inserted += 1;
        }
        res.json({ success: true, data: { inserted, updated, skipped, removed, total: seedQuestions.length } });
    } catch (err) {
        console.error('seed-defaults error:', err);
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post('/admin/questions/seed', async (req, res) => {
    try {
        const { items, replace } = req.body || {};
        if (!Array.isArray(items)) {
            return res.status(400).json({ success: false, message: 'items array required' });
        }
        let removed = 0;
        if (replace === true) {
            const r = await InterviewQuestion.deleteMany({ sourceTag: { $in: ['seed', 'admin-bulk'] } });
            removed = r.deletedCount;
        }
        const docs = await InterviewQuestion.insertMany(
            items.map((it) => ({
                category: it.category,
                text: String(it.text || '').trim(),
                guidelines: Array.isArray(it.guidelines) ? it.guidelines : [],
                jobTitles: Array.isArray(it.jobTitles) ? it.jobTitles : [],
                tier: it.tier || 'medium',
                focusArea: it.focusArea || 'behavioral',
                ...inferQuestionMetadata(it),
                isActive: it.isActive !== false,
                sourceTag: 'admin-bulk'
            })).filter((d) => d.category && d.text)
        );
        res.json({ success: true, data: { inserted: docs.length, removed } });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
