# DB Evolution Notes (Based on Your Design)

เอกสารนี้ map ระหว่างโครงที่คุณออกแบบกับของที่มีในระบบปัจจุบัน และแนวทางพัฒนาต่อแบบ incremental

## 1) What is implemented now

### Core user layer
- Existing: users, universities, programs, universitystudents
- Already aligns with your `users` as central identity + role-based platform access

### Resume + AI analysis layer
- Added/used: jobdescriptions (acts like job_roles v1), resumeanalyses (acts like resumes+analysis snapshot)
- `resumeanalyses` now stores:
  - pipelineSteps (step-level trace)
  - finalOutput (score + gaps + recommendations)
  - resumeDetails (contact/text stats/previews)
  - validation + aiUsage metadata

### Audit layer
- Added: `userlogs`
- Logs include:
  - request lifecycle (`resume_analysis_requested`, `..._completed`, `..._failed`, `..._rejected`)
  - step-level entries (`resume_pipeline_step`)
  - aiTokensUsed + aiCostEstimate
- TTL index on `createdAt` to auto-clean old logs

### AI infrastructure prep
- Added skeleton collections:
  - `aicaches` (input-hash cache + TTL)
  - `weightmatrices` (versioned scoring config)
  - `aimonitorlogs` (drift/performance monitoring)
  - `aigovernancelogs` (fairness/governance tracking)

## 2) Admin dashboard data now available

Endpoint:
- `GET /api/ai/admin/audit-dashboard?days=7`

Returns:
- summary: total logs, total tokens, total cost
- topActions: most frequent audit actions
- stepBreakdown: each step count, avgDurationMs, errorCount
- analysisStats: total analyses, avg score, failed count

## 3) Mapping to your target architecture

### Your `job_roles`
- Current equivalent: `jobdescriptions`
- Next step:
  - add fields: `promptConfig`, `keywords`, `questions`, `agentVersion`
  - optionally rename model to `JobRole` later if needed

### Your `resumes`
- Current equivalent: `resumeanalyses`
- Next step:
  - split into `resumes` (builder data) and `resume_analyses` (analysis history)
  - keep `resumeanalyses` as backward-compatible view during migration

### Your `interviews`
- Current: not fully integrated in this pass
- Next step:
  - use `resumeId` + denormalized `userId` exactly as you proposed

### Your `ai_cache`
- Current model ready, not wired into pipeline yet
- Next step:
  - hash inputs at extraction/summary step and short-circuit repeated calls

## 4) Recommended phased migration path

1. Phase A (low-risk)
- Extend `jobdescriptions` schema to include prompt/keyword/question sets
- Start writing weight matrix version to every analysis

2. Phase B (medium)
- Add `resumes` collection for builder documents
- Link `resumeanalyses.resumeId`

3. Phase C (advanced)
- Enable `aicaches` in costly AI steps
- Add nightly jobs to write `aimonitorlogs` + `aigovernancelogs`

4. Phase D (governance)
- Build admin pages for drift/fairness and threshold alerts

## 5) Suggested indexes

- userlogs: `{ userId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`
- resumeanalyses: `{ userId: 1, createdAt: -1 }`, `{ jobIds: 1, createdAt: -1 }`
- jobdescriptions: `{ jobId: 1 } unique, `{ isActive: 1, jobTitle: 1 }`
- weightmatrices: `{ jobId: 1, version: 1 } unique

## 6) Note on naming

Mongo actually stores lowercase pluralized collection names. Current model names are kept code-friendly and can be aliased during migration to avoid breaking APIs.
