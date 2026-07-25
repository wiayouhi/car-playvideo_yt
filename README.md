# 🎵 CarTune — YouTube Queue for Your Car

เว็บแอปสำหรับเปิดเพลง/วิดีโอ YouTube ในรถยนต์ ให้คนในรถเพิ่มคิวเพลงผ่านมือถือได้แบบ real-time

## Features
- 🚗 **Car View** — YouTube player เต็มจอ + queue sidebar + next-track widget
- 📱 **Queue View** — ค้นหาเพลง, เพิ่มคิว, จัดการคิว
- 🔐 **ระบบห้อง** — สร้างห้องด้วยรหัสผ่าน, เข้าด้วย Room ID
- 👑 **Host System** — หัวห้องควบคุมทุกอย่าง, ส่งสิทธิ์ได้
- ⚡ **Real-time** — Socket.IO sync ทุกคนพร้อมกัน
- 🗄️ **MongoDB** — เก็บข้อมูลห้องและคิว

## Setup

### 1. Clone & Install
```bash
npm install
```

### 2. ตั้งค่า Environment Variables
แก้ไขไฟล์ `.env.local`:
```
MONGODB_URI=mongodb+srv://user:password@cluster.mongodb.net/carqueue
YOUTUBE_API_KEY=your_youtube_api_key_here
```

- **MongoDB**: ไปสร้าง free cluster ที่ [MongoDB Atlas](https://www.mongodb.com/atlas)
- **YouTube API**: ไปสร้างที่ [Google Cloud Console](https://console.cloud.google.com) → Enable YouTube Data API v3

### 3. Run Development Server
```bash
npm run dev
```

เปิดที่ [http://localhost:3000](http://localhost:3000)

## การใช้งาน

### สร้างห้อง (Host)
1. กด **สร้างห้องใหม่**
2. ใส่ชื่อห้อง, ชื่อเล่น, รหัสผ่าน
3. กด **สร้างห้องและเริ่มเลย** → จะเข้าสู่ **Car View** อัตโนมัติ
4. เปิด Car View บนจอในรถ

### เข้าร่วมห้อง (ผู้ชม)
1. เข้า URL หรือ กด **เข้าร่วมด้วย ID**
2. ใส่ Room ID (6 ตัวอักษร), ชื่อเล่น, รหัสผ่าน
3. เลือก **ผู้เพิ่มคิว** → จะเข้าสู่ **Queue View** บนมือถือ

### Queue View (มือถือ)
- **▶️ กำลังเล่น** — ดูเพลงที่เล่นอยู่
- **📋 คิว** — ดูรายการเพลงทั้งหมด
- **🔍 ค้นหา** — ค้นหาด้วยชื่อ หรือวาง YouTube URL
- **👥 สมาชิก** — ดูคนในห้อง

### Host Privileges
- ลบเพลงออกจากคิว
- ข้ามเพลง (Skip)
- ส่งสิทธิ์หัวห้องให้คนอื่น

## Tech Stack
- **Next.js 16** (App Router + Pages Router for Socket.IO)
- **Socket.IO** — Real-time WebSocket
- **MongoDB + Mongoose** — Database
- **bcryptjs** — Password hashing
- **YouTube IFrame API** — Video player
- **YouTube Data API v3** — Search (optional)
