'use client';
import { useEffect, useRef, useState } from 'react';
import { Map as MapIcon, Minus, Maximize2, X } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import './trip-map.css';

export type Point = { lat: number; lng: number; name?: string };
export type Trip = { enabled: boolean; gpsSource: 'screen' | 'admin'; dest: Point | null; stops: Point[]; pos: Point | null };
const OFF: Trip = { enabled: false, gpsSource: 'screen', dest: null, stops: [], pos: null };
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
const km = (m: number) => (m < 1000 ? `${Math.round(m)} ม.` : `${(m / 1000).toFixed(1)} กม.`);

function MapView({ trip, onEta }: { trip: Trip; onEta: (s: string) => void }) {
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
    }, () => onEta('โหลดแผนที่ไม่สำเร็จ'));
    return () => { live = false; watch?.disconnect(); m.current?.map.remove(); m.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const s = m.current;
    if (!ready || !s) return;
    const { L, map, marks } = s;
    const points = [...trip.stops, ...(trip.dest ? [trip.dest] : [])];
    marks.clearLayers();
    points.forEach((p, i) => L.circleMarker([p.lat, p.lng], { radius: 9, color: '#fff', fillOpacity: 1, fillColor: p === trip.dest ? '#ff453a' : '#ffb020' }).bindTooltip(String(i + 1), { permanent: true }).addTo(marks));
    if (trip.pos) {
      if (!s.bus) s.bus = L.marker([trip.pos.lat, trip.pos.lng], { icon: L.divIcon({ className: 'tm-bus', html: '🚌', iconSize: [36, 36] }) }).addTo(map);
      s.bus.setLatLng([trip.pos.lat, trip.pos.lng]);
      map.panTo([trip.pos.lat, trip.pos.lng], { animate: true, duration: 1 });
    } else if (points.length) map.fitBounds(points.map((p) => [p.lat, p.lng]), { padding: [30, 30], maxZoom: 15 });

    // คำนวณเส้นทางใหม่เมื่อจุดเปลี่ยน หรือรถขยับเกิน 150 ม. (ไม่ถี่กว่า 15 วินาที)
    const key = JSON.stringify(points);
    const moved = trip.pos && (!s.last || (meters(s.last.pos, trip.pos) > 150 && Date.now() - s.last.at > 15000));
    if (key === s.key && !moved) return;
    s.key = key;
    s.last = trip.pos && { pos: trip.pos, at: Date.now() };
    const path = [...(trip.pos ? [trip.pos] : []), ...points];
    if (path.length < 2) { s.line.setLatLngs([]); onEta(''); return; }
    fetch(`https://router.project-osrm.org/route/v1/driving/${path.map((p) => `${p.lng},${p.lat}`).join(';')}?overview=full&geometries=geojson`)
      .then((r) => r.json()).then((d) => {
        const route = d.routes?.[0];
        if (!route || m.current !== s || s.key !== key) return;
        s.line.setLatLngs(route.geometry.coordinates.map(([x, y]: number[]) => [y, x]));
        onEta(`${km(route.distance)} • ประมาณ ${Math.ceil(route.duration / 60)} นาที`);
      }).catch(() => onEta('คำนวณเส้นทางไม่สำเร็จ'));
  }, [trip, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="tm-map" />;
}

export default function TripMap({ roomId, hostSecret, mode }: { roomId: string; hostSecret?: string; mode: 'screen' | 'admin' }) {
  const [trip, setTrip] = useState<Trip>(OFF);
  const [open, setOpen] = useState(false);
  const [eta, setEta] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Point[]>([]);
  const [note, setNote] = useState('');

  useEffect(() => {
    const socket = getSocket();
    const on = (t: Trip) => setTrip(t);
    socket.on('trip-state', on);
    const ask = () => socket.emit('trip-get', { roomId });
    ask();
    const timer = setInterval(ask, 5000);
    return () => { clearInterval(timer); socket.off('trip-state', on); };
  }, [roomId]);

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
  const pick = (p: Point, stop: boolean) => { set(stop ? { stops: [...trip.stops, p] } : { dest: p }); setFound([]); setQ(''); };

  const next = trip.stops[0] || trip.dest;
  const away = next && trip.pos ? meters(trip.pos, next) : null;
  const near = away !== null && away < 500;
  const info = next ? `${trip.stops.length ? 'แวะ' : 'ปลายทาง'}: ${next.name}` : 'ยังไม่ได้ตั้งปลายทาง';

  if (mode === 'screen') {
    if (!trip.enabled) return null;
    return (
      <aside className={`tm-widget ${open ? 'side' : ''} ${near ? 'near' : ''}`}>
        <header>
          <div><b>{near ? 'ใกล้ถึงแล้ว • ' : ''}{info}</b><small>{note || [away !== null && `อีก ${km(away)}`, eta && `ทั้งเส้นทาง ${eta}`].filter(Boolean).join(' • ')}</small></div>
          <button type="button" onClick={() => setOpen(!open)} aria-label={open ? 'ย่อ' : 'ขยาย'}>{open ? <Minus size={20} /> : <Maximize2 size={18} />}</button>
        </header>
        <MapView trip={trip} onEta={setEta} />
      </aside>
    );
  }

  return (
    <>
      <button type="button" className="tm-fab" onClick={() => setOpen(true)}><MapIcon size={18} /> แผนที่รถ</button>
      {open && (
        <div className="tm-sheet">
          <header><b>แผนที่รถบัส</b><button type="button" onClick={() => setOpen(false)} aria-label="ปิด"><X size={20} /></button></header>
          <button type="button" className={trip.enabled ? 'on' : ''} onClick={() => set({ enabled: !trip.enabled })}>{trip.enabled ? 'เปิดใช้งานอยู่ (กดเพื่อปิด)' : 'ปิดอยู่ (กดเพื่อเปิด)'}</button>
          {trip.enabled && (
            <>
              <div className="tm-line">ดึง GPS จาก
                {(['screen', 'admin'] as const).map((s) => <button type="button" key={s} className={trip.gpsSource === s ? 'on' : ''} onClick={() => set({ gpsSource: s })}>{s === 'screen' ? 'จอรถ' : 'เครื่องแอดมิน'}</button>)}
              </div>
              <form className="tm-line" onSubmit={(e) => { e.preventDefault(); search(); }}>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาสถานที่" /><button type="submit">ค้นหา</button>
              </form>
              {note && <small>{note}</small>}
              {found.map((p) => (
                <div className="tm-line tm-item" key={`${p.lat},${p.lng}`}><span>{p.name}</span><button type="button" onClick={() => pick(p, false)}>ปลายทาง</button><button type="button" onClick={() => pick(p, true)}>แวะ</button></div>
              ))}
              {trip.stops.map((p, i) => (
                <div className="tm-line tm-item" key={i}><span>แวะ {i + 1}: {p.name}</span><button type="button" onClick={() => set({ stops: trip.stops.filter((_, n) => n !== i) })}>ถึงแล้ว / ลบ</button></div>
              ))}
              {trip.dest && <div className="tm-line tm-item"><span>ปลายทาง: {trip.dest.name}</span><button type="button" onClick={() => set({ dest: null })}>ลบ</button></div>}
              <small>{eta}</small>
              <MapView trip={trip} onEta={setEta} />
            </>
          )}
        </div>
      )}
    </>
  );
}
