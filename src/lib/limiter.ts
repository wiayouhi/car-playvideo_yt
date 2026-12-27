export class BusyError extends Error {
  constructor() { super('Search is busy'); this.name = 'BusyError'; }
}

// จำกัดงานที่ทำพร้อมกัน คิวเต็มหรือรอนานเกินไปให้ปฏิเสธทันที ไม่ปล่อยให้ค้างสะสม
export function limiter(max: number, maxQueue: number, waitMs: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  const release = () => {
    const next = queue.shift();
    if (next) next(); // ส่งต่อช่องให้คิวถัดไป
    else active--;
  };
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active < max) active++;
    else {
      if (queue.length >= maxQueue) throw new BusyError();
      await new Promise<void>((resolve, reject) => {
        const start = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => { queue.splice(queue.indexOf(start), 1); reject(new BusyError()); }, waitMs);
        queue.push(start);
      });
    }
    try { return await task(); } finally { release(); }
  };
}
