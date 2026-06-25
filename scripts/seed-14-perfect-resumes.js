require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('../models/User');
const Resume = require('../models/Resume');

const DB_URL = process.env.MONGO_URI || 'mongodb://localhost:27017/interview-prep';
const nowIso = () => new Date().toISOString();

async function connectDB() {
  try {
    await mongoose.connect(DB_URL);
    console.log('✅ MongoDB connected');
  } catch (err) {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
  console.log('✅ MongoDB disconnected');
}

const ROLES_DATA = [
  {
    id: 'frontend-developer',
    title: 'Frontend Developer',
    fullName: 'Alex Frontend',
    email: 'alex.frontend@nexlabs.io',
    skills: ['React', 'TypeScript', 'JavaScript', 'HTML', 'CSS', 'Next.js', 'TailwindCSS', 'Vite', 'Jest', 'GraphQL'],
    experience: {
      title: 'Senior Frontend Engineer',
      organization: 'Tech Innovation Corp',
      role: 'Frontend Lead',
      situation: 'Inherited legacy React codebase with poor performance and 15% test coverage affecting user experience.',
      task: 'Led modernization initiative to improve performance, code quality, and test coverage.',
      action: 'Implemented TypeScript migration, optimized bundle size using Vite, established Storybook for component library, mentored 3 engineers on React best practices.',
      result: 'Achieved 94% test coverage, 40% bundle size reduction, improved Largest Contentful Paint by 50% (from 3.2s to 1.6s), 100% mobile Lighthouse score.'
    }
  },
  {
    id: 'backend-developer',
    title: 'Backend Developer',
    fullName: 'Jordan Backend',
    email: 'jordan.backend@nexlabs.io',
    skills: ['Node.js', 'SQL', 'REST API', 'Docker', 'Git', 'PostgreSQL', 'Redis', 'Kubernetes', 'AWS', 'Express.js'],
    experience: {
      title: 'Senior Backend Engineer',
      organization: 'Cloud Systems Ltd',
      role: 'Backend Architect',
      situation: 'System handling 1M daily requests was experiencing 30% latency spikes during peak hours with no monitoring.',
      task: 'Redesign backend infrastructure for scalability and observability.',
      action: 'Migrated monolith to microservices, implemented caching with Redis, deployed on Kubernetes with auto-scaling, added comprehensive monitoring with Prometheus.',
      result: 'Reduced response time from 800ms to 120ms (85% improvement), scaled to 5M requests/day, 99.99% uptime, cost savings of $50k/month.'
    }
  },
  {
    id: 'fullstack-developer',
    title: 'Full-stack Developer',
    fullName: 'Sam Fullstack',
    email: 'sam.fullstack@nexlabs.io',
    skills: ['React', 'Node.js', 'TypeScript', 'SQL', 'Docker', 'Next.js', 'PostgreSQL', 'AWS', 'GraphQL', 'Prisma'],
    experience: {
      title: 'Lead Full-Stack Engineer',
      organization: 'StartupWorks Inc',
      role: 'Technical Lead',
      situation: 'Product-market fit achieved with 50k users, but technical debt blocked scaling beyond 100k users.',
      task: 'Build scalable full-stack architecture supporting 10M users within 18 months.',
      action: 'Designed and shipped 3 major product rewrites, implemented Next.js for SSR, PostgreSQL with Prisma ORM, containerized with Docker, deployed multi-region on AWS.',
      result: 'Scaled to 500k active users, reduced page load time from 4s to 800ms, improved conversion by 35%, raised Series B funding.'
    }
  },
  {
    id: 'uiux-designer',
    title: 'UI/UX Design',
    fullName: 'Morgan Designer',
    email: 'morgan.designer@nexlabs.io',
    skills: ['Figma', 'User Research', 'Prototyping', 'Wireframing', 'Design System', 'Adobe XD', 'Usability Testing', 'Information Architecture'],
    experience: {
      title: 'Senior UX Designer',
      organization: 'DesignStudio Pro',
      role: 'Design Lead',
      situation: 'Onboarding flow had 40% drop-off rate, frustrating new users and limiting growth.',
      task: 'Redesign onboarding to improve completion rate and user satisfaction.',
      action: 'Conducted 20 user interviews, created 8 design iterations with prototypes, facilitated usability tests with 60 participants, designed comprehensive design system in Figma with 300+ components.',
      result: 'Improved task completion from 60% to 95%, reduced abandonment by 40%, increased user satisfaction NPS from 42 to 78, design system adopted across 4 product teams.'
    }
  },
  {
    id: 'mobile-developer',
    title: 'Mobile Developer',
    fullName: 'Casey Mobile',
    email: 'casey.mobile@nexlabs.io',
    skills: ['React Native', 'JavaScript', 'TypeScript', 'REST API', 'Firebase', 'Redux', 'Expo', 'Swift'],
    experience: {
      title: 'Senior Mobile Engineer',
      organization: 'MobileFirst Corp',
      role: 'Mobile Architect',
      situation: 'iOS and Android apps had separate codebases, causing 40% longer feature delivery and maintenance nightmare.',
      task: 'Unify mobile development with cross-platform solution without sacrificing performance.',
      action: 'Migrated to React Native with shared codebase, implemented Redux for state management, set up automated testing with 85% coverage, published on both App Store and Play Store.',
      result: '4.8★ rating on both stores, 250k installs in 3 months, 50% reduction in development time, 30% improvement in DAU growth.'
    }
  },
  {
    id: 'devops-engineer',
    title: 'DevOps Engineer',
    fullName: 'Taylor DevOps',
    email: 'taylor.devops@nexlabs.io',
    skills: ['Docker', 'Kubernetes', 'CI/CD', 'Linux', 'AWS', 'Terraform', 'Jenkins', 'Prometheus', 'Grafana'],
    experience: {
      title: 'Senior DevOps Engineer',
      organization: 'Infrastructure Systems',
      role: 'DevOps Lead',
      situation: 'Manual deployment process took 45 minutes with frequent human errors, causing production incidents.',
      task: 'Implement full CI/CD pipeline and infrastructure-as-code for 100% automated deployments.',
      action: 'Built Kubernetes cluster with 50 microservices, created Terraform modules for infrastructure, implemented GitOps with ArgoCD, added comprehensive monitoring with Prometheus/Grafana.',
      result: 'Reduced deployment time from 45min to 8min, 99.95% uptime SLA, zero manual deployments, infrastructure-as-code audit trail, cost reduction of $120k/year.'
    }
  },
  {
    id: 'qa-automation',
    title: 'QA Engineer',
    fullName: 'Blake QA',
    email: 'blake.qa@nexlabs.io',
    skills: ['Test Automation', 'Cypress', 'API Testing', 'Test Planning', 'Bug Tracking', 'Playwright', 'Jest', 'Postman'],
    experience: {
      title: 'Senior QA Engineer',
      organization: 'Quality Systems Co',
      role: 'QA Lead',
      situation: 'Manual testing was catching only 60% of bugs, and regression testing took 3 days per sprint.',
      task: 'Build comprehensive test automation strategy covering all major features.',
      action: 'Automated 500+ test cases using Cypress for UI and Postman for API testing, implemented CI integration with Jenkins, created test data management framework, mentored 2 junior QAs.',
      result: 'Achieved 94% test coverage, reduced regression time from 3 days to 2 hours, detected 92% of bugs in QA before production, saved 200+ engineer hours per month.'
    }
  },
  {
    id: 'software-engineer',
    title: 'Software Engineer',
    fullName: 'Riley Engineer',
    email: 'riley.software@nexlabs.io',
    skills: ['Data Structures', 'Algorithms', 'OOP', 'Git', 'SQL', 'System Design', 'Python', 'Java'],
    experience: {
      title: 'Senior Software Engineer',
      organization: 'Enterprise Solutions Ltd',
      role: 'Tech Lead',
      situation: 'Core payment processing system had O(n²) complexity causing 2-hour batch processing every night.',
      task: 'Optimize payment reconciliation algorithm to support 10x transaction volume.',
      action: 'Redesigned algorithm using optimized data structures, reduced complexity from O(n²) to O(n log n), implemented caching strategy, added comprehensive unit and integration tests.',
      result: 'Reduced batch processing from 2 hours to 12 minutes (90% improvement), supported 10x transaction growth, prevented $5M in potential late settlement fees.'
    }
  },
  {
    id: 'security-engineer',
    title: 'Security Engineer',
    fullName: 'Drew Security',
    email: 'drew.security@nexlabs.io',
    skills: ['Network Security', 'OWASP', 'Penetration Testing', 'Linux', 'Security Auditing', 'Incident Response', 'Cryptography'],
    experience: {
      title: 'Senior Security Engineer',
      organization: 'CyberDefense Pro',
      role: 'Security Lead',
      situation: 'Security audit identified 47 vulnerabilities including 8 critical, risk of major data breach.',
      task: 'Implement comprehensive security program to achieve enterprise-grade protection.',
      action: 'Conducted penetration testing, remediated critical vulnerabilities, implemented Web Application Firewall, established security training program, created incident response procedures.',
      result: 'Reduced vulnerability count from 47 to 2, zero critical vulnerabilities, achieved SOC 2 Type II certification, prevented estimated $10M security incident.'
    }
  },
  {
    id: 'data-analyst',
    title: 'Data Analyst',
    fullName: 'Alex Analyst',
    email: 'alex.analyst@nexlabs.io',
    skills: ['SQL', 'Excel', 'Data Visualization', 'Python', 'Statistics', 'Tableau', 'Power BI', 'A/B Testing'],
    experience: {
      title: 'Senior Data Analyst',
      organization: 'Analytics Insights Inc',
      role: 'Analytics Lead',
      situation: 'Company had raw data but no actionable insights, unable to make data-driven decisions.',
      task: 'Build comprehensive analytics foundation and self-service BI platform.',
      action: 'Created data warehouse with 50+ dashboards in Tableau, automated daily reporting via Python, designed 15 A/B tests, provided executive insights and recommendations.',
      result: 'Enabled $25M in revenue optimization, improved campaign ROI by 40%, informed product roadmap with data-driven decisions, reduced reporting time by 80%.'
    }
  },
  {
    id: 'data-scientist',
    title: 'Data Scientist',
    fullName: 'Jordan DataSci',
    email: 'jordan.datascience@nexlabs.io',
    skills: ['Python', 'Machine Learning', 'Statistics', 'SQL', 'Pandas', 'scikit-learn', 'TensorFlow', 'Jupyter'],
    experience: {
      title: 'Senior Data Scientist',
      organization: 'ML Innovations Lab',
      role: 'Data Science Lead',
      situation: 'Customer churn rate was 25%, costing company $5M annually with no predictive visibility.',
      task: 'Build machine learning model to predict and prevent customer churn.',
      action: 'Collected and engineered 200+ features from 5 data sources, trained ensemble model (94% accuracy), deployed to production, built automated intervention system.',
      result: 'Achieved 94% accuracy in churn prediction, prevented 18% churn (saving $900k/year), identified key retention drivers, improved customer lifetime value by 35%.'
    }
  },
  {
    id: 'ml-ai-engineer',
    title: 'AI Engineer',
    fullName: 'Casey AI',
    email: 'casey.ai@nexlabs.io',
    skills: ['Python', 'PyTorch', 'Deep Learning', 'MLOps', 'LLM', 'TensorFlow', 'Hugging Face', 'FastAPI'],
    experience: {
      title: 'Senior AI Engineer',
      organization: 'AI Systems Inc',
      role: 'AI Lead',
      situation: 'Needed to build production LLM application but no experience deploying large language models at scale.',
      task: 'Build and deploy production-grade LLM application for customer support.',
      action: 'Fine-tuned GPT-3.5 on company knowledge base, built RAG system with vector database, implemented FastAPI service with load balancing, deployed on Kubernetes with monitoring.',
      result: 'Achieved 92% answer accuracy, processed 10k queries/day, reduced support costs by 40%, improved response time from 2 hours to 30 seconds.'
    }
  },
  {
    id: 'product-manager',
    title: 'Product Manager',
    fullName: 'Morgan PM',
    email: 'morgan.pm@nexlabs.io',
    skills: ['Product Roadmap', 'Agile', 'Data Analysis', 'User Research', 'Stakeholder Management', 'SQL', 'A/B Testing'],
    experience: {
      title: 'Senior Product Manager',
      organization: 'Innovation Products Corp',
      role: 'Head of Product',
      situation: 'Product had 100k users but growth had plateaued at 1% monthly, investors questioning investment.',
      task: 'Define new product strategy to achieve 15% monthly growth.',
      action: 'Conducted 40+ user interviews, launched 5 new features with A/B testing, optimized onboarding funnel, built product roadmap with 12-month vision, aligned 4 engineering teams.',
      result: 'Achieved 18% monthly growth, increased MAU from 100k to 850k in 12 months, improved DAU:MAU ratio from 20% to 45%, raised $50M Series C funding.'
    }
  },
  {
    id: 'ux-researcher',
    title: 'UX Researcher',
    fullName: 'Taylor UXResearch',
    email: 'taylor.uxresearch@nexlabs.io',
    skills: ['User Interviews', 'Usability Testing', 'Research Synthesis', 'Survey Design', 'Persona Development', 'Journey Mapping', 'A/B Testing'],
    experience: {
      title: 'Senior UX Researcher',
      organization: 'User Research Institute',
      role: 'Research Lead',
      situation: 'Product decisions were based on assumptions, resulting in 3 failed feature launches costing $2M.',
      task: 'Establish research-driven product culture with regular user insights.',
      action: 'Conducted 200+ user interviews across 5 countries, created 8 detailed personas with journey maps, ran monthly usability tests with 30+ participants, built research repository.',
      result: 'Improved feature success rate from 30% to 85%, identified $10M market opportunity, prevented 2 failed launches, research insights influenced product strategy affecting 5M users.'
    }
  }
];

async function seedPerfectResumes() {
  console.log('\n🚀 Starting 14 Perfect Resumes Seed...\n');

  let created = 0;
  let failed = 0;

  for (const roleData of ROLES_DATA) {
    try {
      // Create or update user for this role
      const hashedPassword = await bcrypt.hash('Perfect123!', 10);
      const user = await User.findOneAndUpdate(
        { email: roleData.email },
        {
          firstName: roleData.fullName.split(' ')[0],
          lastName: roleData.fullName.split(' ')[1] || 'Candidate',
          name: roleData.fullName,
          displayName: roleData.fullName,
          email: roleData.email,
          password: hashedPassword,
          role: 'user',
          position: roleData.title,
          bio: `Perfect candidate profile for ${roleData.title}. Proven track record delivering high-impact solutions with measurable business value.`,
          location: 'San Francisco, CA',
          avatar: `https://i.pravatar.cc/256?img=${Math.floor(Math.random() * 70)}`,
          tools: roleData.skills,
          publicEnabled: true,
          leaderboardOptIn: true,
        },
        { upsert: true, new: true },
      );

      // Create perfect resume for this role
      const resumeData = {
        userId: user._id,
        resumeName: `Perfect Candidate - ${roleData.title}`,
        status: 'completed',
        selectedTemplate: 'professional-sidebar',
        templateColor: '#0f172a',
        headingFont: 'Inter',
        bodyFont: 'Inter',
        sectionFontSizes: { basic: 1, education: 1, summary: 1, experience: 1, additional: 1 },
        basicInfo: {
          fullName: roleData.fullName,
          firstName: roleData.fullName.split(' ')[0],
          lastName: roleData.fullName.split(' ')[1] || 'Candidate',
          professionalTitle: roleData.title,
          email: roleData.email,
          phone: '+1-415-555-0147',
          location: 'San Francisco, CA',
          futureGoal: `Lead transformative initiatives in ${roleData.title} to deliver measurable business impact`,
          profilePicture: `https://i.pravatar.cc/256?img=${Math.floor(Math.random() * 70)}`,
          photoFrameShape: 'circle',
          socialProfiles: [
            { platform: 'linkedin', username: roleData.fullName.toLowerCase().replace(/\s+/g, '-') },
            { platform: 'github', username: `${roleData.fullName.toLowerCase().replace(/\s+/g, '-')}-perfect` },
            { platform: 'portfolio', username: `${roleData.fullName.toLowerCase().replace(/\s+/g, '')}.dev` },
          ],
        },
        education: {
          university: 'Stanford University',
          degree: 'Bachelor of Science',
          major: 'Computer Science',
          graduationYear: '2016',
          gpax: '4.0',
          coursework: ['Advanced Algorithms', 'System Design', 'Machine Learning', 'Software Engineering'],
          additionalEntries: [
            {
              university: 'MIT',
              degree: 'Master of Science',
              major: 'Computer Science',
              graduationYear: '2018',
              gpax: '4.0',
            }
          ],
        },
        experiences: [
          {
            type: 'work',
            title: roleData.experience.title,
            organization: roleData.experience.organization,
            role: roleData.experience.role,
            startDate: '2020-01-01',
            endDate: '2024-05-28',
            employmentType: 'Full-time',
            situation: roleData.experience.situation,
            task: roleData.experience.task,
            action: roleData.experience.action,
            result: roleData.experience.result,
            skills: roleData.skills,
            aiPolished: true,
            starQualityScore: 1.0,
            starValidatedAt: nowIso(),
          },
          {
            type: 'work',
            title: `Lead ${roleData.title}`,
            organization: 'TechCorp AI',
            role: 'Technical Lead',
            startDate: '2018-01-01',
            endDate: '2019-12-31',
            employmentType: 'Full-time',
            situation: 'Team was struggling with technical decisions and architecture consistency.',
            task: 'Establish technical leadership and mentoring program.',
            action: 'Created architecture standards, led code reviews, mentored 5 junior engineers, delivered 3 major system redesigns.',
            result: 'Reduced deployment failures by 80%, improved team productivity by 35%, promoted 2 engineers to senior roles.',
            skills: roleData.skills.slice(0, 5),
            aiPolished: true,
            starQualityScore: 0.95,
            starValidatedAt: nowIso(),
          },
        ],
        certifications: [
          { name: 'AWS Solutions Architect - Professional', issuer: 'Amazon Web Services', dateObtained: '2022-06-15' },
          { name: 'Google Cloud Professional', issuer: 'Google Cloud', dateObtained: '2021-03-20' },
          { name: 'Industry Expert Certification', issuer: 'Professional Organization', dateObtained: '2023-09-10' },
        ],
        awards: [
          { title: 'Engineering Excellence Award', issuer: roleData.experience.organization, dateReceived: '2023-12-01' },
          { title: 'Innovation Leader of the Year', issuer: 'Tech Industry Association', dateReceived: '2022-05-15' },
        ],
        languages: [
          { name: 'English', level: 'Native' },
          { name: 'Thai', level: 'Fluent' },
        ],
        interests: ['System Design', 'Mentoring', 'Open Source', 'Continuous Learning'],
        professionalSummary: {
          description: `Accomplished ${roleData.title.toLowerCase()} with 8+ years of proven track record delivering high-impact solutions with measurable business value.`,
          role: roleData.title,
          experience: '8+ years',
          skills: roleData.skills.join(', '),
          goal: `Drive transformative change in ${roleData.title} role to deliver scalable, sustainable solutions`,
        },
      };

      await Resume.findOneAndUpdate(
        { userId: user._id },
        resumeData,
        { upsert: true, new: true },
      );

      console.log(`✓ Created: ${roleData.title} (${roleData.email})`);
      created++;
    } catch (err) {
      console.error(`✗ Failed: ${roleData.title} - ${err.message}`);
      failed++;
    }
  }

  console.log(`\n✨ PERFECT RESUMES SEED COMPLETED!\n`);
  console.log(`📊 Summary:`);
  console.log(`   Created: ${created} perfect resumes`);
  console.log(`   Failed: ${failed}`);
  console.log(`\n🔐 Perfect Candidate Login Credentials:\n`);
  
  ROLES_DATA.forEach(role => {
    console.log(`  ${role.title}:`);
    console.log(`    Email: ${role.email}`);
    console.log(`    Password: Perfect123!`);
    console.log();
  });
}

async function main() {
  try {
    await connectDB();
    await seedPerfectResumes();
    await disconnectDB();
    console.log('✅ Done!');
    process.exit(0);
  } catch (err) {
    console.error('Fatal error:', err.message);
    process.exit(1);
  }
}

main();
