const express = require('express');
const path = require('path');

const router = express.Router();

// Static admin dashboard — เดิม inline ใน index.js (1287 บรรทัด)
// ย้ายไป public/admin-dashboard.html เพื่อให้แก้ UI ได้โดยไม่แตะ backend
router.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'admin-dashboard.html'));
});

module.exports = router;
