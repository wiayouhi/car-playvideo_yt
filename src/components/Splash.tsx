// First-visit loader. Its timing is shared with .page-in in globals.css
export default function Splash() {
  return (
    <div className="splash" aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <path pathLength={1} d="M50 6a44 44 0 110 88 44 44 0 010-88z" style={{ fill: 'none', stroke: '#7c3aed' }} />
        <path pathLength={1} d="M40 31l31 19-31 19z" />
      </svg>
      <b>กำลังเปิดเพลง...</b>
    </div>
  );
}
