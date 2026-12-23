'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import s from './status.module.css';

type Probe = { ok: boolean; ms: number };
type Data = { db: boolean; ping: number; realtime: boolean; online: number; player: Probe; suggest: Probe; server: Record<string, string | number>; totals: Record<string, number>; top: { name: string; count: number }[] };
type Sample = { at: string; web: number; ping: number; mem: number; online: number; ok: boolean };

function Chart({ title, unit, values }: { title: string; unit: string; values: number[] }) {
  const max = Math.max(1, ...values) * 1.2;
  const pts = values.map((v, i) => `${values.length < 2 ? 0 : (i / (values.length - 1)) * 300},${100 - (v / max) * 100}`).join(' ');
  return (
    <div className={s.box}>
      <h2>{title}</h2>
      <strong>{values.at(-1) ?? '–'} <small>{unit}</small></strong>
      <svg viewBox="0 0 300 100" preserveAspectRatio="none">
        <polygon points={`0,100 ${pts} ${values.length < 2 ? 0 : 300},100`} fill="#7c3aed33" />
        <polyline points={pts} fill="none" stroke="#ff2d55" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <p>สูงสุด {values.length ? Math.max(...values) : '–'} {unit}</p>
    </div>
  );
}

export default function StatusPage() {
  const [d, setD] = useState<Data | null>(null);
  const [log, setLog] = useState<Sample[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const t = performance.now();
      const at = new Date().toLocaleTimeString('th-TH');
      try {
        const r: Data = await (await fetch('/api/system/status', { cache: 'no-store' })).json();
        if (!alive) return;
        setD(r);
        setLog((l) => [...l.slice(-39), { at, web: Math.round(performance.now() - t), ping: r.ping, mem: r.server.rss as number, online: r.online, ok: r.db && r.realtime }]);
      } catch {
        if (!alive) return;
        setD(null);
        setLog((l) => [...l.slice(-39), { at, web: 0, ping: 0, mem: 0, online: 0, ok: false }]);
      }
    };
    load();
    const timer = setInterval(load, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [tick]);

  const ok = log.at(-1)?.ok;
  const services: [string, boolean | undefined, string][] = [
    ['เว็บและ API', d ? true : log.length ? false : undefined, `${log.at(-1)?.web ?? 0} ms`],
    ['ฐานข้อมูล', d?.db, d?.db ? `${d.ping} ms` : 'ตรวจ MONGODB_URI'],
    ['ระบบเรียลไทม์', d?.realtime, `${d?.online ?? 0} การเชื่อมต่อ`],
    ['ตัวเล่น YouTube (จากเซิร์ฟเวอร์)', d?.player.ok, `${d?.player.ms ?? 0} ms`],
    ['คำแนะนำการค้นหา', d?.suggest.ok, `${d?.suggest.ms ?? 0} ms`],
  ];
  const labels: Record<string, string> = { rooms: 'ห้องทั้งหมด', playing: 'กำลังเล่น', standby: 'พักอยู่', public: 'ห้องสาธารณะ', withPassword: 'มีรหัส', closed: 'ปิดรับเพลง', songs: 'เพลงในคิว', displays: 'จอที่ต่ออยู่' };
  const up = Number(d?.server.uptime ?? 0);
  const info: [string, string][] = d ? [
    ['เปิดมาแล้ว', `${Math.floor(up / 86400)} วัน ${Math.floor(up / 3600) % 24} ชม. ${Math.floor(up / 60) % 60} นาที`],
    ['หน่วยความจำรวม', `${d.server.rss} MB`], ['Heap', `${d.server.heap} / ${d.server.heapTotal} MB`],
    ['โหลด CPU (1 นาที)', `${d.server.load} จาก ${d.server.cpus} คอร์`], ['Node.js', `${d.server.node}`], ['ระบบปฏิบัติการ', `${d.server.platform}`],
  ] : [];
  return (
    <main className={s.page}>
      <header className={`${s.hero} ${ok === false ? s.bad : ''}`}>
        <Link href="/" className="btn btn-secondary btn-sm">กลับหน้าแรก</Link>
        <h1><span className={`dot ${ok === false ? 'down' : ''}`} />{ok === undefined ? 'กำลังตรวจสอบ...' : ok ? 'ระบบทำงานปกติ' : 'ระบบมีปัญหา'}</h1>
        <p>อัปเดตทุก 5 วินาที ล่าสุด {log.at(-1)?.at ?? '–'}</p>
        <button type="button" className="btn btn-white btn-sm" onClick={() => setTick((n) => n + 1)}>ตรวจตอนนี้</button>
      </header>
      <div className={s.history} aria-label="ผลการตรวจล่าสุด">{log.map((x, i) => <i key={i} title={x.at} className={x.ok ? '' : s.off} />)}</div>
      <section className={s.tiles}>{Object.entries(labels).map(([k, label]) => <div key={k} className={s.box}><h2>{label}</h2><strong>{d?.db ? d.totals[k] : '–'}</strong></div>)}</section>
      <section className={s.charts}>
        <Chart title="เวลาตอบของเว็บ" unit="ms" values={log.map((x) => x.web)} />
        <Chart title="ฐานข้อมูล" unit="ms" values={log.map((x) => x.ping)} />
        <Chart title="หน่วยความจำ" unit="MB" values={log.map((x) => x.mem)} />
        <Chart title="ผู้เชื่อมต่อ" unit="" values={log.map((x) => x.online)} />
      </section>
      <section className={s.cols}>
        <div className={s.box}><h2>บริการ</h2>{services.map(([n, good, note]) => <div key={n} className={s.row}><span>{n}<small>{note}</small></span><b className={good ? s.good : s.fail}>{good === undefined ? '–' : good ? 'ปกติ' : 'ขัดข้อง'}</b></div>)}</div>
        <div className={s.box}><h2>เซิร์ฟเวอร์</h2>{info.map(([n, v]) => <div key={n} className={s.row}><span>{n}</span><b>{v}</b></div>)}</div>
        <div className={s.box}><h2>ช่องยอดนิยมในห้องสาธารณะ</h2>{d?.top.length ? d.top.map((t) => <div key={t.name} className={s.bar} style={{ '--w': `${(t.count / d.top[0].count) * 100}%` } as React.CSSProperties}><span>{t.name}</span><b>{t.count}</b></div>) : <p>ยังไม่มีข้อมูล เพิ่มเพลงในห้องสาธารณะก่อน</p>}</div>
        <div className={s.box}><h2>บันทึกการตรวจ</h2>{log.slice(-8).reverse().map((x, i) => <div key={i} className={s.row}><span>{x.at}<small>เว็บ {x.web} ms, ฐานข้อมูล {x.ping} ms</small></span><b className={x.ok ? s.good : s.fail}>{x.ok ? 'ปกติ' : 'ขัดข้อง'}</b></div>)}</div>
      </section>
    </main>
  );
}
