const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const axios = require('axios');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');

const googleOAuthClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const router = express.Router();

// 1. Register
router.post('/register', async (req, res) => {
    try {
        const { firstName, lastName, email, password, displayName } = req.body;

        const existingUser = await User.findOne({ email });
        if (existingUser) return res.status(400).json({ message: 'อีเมลนี้ถูกใช้งานแล้ว' });

        const hashedPassword = await bcrypt.hash(password, 10);
        const combinedName = `${(firstName || '').trim()} ${(lastName || '').trim()}`.trim();
        const newUser = await User.create({
            firstName: firstName || '',
            lastName: lastName || '',
            name: combinedName || email.split('@')[0],
            displayName: displayName || combinedName || email.split('@')[0],
            email,
            password: hashedPassword
        });

        res.status(201).json({
            message: 'สมัครสมาชิกสำเร็จ',
            user: { id: newUser._id, name: newUser.name, displayName: newUser.displayName, firstName: newUser.firstName, lastName: newUser.lastName, email: newUser.email, publicEnabled: newUser.publicEnabled, leaderboardOptIn: newUser.leaderboardOptIn }
        });
    } catch (error) {
        res.status(500).json({ message: 'เกิดข้อผิดพลาดในการสมัครสมาชิก', error: error.message });
    }
});

// 2. Login
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        const user = await User.findOne({ email });
        if (!user) return res.status(404).json({ message: 'ไม่พบผู้ใช้งานนี้' });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ message: 'รหัสผ่านไม่ถูกต้อง' });

        const token = jwt.sign({ id: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });

        res.json({
            message: 'เข้าสู่ระบบสำเร็จ',
            token,
            user: { id: user._id, name: user.name, displayName: user.displayName, firstName: user.firstName, lastName: user.lastName, email: user.email, role: user.role, avatar: user.avatar, publicEnabled: user.publicEnabled, leaderboardOptIn: user.leaderboardOptIn }
        });
    } catch (error) {
        res.status(500).json({ message: 'เกิดข้อผิดพลาดในการเข้าสู่ระบบ' });
    }
});

// 3. SSO Login
router.post('/sso-login', async (req, res) => {
    try {
        const { email } = req.body;

        let user = await User.findOne({ email });

        if (!user) {
            const prefix = email.split('@')[0];
            user = await User.create({
                firstName: prefix,
                lastName: '',
                name: prefix,
                displayName: prefix,
                email,
                password: await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10),
                role: 'student'
            });
        }

        const token = jwt.sign({ id: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });

        res.json({
            message: 'SSO เข้าสู่ระบบสำเร็จ',
            token,
            user: { id: user._id, name: user.name, displayName: user.displayName, firstName: user.firstName, lastName: user.lastName, email: user.email, role: user.role, publicEnabled: user.publicEnabled, leaderboardOptIn: user.leaderboardOptIn }
        });
    } catch (error) {
        res.status(500).json({ message: 'เกิดข้อผิดพลาดใน SSO' });
    }
});

// 4. Verify Token
router.get('/verify', (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ message: 'ไม่พบ token' });

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        res.json({ valid: true, user: decoded });
    } catch (error) {
        res.status(401).json({ message: 'Token ไม่ถูกต้อง' });
    }
});

// 4b. Get current user (from token)
router.get('/me', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ message: 'Not authenticated' });
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id).select('-password');
        if (!user) return res.status(404).json({ message: 'User not found' });
        res.json({ success: true, user });
    } catch (err) {
        console.error('Get current user error', err);
        res.status(401).json({ message: 'Invalid token' });
    }
});

// 6. Update Profile (protected)
router.put('/profile', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ message: 'Not authenticated' });

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const userId = decoded.id;
        const user = await User.findById(userId);
        if (!user) return res.status(404).json({ message: 'User not found' });

        const { firstName, lastName, displayName, position, avatar, publicEnabled, leaderboardOptIn, bio, tools, featuredResume, templatePreview, location } = req.body;

        if (firstName !== undefined) user.firstName = firstName;
        if (lastName !== undefined) user.lastName = lastName;
        if (displayName !== undefined) user.displayName = displayName;
        if (position !== undefined) user.position = position;
        if (avatar !== undefined) user.avatar = avatar;
        if (publicEnabled !== undefined) user.publicEnabled = !!publicEnabled;
        if (leaderboardOptIn !== undefined) user.leaderboardOptIn = !!leaderboardOptIn;
        if (bio !== undefined) user.bio = bio;
        if (tools !== undefined) user.tools = Array.isArray(tools) ? tools : (typeof tools === 'string' ? tools.split(',').map((s) => s.trim()).filter(Boolean) : []);
        if (featuredResume !== undefined) user.featuredResume = featuredResume;
        if (templatePreview !== undefined) user.templatePreview = templatePreview;
        if (location !== undefined) user.location = location;

        if ((firstName || lastName) && !(displayName && displayName.trim())) {
            user.name = `${(firstName || user.firstName || '').trim()} ${(lastName || user.lastName || '').trim()}`.trim();
        }

        await user.save();

        res.json({
            message: 'Profile updated',
            user: { id: user._id, name: user.name, displayName: user.displayName, firstName: user.firstName, lastName: user.lastName, email: user.email, avatar: user.avatar, position: user.position, role: user.role, bio: user.bio, tools: user.tools, featuredResume: user.featuredResume, templatePreview: user.templatePreview, publicEnabled: user.publicEnabled, leaderboardOptIn: user.leaderboardOptIn, views: user.views, location: user.location }
        });
    } catch (error) {
        console.error('Profile Update Error:', error);
        res.status(401).json({ message: 'Could not update profile' });
    }
});

// 6b. Update Account (protected)
router.put('/account', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ message: 'Not authenticated' });

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        const email = String(req.body.email || '').trim().toLowerCase();
        const password = String(req.body.password || '');

        if (!email) return res.status(400).json({ message: 'Email is required' });
        if (!/\S+@\S+\.\S+/.test(email)) return res.status(400).json({ message: 'Please enter a valid email' });
        if (password && password.length < 6) return res.status(400).json({ message: 'Password must be at least 6 characters' });

        if (email !== user.email) {
            const existing = await User.findOne({ email, _id: { $ne: user._id } }).select('_id').lean();
            if (existing) return res.status(409).json({ message: 'This email is already in use' });
            user.email = email;
        }

        if (password) {
            user.password = await bcrypt.hash(password, 10);
        }

        await user.save();

        const newToken = jwt.sign({ id: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '7d' });
        res.json({
            message: 'Account updated',
            token: newToken,
            user: { id: user._id, name: user.name, displayName: user.displayName, firstName: user.firstName, lastName: user.lastName, email: user.email, avatar: user.avatar, position: user.position, role: user.role, bio: user.bio, tools: user.tools, featuredResume: user.featuredResume, templatePreview: user.templatePreview, publicEnabled: user.publicEnabled, leaderboardOptIn: user.leaderboardOptIn, views: user.views, location: user.location }
        });
    } catch (error) {
        console.error('Account Update Error:', error);
        res.status(401).json({ message: 'Could not update account' });
    }
});

// 5. Google Login  (supports both id_token credential and legacy access_token)
router.post('/google-login', async (req, res) => {
    try {
        const { credential, token } = req.body;

        let name, email, given_name, family_name, picture;

        if (credential) {
            // --- New flow: id_token credential from GoogleLogin component ---
            const ticket = await googleOAuthClient.verifyIdToken({
                idToken: credential,
                audience: process.env.GOOGLE_CLIENT_ID,
            });
            const payload = ticket.getPayload();
            if (!payload || !payload.email) {
                return res.status(401).json({ message: 'Google token verification failed' });
            }
            ({ name, email, given_name, family_name, picture } = payload);
        } else if (token) {
            // --- Legacy flow: access_token from useGoogleLogin hook ---
            const googleRes = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
                headers: { Authorization: `Bearer ${token}` },
                timeout: 8000,
            });
            ({ name, email, given_name, family_name, picture } = googleRes.data);
        } else {
            return res.status(400).json({ message: 'No Google credential provided' });
        }

        if (!email) {
            return res.status(401).json({ message: 'Could not retrieve email from Google' });
        }

        let user = await User.findOne({ email });
        if (!user) {
            const randomPassword = crypto.randomBytes(16).toString('hex');
            const hashedPassword = await bcrypt.hash(randomPassword, 10);
            const f = (given_name || name || '').split(' ')[0] || '';
            const l = (family_name || (name || '').split(' ').slice(1).join(' ')) || '';
            user = await User.create({
                firstName: f,
                lastName: l,
                name: `${(f || '').trim()} ${(l || '').trim()}`.trim() || name || email.split('@')[0],
                displayName: name || email.split('@')[0],
                email,
                password: hashedPassword,
                role: 'GoogleUser',
                ...(picture && { avatar: picture }),
            });
        }

        const jwtToken = jwt.sign(
            { id: user._id, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            message: 'Success',
            token: jwtToken,
            user: {
                id: user._id,
                name: user.name,
                displayName: user.displayName,
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email,
                role: user.role,
                avatar: user.avatar,
                publicEnabled: user.publicEnabled,
                leaderboardOptIn: user.leaderboardOptIn,
            },
        });
    } catch (error) {
        console.error('Google Login Error:', error.response?.data || error.message);
        const msg = error.message?.includes('Token used too late') ? 'Google token expired, please try again.'
                  : error.message?.includes('audience mismatch')   ? 'Google Client ID mismatch — check GOOGLE_CLIENT_ID in backend .env'
                  : 'Google authentication failed';
        res.status(401).json({ message: msg });
    }
});

module.exports = router;
