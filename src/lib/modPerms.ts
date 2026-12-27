export const MOD_PERMS = [
  { key: 'playback', label: 'ควบคุมการเล่น', hint: 'เล่น/พัก ข้ามเพลง เลื่อนเวลา' },
  { key: 'queue', label: 'จัดการคิว', hint: 'อนุมัติคำขอ แซงคิว เรียง ลบเพลง' },
  { key: 'break', label: 'พักหน้าจอ', hint: 'เปิดปิดช่วงพัก และดูแลโพสต์' },
  { key: 'trip', label: 'แผนที่เดินทาง', hint: 'ตั้งปลายทางและการแสดงแผนที่' },
  { key: 'settings', label: 'ตั้งค่าห้อง', hint: 'โหวต ล็อกคิว เล่นอัตโนมัติ จอภาพ' },
] as const;
export type ModPerm = (typeof MOD_PERMS)[number]['key'];
export type ModPerms = Partial<Record<ModPerm, boolean>>;
