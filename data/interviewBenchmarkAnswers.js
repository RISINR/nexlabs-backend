const INTERVIEW_BENCHMARKS = [
    {
        questionMode: 'technical',
        coreMetric: 'quality',
        question: 'Explain when you would use database transactions.',
        answers: {
            strong: {
                expectedBand: [80, 95],
                transcript: 'I would use a transaction when multiple writes must succeed or fail together, such as creating an order, deducting inventory, and recording payment. The ACID properties matter because partial updates can corrupt business state. I would also consider isolation level, lock duration, retry behavior, and performance cost. Success would be measured by zero inconsistent orders, stable error rate, and acceptable p95 latency.',
            },
            average: {
                expectedBand: [55, 75],
                transcript: 'Transactions are useful when we need to update more than one table at the same time. For example, an order should update the order and payment together. They make data safer, but I would still need to check performance.',
            },
            weak: {
                expectedBand: [0, 40],
                transcript: 'I have heard of transactions but I do not remember the details. I would search for an example and try to apply it.',
            },
        },
    },
    {
        questionMode: 'behavioral_experience',
        coreMetric: 'experienceStructure + measurableResult',
        question: 'Tell me about a project where your work improved results.',
        answers: {
            strong: {
                expectedBand: [78, 92],
                transcript: 'In my internship, the signup page had many drop-offs. I was responsible for analyzing the flow and improving the frontend. I reviewed analytics, simplified two form steps, added clearer validation, and tested the change with the team. After launch, completion rate improved from 62% to 74% over two weeks.',
            },
            average: {
                expectedBand: [50, 70],
                transcript: 'I worked on a signup page and helped make it easier to use. I changed the layout and validation. The team liked the result, but I did not measure it clearly.',
            },
            weak: {
                expectedBand: [0, 45],
                transcript: 'I have done several projects and usually try my best. Most of them were successful and I learned a lot.',
            },
        },
    },
    {
        questionMode: 'growth_mindset',
        coreMetric: 'growthBehavior',
        question: 'Describe a mistake and what you changed afterward.',
        answers: {
            strong: {
                expectedBand: [78, 92],
                transcript: 'I underestimated a task and told the team too late. I owned the mistake, explained the risk, and split the remaining work into must-have and nice-to-have items. After that I started adding uncertainty notes and buffer to estimates. The next sprint had fewer last-minute changes.',
            },
            average: {
                expectedBand: [50, 70],
                transcript: 'I once estimated a task too low. I talked with the team and tried to be more careful next time. It improved somewhat, but I did not track the result.',
            },
            weak: {
                expectedBand: [0, 45],
                transcript: 'The project was delayed because other people gave information late. I just did my part and waited for them to fix it.',
            },
        },
    },
    {
        questionMode: 'company_understanding',
        coreMetric: 'motivationFit + roleUnderstanding',
        question: 'Why are you interested in this role?',
        answers: {
            strong: {
                expectedBand: [75, 90],
                transcript: 'This role fits my interest in turning user problems into measurable product improvements. I understand the team needs someone who can connect execution with business goals. In the first 90 days I would learn the product context, identify one high-impact pain point, and contribute a measurable improvement.',
            },
            average: {
                expectedBand: [45, 68],
                transcript: 'I am interested because the role matches my skills and I want to gain experience. I think I can learn from the team and help with the work.',
            },
            weak: {
                expectedBand: [0, 40],
                transcript: 'I applied because I want a job and the company seems okay.',
            },
        },
    },
];

module.exports = { INTERVIEW_BENCHMARKS };
