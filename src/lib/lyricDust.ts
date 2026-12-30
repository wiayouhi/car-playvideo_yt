// ฝุ่นแสงตอนลากเสียง: ละอองเล็ก ๆ หลายขนาด ลอยปลิวแบบสุ่ม วาดบน canvas ชั้นเดียว
type Speck = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; alpha: number; phase: number };

export function createLyricDust() {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:91';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let specks: Speck[] = [];
  let last = performance.now();
  let owed = 0;
  let dirty = false;
  const phone = window.matchMedia('(pointer: coarse)').matches;
  const rate = phone ? 40 : 110;
  const max = phone ? 90 : 260;

  return {
    // words = คำที่กำลังลากเสียงอยู่ในเฟรมนี้, clip = กรอบเนื้อเพลง
    step(words: HTMLElement[], clip: DOMRect | undefined) {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!ctx || reduce || (!words.length && !specks.length && !dirty)) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.round(canvas.clientWidth * ratio);
      const h = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }

      owed = words.length ? owed + dt * rate : 0;
      const count = Math.floor(owed);
      owed -= count;
      for (const word of words) {
        const box = word.getBoundingClientRect();
        if (clip && (box.bottom < clip.top || box.top > clip.bottom)) continue;
        const fill = Number(word.style.getPropertyValue('--fill')) / 100;
        for (let i = 0; i < count && specks.length < max; i++) {
          const r = Math.random();
          specks.push({
            x: box.left + box.width * fill - Math.random() * 14,
            y: box.top + box.height * (0.2 + Math.random() * 0.6),
            vx: -26 + Math.random() * 34,
            vy: -34 + Math.random() * 30,
            age: 0,
            life: 0.6 + Math.random() * 1.1,
            size: 0.7 + r * r * r * 2.1, // ส่วนใหญ่เป็นผงละเอียด มีเม็ดใหญ่นาน ๆ ที
            alpha: 0.65 + Math.random() * 0.35,
            phase: Math.random() * Math.PI * 2,
          });
        }
      }

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      ctx.fillStyle = '#fff';
      specks = specks.filter((s) => (s.age += dt) < s.life);
      for (const s of specks) {
        s.vx += Math.sin(s.phase + s.age * 5) * 40 * dt;
        s.vy += (Math.cos(s.phase * 2 + s.age * 4) * 30 - 8) * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const t = s.age / s.life;
        const twinkle = 0.75 + 0.25 * Math.sin(s.phase + s.age * 17);
        ctx.globalAlpha = s.alpha * Math.min(1, t * 8) * (1 - t) * twinkle;
        ctx.fillRect(s.x, s.y, s.size, s.size);
      }
      ctx.globalAlpha = 1;
      dirty = specks.length > 0;
    },
    destroy() { canvas.remove(); },
  };
}
