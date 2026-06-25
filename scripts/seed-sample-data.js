#!/usr/bin/env node

/**
 * NEXLABS Sample Data Seeder
 * Adds required sample users and data for 100% readiness
 */

require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// Import models
const User = require('../models/User');
const InterviewQuestion = require('../models/InterviewQuestion');

const DB_URL = process.env.MONGO_URI || process.env.MONGO_URL || 'mongodb://localhost:27017/interview-prep';

async function connectDB() {
  let lastError;
  
  // Try primary connection
  try {
    await mongoose.connect(DB_URL);
    console.log('✅ MongoDB connected (primary)\n');
    return;
  } catch (err) {
    lastError = err;
    console.log('⚠️  Primary connection failed, trying local MongoDB...');
  }
  
  // Try local MongoDB
  try {
    await mongoose.connect('mongodb://localhost:27017/interview-prep');
    console.log('✅ Connected to local MongoDB\n');
    return;
  } catch (localErr) {
    console.error('❌ All MongoDB connections failed');
    console.error('  Primary:', lastError.message);
    console.error('  Local:', localErr.message);
    process.exit(1);
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
  console.log('\n📴 MongoDB disconnected');
}

async function addSampleUsers() {
  console.log('👥 Adding Sample Users...\n');

  const sampleUsers = [
    {
      firstName: 'Sarah',
      lastName: 'Johnson',
      name: 'Sarah Johnson',
      displayName: 'Sarah',
      email: 'sarah@student.ac.th',
      password: 'Student123!',
      role: 'user',
      position: 'Data Scientist',
      location: 'Bangkok, TH',
      bio: 'ML enthusiast focusing on computer vision and NLP.',
      tools: ['Python', 'TensorFlow', 'Jupyter', 'SQL'],
      publicEnabled: true
    },
    {
      firstName: 'Michael',
      lastName: 'Chen',
      name: 'Michael Chen',
      displayName: 'Mike',
      email: 'michael.chen@company.com',
      password: 'User123456!',
      role: 'user',
      position: 'DevOps Engineer',
      location: 'Singapore',
      bio: 'Cloud infrastructure and container orchestration specialist.',
      tools: ['Docker', 'Kubernetes', 'AWS', 'Terraform'],
      publicEnabled: true
    },
    {
      firstName: 'Emma',
      lastName: 'Williams',
      name: 'Emma Williams',
      displayName: 'Emma',
      email: 'emma.williams@company.com',
      password: 'User123456!',
      role: 'user',
      position: 'Product Manager',
      location: 'London, UK',
      bio: 'Product strategy and user experience focused.',
      tools: ['Figma', 'Jira', 'Analytics', 'SQL'],
      publicEnabled: true
    },
    {
      firstName: 'David',
      lastName: 'Kumar',
      name: 'David Kumar',
      displayName: 'David',
      email: 'david.kumar@company.com',
      password: 'User123456!',
      role: 'user',
      position: 'QA Engineer',
      location: 'Mumbai, India',
      bio: 'Automation testing and quality assurance specialist.',
      tools: ['Selenium', 'TestNG', 'Jenkins', 'Python'],
      publicEnabled: true
    }
  ];

  for (const userData of sampleUsers) {
    try {
      const exists = await User.findOne({ email: userData.email });
      if (!exists) {
        const hashedPassword = await bcrypt.hash(userData.password, 10);
        const user = await User.create({
          ...userData,
          password: hashedPassword
        });
        console.log(`✅ Created user: ${user.name} (${user.email})`);
      } else {
        console.log(`⏭️  User already exists: ${userData.email}`);
      }
    } catch (err) {
      console.error(`❌ Failed to create ${userData.email}:`, err.message);
    }
  }
}

async function addSampleQuestions() {
  console.log('\n📝 Adding Sample Interview Questions...\n');

  const questions = [
    {
      category: 'structured',
      text: 'Tell us about your biggest professional achievement.',
      textEn: 'Tell us about your biggest professional achievement.',
      focusArea: 'behavioral',
      tier: 'medium'
    },
    {
      category: 'structured',
      text: 'How do you handle tight deadlines?',
      textEn: 'How do you handle tight deadlines?',
      focusArea: 'problemSolving',
      tier: 'medium'
    },
    {
      category: 'structured',
      text: 'Describe a time you worked effectively in a team.',
      textEn: 'Describe a time you worked effectively in a team.',
      focusArea: 'teamwork',
      tier: 'medium'
    },
    {
      category: 'structured',
      text: 'What is your professional goal for the next year?',
      textEn: 'What is your professional goal for the next year?',
      focusArea: 'intro',
      tier: 'easy'
    },
    {
      category: 'structured',
      text: 'Tell us about a failure and what you learned.',
      textEn: 'Tell us about a failure and what you learned.',
      focusArea: 'communication',
      tier: 'hard'
    }
  ];

  for (const qData of questions) {
    try {
      const exists = await InterviewQuestion.findOne({ text: qData.text });
      if (!exists) {
        const q = await InterviewQuestion.create(qData);
        console.log(`✅ Created question: ${q.text.substring(0, 40)}...`);
      } else {
        console.log(`⏭️  Question already exists: ${qData.text.substring(0, 40)}...`);
      }
    } catch (err) {
      console.error(`❌ Failed to create question:`, err.message);
    }
  }
}

async function main() {
  try {
    await connectDB();
    await addSampleUsers();
    await addSampleQuestions();
    await disconnectDB();
    console.log('\n✨ Sample data seeding complete!\n');
    process.exit(0);
  } catch (err) {
    console.error('❌ Error:', err.message);
    await disconnectDB();
    process.exit(1);
  }
}

main();
