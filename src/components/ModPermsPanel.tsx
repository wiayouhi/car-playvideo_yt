import { MOD_PERMS, type ModPerms } from '@/lib/modPerms';

/** สิทธิ์ของ Mod ทั้งห้อง: โฮสต์กดเปิดปิดได้ Mod เห็นอย่างเดียว */
export default function ModPermsPanel({ perms, onChange }: { perms?: ModPerms; onChange?: (perms: ModPerms) => void }) {
  return (
    <div className="mod-perms">
      <h4>สิทธิ์ของ Mod</h4>
      {MOD_PERMS.map(({ key, label, hint }) => {
        const on = perms?.[key] !== false;
        return (
          <button key={key} type="button" role="switch" aria-checked={on} disabled={!onChange} onClick={() => onChange?.({ [key]: !on })}>
            <span><b>{label}</b><small>{hint}</small></span>
            <i />
          </button>
        );
      })}
    </div>
  );
}
