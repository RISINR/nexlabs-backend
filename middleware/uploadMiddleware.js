const multer = require('multer');

// Memory storage configuration
const storage = multer.memoryStorage();

// Filter for document files
const documentFileFilter = (req, file, cb) => {
    const allowedMimes = [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ];
    if (allowedMimes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Only PDF and DOCX files are allowed'));
    }
};

// Filter for audio files
const audioFileFilter = (req, file, cb) => {
    const allowed = [
        'audio/wav', 'audio/wave', 'audio/x-wav',
        'audio/mp3', 'audio/mpeg',
        'audio/ogg', 'audio/aac',
        'audio/flac', 'audio/aiff',
        'audio/webm', 'audio/mp4'
    ];
    if (allowed.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error(`Unsupported audio type: ${file.mimetype}`));
    }
};

// Document upload middleware (5MB limit)
const upload = multer({ 
    storage,
    fileFilter: documentFileFilter,
    limits: { fileSize: 5 * 1024 * 1024 } 
});

// Audio upload middleware (12MB limit)
const audioUpload = multer({
    storage,
    fileFilter: audioFileFilter,
    limits: { fileSize: 12 * 1024 * 1024 }
});

module.exports = {
    upload,
    audioUpload
};
