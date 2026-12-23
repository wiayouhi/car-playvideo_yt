# CarTune: ห้องเปิดเพลงด้วยกัน

เพื่อนเพิ่มเพลง YouTube เข้าคิวเดียวกันจากมือถือ แล้วเล่นบนจอใหญ่ในรถหรือทีวี

![หน้าแรกของเว็บ](docs/web-home.png)

| สร้างห้อง | เข้าร่วมห้อง |
| --- | --- |
| ![สร้างห้อง](docs/web-create.png) | ![เข้าร่วมห้อง](docs/web-join.png) |

## หน้าจอในห้อง

| หน้าแรก | ค้นหา | หน้าเพลง |
| --- | --- | --- |
| ![หน้าแรก](docs/home.svg) | ![ค้นหา](docs/search.svg) | ![หน้าเพลง](docs/now-playing.svg) |

![จอภาพโหมดพัก](docs/screen.svg)

> ภาพในหัวข้อ "หน้าจอในห้อง" เป็นภาพประกอบโครงหน้าจอ ส่วนภาพด้านบนแคปจากเว็บจริง

## ทำอะไรได้บ้าง
**มือถือ**
- เมนู หน้าแรก ค้นหา คลังเพลง และปัดเปลี่ยนหน้าได้
- ฟีดตามเพลงที่ฟัง หมวดฟังต่อ รายการโปรด เพลงถูกลืม และแนวเพลง
- ดึงลงเพื่อรีเฟรช เลื่อนถึงท้ายเพื่อโหลดเพิ่ม
- หน้าเพลงมีเนื้อเพลงเลื่อนตามเพลง (ต้องเปิดจอภาพ) และคิวพร้อมชื่อคนขอ จังหวะรายคำเป็นการประมาณเมื่อไฟล์ไม่มีเวลารายคำ
- ซิงก์เพลย์ลิสต์ YouTube โดยเลือกเฉพาะเพลงที่ต้องการ

**จอภาพ**
- แจ้งเตือนเมื่อมีคนเพิ่มเพลง และแสดงเพลงต่อไปเมื่อใกล้จบ
- หน้าพักมีนาฬิกา คิว คลื่นเคลื่อนไหว และใส่รูปพื้นหลังเองได้

**ห้อง**
- เข้าห้องด้วยรหัสหรือ QR โหวตข้ามเพลง และเครื่องมือแอดมิน
- หน้า `/status` และเข้าสู่ระบบด้วย Google (ไม่บังคับ)

## Requirements
- Node.js 20.9 or newer
- A MongoDB database (MongoDB Atlas has a free tier). Without one, development uses a temporary in-memory database.

## Setup
Create `.env.local` next to `package.json`:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Database connection string |
| `NEXTAUTH_SECRET` | Long random string used to sign sessions |
| `NEXTAUTH_URL` | Public site address, e.g. `http://localhost:3000` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Only for Google sign-in |
| `ALLOW_MEMORY_DB_FALLBACK` | Optional. Lets production use the temporary database if MongoDB fails |

Never commit credential files.

## Run
```bash
npm install
npm run dev                    # development
npm run build && npm run start # production, noticeably smoother
```

## How to use
1. Create a room, then open its player screen on the car or TV.
2. Friends join with the room code or QR code and add songs.
3. When the queue ends, the player returns to its idle screen.

## Project layout
| Path | Contents |
| --- | --- |
| `src/app` | Pages: home, create, join, login, room, status |
| `src/app/room/[id]/queue` | Phone remote and admin tools |
| `src/app/room/[id]/car` | Player screen |
| `src/pages/api` | REST endpoints and the Socket.IO server |
| `src/lib`, `src/models` | Database, YouTube search, schemas |
| `docs` | ภาพประกอบใน README |
| `src/components` | Shared UI, including `Splash.tsx` (first-visit loader) |

## Deploy
The app needs a long-running Node server because of Socket.IO, so use a host such as Render or Railway rather than a serverless or static host.
- Build: `npm install && npm run build`
- Start: `npm run start`
- Add the variables above, allow the host in Atlas Network Access, and add `https://your-domain/api/auth/callback/google` in Google Cloud if you use sign-in.

## Troubleshooting
- **A video will not play:** its owner may have disabled embedding. Use the button to open it on YouTube.
- **Search returns nothing:** search relies on the `yt-search` package, which can be limited on some cloud hosts.
- **See the loader again:** clear the site's local storage.

## Contact
- Instagram: thanawat.wia
- GitHub: https://github.com/wiayouhi
- Website: https://wianodehost.web.app/
