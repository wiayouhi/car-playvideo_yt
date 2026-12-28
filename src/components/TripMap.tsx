'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, ArrowUpLeft, ArrowUpRight, Bus, ChevronRight, CornerUpLeft, CornerUpRight, Flag, Minus, RefreshCw, RotateCcw, Route, Scan, X, type LucideIcon } from 'lucide-react';
import { getSocket } from '@/lib/socket';
import './trip-map.css';

export type Point = { lat: number; lng: number; name?: string };
export type Trip = { enabled: boolean; gpsSource: 'screen' | 'admin'; dest: Point | null; stops: Point[]; pos: Point | null; origin: Point | null; view: 'always' | 'near' | 'mini'; bar: boolean; eco: boolean; width?: number; widthAt?: number; follow?: boolean; barAuto?: boolean; showSpeed?: boolean; showProgress?: boolean; anim?: boolean; chip?: boolean; showInvite?: boolean; hideCode?: boolean; showReq?: boolean; showNext?: boolean; autoZoom?: boolean; autoTop?: boolean; speed?: number | null; speedAt?: number; odo?: number; road?: { next: number; total: number; min: number; at: number } | null };
const OFF: Trip = { enabled: false, gpsSource: 'screen', dest: null, stops: [], pos: null, origin: null, view: 'always', bar: false, eco: false, width: 0, widthAt: 0, follow: true, barAuto: true, showSpeed: true, showProgress: true, anim: true, chip: true, showInvite: true, showReq: true, showNext: true, autoZoom: true, autoTop: true };
/* eslint-disable @typescript-eslint/no-explicit-any */
const CDN = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl';
let glLib: Promise<any> | null = null;
const loadGl = () => glLib ||= new Promise((ok, fail) => {
  const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${CDN}.css` });
  const js = Object.assign(document.createElement('script'), { src: `${CDN}.js` });
  js.onload = () => ok((window as any).maplibregl);
  js.onerror = () => { glLib = null; js.remove(); fail(new Error('maplibre')); };
  document.head.append(css, js);
});

const meters = (a: Point, b: Point) => {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  return Math.hypot(x, (b.lat - a.lat) * r) * 6371000;
};
type Step = { distance: number; name: string; maneuver: { type: string; modifier?: string; location: number[] } };
type Guide = { eta: string; step?: Step; toTurn?: number; ahead?: number[]; pace?: number };
const turn = (st?: Step): [LucideIcon, string] => {
  if (!st) return [ArrowUp, 'ตรงไป'];
  const { type, modifier: d = '' } = st.maneuver;
  if (type === 'arrive') return [Flag, 'ถึงจุดแวะ'];
  if (type.includes('round') || type === 'rotary') return [RefreshCw, 'เข้าวงเวียน'];
  if (d === 'uturn') return [RotateCcw, 'กลับรถ'];
  const slight = d.includes('slight');
  if (d.includes('left')) return slight ? [ArrowUpLeft, 'เบี่ยงซ้าย'] : [CornerUpLeft, 'เลี้ยวซ้าย'];
  if (d.includes('right')) return slight ? [ArrowUpRight, 'เบี่ยงขวา'] : [CornerUpRight, 'เลี้ยวขวา'];
  return [ArrowUp, 'ตรงไป'];
};
const km = (m: number) => (m < 1000 ? `${Math.round(m)} ม.` : `${(m / 1000).toFixed(1)} กม.`);

const svg = (d: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const FLAG = svg('<path d="M5 21V4m0 0h13l-3 4 3 4H5"/>');

type Path = { line: number[][]; cum: number[]; total: number; pace: number; steps: { at: number; step: Step }[]; ends: number[] };
/** ตำแหน่งบนเส้นทางที่ใกล้รถที่สุด (ฉายลงบนแต่ละช่วง) */
function locate(path: Path, p: Point) {
  const k = Math.cos((p.lat * Math.PI) / 180);
  let best = { off: Infinity, along: 0, i: 0, at: [p.lat, p.lng] };
  for (let i = 1; i < path.line.length; i++) {
    const [ay, ax] = path.line[i - 1], [by, bx] = path.line[i];
    const dx = (bx - ax) * k, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((p.lng - ax) * k * dx + (p.lat - ay) * dy) / (dx * dx + dy * dy || 1)));
    const at = [ay + (by - ay) * t, ax + (bx - ax) * t];
    const off = meters(p, { lat: at[0], lng: at[1] });
    if (off < best.off) best = { off, at, i, along: path.cum[i - 1] + (path.cum[i] - path.cum[i - 1]) * t };
  }
  return best;
}

/** จุดบนเส้นทางที่ระยะ d เมตรจากต้นทาง ในรูป [lat, lng] */
function pointAt(path: Path, d: number) {
  let i = 1;
  while (i < path.cum.length - 1 && path.cum[i] < d) i++;
  const t = Math.max(0, Math.min(1, (d - path.cum[i - 1]) / (path.cum[i] - path.cum[i - 1] || 1)));
  const [a, b] = [path.line[i - 1], path.line[i]];
  return { i, at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
}
/** จุดที่ต้องเลี้ยวจริง ไม่นับเบี่ยงเล็กน้อยหรือเปลี่ยนชื่อถนน */
const sharp = ({ maneuver: { type, modifier = '' } }: Step) => type !== 'depart' && type !== 'arrive' && (type.includes('round') || type === 'rotary' || /^(sharp )?(left|right)$|uturn/.test(modifier));
const heading = (a: number[], b: number[]) => (Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]) * 180) / Math.PI;
const geo = (line: number[][]) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line.map(([y, x]) => [x, y]) } });

function MapView({ trip, follow, onGuide }: { trip: Trip; follow: boolean; onGuide: (g: Guide) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const m = useRef<any>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    let watch: ResizeObserver | undefined;
    loadGl().then((gl) => {
      if (!live || !box.current) return;
      const map = new gl.Map({ container: box.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [100.5018, 13.7563], zoom: 11, maxPitch: 65, fadeDuration: trip.eco ? 0 : 150, ...(trip.eco ? { pixelRatio: 1, antialias: false } : {}) });
      const s: any = { gl, map, marks: [], bus: null, path: null, key: '', at: 0, fix: null, shown: 0, pos: null, bearing: 0, follow: false, frame: 0, zoom: 17, pitch: 58, lift: 0.35, kmh: 0, kmhAt: 0, next: null, auto: { zoom: true, top: true } };
      m.current = s;
      map.on('load', () => {
        map.addSource('route', { type: 'geojson', data: geo([]) });
        const label = map.getStyle().layers.find((l: any) => l.type === 'symbol')?.id;
        for (const [id, color, width] of [['casing', '#0b3d91', 15], ['route', '#3d8bff', 10]] as const)
          map.addLayer({ id, type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } }, label);
        if (trip.eco) for (const l of map.getStyle().layers) if (l.type === 'fill-extrusion') map.setLayoutProperty(l.id, 'visibility', 'none');
        setReady(true);
      });
      watch = new ResizeObserver(() => map.resize());
      watch.observe(box.current);
    }, () => onGuide({ eta: 'โหลดแผนที่ไม่สำเร็จ' }));
    return () => { live = false; watch?.disconnect(); cancelAnimationFrame(m.current?.frame); m.current?.map.remove(); m.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // วาดต่อเนื่องทุกเฟรม: เกาะเส้นทาง ทำนายตำแหน่งระหว่างรอ GPS และหมุนแผนที่ตามหัวรถ
  useEffect(() => {
    const s = m.current;
    if (!ready || !s) return;
    let last = performance.now(), drawn = 0, told = 0;
    const tick = (now: number) => {
      s.frame = requestAnimationFrame(tick);
      if (trip.eco && now - last < 66) return; // ราว 15 เฟรมต่อวินาที
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const f = s.fix;
      if (!f || !s.bus) return;
      const ease = 1 - Math.exp(-dt * 3);
      let want = f.raw, face: number | null = null, i = 0;
      if (s.path && f.on) {
        const ahead = Math.min(s.path.total, f.along + f.speed * Math.min(2.5, (now - f.time) / 1000));
        s.shown += (ahead - s.shown) * ease;
        const here = pointAt(s.path, s.shown);
        want = here.at; i = here.i;
        face = heading(want, pointAt(s.path, s.shown + 30).at);
      }
      const prev = s.pos || want;
      s.pos = s.path && f.on ? want : [prev[0] + (want[0] - prev[0]) * ease, prev[1] + (want[1] - prev[1]) * ease];
      if (face !== null) s.bearing += (((face - s.bearing + 540) % 360) - 180) * (1 - Math.exp(-dt * 2.5));
      const at = [s.pos[1], s.pos[0]];
      s.bus.setLngLat(at).setRotation(s.bearing);
      if (s.follow) {
        // เลี้ยวหรือใกล้ถึง = มองตรงจากฟ้า, วิ่งเร็ว = ซูมออก, ช้า = ซูมเข้า
        const turning = Boolean(s.path && f.on && (s.path as Path).steps.some((x) => sharp(x.step) && x.at - s.shown < 90 && x.at - s.shown > -25));
        const near = Boolean(s.next && meters({ lat: s.pos[0], lng: s.pos[1] }, s.next) < 250);
        const top = s.auto.top && (turning || near);
        const kmh = now - s.kmhAt < 8000 ? Math.min(100, s.kmh) : 0;
        const blend = 1 - Math.exp(-dt * 1.6);
        s.pitch += ((trip.eco || top ? 0 : 58) - s.pitch) * blend;
        s.lift += ((top ? 0.12 : 0.35) - s.lift) * blend;
        if (s.auto.zoom) s.zoom += ((top ? 17.6 : 17.8 - (kmh / 100) * 3) - s.zoom) * blend;
        s.map.jumpTo({ center: at, bearing: s.bearing, pitch: s.pitch, ...(s.auto.zoom ? { zoom: s.zoom } : {}), padding: { top: s.map.getContainer().clientHeight * s.lift, bottom: 0, left: 0, right: 0 } });
      }
      if (!s.path || !f.on) return;
      if (now - drawn > (trip.eco ? 1000 : 200)) { drawn = now; s.map.getSource('route').setData(geo([want, ...s.path.line.slice(i)])); }
      if (now - told > 1000) {
        told = now;
        const path: Path = s.path;
        const next = path.steps.find((x) => x.at > s.shown + 15);
        onGuide({ pace: path.pace, eta: km(Math.max(0, path.total - s.shown)), step: next?.step, toTurn: next && next.at - s.shown, ahead: path.ends.map((e) => Math.max(0, e - s.shown)) });
      }
    };
    s.frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(s.frame);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const s = m.current;
    if (!ready || !s) return;
    const { gl, map } = s;
    const points = [...trip.stops, ...(trip.dest ? [trip.dest] : [])];
    s.next = points[0] || null;
    s.auto = { zoom: trip.autoZoom !== false, top: trip.autoTop !== false };
    if (trip.speed !== undefined && trip.speed !== null && trip.speedAt !== s.speedAt) { s.speedAt = trip.speedAt; s.kmh = trip.speed; s.kmhAt = performance.now(); }
    const from = trip.pos || trip.origin;
    const all = [...(from ? [from] : []), ...points];
    const key = JSON.stringify([points, trip.pos ? 'gps' : trip.origin]);
    const changed = key !== s.key;
    const draw = (line: number[][]) => map.getSource('route').setData(geo(line));
    const overview = () => {
      if (!all.length) return;
      const bounds = new gl.LngLatBounds();
      all.forEach((p) => bounds.extend([p.lng, p.lat]));
      map.fitBounds(bounds, { padding: 40, maxZoom: 16, pitch: 0, bearing: 0, duration: 900 });
    };
    if (changed) {
      s.path = null;
      s.marks.forEach((x: any) => x.remove());
      s.marks = points.map((p, i) => {
        const el = document.createElement('div');
        el.className = `tm-pin ${p === trip.dest ? 'end' : ''}`;
        el.innerHTML = p === trip.dest ? FLAG : String(i + 1);
        return new gl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map);
      });
    }
    let off = 0;
    if (from) {
      if (!s.bus) {
        const el = document.createElement('div');
        el.className = 'tm-car';
        el.innerHTML = '<svg viewBox="0 0 48 48" width="46" height="46"><circle cx="24" cy="24" r="22" fill="#fff"/><path d="M24 9l12 29-12-7-12 7z" fill="#1a6dff"/></svg>';
        s.bus = new gl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([from.lng, from.lat]).addTo(map);
        s.pos = [from.lat, from.lng];
      }
      const hit = s.path && locate(s.path, from);
      off = hit ? hit.off : 0;
      const now = performance.now();
      const speed = hit && s.fix?.on ? Math.max(0, Math.min(35, (hit.along - s.fix.along) / Math.max(0.5, (now - s.fix.time) / 1000))) : 0;
      s.fix = { raw: [from.lat, from.lng], on: !!hit && hit.off < 60, along: hit?.along || 0, speed, time: now };
    } else if (s.bus) { s.bus.remove(); s.bus = null; s.fix = null; }

    const following = follow && !!trip.pos;
    if (following && !s.follow) { map.jumpTo({ zoom: 17 }); s.zoom = 17; s.pitch = map.getPitch(); }
    if (!following && (changed || s.follow)) overview();
    s.follow = following;

    // ขอเส้นทางใหม่เฉพาะตอนจุดเปลี่ยนหรือรถออกนอกเส้น
    if (!changed && (off < 60 || Date.now() - s.at < 6000)) return;
    s.key = key;
    s.at = Date.now();
    if (all.length < 2) { draw([]); onGuide({ eta: points.length ? 'รอ GPS หรือกำหนดต้นทาง' : '' }); return; }
    if (changed) draw(all.map((p) => [p.lat, p.lng]));
    fetch(`https://router.project-osrm.org/route/v1/driving/${all.map((p) => `${p.lng},${p.lat}`).join(';')}?overview=full&geometries=geojson&steps=true`)
      .then((r) => r.json()).then((d) => {
        const route = d.routes?.[0];
        if (m.current !== s || s.key !== key) return;
        if (!route) throw new Error('route');
        const line: number[][] = route.geometry.coordinates.map(([x, y]: number[]) => [y, x]);
        const cum = [0];
        for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + meters({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] }));
        let at = 0, end = 0;
        const steps = route.legs.flatMap((l: any) => l.steps.map((step: Step) => { const x = { at, step }; at += step.distance; return x; }));
        s.path = { line, cum, total: route.distance, pace: route.duration / (route.distance || 1), steps: steps.slice(1), ends: route.legs.map((l: any) => (end += l.distance)) };
        const hit = s.fix && locate(s.path, { lat: s.fix.raw[0], lng: s.fix.raw[1] });
        if (hit) { s.shown = hit.along; s.fix = { ...s.fix, on: hit.off < 60, along: hit.along, time: performance.now() }; }
        draw(line);
        onGuide({ pace: s.path.pace, eta: km(route.distance), step: steps[1]?.step, toTurn: steps[1]?.at, ahead: s.path.ends });
      }).catch(() => { if (s.key === key) { s.key = ''; onGuide({ eta: 'คำนวณเส้นทางไม่ได้ จะลองใหม่' }); } });
  }, [trip, ready, follow]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="tm-map" />;
}

export function useTrip(roomId: string) {
  const [trip, setTrip] = useState<Trip>(OFF);
  useEffect(() => {
    const socket = getSocket();
    const on = (t: Trip) => setTrip((old) => (JSON.stringify(old) === JSON.stringify(t) ? old : t));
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
      if (Date.now() - at < 1000) return;
      at = Date.now();
      getSocket().emit('trip-gps', { roomId, hostSecret, from: mode, pos: { lat: coords.latitude, lng: coords.longitude }, speed: coords.speed });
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

/** ความเร็วรถ (กม./ชม.) หายไปเองถ้าไม่มีข้อมูลใหม่ 8 วินาที */
function useSpeed(trip: Trip) {
  const [stale, setStale] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setStale(trip.speedAt || 0), 8000);
    return () => clearTimeout(t);
  }, [trip.speedAt]);
  return trip.speedAt && stale !== trip.speedAt ? trip.speed ?? null : null;
}

/** สัดส่วนที่เดินทางมาแล้ว 0–1 */
const progress = (odo = 0, remain?: number) => (remain === undefined || odo + remain <= 0 ? 0 : odo / (odo + remain));

/** ค้างชิ้นส่วนไว้อีกครู่หลังสั่งซ่อน เพื่อให้เล่นอนิเมชันออกจนจบ */
function useLinger(show: boolean, ms: number) {
  const [kept, setKept] = useState(show);
  useEffect(() => {
    const t = setTimeout(() => setKept(show), show ? 0 : ms);
    return () => clearTimeout(t);
  }, [show, ms]);
  return show || kept;
}

function LineBar({ trip, ahead, head, sub, speed, Icon, out, onOpen, onHide }: { out: boolean; trip: Trip; ahead: number[]; head: string; sub: string; speed: number | null; Icon: LucideIcon; onOpen: () => void; onHide: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  // บอกจอรถว่าแถบสูงเท่าไร หน้าจอจะหดขึ้นแทนการถูกบัง
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const root = document.documentElement;
    const watch = new ResizeObserver(() => root.style.setProperty('--tm-bar-h', `${el.offsetHeight}px`));
    watch.observe(el);
    return () => { watch.disconnect(); root.style.removeProperty('--tm-bar-h'); };
  }, []);
  const names = [...trip.stops, ...(trip.dest ? [trip.dest] : [])];
  const total = ahead.at(-1);
  const done = progress(trip.odo, total) * 100;
  return (
    <div ref={bar} className={`tm-bar ${out ? 'out' : ''}`} onClick={onOpen}>
      <span className="tm-bar-head">
        <i><Icon size={22} /></i><b>{head}</b><small>{sub}</small>
        {speed !== null && <span className="tm-speed"><b>{speed}</b> กม./ชม.</span>}
        {total !== undefined && trip.showProgress !== false && <span className="tm-pct">{Math.round(done)}%</span>}
        <button type="button" aria-label="ปิดแถบ" onClick={(e) => { e.stopPropagation(); onHide(); }}><Minus size={16} /></button>
      </span>
      <span className="tm-track">
        <span className="tm-done" style={{ width: `${done}%` }} />
        {names.map((p, i) => {
          const d = ahead[i];
          const left = d === undefined || !total ? ((i + 1) / names.length) * 100 : done + (d / total) * (100 - done);
          return (
            <span key={i} className={`tm-node ${i === names.length - 1 ? 'end' : ''}`} style={{ left: `${left}%` }}>
              {i === names.length - 1 ? <Flag size={13} /> : i + 1}
              <small>{d === undefined ? p.name : km(d)}</small>
            </span>
          );
        })}
        <span className="tm-node bus" style={{ left: `${done}%` }}><Bus size={14} /></span>
      </span>
    </div>
  );
}

/** รายละเอียดการเดินทาง: มือถือเป็นแผ่นเลื่อนจากล่าง คอมเป็นหน้าต่างสองฝั่ง */
function TripSheet({ trip, out, onClose }: { trip: Trip; out: boolean; onClose: () => void }) {
  const [guide, setGuide] = useState<Guide>({ eta: '' });
  const [now, setNow] = useState(() => Date.now());
  const speed = useSpeed(trip);
  const touch = useRef<number | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    const before = document.body.style.overflow;
    const focused = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    return () => { clearInterval(timer); document.body.style.overflow = before; focused?.focus?.(); };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const points = [...trip.stops, ...(trip.dest ? [trip.dest] : [])];
  const next = points[0];
  const from = trip.pos || trip.origin;
  const d = trip.road?.next ?? guide.ahead?.[0] ?? (next && from ? meters(from, next) : 0);
  const total = trip.road?.total ?? guide.ahead?.[points.length - 1];
  const min = trip.road?.min ?? (guide.pace && guide.ahead ? (guide.ahead[0] * guide.pace) / 60 : undefined);
  const done = progress(trip.odo, total) * 100;
  const [Icon, label] = turn(guide.step);
  const state = d < 80 ? 'here' : d < 1000 ? 'near' : '';
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const stat = (name: string, value: string | number, unit?: string) => (
    <div><small>{name}</small><b key={value}>{value}</b>{unit && <em>{unit}</em>}</div>
  );

  // หยุด event ไว้ ไม่ให้หน้าข้างหลังคิดว่าเป็นการปัดเปลี่ยนแท็บ
  return createPortal(
    <div className={`tp-back ${out ? 'out' : ''}`} onClick={(e) => { e.stopPropagation(); onClose(); }} onTouchStart={stop} onTouchEnd={stop} onPointerDown={stop} onPointerMove={stop}>
      <section className="tp" role="dialog" aria-modal="true" aria-label="รายละเอียดการเดินทาง" onClick={stop}>
        <div className="tp-handle" onTouchStart={(e) => { touch.current = e.touches[0].clientY; }} onTouchEnd={(e) => { if (touch.current !== null && e.changedTouches[0].clientY - touch.current > 60) onClose(); touch.current = null; }}><i /></div>
        <div className="tp-map"><MapView trip={trip} follow={false} onGuide={setGuide} /></div>
        <div className="tp-info">
          <header>
            <div><small className={state}>{state === 'here' ? 'ถึงแล้ว' : state === 'near' ? 'ใกล้ถึงแล้ว' : 'กำลังเดินทางไป'}</small><h2>{next?.name || 'ปลายทาง'}</h2></div>
            <button ref={closeButton} type="button" aria-label="ปิด" onClick={onClose}><X size={20} /></button>
          </header>
          <div className="tp-stats">
            {stat('เหลือ', d < 1000 ? Math.round(d) : (d / 1000).toFixed(1), d < 1000 ? 'ม.' : 'กม.')}
            {stat('ถึงประมาณ', min === undefined ? '—' : new Date(now + min * 60000).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }), min === undefined ? '' : `อีก ${Math.max(1, Math.round(min))} นาที`)}
            {trip.showSpeed !== false && stat('ความเร็ว', speed ?? '—', 'กม./ชม.')}
          </div>
          <div className="tp-progress">
            <div className="tp-track"><i style={{ width: `${done}%` }} /><span style={{ left: `${done}%` }}><Bus size={14} /></span></div>
            <small>เดินทางแล้ว {Math.round(done)}%{total !== undefined && ` จาก ${km((trip.odo || 0) + total)}`}</small>
          </div>
          {guide.step && <div className="tp-turn" key={label}><i><Icon size={22} /></i><span><b>{label}</b><small>อีก {km(guide.toTurn || 0)}{guide.step.name && ` เข้า ${guide.step.name}`}</small></span></div>}
          <ol>
            {points.map((p, i) => (
              <li key={p.name + String(i)} style={{ animationDelay: `${0.3 + i * 0.07}s` }}>
                <em>{i === points.length - 1 ? <Flag size={13} /> : i + 1}</em>
                <span>{p.name}</span>
                {guide.ahead?.[i] !== undefined && <small>{km(guide.ahead[i])}</small>}
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>,
    document.body,
  );
}

/** การ์ดระยะทางบนมือถือ/คอมของผู้โดยสาร แตะเพื่อดูรายละเอียด */
export function TripChip({ roomId, fallback }: { roomId: string; fallback?: string }) {
  const trip = useTrip(roomId);
  const speed = useSpeed(trip);
  const [sheet, setSheet] = useState<'closed' | 'open' | 'out'>('closed');
  const close = useCallback(() => setSheet((v) => (v === 'open' ? 'out' : v)), []);
  useEffect(() => {
    if (sheet !== 'out') return;
    const t = setTimeout(() => setSheet('closed'), 380);
    return () => clearTimeout(t);
  }, [sheet]);
  const next = trip.stops[0] || trip.dest;
  const from = trip.pos || trip.origin;
  const visible = Boolean(trip.enabled && trip.chip !== false && next && from);
  const kept = useLinger(visible, 350);
  if (!kept || !next || !from) return fallback ? <>{fallback}</> : null;
  const d = trip.road?.next ?? meters(from, next);
  const state = d < 80 ? 'here' : d < 1000 ? 'near' : '';
  const text = state === 'here' ? `ถึง ${next.name} แล้ว` : state === 'near' ? `ใกล้ถึง ${next.name}` : next.name || 'ปลายทาง';
  const sub = [state !== 'here' && `อีก ${trip.road ? '' : 'ประมาณ '}${km(d)}`, trip.road && !state && `~${Math.max(1, Math.round(trip.road.min))} นาที`, speed !== null && trip.showSpeed !== false && `${speed} กม./ชม.`].filter(Boolean).join(' · ');
  return (
    <>
      <button type="button" className={`tm-chip ${state} ${visible ? '' : 'out'}`} onClick={(e) => { e.stopPropagation(); setSheet('open'); }} aria-haspopup="dialog">
        <span className="tm-chip-icon"><Bus size={17} /></span>
        <span className="tm-chip-text" key={state}><b>{text}</b><small>{sub || 'แตะเพื่อดูรายละเอียด'}</small></span>
        <ChevronRight size={18} />
        <i style={{ width: `${progress(trip.odo, trip.road?.total ?? meters(from, trip.dest || next)) * 100}%` }} />
      </button>
      {sheet !== 'closed' && <TripSheet trip={trip} out={sheet === 'out' || !visible} onClose={close} />}
    </>
  );
}

/** บอกหน้าจอว่าแผนที่กินความกว้างเท่าไร แถบบนจะได้อยู่แค่ฝั่งซ้าย */
function SideWidth({ value }: { value: string }) {
  useEffect(() => {
    const root = document.documentElement;
    // ตอนปิด รอให้ชิ้นส่วนในแผงออกก่อน แถบบนค่อยเลื่อนตาม
    const t = setTimeout(() => root.style.setProperty('--tm-side-w', value), value === '0px' ? 250 : 0);
    return () => clearTimeout(t);
  }, [value]);
  useEffect(() => () => { document.documentElement.style.removeProperty('--tm-side-w'); }, []);
  return null;
}

export default function TripScreen({ roomId, busy }: { roomId: string; mode?: 'screen'; busy?: boolean }) {
  const trip = useTrip(roomId);
  const note = useGps(trip, roomId, 'screen');
  const [guide, setGuide] = useState<Guide>({ eta: '' });
  const [manual, setManual] = useState<boolean | null>(null);
  const [follow, setFollow] = useState(true);
  useEffect(() => setFollow(trip.follow !== false), [trip.follow]);
  useEffect(() => {
    document.documentElement.classList.toggle('tm-still', trip.anim === false);
    return () => document.documentElement.classList.remove('tm-still');
  }, [trip.anim]);
  const [hidden, setHidden] = useState(false);
  const live = useSpeed(trip);
  const speed = trip.showSpeed === false ? null : live;
  // รอให้แผงคิวออกจนสุดก่อน ค่อยกางแผนที่
  const [free, setFree] = useState(!busy);
  useEffect(() => {
    const t = setTimeout(() => setFree(!busy), busy ? 0 : 2000);
    return () => clearTimeout(t);
  }, [busy]);
  // ลากบนจอมีผลจนกว่าแอดมินจะตั้งความกว้างใหม่
  const [local, setLocal] = useState<{ px: number; at: number } | null>(() => {
    try { return JSON.parse(localStorage.getItem('tm-width-v2') || 'null'); } catch { return null; }
  });
  const [dragging, setDragging] = useState(false);
  const at = trip.widthAt || 0;
  const width = local && local.at === at ? `min(${local.px}px, 50vw)` : trip.width ? `${trip.width}vw` : null;
  const resize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const next = { px: Math.round(Math.max(280, Math.min(window.innerWidth / 2, window.innerWidth - e.clientX))), at };
    setLocal(next);
    localStorage.setItem('tm-width-v2', JSON.stringify(next));
  };
  const sentAt = useRef(0);
  useEffect(() => {
    const { ahead, pace } = guide;
    if (!trip.enabled || !trip.pos || !ahead?.length || !pace || Date.now() - sentAt.current < 4000) return;
    sentAt.current = Date.now();
    getSocket().emit('trip-progress', { roomId, next: ahead[0], total: ahead[ahead.length - 1], min: (ahead[0] * pace) / 60 });
  }, [guide, roomId, trip.enabled, trip.pos]);
  useEffect(() => setManual(null), [trip.view]);
  useEffect(() => setHidden(false), [trip.bar]);
  useEffect(() => {
    document.documentElement.classList.toggle('tm-eco', trip.eco);
    return () => document.documentElement.classList.remove('tm-eco');
  }, [trip.eco]);
  // alive: เปิดช้าหนึ่งจังหวะให้มีอนิเมชันเข้า และอยู่ต่อจนอนิเมชันออกจบ
  const [alive, setAlive] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setAlive(trip.enabled), trip.enabled ? 60 : 1200);
    return () => clearTimeout(t);
  }, [trip.enabled]);

  const next = trip.stops[0] || trip.dest;
  const from = trip.pos || trip.origin;
  const away = next && from ? meters(from, next) : null;
  const near = away !== null && away < 1000;
  const wanted = trip.enabled && (manual ?? (trip.view === 'always' || (trip.view === 'near' && near)));
  // คิวเปิดอยู่: ยุบแผงข้างเป็นแถบล่าง จอจะได้ไม่แน่น
  const open = alive && wanted && !busy && free;
  const hasBar = trip.enabled && (trip.bar || Boolean(trip.barAuto !== false && wanted && (busy || !free)));
  const bar = hasBar && !hidden;
  const mini = trip.enabled && !wanted && !bar && (trip.view !== 'near' || near || manual === false);
  const keepBar = useLinger(bar, 450);
  const keepMini = useLinger(mini, 350);
  const [Icon, label] = turn(guide.step);
  const toTurn = guide.toTurn;
  const head = guide.step ? `${label} ในอีก ${km(toTurn || 0)}` : next ? 'กำลังรอเส้นทาง' : 'ยังไม่ได้ตั้งปลายทาง';
  const sub = note || [next?.name, away !== null && `เหลือ ${km(away)}`].filter(Boolean).join(' • ');

  if (!trip.enabled && !alive) return null;

  return (
    <>
      {keepBar && <LineBar out={!bar} trip={trip} ahead={guide.ahead || []} head={head} sub={sub} speed={speed} Icon={Icon} onOpen={() => setManual(true)} onHide={() => setHidden(true)} />}
      {hasBar && hidden && <button type="button" className="tm-show" onClick={() => setHidden(false)}><Route size={16} /> แถบเส้นทาง</button>}
      {keepMini && (
        <button type="button" className={`tm-mini ${near ? 'near' : ''} ${mini ? '' : 'out'}`} onClick={() => setManual(true)}>
          <i><Icon size={28} /></i><span><b>{head}</b><small>{sub}</small></span>
        </button>
      )}
      <SideWidth value={open ? width || 'min(440px, 46vw)' : '0px'} />
      {/* หยุด pointer ไว้ตรงนี้ ไม่งั้นการลากจะปลุกแถบคิวแล้วแผนที่หุบ */}
      <aside className={`tm-side ${open ? 'on' : ''} ${dragging ? 'drag' : ''}`} aria-hidden={!open} style={width ? ({ '--w': width } as React.CSSProperties) : undefined} onPointerMove={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <div className="tm-grip" role="separator" aria-orientation="vertical" aria-label="ลากเพื่อปรับความกว้างแผนที่"
          onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); }}
          onPointerMove={resize} onLostPointerCapture={() => setDragging(false)}
          onDoubleClick={() => { setLocal(null); localStorage.removeItem('tm-width-v2'); }} />
        <div className="tm-inner">
          <header>
            <b><Route size={18} /> เส้นทาง <em>BETA</em></b>
            <button type="button" onClick={() => setFollow(!follow)} aria-label="สลับมุมมอง"><Scan size={16} /> {follow ? 'ดูทั้งเส้นทาง' : 'ตามรถ'}</button>
            <button type="button" onClick={() => setManual(false)} aria-label="ย่อ"><Minus size={16} /></button>
          </header>
          <div className={`tm-turn ${near ? 'near' : ''}`} key={label + next?.name}><i><Icon size={28} /></i><span><b>{head}</b><small>{sub}</small></span></div>
          <MapView key={trip.eco ? 'eco' : 'full'} trip={trip} follow={follow} onGuide={setGuide} />
          <div className="tm-meta">
            {guide.eta && <small>ทั้งเส้นทาง {guide.eta}</small>}
            {speed !== null && <span className="tm-speed"><b>{speed}</b> กม./ชม.</span>}
          </div>
          <ol>{[...trip.stops, ...(trip.dest ? [trip.dest] : [])].slice(0, 2).map((p, i) => <li key={p.name + String(i)}><em>{i + 1}</em><span>{p.name}</span>{guide.ahead?.[i] !== undefined && <small>{km(guide.ahead[i])}</small>}</li>)}</ol>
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
  const [draft, setDraft] = useState<number | null>(null);
  const commit = () => { if (draft !== null) set({ width: draft }); setDraft(null); };
  const toggle = (key: 'follow' | 'barAuto' | 'showSpeed' | 'showProgress' | 'anim' | 'chip' | 'showInvite' | 'showReq' | 'showNext' | 'autoZoom' | 'autoTop', label: string) => (
    <div className="tm-line tm-item" key={key}><span>{label}</span><button type="button" role="switch" aria-checked={trip[key] !== false} aria-label={label} className={`tm-switch ${trip[key] !== false ? 'on' : ''}`} onClick={() => set({ [key]: trip[key] === false })}><i /></button></div>
  );
  const search = async () => {
    if (!q.trim()) return;
    setNote('กำลังค้นหา…');
    try {
      const text = q.trim();
      const link = text.match(/https:\/\/\S+/)?.[0];
      const xy = text.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
      if (link || xy) {
        const p = xy ? { lat: Number(xy[1]), lng: Number(xy[2]), name: text } : await (await fetch(`/api/maps-link?url=${encodeURIComponent(link!)}`)).json();
        setFound(p.error ? [] : [p]);
        setNote(p.error || '');
        return;
      }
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
          <div className="tm-line tm-item"><span>แถบเส้นทางด้านล่างจอ</span><button type="button" role="switch" aria-checked={trip.bar} aria-label="เปิดปิดแถบเส้นทาง" className={`tm-switch ${trip.bar ? 'on' : ''}`} onClick={() => set({ bar: !trip.bar })}><i /></button></div>
          <div className="tm-line tm-item"><span>โหมดประหยัด (สำหรับจอรุ่นเก่า)</span><button type="button" role="switch" aria-checked={trip.eco} aria-label="เปิดปิดโหมดประหยัด" className={`tm-switch ${trip.eco ? 'on' : ''}`} onClick={() => set({ eco: !trip.eco })}><i /></button></div>
          <div className="tm-line"><small style={{ flex: 1 }}>ความกว้างแผนที่: {(draft ?? trip.width) ? `${draft ?? trip.width}% ของจอ` : 'อัตโนมัติ'}</small><button type="button" onClick={() => { setDraft(null); set({ width: 0 }); }}>อัตโนมัติ</button></div>
          <input className="tm-range" type="range" min={20} max={50} aria-label="ความกว้างแผนที่" value={draft ?? (trip.width || 35)} onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
          {toggle('follow', 'แผนที่ตามรถ (ปิด = ดูทั้งเส้นทาง)')}
          {toggle('autoZoom', 'ซูมแผนที่ตามความเร็ว')}
          {toggle('autoTop', 'มองจากด้านบนตอนเลี้ยว/ใกล้ถึง')}
          {toggle('barAuto', 'ย่อเป็นแถบล่างตอนคิวเปิด')}
          {toggle('showSpeed', 'แสดงความเร็วรถ')}
          {toggle('showProgress', 'แสดงเปอร์เซ็นต์การเดินทาง')}
          {toggle('anim', 'อนิเมชันแถบเส้นทาง')}
          {toggle('chip', 'ป้ายระยะทางบนมือถือผู้โดยสาร')}
          <small>ดึง GPS จาก</small>
          {choice('gpsSource', [['screen', 'จอรถ'], ['admin', 'เครื่องแอดมิน']])}
          <form className="tm-line" onSubmit={(e) => { e.preventDefault(); search(); }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ชื่อสถานที่ ลิงก์แมพ หรือพิกัด" /><button type="submit">ค้นหา</button>
          </form>
          {note && <small>{note}</small>}
          {found.map((p) => (
            <div className="tm-line tm-item" key={`${p.lat},${p.lng}`}><span>{p.name}</span><button type="button" onClick={() => pick({ origin: p })}>ต้นทาง</button><button type="button" onClick={() => pick({ stops: [...trip.stops, p] })}>แวะ</button><button type="button" onClick={() => pick({ dest: p })}>ปลายทาง</button></div>
          ))}
          {rows.map(([label, p, patch]) => <div className="tm-line tm-item" key={label}><span>{label}: {p.name}</span><button type="button" onClick={() => set(patch)}>ลบ</button></div>)}
          <MapView key={trip.eco ? 'eco' : 'full'} trip={trip} follow={false} onGuide={setGuide} />
          <small>{guide.eta}</small>
        </>
      )}
      <small>ส่วนอื่นบนจอรถ</small>
      {toggle('showInvite', 'QR ช่วงเพลงใกล้จบ')}
      {toggle('showReq', 'ป้ายชื่อคนขอเพลง')}
      {toggle('showNext', 'การ์ดเพลงถัดไป')}
    </section>
  );
}
