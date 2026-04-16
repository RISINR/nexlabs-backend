require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');
const University = require('./models/Universities');
const Program = require('./models/Program');
const UniversityStudent = require('./models/UniversityStudent');
const JobDescription = require('./models/JobDescription');
const WeightMatrix = require('./models/WeightMatrix');
const BiasThreshold = require('./models/BiasThreshold');
const AIMonitorLog = require('./models/AIMonitorLog');
const AIGovernanceLog = require('./models/AIGovernanceLog');
const Chat = require('./models/Chat');
const CommunityPost = require('./models/CommunityPost');

// Sample users data
const sampleUsers = [
    {
        firstName: 'Admin',
        lastName: 'User',
        name: 'Admin User',
        displayName: 'Administrator',
        email: 'admin@nexlabs.com',
        password: 'Admin123456!',
        role: 'admin',
        position: 'System Administrator',
        avatar: 'https://avatar.placeholder.com/admin'
    },
    {
        firstName: 'John',
        lastName: 'Smith',
        name: 'John Smith',
        displayName: 'John',
        email: 'john@university.ac.th',
        password: 'University123!',
        role: 'university',
        position: 'University Administrator',
        avatar: ''
    },
    {
        firstName: 'Sarah',
        lastName: 'Johnson',
        name: 'Sarah Johnson',
        displayName: 'Sarah',
        email: 'sarah@student.ac.th',
        password: 'Student123!',
        role: 'student',
        position: 'Computer Science Student',
        avatar: 'https://i.pravatar.cc/256?img=47',
        bio: 'Full-stack learner who focuses on React and backend APIs. Looking for teammates to build useful products.',
        tools: ['React', 'Node.js', 'TypeScript', 'MongoDB'],
        location: 'Bangkok, TH',
        publicEnabled: true,
        templatePreview: '/images/templates/template-tech1.png',
        featuredResume: 'Sarah_Resume_2026',
        views: 42
    },
    {
        firstName: 'Mike',
        lastName: 'Davis',
        name: 'Mike Davis',
        displayName: 'Mike',
        email: 'mike@example.com',
        password: 'User123456!',
        role: 'user',
        position: 'Regular User',
        avatar: ''
    },
    {
        firstName: 'Emily',
        lastName: 'Brown',
        name: 'Emily Brown',
        displayName: 'Emily',
        email: 'emily@student.ac.th',
        password: 'Student123!',
        role: 'student',
        position: 'Engineering Student',
        avatar: 'https://i.pravatar.cc/256?img=48',
        bio: 'Engineering student interested in robotics and product design. Open to collaboration and hackathons.',
        tools: ['Python', 'MATLAB', 'Figma', 'C++'],
        location: 'Chiang Mai, TH',
        publicEnabled: true,
        templatePreview: '/images/templates/template-engineer1.png',
        featuredResume: 'Emily_Resume_2026',
        views: 38
    },
    {
        firstName: 'David',
        lastName: 'Wilson',
        name: 'David Wilson',
        displayName: 'David',
        email: 'david@university.ac.th',
        password: 'University123!',
        role: 'university',
        position: 'University Coordinator',
        avatar: ''
    },
    {
        firstName: 'Lisa',
        lastName: 'Chen',
        name: 'Lisa Chen',
        displayName: 'Lisa',
        email: 'lisa@example.com',
        password: 'User123456!',
        role: 'user',
        position: 'Marketing Manager',
        avatar: ''
    },
    {
        firstName: 'Robert',
        lastName: 'Garcia',
        name: 'Robert Garcia',
        displayName: 'Robert',
        email: 'robert@student.ac.th',
        password: 'Student123!',
        role: 'student',
        position: 'Business Student',
        avatar: ''
    }
];

// Sample universities data
const sampleUniversities = [
    {
        name: 'Chulalongkorn University',
        shortName: 'CU',
        description: 'Thailand\'s oldest university founded in 1917',
        location: 'Bangkok, Thailand',
        email: 'contact@chula.ac.th',
        phone: '+66-2-218-0000',
        website: 'https://www.chulalongkorn.ac.th',
        logo: 'https://www.chulalongkorn.ac.th/logo.png',
        studentCount: 32000,
        facultyCount: 2500,
        programCount: 185
    },
    {
        name: 'Mahidol University',
        shortName: 'MU',
        description: 'Leading research university in Thailand',
        location: 'Bangkok, Thailand',
        email: 'info@mahidol.ac.th',
        phone: '+66-2-441-9000',
        website: 'https://www.mahidol.ac.th',
        logo: 'https://www.mahidol.ac.th/logo.png',
        studentCount: 28000,
        facultyCount: 2000,
        programCount: 156
    },
    {
        name: 'Thammasat University',
        shortName: 'TU',
        description: 'Prestigious university known for law and social sciences',
        location: 'Bangkok, Thailand',
        email: 'admissions@tu.ac.th',
        phone: '+66-2-613-5000',
        website: 'https://www.tu.ac.th',
        logo: 'https://www.tu.ac.th/logo.png',
        studentCount: 26000,
        facultyCount: 1800,
        programCount: 142
    },
    {
        name: 'King Mongkut\'s University of Technology Thonburi',
        shortName: 'KMUTT',
        description: 'Engineering and technology-focused university',
        location: 'Bangkok, Thailand',
        email: 'admissions@kmutt.ac.th',
        phone: '+66-2-470-9000',
        website: 'https://www.kmutt.ac.th',
        logo: 'https://www.kmutt.ac.th/logo.png',
        studentCount: 18000,
        facultyCount: 1200,
        programCount: 98
    },
    {
        name: 'Chiang Mai University',
        shortName: 'CMU',
        description: 'Top northern Thailand university with strong medical and engineering programs',
        location: 'Chiang Mai, Thailand',
        email: 'admissions@cmu.ac.th',
        phone: '+66-53-943-300',
        website: 'https://www.cmu.ac.th',
        logo: 'https://www.cmu.ac.th/logo.png',
        studentCount: 37000,
        facultyCount: 2400,
        programCount: 172
    },
    {
        name: 'Kasetsart University',
        shortName: 'KU',
        description: 'Leading university in agriculture, science, and engineering',
        location: 'Bangkok, Thailand',
        email: 'admissions@ku.ac.th',
        phone: '+66-2-579-0113',
        website: 'https://www.ku.ac.th',
        logo: 'https://www.ku.ac.th/logo.png',
        studentCount: 47000,
        facultyCount: 3000,
        programCount: 220
    },
    {
        name: 'Khon Kaen University',
        shortName: 'KKU',
        description: 'Major public research university in northeastern Thailand',
        location: 'Khon Kaen, Thailand',
        email: 'admissions@kku.ac.th',
        phone: '+66-43-202-001',
        website: 'https://www.kku.ac.th',
        logo: 'https://www.kku.ac.th/logo.png',
        studentCount: 41000,
        facultyCount: 2700,
        programCount: 198
    },
    {
        name: 'Prince of Songkla University',
        shortName: 'PSU',
        description: 'Leading southern Thailand university with diverse programs',
        location: 'Songkhla, Thailand',
        email: 'admissions@psu.ac.th',
        phone: '+66-74-559-000',
        website: 'https://www.psu.ac.th',
        logo: 'https://www.psu.ac.th/logo.png',
        studentCount: 38000,
        facultyCount: 2600,
        programCount: 188
    },
    {
        name: 'Silpakorn University',
        shortName: 'SU',
        description: 'Silpakorn University with ICT-focused programs under the Faculty of Information and Communication Technology',
        location: 'Nakhon Pathom, Thailand',
        email: 'admissions@su.ac.th',
        phone: '+66-34-255-800',
        website: 'https://www.su.ac.th',
        logo: 'https://www.su.ac.th/logo.png',
        studentCount: 29000,
        facultyCount: 1800,
        programCount: 140
    }
];

// Sample programs data
const samplePrograms = [
    { universityShortName: 'CU', name: 'Bachelor of Science in Computer Science', code: 'CU-CS-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Science'] },
    { universityShortName: 'CU', name: 'Bachelor of Engineering in Electrical Engineering', code: 'CU-EE-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Engineering'] },
    { universityShortName: 'CU', name: 'Master of Science in Data Science', code: 'CU-DS-201', level: 'Master', duration: 2, faculty: ['Faculty of Science'] },

    { universityShortName: 'MU', name: 'Bachelor of Science in Biology', code: 'MU-BIO-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Science'] },
    { universityShortName: 'MU', name: 'Bachelor of Medicine', code: 'MU-MED-101', level: 'Bachelor', duration: 6, faculty: ['Faculty of Medicine'] },
    { universityShortName: 'MU', name: 'Master of Public Health', code: 'MU-PH-201', level: 'Master', duration: 2, faculty: ['Faculty of Public Health'] },

    { universityShortName: 'TU', name: 'Bachelor of Laws', code: 'TU-LAW-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Law'] },
    { universityShortName: 'TU', name: 'Bachelor of Business Administration', code: 'TU-BBA-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Commerce and Accountancy'] },
    { universityShortName: 'TU', name: 'Master of Business Administration', code: 'TU-MBA-201', level: 'Master', duration: 2, faculty: ['Faculty of Commerce and Accountancy'] },

    { universityShortName: 'KMUTT', name: 'Bachelor of Engineering in Mechanical Engineering', code: 'KMUTT-ME-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Engineering'] },
    { universityShortName: 'KMUTT', name: 'Bachelor of Engineering in Civil Engineering', code: 'KMUTT-CE-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Engineering'] },
    { universityShortName: 'KMUTT', name: 'Master of Engineering in AI and Robotics', code: 'KMUTT-AI-201', level: 'Master', duration: 2, faculty: ['Faculty of Engineering'] },

    { universityShortName: 'CMU', name: 'Bachelor of Engineering in Software Engineering', code: 'CMU-SE-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Engineering'] },
    { universityShortName: 'CMU', name: 'Bachelor of Science in Digital Innovation', code: 'CMU-DI-101', level: 'Bachelor', duration: 4, faculty: ['College of Arts, Media and Technology'] },
    { universityShortName: 'CMU', name: 'Master of Science in Cybersecurity', code: 'CMU-CY-201', level: 'Master', duration: 2, faculty: ['College of Arts, Media and Technology'] },

    { universityShortName: 'KU', name: 'Bachelor of Science in Agriculture', code: 'KU-AG-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Agriculture'] },
    { universityShortName: 'KU', name: 'Bachelor of Engineering in Computer Engineering', code: 'KU-CE-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Engineering'] },
    { universityShortName: 'KU', name: 'Master of Agribusiness Management', code: 'KU-AB-201', level: 'Master', duration: 2, faculty: ['Faculty of Economics'] },

    { universityShortName: 'KKU', name: 'Bachelor of Nursing Science', code: 'KKU-NU-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Nursing'] },
    { universityShortName: 'KKU', name: 'Bachelor of Science in Applied Statistics', code: 'KKU-AS-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Science'] },
    { universityShortName: 'KKU', name: 'Master of Logistics and Supply Chain Management', code: 'KKU-LS-201', level: 'Master', duration: 2, faculty: ['Faculty of Business Administration and Accountancy'] },

    { universityShortName: 'PSU', name: 'Bachelor of Science in Marine Science', code: 'PSU-MS-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Science'] },
    { universityShortName: 'PSU', name: 'Bachelor of Engineering in Chemical Engineering', code: 'PSU-CHE-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Engineering'] },
    { universityShortName: 'PSU', name: 'Master of Tourism and Hospitality Management', code: 'PSU-TH-201', level: 'Master', duration: 2, faculty: ['Faculty of Hospitality and Tourism'] },

    { universityShortName: 'SU', name: 'Bachelor of Science in Information and Communication Technology', code: 'SU-ICT-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Information and Communication Technology'] },
    { universityShortName: 'SU', name: 'Bachelor of Science in Information and Communication Technology (ICT) for Business', code: 'SU-DBT-101', level: 'Bachelor', duration: 4, faculty: ['Faculty of Information and Communication Technology'] },
    { universityShortName: 'SU', name: 'Master of Science in Information Technology', code: 'SU-IT-201', level: 'Master', duration: 2, faculty: ['Faculty of Information and Communication Technology'] },
];

const sampleJobDescriptions = [
    {
        jobId: 'FE_001',
        jobTitle: 'Frontend Developer',
        description: 'Build responsive web applications using React and TypeScript.',
        requiredSkills: ['React', 'TypeScript', 'JavaScript', 'CSS', 'HTML'],
        optionalSkills: ['Next.js', 'Testing', 'Performance Optimization'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'BE_001',
        jobTitle: 'Backend Developer',
        description: 'Develop secure APIs and scalable backend services.',
        requiredSkills: ['Node.js', 'Express', 'REST API', 'MongoDB', 'SQL'],
        optionalSkills: ['Docker', 'Redis', 'AWS'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'FS_001',
        jobTitle: 'Full-stack Developer',
        description: 'Deliver end-to-end features across frontend and backend systems.',
        requiredSkills: ['React', 'Node.js', 'JavaScript', 'MongoDB', 'Git'],
        optionalSkills: ['TypeScript', 'CI/CD', 'Cloud'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'DS_001',
        jobTitle: 'Data Scientist',
        description: 'Analyze datasets and build machine learning models for business insights.',
        requiredSkills: ['Python', 'Machine Learning', 'SQL', 'Statistics', 'Data Visualization'],
        optionalSkills: ['Deep Learning', 'MLOps', 'Cloud'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'DO_001',
        jobTitle: 'DevOps Engineer',
        description: 'Maintain cloud infrastructure and automate deployment pipelines.',
        requiredSkills: ['Linux', 'Docker', 'CI/CD', 'AWS', 'Kubernetes'],
        optionalSkills: ['Terraform', 'Monitoring', 'Scripting'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'UX_001',
        jobTitle: 'UI/UX Designer',
        description: 'Design intuitive digital experiences and research user needs.',
        requiredSkills: ['Figma', 'UI Design', 'UX Design', 'User Research', 'Prototyping'],
        optionalSkills: ['Wireframing', 'Design Systems', 'Accessibility'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'PM_001',
        jobTitle: 'Product Manager',
        description: 'Define product strategy, prioritize roadmap items, and coordinate delivery.',
        requiredSkills: ['Product Management', 'Roadmapping', 'Stakeholder Management', 'Agile', 'Communication'],
        optionalSkills: ['A/B Testing', 'Analytics', 'User Research'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'QA_001',
        jobTitle: 'QA Engineer',
        description: 'Validate software quality through test planning, automation, and defect tracking.',
        requiredSkills: ['Testing', 'Test Planning', 'Automation', 'Bug Reporting', 'Attention to Detail'],
        optionalSkills: ['Cypress', 'Playwright', 'Jest', 'Selenium'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'MA_001',
        jobTitle: 'Mobile Developer',
        description: 'Build mobile applications with native or cross-platform technologies.',
        requiredSkills: ['Swift', 'Kotlin', 'React Native', 'Flutter', 'Mobile UI'],
        optionalSkills: ['Firebase', 'REST API', 'App Store Optimization'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'AN_001',
        jobTitle: 'Data Analyst',
        description: 'Transform business data into insights and dashboards for decision-making.',
        requiredSkills: ['SQL', 'Excel', 'Data Analysis', 'Data Visualization', 'Statistics'],
        optionalSkills: ['Python', 'Power BI', 'Tableau'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'SE_001',
        jobTitle: 'Security Engineer',
        description: 'Protect systems through security controls, monitoring, and vulnerability management.',
        requiredSkills: ['Security', 'Threat Modeling', 'Incident Response', 'Risk Assessment', 'OWASP'],
        optionalSkills: ['SIEM', 'IAM', 'Penetration Testing'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'CL_001',
        jobTitle: 'Cloud Engineer',
        description: 'Design and maintain cloud infrastructure for scalable software delivery.',
        requiredSkills: ['AWS', 'Azure', 'GCP', 'Infrastructure as Code', 'Networking'],
        optionalSkills: ['Terraform', 'Kubernetes', 'Monitoring'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'BA_001',
        jobTitle: 'Business Analyst',
        description: 'Analyze requirements, map processes, and support business change.',
        requiredSkills: ['Business Analysis', 'Requirements Gathering', 'Documentation', 'Communication', 'Problem Solving'],
        optionalSkills: ['SQL', 'Process Mapping', 'UAT'],
        level: 'Mid',
        industry: 'Business'
    },
    {
        jobId: 'SA_001',
        jobTitle: 'Solution Architect',
        description: 'Design end-to-end technical solutions across applications and infrastructure.',
        requiredSkills: ['System Design', 'Architecture', 'Cloud', 'API Design', 'Stakeholder Management'],
        optionalSkills: ['Microservices', 'Security', 'Scalability'],
        level: 'Senior',
        industry: 'Technology'
    },
    {
        jobId: 'TW_001',
        jobTitle: 'Technical Writer',
        description: 'Create clear product documentation, guides, and technical knowledge articles.',
        requiredSkills: ['Technical Writing', 'Documentation', 'Editing', 'Research', 'Communication'],
        optionalSkills: ['API Documentation', 'UX Writing', 'Markdown'],
        level: 'Mid',
        industry: 'Technology'
    },
    {
        jobId: 'HR_001',
        jobTitle: 'HR Specialist',
        description: 'Support recruitment, onboarding, and employee engagement activities.',
        requiredSkills: ['Recruitment', 'Communication', 'Interviewing', 'Onboarding', 'HR Operations'],
        optionalSkills: ['People Analytics', 'Training', 'Policy'],
        level: 'Mid',
        industry: 'Human Resources'
    },
    {
        jobId: 'MK_001',
        jobTitle: 'Digital Marketing Specialist',
        description: 'Plan and execute digital campaigns across online channels.',
        requiredSkills: ['Digital Marketing', 'Content Marketing', 'SEO', 'Campaign Management', 'Analytics'],
        optionalSkills: ['Paid Ads', 'Social Media', 'Copywriting'],
        level: 'Mid',
        industry: 'Marketing'
    }
];

const sampleWeightMatrices = [
    {
        jobId: 'FE_001',
        version: 'v1',
        agentPromptVersion: 'resume-gap-v1',
        config: [
            { key: 'requiredSkills', weight: 0.5 },
            { key: 'optionalSkills', weight: 0.2 },
            { key: 'projects', weight: 0.2 },
            { key: 'experience', weight: 0.1 }
        ]
    },
    {
        jobId: 'BE_001',
        version: 'v1',
        agentPromptVersion: 'resume-gap-v1',
        config: [
            { key: 'requiredSkills', weight: 0.55 },
            { key: 'optionalSkills', weight: 0.15 },
            { key: 'projects', weight: 0.15 },
            { key: 'experience', weight: 0.15 }
        ]
    }
];

const sampleBiasThresholds = [
    { jobId: 'FE_001', sdThreshold: 14, deltaThreshold: 7, residualThreshold: 9, fairnessMinThreshold: 0.88, enabled: true },
    { jobId: 'BE_001', sdThreshold: 16, deltaThreshold: 8, residualThreshold: 10, fairnessMinThreshold: 0.86, enabled: true },
    { jobId: 'FS_001', sdThreshold: 15, deltaThreshold: 9, residualThreshold: 11, fairnessMinThreshold: 0.85, enabled: true },
    { jobId: 'DS_001', sdThreshold: 13, deltaThreshold: 7, residualThreshold: 9, fairnessMinThreshold: 0.89, enabled: true },
    { jobId: 'DO_001', sdThreshold: 17, deltaThreshold: 9, residualThreshold: 11, fairnessMinThreshold: 0.84, enabled: true },
    { jobId: 'UX_001', sdThreshold: 12, deltaThreshold: 6, residualThreshold: 8, fairnessMinThreshold: 0.9, enabled: true },
    { jobId: 'PM_001', sdThreshold: 14, deltaThreshold: 7, residualThreshold: 9, fairnessMinThreshold: 0.87, enabled: true },
    { jobId: 'QA_001', sdThreshold: 15, deltaThreshold: 8, residualThreshold: 10, fairnessMinThreshold: 0.86, enabled: true },
    { jobId: 'MA_001', sdThreshold: 16, deltaThreshold: 8, residualThreshold: 10, fairnessMinThreshold: 0.85, enabled: true },
    { jobId: 'AN_001', sdThreshold: 13, deltaThreshold: 7, residualThreshold: 9, fairnessMinThreshold: 0.88, enabled: true },
    { jobId: 'SE_001', sdThreshold: 15, deltaThreshold: 8, residualThreshold: 12, fairnessMinThreshold: 0.86, enabled: true },
    { jobId: 'CL_001', sdThreshold: 16, deltaThreshold: 9, residualThreshold: 11, fairnessMinThreshold: 0.85, enabled: true },
    { jobId: 'BA_001', sdThreshold: 12, deltaThreshold: 6, residualThreshold: 8, fairnessMinThreshold: 0.9, enabled: true },
    { jobId: 'SA_001', sdThreshold: 17, deltaThreshold: 10, residualThreshold: 12, fairnessMinThreshold: 0.84, enabled: true },
    { jobId: 'TW_001', sdThreshold: 11, deltaThreshold: 6, residualThreshold: 8, fairnessMinThreshold: 0.91, enabled: true },
    { jobId: 'HR_001', sdThreshold: 13, deltaThreshold: 7, residualThreshold: 9, fairnessMinThreshold: 0.89, enabled: true },
    { jobId: 'MK_001', sdThreshold: 14, deltaThreshold: 7, residualThreshold: 10, fairnessMinThreshold: 0.87, enabled: true },
];

const sampleAIMonitorLogs = [
    {
        jobId: 'FE_001',
        avgScoreByFaculty: {
            Engineering: 76,
            Science: 73,
            Business: 69
        },
        variance: 8.4,
        driftFlag: false
    },
    {
        jobId: 'BE_001',
        avgScoreByFaculty: {
            Engineering: 74,
            Science: 71,
            Business: 65
        },
        variance: 11.2,
        driftFlag: true
    }
];

const sampleAIGovernanceLogs = [
    {
        jobId: 'FE_001',
        avgScore: 74.5,
        variance: 8.4,
        fairnessIndex: 0.92,
        driftFlag: false
    },
    {
        jobId: 'BE_001',
        avgScore: 70.1,
        variance: 11.2,
        fairnessIndex: 0.87,
        driftFlag: true
    }
];

const e2eSeedPosts = [
    {
        title: '[seed-e2e] Looking for frontend collaborator',
        body: 'I am building a portfolio platform and need feedback on UX flow. Anyone interested to collaborate?',
        authorEmail: 'sarah@student.ac.th',
        commenterEmail: 'emily@student.ac.th',
        commentText: '[seed-e2e] I can help with visual direction and component cleanup.',
        likedByEmail: 'emily@student.ac.th'
    },
    {
        title: '[seed-e2e] Robotics portfolio review request',
        body: 'Sharing my robotics project write-up. Please comment on how to improve STAR bullet points.',
        authorEmail: 'emily@student.ac.th',
        commenterEmail: 'sarah@student.ac.th',
        commentText: '[seed-e2e] Great project. Add measurable outcomes in your experience section.',
        likedByEmail: 'sarah@student.ac.th'
    }
];

const e2eSeedChatMarker = '[seed-e2e-chat]';

async function seedDatabase() {
    try {
        // Connect to MongoDB
        await mongoose.connect(process.env.MONGO_URI);
        console.log('✅ MongoDB Connected');

        let createdUsersCount = 0;
        let createdUniversitiesCount = 0;
        let createdProgramsCount = 0;
        let updatedProgramsCount = 0;
        let createdStudentsCount = 0;
        let createdJobsCount = 0;
        let createdWeightMatricesCount = 0;
        let createdBiasThresholdsCount = 0;
        let createdMonitorLogsCount = 0;
        let createdGovernanceLogsCount = 0;
        let updatedUsersCount = 0;
        let createdCommunityPostsCount = 0;
        let updatedCommunityPostsCount = 0;
        let createdChatsCount = 0;
        let updatedChatsCount = 0;

        // === ADD USERS (not replacing) ===
        console.log('\n📝 Processing Users...');
        for (const userData of sampleUsers) {
            const existingUser = await User.findOne({ email: userData.email });
            
            if (!existingUser) {
                const hashedPassword = await bcrypt.hash(userData.password, 10);
                await User.create({
                    ...userData,
                    password: hashedPassword
                });
                createdUsersCount++;
                console.log(`   ✓ Created: ${userData.displayName} (${userData.email})`);
            } else {
                const profileFields = {
                    firstName: userData.firstName,
                    lastName: userData.lastName,
                    name: userData.name,
                    displayName: userData.displayName,
                    role: userData.role,
                    position: userData.position,
                    avatar: userData.avatar || '',
                    bio: userData.bio || '',
                    tools: Array.isArray(userData.tools) ? userData.tools : [],
                    location: userData.location || '',
                    publicEnabled: !!userData.publicEnabled,
                    templatePreview: userData.templatePreview || '',
                    featuredResume: userData.featuredResume || '',
                    views: typeof userData.views === 'number' ? userData.views : 0,
                };
                await User.updateOne({ _id: existingUser._id }, { $set: profileFields });
                updatedUsersCount++;
                console.log(`   ✓ Already exists: ${userData.displayName} (${userData.email})`);
            }
        }

        // === ADD UNIVERSITIES (not replacing) ===
        console.log('\n🏫 Processing Universities...');
        const universityMap = {};
        
        for (const uniData of sampleUniversities) {
            const existingUni = await University.findOne({ shortName: uniData.shortName });
            
            if (!existingUni) {
                const uni = await University.create(uniData);
                universityMap[uniData.shortName] = uni._id;
                createdUniversitiesCount++;
                console.log(`   ✓ Created: ${uniData.name}`);
            } else {
                universityMap[uniData.shortName] = existingUni._id;
                console.log(`   ✓ Already exists: ${uniData.name}`);
            }
        }

        // === ADD PROGRAMS (not replacing) ===
        console.log('\n📚 Processing Programs...');
        for (const progData of samplePrograms) {
            const { universityShortName, ...programPayload } = progData;
            const universityId = universityMap[universityShortName];
            const existingProg = await Program.findOne({ code: programPayload.code });
            
            if (!existingProg && universityId) {
                await Program.create({
                    ...programPayload,
                    universityId,
                    studentCount: Math.floor(Math.random() * 150) + 50
                });
                createdProgramsCount++;
                console.log(`   ✓ Created: ${programPayload.name} at ${universityShortName}`);
            } else if (!existingProg) {
                console.log(`   ⚠ Skipped: ${programPayload.name} (university not found)`);
            } else {
                const updates = {};
                if (existingProg.name !== programPayload.name) {
                    updates.name = programPayload.name;
                }
                if (existingProg.level !== programPayload.level) {
                    updates.level = programPayload.level;
                }
                if (existingProg.duration !== programPayload.duration) {
                    updates.duration = programPayload.duration;
                }

                const dbFaculty = Array.isArray(existingProg.faculty) ? existingProg.faculty : [];
                const seedFaculty = Array.isArray(programPayload.faculty) ? programPayload.faculty : [];
                if (JSON.stringify(dbFaculty) !== JSON.stringify(seedFaculty)) {
                    updates.faculty = seedFaculty;
                }

                if (Object.keys(updates).length > 0) {
                    await Program.updateOne({ _id: existingProg._id }, { $set: updates });
                    updatedProgramsCount++;
                    console.log(`   ↻ Updated program: ${programPayload.code}`);
                } else {
                    console.log(`   ✓ Already exists: ${programPayload.name}`);
                }
            }
        }

        // === ADD UNIVERSITY STUDENTS (not replacing) ===
        console.log('\n🎓 Processing University Students...');
        
        const studentEmails = ['sarah@student.ac.th', 'emily@student.ac.th', 'robert@student.ac.th'];
        const studentNumbers = ['60001', '60002', '60003', '60004', '60005'];
        const programs = await Program.find();

        for (let i = 0; i < studentNumbers.length; i++) {
            const studentNumber = studentNumbers[i];
            const existingStudent = await UniversityStudent.findOne({ studentNumber });

            if (!existingStudent && programs.length > 0) {
                const studentEmail = studentEmails[i % studentEmails.length];
                const user = await User.findOne({ email: studentEmail });
                const program = programs[i % programs.length];
                
                if (user) {
                    await UniversityStudent.create({
                        studentId: user._id,
                        universityId: program.universityId,
                        programId: program._id,
                        studentNumber,
                        enrollmentDate: new Date(2022, 5, 15),
                        status: 'Active',
                        gpa: (Math.random() * 1.5 + 2.5).toFixed(2),
                        major: program.name,
                    });
                    createdStudentsCount++;
                    console.log(`   ✓ Created: Student ${studentNumber} (${studentEmail})`);
                }
            } else if (existingStudent) {
                console.log(`   ✓ Already exists: Student ${studentNumber}`);
            } else {
                console.log(`   ⚠ Skipped: Student ${studentNumber} (user not found)`);
            }
        }

        // === ADD JOB DESCRIPTIONS (not replacing) ===
        console.log('\n💼 Processing Job Descriptions...');
        for (const jobData of sampleJobDescriptions) {
            const existingJob = await JobDescription.findOne({ jobId: jobData.jobId });

            if (!existingJob) {
                await JobDescription.create(jobData);
                createdJobsCount++;
                console.log(`   ✓ Created: ${jobData.jobTitle} (${jobData.jobId})`);
            } else {
                await JobDescription.updateOne(
                    { _id: existingJob._id },
                    { $set: { ...jobData, isActive: true } }
                );
                console.log(`   ↻ Updated: ${jobData.jobTitle} (${jobData.jobId})`);
            }
        }

        // === ADD WEIGHT MATRICES (upsert by jobId+version) ===
        console.log('\n⚖️ Processing Weight Matrices...');
        for (const matrix of sampleWeightMatrices) {
            const result = await WeightMatrix.updateOne(
                { jobId: matrix.jobId, version: matrix.version },
                { $set: matrix },
                { upsert: true }
            );

            if (result.upsertedCount > 0) {
                createdWeightMatricesCount++;
                console.log(`   ✓ Created matrix: ${matrix.jobId} (${matrix.version})`);
            } else {
                console.log(`   ↻ Updated matrix: ${matrix.jobId} (${matrix.version})`);
            }
        }

        // === ADD BIAS THRESHOLDS (upsert by jobId) ===
        console.log('\n🧭 Processing Bias Thresholds...');
        for (const threshold of sampleBiasThresholds) {
            const result = await BiasThreshold.updateOne(
                { jobId: threshold.jobId },
                { $set: threshold },
                { upsert: true }
            );

            if (result.upsertedCount > 0) {
                createdBiasThresholdsCount++;
                console.log(`   ✓ Created threshold: ${threshold.jobId}`);
            } else {
                console.log(`   ↻ Updated threshold: ${threshold.jobId}`);
            }
        }

        // === ADD AI MONITOR LOGS (always create for demo history) ===
        console.log('\n📈 Processing AI Monitor Logs...');
        for (const log of sampleAIMonitorLogs) {
            await AIMonitorLog.create(log);
            createdMonitorLogsCount++;
            console.log(`   ✓ Added monitor log: ${log.jobId}`);
        }

        // === ADD AI GOVERNANCE LOGS (always create for demo history) ===
        console.log('\n🛡️ Processing AI Governance Logs...');
        for (const log of sampleAIGovernanceLogs) {
            await AIGovernanceLog.create(log);
            createdGovernanceLogsCount++;
            console.log(`   ✓ Added governance log: ${log.jobId}`);
        }

        // === ADD COMMUNITY DEMO POSTS (idempotent) ===
        console.log('\n🗨️ Processing Community Demo Posts...');
        for (const postData of e2eSeedPosts) {
            const author = await User.findOne({ email: postData.authorEmail });
            const commenter = await User.findOne({ email: postData.commenterEmail });
            const likedBy = await User.findOne({ email: postData.likedByEmail });

            if (!author) {
                console.log(`   ⚠ Skipped post: author not found (${postData.authorEmail})`);
                continue;
            }

            let post = await CommunityPost.findOne({ authorId: author._id, title: postData.title });
            if (!post) {
                post = await CommunityPost.create({
                    authorId: author._id,
                    title: postData.title,
                    body: postData.body,
                    attachments: [],
                    likes: [],
                    comments: [],
                    isPublic: true,
                });
                createdCommunityPostsCount++;
                console.log(`   ✓ Created post: ${postData.title}`);
            } else {
                let changed = false;
                if (post.body !== postData.body) {
                    post.body = postData.body;
                    changed = true;
                }
                if (post.isPublic !== true) {
                    post.isPublic = true;
                    changed = true;
                }
                if (changed) {
                    await post.save();
                    updatedCommunityPostsCount++;
                }
                console.log(`   ✓ Already exists: ${postData.title}`);
            }

            if (commenter) {
                const hasComment = (post.comments || []).some(
                    (c) => String(c.authorId) === String(commenter._id) && String(c.text || '').includes('[seed-e2e]')
                );
                if (!hasComment) {
                    post.comments.push({ authorId: commenter._id, text: postData.commentText, createdAt: new Date() });
                }
            }

            if (likedBy) {
                const hasLike = (post.likes || []).some((id) => String(id) === String(likedBy._id));
                if (!hasLike) {
                    post.likes.push(likedBy._id);
                }
            }

            await post.save();
        }

        // === ADD CHAT DEMO DATA (idempotent) ===
        console.log('\n💬 Processing Chat Demo Data...');
        const sarah = await User.findOne({ email: 'sarah@student.ac.th' });
        const emily = await User.findOne({ email: 'emily@student.ac.th' });

        if (sarah && emily) {
            let convo = await Chat.findOne({ participants: { $all: [sarah._id, emily._id] } });
            if (!convo) {
                convo = await Chat.create({ participants: [sarah._id, emily._id], messages: [] });
                createdChatsCount++;
                console.log('   ✓ Created conversation: Sarah <-> Emily');
            } else {
                console.log('   ✓ Existing conversation: Sarah <-> Emily');
            }

            const hasSeedMessages = (convo.messages || []).some((m) => String(m.text || '').includes(e2eSeedChatMarker));
            if (!hasSeedMessages) {
                convo.messages.push({ sender: sarah._id, text: `${e2eSeedChatMarker} Hey Emily, can you review my public profile card?`, createdAt: new Date() });
                convo.messages.push({ sender: emily._id, text: `${e2eSeedChatMarker} Sure! I can see it in Community members now.`, createdAt: new Date() });
                await convo.save();
                updatedChatsCount++;
                console.log('   ✓ Added seed messages to Sarah <-> Emily chat');
            }
        } else {
            console.log('   ⚠ Skipped chat seed: Sarah or Emily user not found');
        }

        // === SUMMARY ===
        console.log('\n' + '='.repeat(50));
        console.log('✨ SEED OPERATION COMPLETED!\n');
        console.log('📊 Summary:');
        console.log(`   Users: ${createdUsersCount} created (existing: ${sampleUsers.length - createdUsersCount})`);
        console.log(`   Universities: ${createdUniversitiesCount} created (existing: ${sampleUniversities.length - createdUniversitiesCount})`);
        console.log(`   Programs: ${createdProgramsCount} created (existing: ${samplePrograms.length - createdProgramsCount})`);
        console.log(`   Programs: ${updatedProgramsCount} updated`);
        console.log(`   University Students: ${createdStudentsCount} created`);
        console.log(`   Job Descriptions: ${createdJobsCount} created (existing: ${sampleJobDescriptions.length - createdJobsCount})`);
        console.log(`   Weight Matrices: ${createdWeightMatricesCount} created (or updated for existing)`);
        console.log(`   Bias Thresholds: ${createdBiasThresholdsCount} created (or updated for existing)`);
        console.log(`   AI Monitor Logs: ${createdMonitorLogsCount} created`);
        console.log(`   AI Governance Logs: ${createdGovernanceLogsCount} created`);
        console.log(`   Users: ${updatedUsersCount} updated`);
        console.log(`   Community Posts: ${createdCommunityPostsCount} created`);
        console.log(`   Community Posts: ${updatedCommunityPostsCount} updated`);
        console.log(`   Chats: ${createdChatsCount} created`);
        console.log(`   Chats: ${updatedChatsCount} updated with seed messages`);
        console.log('='.repeat(50));

        console.log('\n🔐 Sample Login Credentials:');
        console.log(`
  Admin Account:
    Email: admin@nexlabs.com
    Password: Admin123456!

  University Account:
    Email: john@university.ac.th
    Password: University123!

  Student Accounts:
    Email: sarah@student.ac.th
    Email: emily@student.ac.th
    Email: robert@student.ac.th
    Password: Student123!
        `);

        console.log('✅ Database seeding completed successfully!');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error seeding database:', error.message);
        console.error(error);
        process.exit(1);
    }
}

// Run seeding
seedDatabase();
