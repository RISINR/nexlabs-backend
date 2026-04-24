#!/usr/bin/env node

const axios = require('axios');

function parseArg(name) {
  const prefix = `--${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : '';
}

function normalizeBase(base) {
  return String(base || '').trim().replace(/\/$/, '');
}

function printResult(label, status, ok, details) {
  const icon = ok ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${label} | status=${status} | ${details}`);
}

async function requestJson(baseURL, path, options = {}) {
  const url = `${baseURL}${path}`;
  const response = await axios({
    url,
    method: options.method || 'GET',
    headers: options.headers || {},
    data: options.data,
    timeout: Number(process.env.HC_TIMEOUT_MS || 15000),
    validateStatus: () => true,
  });
  return response;
}

async function main() {
  const baseURL = normalizeBase(
    parseArg('base') || process.env.API_BASE || process.env.VITE_API_URL || 'http://localhost:5000'
  );
  const faculty = encodeURIComponent(process.env.HC_FACULTY || 'Information & Communication Technology (ICT)');
  const months = Number(process.env.HC_MONTHS || 5);
  const loginEmail = process.env.HC_EMAIL || '';
  const loginPassword = process.env.HC_PASSWORD || '';

  if (!baseURL) {
    console.error('[FAIL] Missing base URL. Provide --base=<url> or API_BASE/VITE_API_URL env.');
    process.exit(2);
  }

  console.log(`University endpoint health check against: ${baseURL}`);

  const failures = [];

  // 1) Public universities endpoint
  try {
    const res = await requestJson(baseURL, '/api/universities');
    const ok = res.status === 200 && res.data && res.data.success === true && Array.isArray(res.data.data);
    const count = Array.isArray(res.data?.data) ? res.data.data.length : 0;
    printResult('/api/universities', res.status, ok, `count=${count}`);
    if (!ok) failures.push('/api/universities');
  } catch (error) {
    printResult('/api/universities', 'ERR', false, error.message || 'request failed');
    failures.push('/api/universities');
  }

  // 2) Public programs endpoint
  try {
    const res = await requestJson(baseURL, '/api/programs');
    const ok = res.status === 200 && res.data && res.data.success === true && Array.isArray(res.data.data);
    const count = Array.isArray(res.data?.data) ? res.data.data.length : 0;
    const fallback = res.data?.meta?.fallback;
    printResult('/api/programs', res.status, ok, `count=${count}; fallback=${fallback === undefined ? 'n/a' : String(fallback)}`);
    if (!ok) failures.push('/api/programs');
  } catch (error) {
    printResult('/api/programs', 'ERR', false, error.message || 'request failed');
    failures.push('/api/programs');
  }

  // 3) Protected faculty dashboard without token should return 401
  const dashboardPath = `/api/university/faculty-dashboard?faculty=${faculty}&months=${months}`;
  try {
    const res = await requestJson(baseURL, dashboardPath);
    const ok = res.status === 401;
    printResult('/api/university/faculty-dashboard (no token)', res.status, ok, ok ? 'unauthorized as expected' : 'unexpected status');
    if (!ok) failures.push('/api/university/faculty-dashboard (no token)');
  } catch (error) {
    printResult('/api/university/faculty-dashboard (no token)', 'ERR', false, error.message || 'request failed');
    failures.push('/api/university/faculty-dashboard (no token)');
  }

  // Optional: verify authenticated dashboard path (requires valid creds)
  if (loginEmail && loginPassword) {
    try {
      const login = await requestJson(baseURL, '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        data: { email: loginEmail, password: loginPassword },
      });

      if (login.status !== 200 || !login.data?.token) {
        printResult('/api/auth/login', login.status, false, 'login failed or missing token');
        failures.push('/api/auth/login');
      } else {
        printResult('/api/auth/login', login.status, true, `tokenLength=${String(login.data.token).length}`);
        const dashboard = await requestJson(baseURL, dashboardPath, {
          headers: { Authorization: `Bearer ${login.data.token}` },
        });
        const ok = dashboard.status === 200 && dashboard.data?.success === true && dashboard.data?.data?.summary;
        const summary = dashboard.data?.data?.summary || {};
        printResult(
          '/api/university/faculty-dashboard (with token)',
          dashboard.status,
          Boolean(ok),
          `studentsTotal=${summary.studentsTotal ?? 'n/a'}; studentsAssessed=${summary.studentsAssessed ?? 'n/a'}`
        );
        if (!ok) failures.push('/api/university/faculty-dashboard (with token)');
      }
    } catch (error) {
      printResult('/api/auth/login + dashboard', 'ERR', false, error.message || 'request failed');
      failures.push('/api/auth/login + dashboard');
    }
  } else {
    console.log('[INFO] Skipping authenticated dashboard check (set HC_EMAIL and HC_PASSWORD to enable).');
  }

  if (failures.length) {
    console.error(`\nHealth check failed (${failures.length}): ${failures.join(', ')}`);
    process.exit(1);
  }

  console.log('\nHealth check passed.');
}

main().catch((error) => {
  console.error('Unhandled health check error:', error.message || error);
  process.exit(1);
});
