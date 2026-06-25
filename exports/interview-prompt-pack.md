# Interview Prompt Pack (Short)

## What to present (2–3 prompts)

### 1) Core scoring prompt (audio)
- Prompt ID: `interview.analyze-audio`
- Purpose: Transcribe + score one interview answer using HR-anchored rubric; returns scores, evidence, and probe suggestion.
- Used in: interview audio scoring flow.
- Source: backend/services/interviewAIService.js (~290-380)
- Inputs (example): question, transcript, durationMs, jobTitle, isStructured
- Output (summary): transcript, 4 scores, evidence per dimension, overallScore, feedback, strengths/suggestions, probe

### 2) Core scoring prompt (runtime)
- Prompt ID: `interview.analyze-answer`
- Purpose: Unified prompt for text/audio answer scoring (runtime inline prompt).
- Used in: analyzeAudioAnswer + analyzeTextAnswer.
- Source: backend/services/interviewAIService.js (~352-470)
- Inputs (example): question, transcript, durationMs, jobTitle, resumeContext, language, profile, isAudio
- Output (summary): scores, evidence, feedback, probe

### 3) Final report prompt
- Prompt ID: `interview.final-report`
- Purpose: Summarize the entire session using precomputed averages (no new scoring).
- Used in: generateFinalReport.
- Source: backend/services/interviewAIService.js (~494-560)
- Inputs (example): jobTitle, questionsTotal, questionsAnswered, avgOverall, avgCategoryScores, transcript
- Output (summary): strengths, weaknesses, improvementPlan, summary

## One-slide story
- Input: interview question + answer transcript
- Processing: HR rubric scoring + evidence + cap rules
- Output: per-answer coaching + final session report

```mermaid
flowchart LR
  Q[Question + Answer] --> P1[interview.analyze-audio or interview.analyze-answer]
  P1 --> S[Scores + Evidence + Probe]
  S --> A[Aggregated Averages]
  A --> P2[interview.final-report]
  P2 --> R[Final Coaching Report]
```

## Presenter notes (short)
- We do not let the model invent scores. Scores are rubric-based and averaged deterministically.
- The prompt includes explicit HR sources and scoring anchors for transparency.
- The final report is prose-only and relies on computed metrics.
