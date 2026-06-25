require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/User');
const Resume = require('../models/Resume');
const InterviewSession = require('../models/InterviewSession');
const InterviewAnswer = require('../models/InterviewAnswer');

const MONGO = process.env.MONGO_URL || process.env.MONGO_URI || 'mongodb://localhost:27017/interview-prep';

async function main() {
  try {
    await mongoose.connect(MONGO);
    console.log('Connected to MongoDB:', MONGO);

    const email = 'alex.c@nexlabs.io';
    const user = await User.findOne({ email });
    if (!user) {
      console.log(`User with email ${email} not found. Nothing to delete.`);
      process.exit(0);
    }

    const userId = user._id;

    const resumeDel = await Resume.deleteMany({ userId });
    const sessionsDel = await InterviewSession.deleteMany({ userId });
    const answersDel = await InterviewAnswer.deleteMany({ userId });

    console.log(`Deleted resumes: ${resumeDel.deletedCount || 0}`);
    console.log(`Deleted interview sessions: ${sessionsDel.deletedCount || 0}`);
    console.log(`Deleted interview answers: ${answersDel.deletedCount || 0}`);

    process.exit(0);
  } catch (err) {
    console.error('Error during reset:', err.message || err);
    process.exit(1);
  } finally {
    try { await mongoose.disconnect(); } catch (_) {}
  }
}

main();
