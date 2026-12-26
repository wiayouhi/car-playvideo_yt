import s from './Reactions.module.css';
export default function AdminAsk({ head, title, who, onYes, onNo }: { head: string; title?: string; who?: string; onYes?: () => void; onNo?: () => void }) {
  return (
    <div className={s.ask} role="status">
      <b>{head}</b><span>{title}</span>{who && <small>ขอโดย {who}</small>}
      {onYes && <div><button type="button" onClick={onNo}>ไม่อนุมัติ</button><button type="button" onClick={onYes}>อนุมัติ</button></div>}
    </div>
  );
}
