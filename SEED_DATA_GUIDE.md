# 🚀 NexLabs Backend - Seed Data Guide

## วิธีสร้างข้อมูลจำลอง (Sample Data)

ถ้า MongoDB ของคุณว่างเปล่า สามารถสร้างข้อมูลตัวอย่างเพื่อทดสอบได้ด้วยคำสั่งเหล่านี้

### 📝 ขั้นตอนการใช้งาน:

#### **1. เปิด Terminal ที่โฟลเดอร์ backend**
```bash
cd D:\Project_NexLabs\beta_03(ON_going)\backend
```

#### **2. รันคำสั่ง seed**
```bash
npm run seed
```

#### **3. รอให้กระบวนการเสร็จสิ้น**
```
✅ MongoDB Connected
📝 Processing Users...
🏫 Processing Universities...
📚 Processing Programs...
🎓 Processing University Students...
✨ SEED OPERATION COMPLETED!
```

---

## ✨ **เพิ่มเติมข้อมูลเท่านั้น (No Delete)**

**🔑 ข้อความสำคัญ:** Seed script จะ**เพิ่มข้อมูลใหม่เท่านั้น** ไม่ลบข้อมูลเก่า
- ถ้ามี User ด้วย Email เดียวกันอยู่แล้ว จะข้ามไป
- ถ้ามีมหาวิทยาลัยอยู่แล้ว จะข้ามไป
- สามารถรัน seed หลายครั้งได้อย่างปลอดภัย ✅

---

## 📊 ข้อมูลที่สร้างขึ้น

### 👥 Users (8 คน)
| ลำดับ | ชื่อ | Email | Role | รหัสผ่าน |
|------|------|-------|------|--------|
| 1 | Admin User | admin@nexlabs.com | admin | Admin123456! |
| 2 | John Smith | john@university.ac.th | university | University123! |
| 3 | Sarah Johnson | sarah@student.ac.th | student | Student123! |
| 4 | Mike Davis | mike@example.com | user | User123456! |
| 5 | Emily Brown | emily@student.ac.th | student | Student123! |
| 6 | David Wilson | david@university.ac.th | university | University123! |
| 7 | Lisa Chen | lisa@example.com | user | User123456! |
| 8 | Robert Garcia | robert@student.ac.th | student | Student123! |

### 🏫 Universities (4 แห่ง)
| ชื่อ | รหัส | นักเรียน | ศาสตร์ | หลักสูตร |
|-----|------|---------|--------|---------|
| Chulalongkorn University | CU | 32,000 | 2,500 | 185 |
| Mahidol University | MU | 28,000 | 2,000 | 156 |
| Thammasat University | TU | 26,000 | 1,800 | 142 |
| KMUTT | KMUTT | 18,000 | 1,200 | 98 |

### 📚 Programs (12 หลักสูตร)
- Computer Science, Electrical Engineering, Data Science
- Biology, Medicine, Public Health
- Laws, Business Administration, MBA
- Mechanical Engineering, Civil Engineering

### 🎓 University Students (5 คน)
- Student Numbers: 60001 - 60005
- Enrolled since 2022
- GPA: Random 2.5 - 4.0

---

## 🔐 ทดสอบการเข้าสู่ระบบ

### บน Frontend (http://localhost:3000):
```
Admin Login:
  Email: admin@nexlabs.com
  Password: Admin123456!

University Admin Login:
  Email: john@university.ac.th
  Password: University123!

Student Login:
  Email: sarah@student.ac.th
  Password: Student123!
```

---

## 📡 API Endpoints สำหรับข้อมูล University

### ดูข้อมูลแดชบอร์ด:
```bash
GET http://localhost:5000/api/university/dashboard
Headers: Authorization: Bearer <JWT_TOKEN>
```
