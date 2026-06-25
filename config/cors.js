// CORS configuration — รองรับหลาย origin
// Dev mode: อนุญาต localhost ใดๆ
// Prod mode: อนุญาตเฉพาะที่อยู่ใน CORS_ORIGIN

const corsOriginEnv = process.env.CORS_ORIGIN
    || 'http://localhost:3000,http://localhost:5173,https://nexlabs-star.netlify.app';

const allowedOrigins = corsOriginEnv.split(',').map((origin) => origin.trim());

const corsOptions = {
    origin(origin, callback) {
        // Development: allow any localhost
        if (process.env.NODE_ENV === 'development') {
            if (!origin || origin.includes('localhost') || origin.includes('127.0.0.1')) {
                return callback(null, true);
            }
        }

        // Production: check whitelist
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        console.warn(`🚫 CORS blocked from origin: ${origin}`);
        console.warn(`   Allowed origins: ${allowedOrigins.join(', ')}`);
        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
        'Content-Type',
        'Authorization',
        'Cache-Control',
        'Pragma',
        'Expires',
        'X-Requested-With',
    ]
};

module.exports = { corsOptions, allowedOrigins };
