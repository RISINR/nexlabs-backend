# 🤖 GEMINI AI INTEGRATION - การตั้งค่าและใช้งาน

## 📋 รายการขั้นตอน

### 1️⃣ ติดตั้ง Package @google/generative-ai

```bash
# เปลี่ยนไปยัง backend folder
cd backend

# ติดตั้ง Gemini API package
npm install @google/generative-ai
```

### 2️⃣ สร้าง Google API Key

1. **ไปที่ Google AI Studio:**
   - เลือก: https://aistudio.google.com/

2. **เข้าสู่ระบบด้วย Google Account:**
   - คลิก "Create API Key"
   - หรือไปที่: https://aistudio.google.com/app/apikey

3. **สร้าง API Key:**
   - คลิก "Create new secret key"
   - เลือก "Create API key in existing project"
   - หรือสร้าง project ใหม่
   - **Copy API Key** (ต้องใช้เฉพาะ 1 ครั้งเท่านั้น!)

   **⚠️ สำคัญ:** เก็บ API Key ให้ปลอดภัย อย่าโพสต์บน GitHub

### 3️⃣ ตั้งค่า Environment Variables

**สำหรับ Backend (.env file):**

```env
# Existing variables
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://localhost:27017/nexlabs
JWT_SECRET=your_jwt_secret_key
GOOGLE_CLIENT_ID=your_google_client_id

# ✨ NEW - Gemini AI
GEMINI_API_KEY=your_gemini_api_key_here
```

**สำหรับ Frontend (.env.local หรือ .env):**

```env
# If you want to call AI from frontend directly
VITE_GEMINI_API_KEY=your_gemini_api_key_here
```

### 4️⃣ ตรวจสอบการติดตั้ง

```bash
# เริ่ม Backend
npm run dev

# ตรวจสอบว่า health check ทำงาน
curl http://localhost:5000/health

# ผลลัพธ์ที่คาดหวัง:
# { "status": "Backend is running ✅" }
```

---

## 🎯 API Endpoints ที่พร้อมใช้

### 1. วิเคราะห์เรซูเม่
**POST** `/api/ai/analyze-resume`

```json
{
  "resumeText": "ใส่ข้อความเรซูเม่ของคุณ..."
}
```

**ตัวอย่างการเรียก:**
```javascript
const response = await fetch('http://localhost:5000/api/ai/analyze-resume', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer YOUR_JWT_TOKEN'
  },
  body: JSON.stringify({
    resumeText: 'John Doe\nSoftware Engineer...'
  })
});
const data = await response.json();
```

**ผลลัพธ์:**
```json
{
  "success": true,
  "data": {
    "strengths": ["..."],
    "weaknesses": ["..."],
    "suggestions": ["..."],
    "overallScore": 7,
    "summary": "..."
  }
}
```

---

### 2. สร้างคำแนะนำเรซูเม่
**POST** `/api/ai/resume-suggestions`

```json
{
  "jobTitle": "Software Engineer",
  "experience": "5 years in web development",
  "skills": "React, Node.js, MongoDB, TypeScript"
}
```

**ผลลัพธ์:**
```json
{
  "success": true,
  "data": {
    "jobTitle": "Software Engineer",
    "summary": "...",
    "suggestedSections": {
      "experience": ["..."],
      "skills": ["..."],
      "achievements": ["..."]
    },
    "tips": ["..."]
  }
}
```

---

### 3. สร้างคำถามสัมภาษณ์
**POST** `/api/ai/interview-questions`

```json
{
  "jobTitle": "Frontend Developer",
  "industry": "Technology/Web Development",
  "level": "intermediate"
}
```

**ผลลัพธ์:**
```json
{
  "success": true,
  "data": {
    "technicalQuestions": [
      {
        "question": "...",
        "difficulty": "medium",
        "expectedPoints": ["..."]
      }
    ],
    "behavioralQuestions": [
      {
        "question": "...",
        "tips": ["..."]
      }
    ],
    "commonMistakes": ["..."]
  }
}
```

---

### 4. ให้คะแนนคำตอบสัมภาษณ์
**POST** `/api/ai/rate-interview-answer`

```json
{
  "question": "คำถามสัมภาษณ์...",
  "answer": "คำตอบของผู้สัมภาษณ์..."
}
```

**ผลลัพธ์:**
```json
{
  "success": true,
  "data": {
    "score": 8,
    "strengths": ["..."],
    "improvements": ["..."],
    "suggestedAnswer": "...",
    "feedback": "..."
  }
}
```

---

## 🔐 การใช้ JWT Token

ทุก API endpoint ต้องการ JWT Token ในรูปแบบ:

```
Authorization: Bearer <JWT_TOKEN>
```

**วิธีสร้าง Token:**
```javascript
// Backend จะให้ token เมื่อ login สำเร็จ
const token = response.data.token;
localStorage.setItem('token', token);
```

**ใช้ใน Request:**
```javascript
const headers = {
  'Authorization': `Bearer ${localStorage.getItem('token')}`,
  'Content-Type': 'application/json'
};
```

---

## 🛠️ Troubleshooting

### ❌ Error: "ไม่สามารถวิเคราะห์เรซูเม่ได้"
- ✅ ตรวจสอบ GEMINI_API_KEY ถูกต้องในไฟล์ .env
- ✅ ตรวจสอบว่า API Key ยังไม่หมดโควต้า
- ✅ ลองสร้าง API Key ใหม่

### ❌ Error: "ไม่ได้รับการยืนยัน"
- ✅ ตรวจสอบ JWT Token ถูกต้อง
- ✅ ลอง login ใหม่เพื่อสร้างโทเคนใหม่

### ❌ CORS Error
- ✅ เปิด http://localhost:5000/api/cors-config
- ✅ ตรวจสอบ CORS_ORIGIN ในไฟล์ .env

### ❌ Package ไม่พบ: "@google/generative-ai"
```bash
npm install @google/generative-ai
npm install  # ติดตั้งใหม่ all deps
npm run dev
```

---

## 📝 ตัวอย่าง Frontend Integration

### React Component Example:
```javascript
import { useState } from 'react';

export function ResumeAnalyzer() {
  const [resumeText, setResumeText] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);

  const analyzeResume = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('token');
      
      const response = await fetch('http://localhost:5000/api/ai/analyze-resume', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ resumeText })
      });

      const data = await response.json();
      if (data.success) {
        setAnalysis(data.data);
      } else {
        alert('Error: ' + data.message);
      }
    } catch (error) {
      console.error('Error:', error);
      alert('เกิดข้อผิดพลาด: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <textarea 
        value={resumeText}
        onChange={(e) => setResumeText(e.target.value)}
        placeholder="ใส่เรซูเม่ของคุณ..."
      />
      <button onClick={analyzeResume} disabled={loading}>
        {loading ? 'กำลังวิเคราะห์...' : 'วิเคราะห์เรซูเม่'}
      </button>
      
      {analysis && (
        <div>
          <h3>ผลการวิเคราะห์:</h3>
          <p>คะแนน: {analysis.overallScore}/10</p>
          <p>สรุป: {analysis.summary}</p>
          {/* แสดงข้อมูลเพิ่มเติม */}
        </div>
      )}
    </div>
  );
}
```

---

## ✅ Checklist การตั้งค่า

- [ ] ฉันได้รับ Gemini API Key จาก https://aistudio.google.com/app/apikey
- [ ] ฉันเพิ่ม GEMINI_API_KEY ลงในไฟล์ .env ของ backend
- [ ] ฉันติดตั้ง `@google/generative-ai` package
- [ ] ฉันเรียก `npm run dev` เพื่อเริ่ม backend
- [ ] ทดสอบ `/health` endpoint ให้ทำงาน
- [ ] ฉันเตรียม JWT token สำหรับ API calls
- [ ] ฉันทดสอบ API endpoints ด้วย Postman หรือ curl

---

## 📚 ลิงก์ที่มีประโยชน์

- **Google AI Studio:** https://aistudio.google.com/
- **Gemini API Documentation:** https://ai.google.dev/
- **API Reference:** https://ai.google.dev/tutorials/python_quickstart

---

## 💡 Tips & Tricks

1. **ทดสอบ API** ง่ายๆ ด้วย Postman/Insomnia
2. **ใช้ prompt engineering** เพื่อให้ผลลัพธ์ดีขึ้น
3. **Cache results** เพื่อประหยัด API quota
4. **Monitor usage** ที่ Google AI Studio dashboard
5. **Rate limit** API calls เพื่อหลีกเลี่ยง overload

---

**🎉 ตั้งค่าสำเร็จแล้ว! คุณพร้อมใช้ Gemini AI ในโครงการของคุณ**
