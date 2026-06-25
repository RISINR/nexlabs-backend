const express = require('express');
const { allowedOrigins } = require('../config/cors');

const router = express.Router();

router.get('/health', (req, res) => {
    res.json({ status: 'Backend is running ✅' });
});

router.get('/api/cors-config', (req, res) => {
    res.json({
        status: 'CORS Configuration',
        node_env: process.env.NODE_ENV,
        allowed_origins: allowedOrigins,
        request_origin: req.get('origin') || 'no origin header',
        timestamp: new Date().toISOString()
    });
});

module.exports = router;
