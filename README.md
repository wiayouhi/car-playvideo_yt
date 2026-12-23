# webyoutube: shared music queue rooms

A Next.js app where friends add YouTube songs to one queue from their phones while a big screen (car or TV) plays them.

## Features
- Rooms with a join page, share sheet and QR code
- Real-time queue over Socket.IO, with vote skip
- Player screen with standby mode and notifications
- Search and a music feed based on the artists your room queues
- Admin tools: shuffle, remove duplicates, clear upcoming, autoplay toggle (off by default)
- `/status` page with server totals
- Optional Google sign-in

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
