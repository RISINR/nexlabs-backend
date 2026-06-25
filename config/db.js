const mongoose = require('mongoose');
const dns = require('dns');

// Force Google DNS — fixes querySrv ECONNREFUSED on Windows
// (Windows system DNS often blocks SRV record lookups needed by mongodb+srv://)
if (process.env.NODE_ENV === 'development') {
    dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
}

/**
 * Connect to MongoDB.
 * @param {Object} options
 * @param {string} [options.uri] - override MONGO_URI (ใช้ใน test)
 * @param {Function} [options.onConnected] - callback เรียกหลังเชื่อมต่อสำเร็จ
 * @returns {Promise<typeof mongoose>}
 */
async function connectDB({ uri, onConnected } = {}) {
    const mongoUri = uri || process.env.MONGO_URI;
    if (!mongoUri) {
        throw new Error('MONGO_URI is not set in environment');
    }

    try {
        await mongoose.connect(mongoUri, {
            serverSelectionTimeoutMS: 10000,
            family: 4,  // force IPv4 — fixes querySrv ECONNREFUSED on Windows
        });
        console.log('✅ MongoDB Connected');
        if (typeof onConnected === 'function') {
            try {
                await onConnected();
            } catch (hookErr) {
                console.error('onConnected hook failed:', hookErr.message);
            }
        }
        return mongoose;
    } catch (err) {
        console.error('❌ MongoDB Error:', err.message);
        throw err;
    }
}

module.exports = { connectDB };
