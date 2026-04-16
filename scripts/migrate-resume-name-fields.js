require('dotenv').config();
const mongoose = require('mongoose');
const Resume = require('../models/Resume');
const { splitNameFromFullName } = require('../services/resumeDataUtils');

async function run() {
  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/nexlabs';

  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB');

  const query = {
    'basicInfo.fullName': { $type: 'string', $ne: '' },
    $or: [
      { 'basicInfo.firstName': { $exists: false } },
      { 'basicInfo.firstName': '' },
      { 'basicInfo.lastName': { $exists: false } },
      { 'basicInfo.lastName': '' },
    ],
  };

  const resumes = await Resume.find(query).select('_id basicInfo.fullName basicInfo.firstName basicInfo.lastName');
  console.log(`Found ${resumes.length} resumes to migrate`);

  let updated = 0;
  for (const resume of resumes) {
    const fullName = resume.basicInfo?.fullName || '';
    const { firstName, lastName } = splitNameFromFullName(fullName);

    if (!firstName && !lastName) {
      continue;
    }

    await Resume.updateOne(
      { _id: resume._id },
      {
        $set: {
          'basicInfo.firstName': firstName,
          'basicInfo.lastName': lastName,
          'basicInfo.fullName': `${firstName} ${lastName}`.trim(),
        },
      }
    );
    updated += 1;
  }

  console.log(`Migration completed. Updated ${updated} resumes.`);
  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error('Migration failed:', error);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore disconnect errors
  }
  process.exit(1);
});
