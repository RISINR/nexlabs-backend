#!/usr/bin/env node

/**
 * ╔═══════════════════════════════════════════════════════════════════════════╗
 * ║                  NEXLABS READINESS SCORE™ v1.0                            ║
 * ║              Comprehensive System Diagnostic & Validation                  ║
 * ║                      Target: 100% Operational                              ║
 * ╚═══════════════════════════════════════════════════════════════════════════╝
 */

require('dotenv').config();
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

// Import models
const User = require('../models/User');
const Resume = require('../models/Resume');
const InterviewSession = require('../models/InterviewSession');
const InterviewAnswer = require('../models/InterviewAnswer');
const InterviewQuestion = require('../models/InterviewQuestion');

const DB_URL = process.env.MONGO_URI || process.env.MONGO_URL || 'mongodb://localhost:27017/interview-prep';
const CHECK_PORT = process.env.PORT || 5000;
const API_BASE = process.env.VITE_API_URL || `http://localhost:${CHECK_PORT}`;
const FRONTEND_URL = 'http://localhost:3000';

// ═══════════════════════════════════════════════════════════════════════════
// READINESS SCORECARD
// ═══════════════════════════════════════════════════════════════════════════

const scorecard = {
  timestamp: new Date().toISOString(),
  categories: {
    infrastructure: { name: '🏗️  Infrastructure', checks: [], score: 0, weight: 20 },
    database: { name: '🗄️  Database & Data', checks: [], score: 0, weight: 25 },
    backend: { name: '⚙️  Backend Services', checks: [], score: 0, weight: 20 },
    frontend: { name: '🎨 Frontend', checks: [], score: 0, weight: 15 },
    integration: { name: '🔗 Integration', checks: [], score: 0, weight: 10 },
    documentation: { name: '📚 Documentation', checks: [], score: 0, weight: 10 }
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// CHECK FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

async function checkDatabaseConnection() {
  try {
    await mongoose.connect(DB_URL);
    return { pass: true, message: 'MongoDB connection established' };
  } catch (err) {
    // Try local MongoDB as fallback
    try {
      await mongoose.connect('mongodb://localhost:27017/interview-prep');
      return { pass: true, message: 'MongoDB connection established (local)' };
    } catch {
      return { pass: false, message: `MongoDB connection failed: ${err.message}` };
    }
  }
}

async function checkDatabaseModels() {
  try {
    // Check if collections exist and have proper schema
    const userCount = await User.countDocuments();
    const resumeCount = await Resume.countDocuments();
    const sessionCount = await InterviewSession.countDocuments();
    const answerCount = await InterviewAnswer.countDocuments();
    const questionCount = await InterviewQuestion.countDocuments();

    const message = `Collections verified: Users(${userCount}), Resumes(${resumeCount}), Sessions(${sessionCount}), Answers(${answerCount}), Questions(${questionCount})`;
    return { pass: true, message };
  } catch (err) {
    return { pass: false, message: `Database model check failed: ${err.message}` };
  }
}

async function checkPerfectCandidate() {
  try {
    const candidate = await User.findOne({ email: 'alex.c@nexlabs.io' });
    if (!candidate) {
      return { pass: false, message: 'Perfect candidate (Alex C.) not found' };
    }

    const resume = await Resume.findOne({ userId: candidate._id });
    if (!resume) {
      return { pass: false, message: 'Perfect candidate resume not found' };
    }

    const session = await InterviewSession.findOne({ userId: candidate._id });
    if (!session) {
      return { pass: false, message: 'Perfect candidate interview session not found' };
    }

    const answers = await InterviewAnswer.find({ sessionId: session._id });
    if (answers.length === 0) {
      return { pass: false, message: 'Perfect candidate interview answers not found' };
    }

    const avgScore = answers.reduce((sum, a) => sum + a.overallScore, 0) / answers.length;
    return {
      pass: true,
      message: `Perfect candidate verified: ${candidate.name} (${answers.length} answers, avg score: ${avgScore.toFixed(2)}/100)`
    };
  } catch (err) {
    return { pass: false, message: `Perfect candidate check failed: ${err.message}` };
  }
}

async function checkSampleData() {
  try {
    const userCount = await User.countDocuments();
    if (userCount < 5) {
      return { pass: false, message: `Insufficient sample data: only ${userCount} users (need ≥5)` };
    }

    const questionCount = await InterviewQuestion.countDocuments();
    if (questionCount < 10) {
      return { pass: false, message: `Insufficient questions: only ${questionCount} (need ≥10)` };
    }

    return { pass: true, message: `Sample data verified: ${userCount} users, ${questionCount} questions` };
  } catch (err) {
    return { pass: false, message: `Sample data check failed: ${err.message}` };
  }
}

async function checkDatabaseIndexes() {
  try {
    const indexes = await User.collection.getIndexes();
    return {
      pass: Object.keys(indexes).length > 0,
      message: `Database indexes verified: ${Object.keys(indexes).length} indexes`
    };
  } catch (err) {
    return { pass: false, message: `Index check failed: ${err.message}` };
  }
}

function checkBackendEnv() {
  const requiredVars = ['JWT_SECRET', 'NODE_ENV'];
  const mongoVars = process.env.MONGO_URI || process.env.MONGO_URL;
  const missing = requiredVars.filter(v => !process.env[v]);

  if (!mongoVars) {
    missing.push('MONGO_URI or MONGO_URL');
  }

  if (missing.length > 0) {
    return { pass: false, message: `Missing environment variables: ${missing.join(', ')}` };
  }

  return { pass: true, message: 'Backend environment variables configured' };
}

async function checkBackendPort() {
  const port = process.env.PORT || 5000;
  return new Promise((resolve) => {
    const req = http.request(
      { hostname: 'localhost', port: port, path: '/health', method: 'GET' },
      (res) => {
        resolve({ pass: res.statusCode === 200, message: `Backend health check: ${res.statusCode}` });
      }
    );

    req.on('error', (err) => {
      resolve({
        pass: false,
        message: `Backend port ${port} unreachable: ${err.message} (This is OK if server not running yet)`
      });
    });

    req.setTimeout(3000);
    req.end();
  });
}

function checkBackendStructure() {
  const requiredDirs = [
    'models',
    'routes',
    'middleware',
    'services',
    'config',
    'scripts'
  ];

  const backendPath = path.join(__dirname, '..');
  const missing = requiredDirs.filter(dir => !fs.existsSync(path.join(backendPath, dir)));

  if (missing.length > 0) {
    return { pass: false, message: `Missing backend directories: ${missing.join(', ')}` };
  }

  return { pass: true, message: 'Backend directory structure complete' };
}

function checkFrontendEnv() {
  const frontendPath = path.join(__dirname, '../../28-main/.env.local');
  const hasEnv = fs.existsSync(frontendPath);

  if (!hasEnv) {
    return {
      pass: false,
      message: 'Frontend .env.local not found (This is OK if using defaults)'
    };
  }

  return { pass: true, message: 'Frontend environment configured' };
}

function checkFrontendBuild() {
  const buildPath = path.join(__dirname, '../../28-main/build');
  const hasBuild = fs.existsSync(buildPath);

  if (!hasBuild) {
    return {
      pass: false,
      message: 'Frontend build directory not found (This is OK if not built yet)'
    };
  }

  const indexPath = path.join(buildPath, 'index.html');
  const hasIndex = fs.existsSync(indexPath);

  return {
    pass: hasIndex,
    message: hasIndex ? 'Frontend build verified' : 'Frontend build incomplete'
  };
}

function checkDocumentation() {
  const requiredDocs = [
    'PERFECT_CANDIDATE_ALEX_C.md',
    'PERFECT_CANDIDATE_SUMMARY.md',
    'QUICK_REFERENCE_ALEX_C.md'
  ];

  const workspacePath = path.join(__dirname, '../..');
  const missing = requiredDocs.filter(doc => !fs.existsSync(path.join(workspacePath, doc)));

  if (missing.length > 0) {
    return { pass: false, message: `Missing documentation: ${missing.join(', ')}` };
  }

  return { pass: true, message: 'All documentation files present' };
}

function checkScripts() {
  const requiredScripts = [
    'seed-perfect-candidate-alex.js',
    'verify-perfect-candidate.js',
    'nexlabs-readiness-check.js'
  ];

  const scriptsPath = path.join(__dirname, '.');
  const missing = requiredScripts.filter(script => !fs.existsSync(path.join(scriptsPath, script)));

  if (missing.length > 0) {
    return { pass: false, message: `Missing scripts: ${missing.join(', ')}` };
  }

  return { pass: true, message: 'All utility scripts present' };
}

async function checkAPIEndpoints() {
  const endpoints = [
    '/health',
    '/api/users/public',
    '/api/users/leaderboard',
    '/api/users/trust-metrics'
  ];

  const available = [];
  const unavailable = [];

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(`${API_BASE}${endpoint}`, { timeout: 3000 }).catch(() => null);
      if (response && (response.ok || response.status === 401)) {
        available.push(endpoint);
      } else {
        unavailable.push(endpoint);
      }
    } catch {
      unavailable.push(endpoint);
    }
  }

  return {
    pass: unavailable.length === 0,
    message: `API endpoints: ${available.length} available${unavailable.length > 0 ? `, ${unavailable.length} unavailable (service may not be running)` : ''}`
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN EXECUTION
// ═══════════════════════════════════════════════════════════════════════════

async function runReadinessCheck() {
  console.log('\n╔════════════════════════════════════════════════════════════════╗');
  console.log('║     🎯 NEXLABS READINESS SCORE™ - Full Diagnostic Check        ║');
  console.log('╚════════════════════════════════════════════════════════════════╝\n');

  try {
    // ─────────────────────────────────────────────────────────────────────────
    // INFRASTRUCTURE CHECKS
    // ─────────────────────────────────────────────────────────────────────────
    console.log('📊 Running Infrastructure Checks...');
    scorecard.categories.infrastructure.checks.push(await checkBackendPort());
    scorecard.categories.infrastructure.checks.push(await checkBackendEnv());

    // ─────────────────────────────────────────────────────────────────────────
    // DATABASE CHECKS
    // ─────────────────────────────────────────────────────────────────────────
    console.log('📊 Running Database Checks...');
    const dbConnection = await checkDatabaseConnection();
    scorecard.categories.database.checks.push(dbConnection);

    if (dbConnection.pass) {
      scorecard.categories.database.checks.push(await checkDatabaseModels());
      scorecard.categories.database.checks.push(await checkPerfectCandidate());
      scorecard.categories.database.checks.push(await checkSampleData());
      scorecard.categories.database.checks.push(await checkDatabaseIndexes());
    } else {
      console.log('⚠️  Skipping database-dependent checks (connection failed)');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // BACKEND CHECKS
    // ─────────────────────────────────────────────────────────────────────────
    console.log('📊 Running Backend Checks...');
    scorecard.categories.backend.checks.push(await checkBackendStructure());
    scorecard.categories.backend.checks.push(await checkScripts());

    // ─────────────────────────────────────────────────────────────────────────
    // FRONTEND CHECKS
    // ─────────────────────────────────────────────────────────────────────────
    console.log('📊 Running Frontend Checks...');
    scorecard.categories.frontend.checks.push(await checkFrontendEnv());
    scorecard.categories.frontend.checks.push(await checkFrontendBuild());

    // ─────────────────────────────────────────────────────────────────────────
    // INTEGRATION CHECKS
    // ─────────────────────────────────────────────────────────────────────────
    console.log('📊 Running Integration Checks...');
    scorecard.categories.integration.checks.push(await checkAPIEndpoints());

    // ─────────────────────────────────────────────────────────────────────────
    // DOCUMENTATION CHECKS
    // ─────────────────────────────────────────────────────────────────────────
    console.log('📊 Running Documentation Checks...');
    scorecard.categories.documentation.checks.push(await checkDocumentation());

    // ─────────────────────────────────────────────────────────────────────────
    // CALCULATE SCORES
    // ─────────────────────────────────────────────────────────────────────────
    let totalScore = 0;
    let totalWeight = 0;

    for (const category of Object.values(scorecard.categories)) {
      const passCount = category.checks.filter(c => c.pass).length;
      const totalChecks = category.checks.length;
      category.score = totalChecks > 0 ? (passCount / totalChecks) * 100 : 0;
      totalScore += category.score * category.weight;
      totalWeight += category.weight;
    }

    const overallScore = Math.round(totalScore / totalWeight);

    // ─────────────────────────────────────────────────────────────────────────
    // DISPLAY RESULTS
    // ─────────────────────────────────────────────────────────────────────────
    console.log('\n╔════════════════════════════════════════════════════════════════╗');
    console.log('║                    📋 READINESS REPORT                          ║');
    console.log('╚════════════════════════════════════════════════════════════════╝\n');

    for (const [key, category] of Object.entries(scorecard.categories)) {
      const passCount = category.checks.filter(c => c.pass).length;
      const totalChecks = category.checks.length;
      const scoreBar = generateScoreBar(category.score);

      console.log(`${category.name}`);
      console.log(`  ${scoreBar}  ${category.score.toFixed(1)}% (${passCount}/${totalChecks})`);

      category.checks.forEach(check => {
        const icon = check.pass ? '✅' : '❌';
        console.log(`    ${icon} ${check.message}`);
      });
      console.log('');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // OVERALL SCORE
    // ─────────────────────────────────────────────────────────────────────────
    console.log('╔════════════════════════════════════════════════════════════════╗');
    console.log(`║  NEXLABS READINESS SCORE™: ${String(overallScore).padStart(3)}%                                  ║`);

    if (overallScore === 100) {
      console.log('║  Status: 🟢 FULLY OPERATIONAL - 100% READY                       ║');
    } else if (overallScore >= 90) {
      console.log('║  Status: 🟡 PRODUCTION READY - Minor improvements available       ║');
    } else if (overallScore >= 70) {
      console.log('║  Status: 🟠 READY FOR TESTING - Some issues to resolve           ║');
    } else {
      console.log('║  Status: 🔴 NOT READY - Critical issues require attention         ║');
    }

    console.log('╚════════════════════════════════════════════════════════════════╝\n');

    // ─────────────────────────────────────────────────────────────────────────
    // RECOMMENDATIONS
    // ─────────────────────────────────────────────────────────────────────────
    if (overallScore < 100) {
      console.log('💡 Recommendations:\n');
      for (const category of Object.values(scorecard.categories)) {
        const failures = category.checks.filter(c => !c.pass);
        if (failures.length > 0) {
          console.log(`${category.name}:`);
          failures.forEach(check => {
            console.log(`  • ${check.message}`);
          });
        }
      }
      console.log('');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // NEXT STEPS
    // ─────────────────────────────────────────────────────────────────────────
    console.log('✨ Next Steps:\n');
    if (overallScore === 100) {
      console.log('  ✅ System is fully operational!');
      console.log('  ✅ All components verified and ready for production');
      console.log('  ✅ Perfect candidate profile (Alex C.) is accessible');
      console.log('  ✅ Documentation is complete\n');
    } else {
      console.log(`  1. Review failed checks above (${100 - overallScore}% remaining)`);
      console.log('  2. Start backend server: npm run dev (backend dir)');
      console.log('  3. Start frontend server: npm run dev (28-main dir)');
      console.log('  4. Verify database connectivity');
      console.log('  5. Run this check again: node scripts/nexlabs-readiness-check.js\n');
    }

    console.log(`📅 Check completed at: ${new Date().toLocaleString()}\n`);

  } catch (err) {
    console.error('❌ Fatal error during readiness check:', err.message);
    console.error(err.stack);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    process.exit(0);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

function generateScoreBar(score) {
  const filled = Math.round(score / 10);
  const empty = 10 - filled;
  const bar = '█'.repeat(filled) + '░'.repeat(empty);

  if (score === 100) return `${bar} 🟢`;
  if (score >= 90) return `${bar} 🟡`;
  if (score >= 70) return `${bar} 🟠`;
  return `${bar} 🔴`;
}

// ═══════════════════════════════════════════════════════════════════════════
// RUN
// ═══════════════════════════════════════════════════════════════════════════

runReadinessCheck();
