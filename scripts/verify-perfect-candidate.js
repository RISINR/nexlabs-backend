// Verification script to check Alex C. profile
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Resume = require('../models/Resume');
const InterviewSession = require('../models/InterviewSession');
const InterviewAnswer = require('../models/InterviewAnswer');

const DB_URL = process.env.MONGO_URL || 'mongodb://localhost:27017/interview-prep';

async function verifyProfile() {
  try {
    await mongoose.connect(DB_URL);
    console.log('✅ Connected to MongoDB\n');

    // Check user
    const user = await User.findOne({ email: 'alex.c@nexlabs.io' });
    if (user) {
      console.log('✅ User found:');
      console.log(`   Name: ${user.name}`);
      console.log(`   Position: ${user.position}`);
      console.log(`   Tools: ${user.tools.join(', ')}`);
      console.log(`   ID: ${user._id}\n`);
    } else {
      console.log('❌ User not found\n');
      return;
    }

    // Check resume
    const resume = await Resume.findOne({ userId: user._id });
    if (resume) {
      console.log('✅ Resume found:');
      console.log(`   Title: ${resume.basicInfo?.professionalTitle || 'N/A'}`);
      const eduStr = resume.education ? `${resume.education.degree} in ${resume.education.major}` : 'N/A';
      console.log(`   Education: ${eduStr}`);
      const expCount = (Array.isArray(resume.experiences) ? resume.experiences.length : 0);
      console.log(`   Experiences: ${expCount}`);
      const certCount = (Array.isArray(resume.certifications) ? resume.certifications.length : 0);
      console.log(`   Certifications: ${certCount}`);
      console.log(`   ID: ${resume._id}\n`);
    } else {
      console.log('❌ Resume not found\n');
    }

    // Check interview session
    const session = await InterviewSession.findOne({ userId: user._id });
    if (session) {
      console.log('✅ Interview Session found:');
      console.log(`   Job Title: ${session.jobTitle}`);
      console.log(`   Status: ${session.status}`);
      console.log(`   ID: ${session._id}\n`);
    } else {
      console.log('❌ Interview session not found\n');
      return;
    }

    // Check interview answers
    const answers = await InterviewAnswer.find({ sessionId: session._id });
    if (answers.length > 0) {
      console.log(`✅ Interview Answers found: ${answers.length}`);
      answers.forEach((answer, i) => {
        console.log(`   Answer ${i + 1}: ${answer.overallScore.toFixed(2)}/100 - ${answer.questionText.substring(0, 50)}...`);
      });
      const avgScore = answers.reduce((sum, a) => sum + a.overallScore, 0) / answers.length;
      console.log(`   Average Score: ${avgScore.toFixed(2)}/100\n`);
    } else {
      console.log('❌ No interview answers found\n');
    }

    console.log('✨ Verification Complete!\n');
  } catch (err) {
    console.error('❌ Error:', err.message);
  } finally {
    await mongoose.disconnect();
  }
}

verifyProfile();
