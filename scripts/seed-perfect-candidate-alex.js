require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('../models/User');
const Resume = require('../models/Resume');
const InterviewSession = require('../models/InterviewSession');
const InterviewAnswer = require('../models/InterviewAnswer');
const InterviewQuestion = require('../models/InterviewQuestion');

const DB_URL = process.env.MONGO_URI || process.env.MONGO_URL || 'mongodb://localhost:27017/interview-prep';
const nowIso = () => new Date().toISOString();

async function connectDB() {
  try {
    await mongoose.connect(DB_URL);
    console.log('MongoDB connected');
  } catch (err) {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
  console.log('MongoDB disconnected');
}

function perfectExperience(overrides) {
  return {
    aiPolished: true,
    starQualityScore: 1.0,
    starValidatedAt: nowIso(),
    ...overrides,
  };
}

async function seedPerfectCandidate() {
  console.log('\nStarting Perfect Candidate (Alex C.) seed...\n');

  const hashedPassword = await bcrypt.hash('AlexC123!', 10);
  const fullStackSkills = [
    'React', 'Node.js', 'TypeScript', 'SQL', 'Docker',
    'Next.js', 'PostgreSQL', 'Redis', 'AWS', 'GraphQL',
    'TailwindCSS', 'Firebase', 'CI/CD', 'Prisma', 'tRPC',
    'Python', 'Go', 'Kubernetes', 'System Design', 'Team Leadership',
  ];

  const user = await User.findOneAndUpdate(
    { email: 'alex.c@nexlabs.io' },
    {
      firstName: 'Alex',
      lastName: 'Chen',
      name: 'Alex Chen',
      displayName: 'Alex C.',
      email: 'alex.c@nexlabs.io',
      password: hashedPassword,
      role: 'user',
      position: 'Senior Full-Stack Engineer',
      bio: 'Accomplished full-stack engineer with 7+ years of experience. Proven track record delivering high-impact solutions with measurable business value. Specialized in scalable architecture, team leadership, and mentoring.',
      location: 'San Francisco, CA',
      avatar: 'https://i.pravatar.cc/256?img=33',
      tools: fullStackSkills,
      publicEnabled: true,
      leaderboardOptIn: true,
    },
    { upsert: true, new: true },
  );

  const resumeData = {
    userId: user._id,
    resumeName: 'Perfect Candidate - Alex C.',
    status: 'completed',
    selectedTemplate: 'professional-sidebar',
    templateColor: '#0f172a',
    headingFont: 'Inter',
    bodyFont: 'Inter',
    sectionFontSizes: { basic: 1, education: 1, summary: 1, experience: 1, additional: 1 },
    basicInfo: {
      fullName: 'Alex Chen',
      firstName: 'Alex',
      lastName: 'Chen',
      professionalTitle: 'Senior Full-Stack Engineer',
      email: 'alex.c@nexlabs.io',
      phone: '+1-415-555-0147',
      location: 'San Francisco, CA',
      futureGoal: 'Lead architectural decisions and mentor next-generation engineers to build scalable, high-impact systems',
      profilePicture: 'https://i.pravatar.cc/256?img=33',
      photoFrameShape: 'circle',
      socialProfiles: [
        { platform: 'linkedin', username: 'alexchen-fullstack' },
        { platform: 'github', username: 'alex-chen-engineering' },
        { platform: 'portfolio', username: 'alexchen.dev' },
      ],
    },
    education: {
      university: 'Stanford University',
      degree: 'Bachelor of Science',
      major: 'Computer Science',
      graduationYear: '2016',
      gpax: '3.85',
      coursework: ['Advanced Algorithms', 'Distributed Systems', 'Software Engineering', 'Machine Learning'],
      additionalEntries: [
        {
          university: 'Stanford University',
          degree: 'Master of Science',
          major: 'Computer Science (Systems)',
          graduationYear: '2018',
          gpax: '3.92',
          coursework: ['Cloud Computing', 'Database Systems', 'Advanced Networking', 'Scalable Architecture'],
        },
      ],
    },
    professionalSummary: {
      role: 'Senior Full-Stack Engineer',
      experience: '7+ years',
      skills: fullStackSkills,
      goal: 'Lead architectural initiatives and mentor high-performing teams',
      description: 'Results-driven senior full-stack engineer with proven expertise in designing and implementing scalable cloud-native systems. Demonstrated ability to lead cross-functional teams, mentor junior engineers, and deliver transformative solutions that drive business value across React, Node.js, TypeScript, SQL, Docker, AWS, PostgreSQL, Redis, CI/CD, GraphQL, Next.js, TailwindCSS, Firebase, Prisma, and tRPC platforms. Strong communication skills with experience presenting technical concepts to executive stakeholders.',
      aiGenerated: true,
      aiGeneratedAt: new Date(),
      summaryQualityScore: 1.0,
      summaryValidatedAt: nowIso(),
    },
    experiences: [
      perfectExperience({
        id: 'exp-1',
        type: 'work',
        employmentType: 'full-time',
        title: 'Senior Full-Stack Engineer',
        organization: 'TechCorp AI',
        role: 'Technical Lead - Backend Infrastructure',
        startDate: '2022-01',
        endDate: 'Present',
        situation: 'Inherited legacy microservices architecture running on-premise with 50+ services experiencing 40% downtime annually and 6-month deployment cycles. Team of 8 engineers was demotivated and lacked clear technical direction.',
        task: 'Lead a full-stack modernization program, restore reliability, and create a repeatable delivery model for 8 engineers while maintaining business continuity for 15 product teams.',
        action: 'Led comprehensive cloud migration strategy to AWS, redesigned CI/CD pipeline using Kubernetes, implemented infrastructure-as-code practices, created ADRs, and mentored 4 junior engineers through code reviews and pair programming.',
        result: 'Reduced downtime to 99.95% SLA from 60% availability, decreased deployment time from 6 months to 15 minutes, saved $2.4M annually, increased team velocity KPI by 180%, promoted 2 junior engineers, and achieved ISO 27001 compliance for 50+ services.',
        skills: ['React', 'Node.js', 'TypeScript', 'SQL', 'Docker', 'AWS', 'Kubernetes', 'CI/CD', 'Python', 'Go'],
      }),
      perfectExperience({
        id: 'exp-2',
        type: 'project',
        projectUrl: 'https://github.com/alex-chen-engineering/realtime-analytics-platform',
        title: 'Real-time Analytics Platform',
        organization: 'TechCorp AI',
        role: 'Tech Lead - Full Stack',
        startDate: '2021-06',
        endDate: '2022-01',
        situation: 'Executive stakeholders needed real-time insights from 500M+ daily events, but the existing batch system took 24 hours to produce reports.',
        task: 'Architect and ship an end-to-end full-stack analytics platform that reduced reporting latency while supporting 15 business units and audit requirements.',
        action: 'Built a Kafka, Spark Streaming, and ClickHouse pipeline, designed a React dashboard with WebSocket updates, implemented event sourcing, and ran a 6-week training program.',
        result: 'Reduced report generation from 24 hours to 30 seconds for a 2,880x improvement, processed 500M+ events daily with 99.99% accuracy, grew adoption to 200+ daily active users across 15 business units, earned a 4.8/5 stakeholder rating, generated $1.2M in new revenue, and had zero data loss incidents over 8+ months.',
        skills: ['React', 'Node.js', 'TypeScript', 'Next.js', 'GraphQL', 'TailwindCSS', 'PostgreSQL', 'AWS'],
      }),
      perfectExperience({
        id: 'exp-3',
        type: 'work',
        employmentType: 'full-time',
        title: 'Full-Stack Engineer',
        organization: 'FinTech Innovations',
        role: 'Engineering Team Member',
        startDate: '2018-03',
        endDate: '2022-01',
        situation: 'Payment processing experienced regular incidents during peak hours, causing customers to abandon transactions at 5,000 transactions/second and 95% CPU utilization.',
        task: 'Improve payment reliability, reduce latency, and protect peak-season revenue by addressing database and service bottlenecks across the full stack.',
        action: 'Identified connection-pooling bottlenecks, implemented Redis caching, optimized N+1 SQL queries, introduced circuit breakers, and documented on-call runbooks.',
        result: 'Increased throughput from 5,000 to 50,000 transactions/second for a 10x improvement, reduced peak CPU utilization from 95% to 45%, decreased P99 latency from 800ms to 120ms, improved reliability KPI by preventing an estimated $15M in lost revenue, and reduced MTTR from 45 minutes to 8 minutes.',
        skills: ['Node.js', 'SQL', 'PostgreSQL', 'Redis', 'Docker', 'Prisma', 'Performance Optimization'],
      }),
      perfectExperience({
        id: 'exp-4',
        type: 'project',
        projectUrl: 'https://github.com/alex-chen-engineering/ml-serving-infrastructure',
        title: 'Machine Learning Model Serving Infrastructure',
        organization: 'FinTech Innovations',
        role: 'Individual Contributor',
        startDate: '2019-09',
        endDate: '2020-06',
        situation: 'ML models for fraud detection were trapped in notebooks, causing 2-week delays between model development and business deployment.',
        task: 'Build a production ML serving layer that allowed safe model rollout, live monitoring, and independent deployment by data science teams.',
        action: 'Built a FastAPI and TensorFlow Serving platform with model versioning, A/B testing, drift dashboards, and production runbooks.',
        result: 'Reduced model deployment time from 2 weeks to 2 hours, served 100M+ predictions daily with P99 latency under 50ms, improved fraud detection accuracy from 87% to 94.2%, achieved a 4.9/5 data scientist satisfaction score, prevented $8.3M in fraudulent transactions, and enabled independent deployments.',
        skills: ['Python', 'FastAPI', 'TensorFlow', 'Kubernetes', 'AWS', 'Monitoring', 'MLOps'],
      }),
      perfectExperience({
        id: 'exp-5',
        type: 'work',
        employmentType: 'full-time',
        title: 'Software Engineer II',
        organization: 'FinTech Innovations',
        role: 'Backend Developer',
        startDate: '2016-07',
        endDate: '2018-03',
        situation: 'Customer onboarding had a 45% drop-off rate at KYC verification, and manual verification took 5-7 business days.',
        task: 'Automate KYC verification, increase completion rate, and maintain compliance while scaling onboarding for a rapidly growing customer base.',
        action: 'Implemented KYC APIs, document recognition, a real-time status dashboard, compliance workflows, and A/B tested onboarding UI improvements.',
        result: 'Increased KYC completion rate from 55% to 89%, reduced verification time from 5-7 days to under 2 hours, onboarded 200K+ new customers in Q1, improved compliance KPI to 100%, generated $5.2M in incremental revenue, and maintained 100% regulatory compliance.',
        skills: ['Node.js', 'React', 'TypeScript', 'PostgreSQL', 'Firebase', 'tRPC', 'API Integration'],
      }),
    ],
    certifications: [
      { name: 'AWS Certified Solutions Architect - Professional', issuer: 'Amazon Web Services', year: '2022' },
      { name: 'AWS Certified DevOps Engineer - Professional', issuer: 'Amazon Web Services', year: '2021' },
      { name: 'Kubernetes Application Developer (CKAD)', issuer: 'Linux Foundation', year: '2021' },
    ],
    languages: [
      { name: 'English', level: 'Native' },
      { name: 'Mandarin Chinese', level: 'Fluent' },
      { name: 'Spanish', level: 'Intermediate' },
    ],
    awards: [
      { title: 'Engineering Excellence Award', issuer: 'TechCorp AI', year: '2023' },
      { title: 'Innovation Impact Award', issuer: 'TechCorp AI', year: '2022' },
      { title: 'Best Mentoring Program', issuer: 'FinTech Innovations', year: '2020' },
    ],
    interests: ['Distributed Systems', 'Mentorship', 'Developer Experience', 'Cloud Architecture'],
  };

  const resume = await Resume.findOneAndUpdate(
    { userId: user._id },
    resumeData,
    { upsert: true, new: true },
  );

  const questionDefs = [
    {
      text: 'Briefly introduce yourself - your background, education, and why you are interested in this role.',
      category: 'structured',
      focusArea: 'intro',
      tier: 'easy',
    },
    {
      text: 'Tell us about a project you are most proud of - its goal, challenges, and outcome.',
      category: 'structured',
      focusArea: 'behavioral',
      tier: 'medium',
    },
    {
      text: 'Describe a time you had a conflict in a team - how did you handle it?',
      category: 'structured',
      focusArea: 'teamwork',
      tier: 'medium',
    },
    {
      text: 'Tell us about a time you received critical feedback - how did you respond and adapt?',
      category: 'structured',
      focusArea: 'communication',
      tier: 'medium',
    },
  ];

  const questionDocs = [];
  for (const q of questionDefs) {
    const question = await InterviewQuestion.findOneAndUpdate(
      { text: q.text },
      q,
      { upsert: true, new: true },
    );
    questionDocs.push(question);
  }

  await InterviewSession.deleteMany({ userId: user._id, jobTitle: 'Senior Full-Stack Engineer' });
  await InterviewAnswer.deleteMany({ userId: user._id });

  const session = await InterviewSession.create({
    userId: user._id,
    jobTitle: 'Senior Full-Stack Engineer',
    jobDescription: 'Looking for an experienced full-stack engineer who can lead architectural decisions and mentor junior engineers.',
    language: 'en',
    difficulty: 'professional',
    status: 'completed',
    startedAt: new Date(Date.now() - 60 * 60 * 1000),
    completedAt: new Date(),
  });

  const answerTexts = [
    'I am Alex Chen, a Senior Full-Stack Engineer with 7 years of experience building scalable systems. I have Stanford BS and MS degrees in Computer Science, deep experience across React, Node.js, TypeScript, SQL, Docker, AWS, and Kubernetes, and a track record of translating architecture decisions into measurable business outcomes. At TechCorp AI I led a cloud migration that improved availability from 60% to 99.95%, reduced deployments from 6 months to 15 minutes, and saved $2.4M annually. I am interested in this role because it combines technical leadership, full-stack ownership, and mentoring engineers toward high-quality delivery.',
    'The project I am most proud of is a real-time analytics platform at TechCorp AI. Situation: executives needed live insight from 500M+ daily events, but reports took 24 hours. Task: I had to design a full-stack platform that reduced latency, preserved auditability, and enabled 15 business units. Action: I built a Kafka, Spark Streaming, and ClickHouse pipeline, delivered a React dashboard with WebSocket updates, implemented event sourcing, and trained the analytics team for 6 weeks. Result: report generation dropped from 24 hours to 30 seconds, accuracy reached 99.99%, adoption grew to 200+ daily users, the platform earned a 4.8/5 stakeholder rating, and premium analytics generated $1.2M in new revenue.',
    'A team conflict happened when backend and frontend disagreed about API orchestration. Situation: one user action required 12+ API calls, and the frontend team saw clear UX risk. Task: I needed to resolve the disagreement without weakening service boundaries. Action: I facilitated a joint workshop, mapped both teams concerns, and led a Backend-for-Frontend design that kept services independent while giving frontend a clean interface. Result: API calls fell by 92%, page load time improved by 35%, weekly architecture reviews became normal, and the relationship between the teams improved. The lesson was that strong engineering leadership means making good technical decisions in a way that increases trust.',
    'The most useful critical feedback I received was that I moved too quickly for junior engineers to learn from me. Situation: my manager told me my technical speed was intimidating teammates. Task: I needed to close the gap between my intent to help and my actual impact. Action: I held one-on-ones with junior engineers, slowed down code reviews, asked more diagnostic questions, created office hours, and invited junior engineers into technical decisions earlier. Result: 2 junior engineers were promoted within 18 months, team velocity increased by 30%, and 4 of 5 junior engineers cited mentorship as a reason for staying. I learned that technical excellence and people leadership are inseparable.',
  ];

  const answerDocs = [];
  for (const [index, questionDoc] of questionDocs.entries()) {
    const answerText = answerTexts[index];
    answerDocs.push(await InterviewAnswer.create({
      sessionId: session._id,
      userId: user._id,
      questionId: questionDoc._id.toString(),
      questionText: questionDoc.text,
      transcript: answerText,
      wordCount: answerText.split(/\s+/).length,
      diagnostics: { wpm: 150, fillerWordsCount: 0, durationMs: 120000 },
      scores: {
        substance: 100,
        structure: 100,
        communication: 100,
        selfAwareness: 100,
      },
      overallScore: 100,
      rubricExplain: {
        quality: 'Complete STAR structure with specific context, ownership, technical depth, and quantified results.',
        communication: 'Clear, concise, and confident answer with strong pacing.',
        personality: 'Strong self-awareness, mentoring mindset, and growth orientation.',
        strategicQuestioning: 'Excellent business impact framing and leadership maturity.',
      },
      scoringProfile: {
        quality: 100,
        communication: 100,
        personality: 100,
        strategicQuestioning: 100,
      },
      status: 'scored',
      feedback: 'Perfect performance across all dimensions.',
      strengths: [
        'Complete STAR method',
        'Clear quantified business impact',
        'Excellent communication',
        'Strong leadership and mentoring evidence',
      ],
      suggestions: [],
    }));
  }

  console.log(`User: ${user.name} (${user.email})`);
  console.log(`Resume: ${resume._id}`);
  console.log(`Interview Session: ${session._id}`);
  console.log(`Interview Score: ${answerDocs.reduce((sum, a) => sum + a.overallScore, 0) / answerDocs.length}/100`);
  console.log('Login: alex.c@nexlabs.io / AlexC123!');
}

async function main() {
  try {
    await connectDB();
    await seedPerfectCandidate();
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('Error:', err.message);
    console.error(err.stack);
    await disconnectDB();
    process.exit(1);
  }
}

main();
