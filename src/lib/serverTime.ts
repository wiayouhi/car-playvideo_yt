import type { Socket } from 'socket.io-client';

// เทียบนาฬิกาเครื่องกับเซิร์ฟเวอร์ เพื่อรู้ว่าข้อมูลเวลาเพลงเดินทางมานานแค่ไหน
let offset: number | null = null;
let best = Infinity;
let measuredAt = 0;

export function watchServerClock(socket: Socket) {
  const ping = () => {
    if (!socket.connected) return;
    const start = performance.now();
    socket.emit('latency', (server?: number) => {
      const rtt = performance.now() - start;
      // เก็บค่าที่ไปกลับเร็วที่สุด (แม่นสุด) และวัดใหม่เมื่อค่าเก่าเกิน 1 นาที
      if (typeof server !== 'number' || (rtt > best && Date.now() - measuredAt < 60_000)) return;
      best = rtt;
      measuredAt = Date.now();
      offset = server + rtt / 2 - measuredAt;
    });
  };
  socket.on('connect', () => { best = Infinity; [0, 700, 1600].forEach((ms) => setTimeout(ping, ms)); });
  return setInterval(ping, 10_000);
}

export const serverNow = () => (offset === null ? undefined : Date.now() + offset);

/** อายุของข้อมูลเป็นวินาที (0 เมื่อยังวัดไม่ได้) */
export function packetAge(at?: number): number {
  const now = serverNow();
  return now === undefined || !Number.isFinite(at) ? 0 : Math.max(0, Math.min(2, (now - at!) / 1000));
}
