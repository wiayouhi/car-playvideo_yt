// ซิงก์เนื้อกับ MV อัตโนมัติ: ข้ามช่วงที่ไม่ใช่ดนตรี (อินโทร/บทพูด) ตามข้อมูล SponsorBlock
export type Segment = [number, number];

export async function getNonMusic(videoId: string): Promise<Segment[]> {
  try {
    const res = await fetch(`https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&category=music_offtopic`);
    if (!res.ok) return [];
    const rows: { segment: Segment }[] = await res.json();
    // รวมช่วงที่ทับกัน จะได้ไม่หักซ้ำ
    const out: Segment[] = [];
    for (const [a, b] of rows.map((r) => r.segment).sort((x, y) => x[0] - y[0])) {
      const last = out[out.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    return out;
  } catch {
    return [];
  }
}

export const removedBefore = (segments: Segment[], time: number) =>
  segments.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(time, b) - a), 0);

/** ใช้เฉพาะเมื่อเนื้อเป็นของเวอร์ชันเพลง (ไม่ใช่ของ MV): ตัดช่วงออกแล้วความยาวใกล้เนื้อกว่าเดิม */
export function fitsSongVersion(segments: Segment[], video: string, lyricSeconds?: number) {
  const seconds = video.split(':').reduce((t, p) => t * 60 + Number(p), 0);
  if (!segments.length || !seconds || !lyricSeconds) return false;
  return Math.abs(seconds - removedBefore(segments, seconds) - lyricSeconds) + 2 < Math.abs(seconds - lyricSeconds);
}
