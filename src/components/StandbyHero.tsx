'use client';

import { useEffect, useState } from 'react';
import { Digit } from '@/components/CarExtras';

export function StandbyHero({ message, canControl }: { message?: string; canControl: boolean }) {
  const [time, setTime] = useState('');
  useEffect(() => {
    const tick = () => setTime(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <section className="sbh">
      <div className="sbh-clock" role="img" aria-label={time}>
        {time.split('').map((c, i) => (c === ':' ? <i key={i}>:</i> : <Digit key={i} value={c} />))}
      </div>
      <h2>{message || 'แวะพักสักครู่ เดี๋ยวกลับมาฟังกันต่อ'}</h2>
      <p>{canControl ? 'คุณยังควบคุมเพลง และส่งข้อความหรือรูปขึ้นจอได้' : 'เพิ่มเพลงรอไว้ในคิวได้เลย'}</p>
    </section>
  );
}
