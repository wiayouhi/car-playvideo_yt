'use client';
import { useEffect, useRef, useState } from 'react';
import { Minus, Route, Scan } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import './trip-map.css';

export type Point = { lat: number; lng: number; name?: string };
export type Trip = { enabled: boolean; gpsSource: 'screen' | 'admin'; dest: Point | null; stops: Point[]; pos: Point | null; origin: Point | null; view: 'always' | 'near' | 'mini' };
const OFF: Trip = { enabled: false, gpsSource: 'screen', dest: null, stops: [], pos: null, origin: null, view: 'always' };
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet';

/* eslint-disable @typescript-eslint/no-explicit-any */
let leaflet: Promise<any> | null = null;
const loadLeaflet = () => leaflet ||= new Promise((ok, fail) => {
  const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${CDN}.min.css` });
  const js = Object.assign(document.createElement('script'), { src: `${CDN}.min.js` });
  js.onload = () => ok((window as any).L);
  js.onerror = () => { leaflet = null; js.remove(); fail(new Error('leaflet')); };
  document.head.append(css, js);
});

const meters = (a: Point, b: Point) => {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  return Math.hypot(x, (b.lat - a.lat) * r) * 6371000;
};
type Step = { distance: number; name: string; maneuver: { type: string; modifier?: string; location: number[] } };
type Guide = { eta: string; step?: Step; first?: number };
const turn = (st?: Step): [string, string] => {
  if (!st) return ['↑', 'ตรงไป'];
  const { type, modifier: d = '' } = st.maneuver;
  if (type === 'arrive') return ['◎', 'ถึงจุดหมาย'];
  if (type.includes('round') || type === 'rotary') return ['↻', 'เข้าวงเวียน'];
  if (d === 'uturn') return ['↶', 'กลับรถ'];
  const slight = d.includes('slight');
  if (d.includes('left')) return [slight ? '↖' : '←', slight ? 'เบี่ยงซ้าย' : 'เลี้ยวซ้าย'];
  if (d.includes('right')) return [slight ? '↗' : '→', slight ? 'เบี่ยงขวา' : 'เลี้ยวขวา'];
  return ['↑', 'ตรงไป'];
};
const km = (m: number) => (m < 1000 ? `${Math.round(m)} ม.` : `${(m / 1000).toFixed(1)} กม.`);

function MapView({ trip, follow, onGuide }: { trip: Trip; follow: boolean; onGuide: (g: Guide) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const m = useRef<any>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    let watch: ResizeObserver | undefined;
    loadLeaflet().then((L) => {
      if (!live || !box.current) return;
      const map = L.map(box.current).setView([13.7563, 100.5018], 11);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(map);
      m.current = { L, map, marks: L.layerGroup().addTo(map), line: L.polyline([], { weight: 6, color: '#2f80ff' }).addTo(map), bus: null, last: null, key: '' };
      watch = new ResizeObserver(() => map.invalidateSize());
      watch.observe(box.current);
      setReady(true);
    }, () => onGuide({ eta: 'โหลดแผนที่ไม่สำเร็จ' }));
    return () => { live = false; watch?.disconnect(); m.current?.map.remove(); m.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const s = m.current;
    if (!ready || !s) return;
    const { L, map, marks } = s;
    const points = [...trip.stops, ...(trip.dest ? [trip.dest] : [])];
    marks.clearLayers();
    points.forEach((p, i) => L.circleMarker([p.lat, p.lng], { radius: 9, color: '#fff', fillOpacity: 1, fillColor: p === trip.dest ? '#ff453a' : '#ffb020' }).bindTooltip(String(i + 1), { permanent: true }).addTo(marks));
    const from = trip.pos || trip.origin;
    if (from) {
      if (!s.bus) s.bus = L.marker([from.lat, from.lng], { icon: L.divIcon({ className: 'tm-bus', html: '🚌', iconSize: [36, 36] }) }).addTo(map);
      s.bus.setLatLng([from.lat, from.lng]);
    } else if (s.bus) { s.bus.remove(); s.bus = null; }
    const fit = () => {
      if (follow && trip.pos) map.setView([trip.pos.lat, trip.pos.lng], 17, { animate: true });
      else {
        const all = [...(from ? [from] : []), ...points].map((p) => [p.lat, p.lng]);
        if (all.length) map.fitBounds(all, { padding: [36, 36], maxZoom: 16 });
      }
    };
    fit();

    // ขอเส้นทางใหม่เมื่อจุดเปลี่ยน หรือรถขยับเกิน 50 ม. (ไม่ถี่กว่า 8 วินาที)
    const path = [...(from ? [from] : []), ...points];
    const key = JSON.stringify([points, trip.pos ? 'gps' : trip.origin]);
    const moved = trip.pos && s.last && meters(s.last.pos, trip.pos) > 50 && Date.now() - s.last.at > 8000;
    if (key === s.key && !moved) return;
    s.key = key;
    s.last = from && { pos: from, at: Date.now() };
    if (path.length < 2) { s.line.setLatLngs([]); onGuide({ eta: points.length ? 'รอ GPS หรือกำหนดต้นทาง' : '' }); return; }
    // เส้นตรงชั่วคราวระหว่างรอเส้นทางจริง
    if (!moved) s.line.setStyle({ dashArray: '6 10' }).setLatLngs(path.map((p) => [p.lat, p.lng]));
    fetch(`https://router.project-osrm.org/route/v1/driving/${path.map((p) => `${p.lng},${p.lat}`).join(';')}?overview=full&geometries=geojson&steps=true`)
      .then((r) => r.json()).then((d) => {
        const route = d.routes?.[0];
        if (m.current !== s || s.key !== key) return;
        if (!route) throw new Error('route');
        s.line.setStyle({ dashArray: null }).setLatLngs(route.geometry.coordinates.map(([x, y]: number[]) => [y, x]));
        const steps: Step[] = route.legs[0].steps;
        onGuide({ eta: `${km(route.distance)} • ${Math.ceil(route.duration / 60)} นาที`, step: steps[1], first: steps[0]?.distance });
      }).catch(() => { if (s.key === key) { s.key = ''; onGuide({ eta: 'คำนวณเส้นทางไม่ได้ จะลองใหม่' }); } });
  }, [trip, ready, follow]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="tm-map" />;
}

function useTrip(roomId: string) {
  const [trip, setTrip] = useState<Trip>(OFF);
  useEffect(() => {
    const socket = getSocket();
    const on = (t: Trip) => setTrip(t);
    socket.on('trip-state', on);
    const ask = () => socket.emit('trip-get', { roomId });
    ask();
    const timer = setInterval(ask, 5000);
    return () => { clearInterval(timer); socket.off('trip-state', on); };
  }, [roomId]);
  return trip;
}

function useGps(trip: Trip, roomId: string, mode: 'screen' | 'admin', hostSecret?: string) {
  const [note, setNote] = useState('');
  const sending = trip.enabled && trip.gpsSource === mode;
  useEffect(() => {
    if (!sending) return;
    if (!navigator.geolocation) { setNote('อุปกรณ์นี้ไม่รองรับ GPS'); return; }
    let at = 0;
    const id = navigator.geolocation.watchPosition(({ coords }) => {
      setNote('');
      if (Date.now() - at < 3000) return;
      at = Date.now();
      getSocket().emit('trip-gps', { roomId, hostSecret, from: mode, pos: { lat: coords.latitude, lng: coords.longitude } });
    }, () => setNote('ดึง GPS ไม่ได้ กรุณาอนุญาตตำแหน่ง (ต้องใช้ HTTPS)'), { enableHighAccuracy: true });
    return () => navigator.geolocation.clearWatch(id);
  }, [sending, roomId, hostSecret, mode]);
  return sending ? note : '';
}

/** วางไว้ระดับหน้า เพื่อให้ส่ง GPS ต่อเนื่องแม้สลับแท็บ */
export function TripGps({ roomId, hostSecret }: { roomId: string; hostSecret?: string }) {
  const note = useGps(useTrip(roomId), roomId, 'admin', hostSecret);
  return note ? <div className="tm-warn">{note}</div> : null;
}

export default function TripScreen({ roomId }: { roomId: string; mode?: 'screen' }) {
  const trip = useTrip(roomId);
  const note = useGps(trip, roomId, 'screen');
  const [guide, setGuide] = useState<Guide>({ eta: '' });
  const [manual, setManual] = useState<boolean | null>(null);
  const [follow, setFollow] = useState(true);
  useEffect(() => setManual(null), [trip.view]);
  if (!trip.enabled) return null;

  const next = trip.stops[0] || trip.dest;
  const from = trip.pos || trip.origin;
  const away = next && from ? meters(from, next) : null;
  const near = away !== null && away < 1000;
  const open = manual ?? (trip.view === 'always' || (trip.view === 'near' && near));
  const [arrow, label] = turn(guide.step);
  const toTurn = guide.step && trip.pos ? meters(trip.pos, { lng: guide.step.maneuver.location[0], lat: guide.step.maneuver.location[1] }) : guide.first;
  const head = guide.step ? `${label} ในอีก ${km(toTurn || 0)}` : next ? 'กำลังรอเส้นทาง' : 'ยังไม่ได้ตั้งปลายทาง';
  const sub = note || [next?.name, away !== null && `เหลือ ${km(away)}`].filter(Boolean).join(' • ');

  return (
    <>
      {!open && (trip.view !== 'near' || near || manual === false) && (
        <button type="button" className={`tm-mini ${near ? 'near' : ''}`} onClick={() => setManual(true)}>
          <i>{arrow}</i><span><b>{head}</b><small>{sub}</small></span>
        </button>
      )}
      <aside className={`tm-side ${open ? 'on' : ''}`} aria-hidden={!open}>
        <div className="tm-inner">
          <header>
            <b><Route size={18} /> เส้นทาง <em>BETA</em></b>
            <button type="button" onClick={() => setFollow(!follow)} aria-label="สลับมุมมอง"><Scan size={16} /> {follow ? 'ดูทั้งเส้นทาง' : 'ตามรถ'}</button>
            <button type="button" onClick={() => setManual(false)} aria-label="ย่อ"><Minus size={16} /></button>
          </header>
          <div className={`tm-turn ${near ? 'near' : ''}`} key={arrow + next?.name}><i>{arrow}</i><span><b>{head}</b><small>{sub}</small></span></div>
          <MapView trip={trip} follow={follow} onGuide={setGuide} />
          {guide.eta && <small>ทั้งเส้นทาง {guide.eta}</small>}
          <ol>{[...trip.stops, ...(trip.dest ? [trip.dest] : [])].map((p, i) => <li key={i}><em>{i + 1}</em><span>{p.name}</span></li>)}</ol>
        </div>
      </aside>
    </>
  );
}

export function TripSettings({ roomId, hostSecret }: { roomId: string; hostSecret?: string }) {
  const trip = useTrip(roomId);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Point[]>([]);
  const [note, setNote] = useState('');
  const [guide, setGuide] = useState<Guide>({ eta: '' });
  const set = (patch: Partial<Trip>) => getSocket().emit('trip-set', { roomId, hostSecret, patch });
  const search = async () => {
    if (!q.trim()) return;
    setNote('กำลังค้นหา…');
    try {
      const d = await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=4&countrycodes=th&accept-language=th&q=${encodeURIComponent(q.trim())}`)).json();
      setFound(d.map((x: any) => ({ lat: Number(x.lat), lng: Number(x.lon), name: x.display_name.split(',').slice(0, 2).join(',') })));
      setNote(d.length ? '' : 'ไม่พบสถานที่');
    } catch { setNote('ค้นหาสถานที่ไม่สำเร็จ'); }
  };
  const pick = (patch: Partial<Trip>) => { set(patch); setFound([]); setQ(''); };
  const choice = <K extends 'gpsSource' | 'view'>(key: K, list: [Trip[K], string][]) => (
    <div className="tm-seg">{list.map(([v, label]) => <button type="button" key={v} className={trip[key] === v ? 'on' : ''} onClick={() => set({ [key]: v })}>{label}</button>)}</div>
  );
  const rows: [string, Point, Partial<Trip>][] = [
    ...(trip.origin ? [['ต้นทาง', trip.origin, { origin: null }] as [string, Point, Partial<Trip>]] : []),
    ...trip.stops.map((p, i): [string, Point, Partial<Trip>] => [`แวะ ${i + 1}`, p, { stops: trip.stops.filter((_, n) => n !== i) }]),
    ...(trip.dest ? [['ปลายทาง', trip.dest, { dest: null }] as [string, Point, Partial<Trip>]] : []),
  ];

  return (
    <section className="tm-card">
      <header>
        <b><Route size={18} /> แผนที่รถบัส <em>BETA</em></b>
        <button type="button" role="switch" aria-checked={trip.enabled} className={`tm-switch ${trip.enabled ? 'on' : ''}`} onClick={() => set({ enabled: !trip.enabled })} aria-label="เปิดปิดแผนที่"><i /></button>
      </header>
      {trip.enabled && (
        <>
          <small>การแสดงบนจอรถ</small>
          {choice('view', [['always', 'เปิดตลอด'], ['near', 'เมื่อใกล้ถึง'], ['mini', 'วิดเจ็ตเล็ก']])}
          <small>ดึง GPS จาก</small>
          {choice('gpsSource', [['screen', 'จอรถ'], ['admin', 'เครื่องแอดมิน']])}
          <form className="tm-line" onSubmit={(e) => { e.preventDefault(); search(); }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาสถานที่" /><button type="submit">ค้นหา</button>
          </form>
          {note && <small>{note}</small>}
          {found.map((p) => (
            <div className="tm-line tm-item" key={`${p.lat},${p.lng}`}><span>{p.name}</span><button type="button" onClick={() => pick({ origin: p })}>ต้นทาง</button><button type="button" onClick={() => pick({ stops: [...trip.stops, p] })}>แวะ</button><button type="button" onClick={() => pick({ dest: p })}>ปลายทาง</button></div>
          ))}
          {rows.map(([label, p, patch]) => <div className="tm-line tm-item" key={label}><span>{label}: {p.name}</span><button type="button" onClick={() => set(patch)}>ลบ</button></div>)}
          <MapView trip={trip} follow={false} onGuide={setGuide} />
          <small>{guide.eta}</small>
        </>
      )}
    </section>
  );
}
