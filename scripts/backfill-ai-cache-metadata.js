require('dotenv').config();
const mongoose = require('mongoose');
const AICache = require('../models/AICache');
const ResumeAnalysis = require('../models/ResumeAnalysis');

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }

  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function buildIndexFromAnalysis(analyses) {
  const byResultKey = new Map();

  for (const analysis of analyses) {
    const sharedMeta = {
      resumeId: analysis._id,
      resumeFingerprint: String(analysis.resumeFingerprint || ''),
      userId: analysis.userId || null,
      source: analysis.source || 'resume-analysis',
      jobIds: Array.isArray(analysis.jobIds) ? analysis.jobIds : []
    };

    const pipelineSteps = Array.isArray(analysis.pipelineSteps) ? analysis.pipelineSteps : [];
    for (const step of pipelineSteps) {
      if (!step || !step.output || !step.stepName) {
        continue;
      }

      if (step.stepName !== 'extract-resume-structure' && step.stepName !== 'ai-skill-gap-summary') {
        continue;
      }

      const key = stableStringify(step.output);
      if (!byResultKey.has(key)) {
        byResultKey.set(key, {
          ...sharedMeta,
          stepName: step.stepName
        });
      }
    }
  }

  return byResultKey;
}

async function run() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGO_URI is required');
  }

  await mongoose.connect(mongoUri);
  console.log('✅ MongoDB connected');

  const cacheDocs = await AICache.find({
    $or: [
      { resumeId: null },
      { resumeId: { $exists: false } },
      { resumeFingerprint: '' },
      { resumeFingerprint: { $exists: false } }
    ]
  }).lean();

  if (!cacheDocs.length) {
    console.log('ℹ️ No AICache docs need backfill');
    return;
  }

  const analyses = await ResumeAnalysis.find({
    status: 'completed'
  })
    .sort({ createdAt: -1 })
    .select('_id userId jobIds resumeFingerprint source pipelineSteps')
    .lean();

  const index = buildIndexFromAnalysis(analyses);

  let updated = 0;
  let skipped = 0;
  let wouldUpdate = 0;

  for (const cache of cacheDocs) {
    const key = stableStringify(cache.result || {});
    const match = index.get(key);
    if (!match) {
      skipped += 1;
      continue;
    }

    const metadata = {
      ...(cache.metadata || {}),
      backfilledAt: new Date().toISOString(),
      backfilledBy: 'scripts/backfill-ai-cache-metadata.js'
    };

    if (isDryRun) {
      wouldUpdate += 1;
      continue;
    }

    await AICache.updateOne(
      { _id: cache._id },
      {
        $set: {
          resumeId: match.resumeId,
          resumeFingerprint: match.resumeFingerprint,
          userId: match.userId,
          stepName: cache.stepName || match.stepName,
          metadata
        }
      }
    );

    updated += 1;
  }

  if (isDryRun) {
    console.log(`🧪 Dry-run summary: wouldUpdate=${wouldUpdate}, skipped=${skipped}, total=${cacheDocs.length}`);
    return;
  }

  console.log(`✅ Backfill completed: updated=${updated}, skipped=${skipped}, total=${cacheDocs.length}`);
}

run()
  .catch((error) => {
    console.error('❌ Backfill failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await mongoose.disconnect();
    } catch (error) {
      // ignore disconnect errors
    }
  });
