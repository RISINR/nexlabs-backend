const test = require('node:test');
const assert = require('node:assert/strict');

// Delete require cache so we get fresh instances
delete require.cache[require.resolve('../../services/interviewAIService')];
const service = require('../../services/interviewAIService');
const { _internal } = service;

test('Student-Centric Scoring: Beginner difficulty relaxes generic answer caps', () => {
    const beginnerProfile = _internal.buildQuestionProfile({
        questionMode: 'behavioral_experience',
        difficulty: 'beginner'
    });
    
    // Check that difficulty is mapped correctly
    assert.equal(beginnerProfile.difficulty, 'beginner');

    const flags = ['generic_answer'];
    const modeAssessment = _internal.modeSpecificAssessment(beginnerProfile, 'I worked hard on the group project in college.', flags);
    
    // Test applyQuestionCriticalScoring for beginner
    const beginnerCriticalResult = _internal.applyQuestionCriticalScoring({
        scores: { substance: 90, structure: 90, communication: 90, selfAwareness: 90 },
        scoringProfile: { quality: 90, communication: 90, personality: 90, strategicQuestioning: 0 },
        transcript: 'I worked hard on the group project in college.' // academic keyword: project
    }, flags, beginnerProfile, modeAssessment);

    // Beginner with academic keyword should bypass the critical cap or have it relaxed (not capped at 55)
    assert.equal(beginnerCriticalResult.overallScore > 55, true, `Overall score should be above 55, got ${beginnerCriticalResult.overallScore}`);
    
    // Now test standard intermediate profile
    const intermediateProfile = _internal.buildQuestionProfile({
        questionMode: 'behavioral_experience',
        difficulty: 'intermediate'
    });
    const intermediateCriticalResult = _internal.applyQuestionCriticalScoring({
        scores: { substance: 90, structure: 90, communication: 90, selfAwareness: 90 },
        scoringProfile: { quality: 90, communication: 90, personality: 90, strategicQuestioning: 0 },
        transcript: 'I worked hard with the team.'
    }, flags, intermediateProfile, modeAssessment);

    // Intermediate generic answer should be capped at 55
    assert.equal(intermediateCriticalResult.overallScore <= 55, true, `Overall score should be capped at 55, got ${intermediateCriticalResult.overallScore}`);
});

test('Student-Centric Scoring: Beginner difficulty relaxes measurable result caps', () => {
    const beginnerProfile = _internal.buildQuestionProfile({
        questionMode: 'behavioral_experience',
        difficulty: 'beginner'
    });

    const flags = ['no_measurable_impact'];
    const modeAssessment = _internal.modeSpecificAssessment(beginnerProfile, 'We finished the university assignment successfully and got a good grade.', flags);

    const beginnerResult = _internal.applyQuestionCriticalScoring({
        scores: { substance: 85, structure: 85, communication: 85, selfAwareness: 85 },
        scoringProfile: { quality: 85, communication: 85, personality: 85, strategicQuestioning: 0 },
        transcript: 'We finished the university assignment successfully and got a good grade.' // academic keywords: university, assignment, grade
    }, flags, beginnerProfile, modeAssessment);

    // Beginner with academic keywords should have result cap relaxed (up to 80 instead of 70)
    assert.ok(beginnerResult.overallScore > 70, `Beginner score should be above 70, got ${beginnerResult.overallScore}`);
});
