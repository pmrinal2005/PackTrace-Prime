import { motion } from 'framer-motion';
import { BellRing, Download, Flag, Pin, Zap } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useSelected, useWindowVerdict } from '@/lib/selectors';
import { exportEvidence } from '@/lib/evidence';
import { Card } from '../ui';

export function QuickActions() {
  const b = useSelected();
  const wv = useWindowVerdict();
  const alerts = useStore((s) => s.alerts);
  const pinned = useStore((s) => s.pinned);
  const flagged = useStore((s) => s.flagged);
  const st = useStore.getState();
  const id = b?.battery_id;
  const unacked = id ? alerts.filter((a) => a.battery_id === id && !a.acked).length : 0;
  const isPinned = !!id && pinned.includes(id);
  const isFlagged = !!id && flagged.includes(id);
  const items = [
    { k: 'ack', label: 'Acknowledge', icon: BellRing, badge: unacked, disabled: !id || unacked === 0, on: false, run: () => id && st.ackBattery(id) },
    { k: 'flag', label: isFlagged ? 'Flagged' : 'Flag Inspection', icon: Flag, disabled: !id || isFlagged, on: isFlagged, run: () => id && st.flag(id) },
    { k: 'pin', label: isPinned ? 'Pinned' : 'Pin Battery', icon: Pin, disabled: !id, on: isPinned, run: () => id && st.togglePin(id) },
    { k: 'exp', label: 'Export Evidence', icon: Download, disabled: !id || !wv, on: false, run: () => id && wv && exportEvidence(id, wv) },
  ];
  return (
    <Card i={3} className="px-4 py-3.5">
      <h3 className="mb-2.5 flex items-center gap-1.5 text-[13.5px] font-semibold"><Zap size={14} strokeWidth={1.7} /> Quick Actions</h3>
      <div className="grid grid-cols-4 gap-2">
        {items.map((a) => (
          <button key={a.k} disabled={a.disabled} onClick={a.run} aria-pressed={a.k === 'pin' ? a.on : undefined} className="group flex flex-col items-center gap-1.5 disabled:opacity-40">
            <motion.span whileTap={{ scale: 0.9 }} className={cn('relative grid h-[46px] w-[46px] place-items-center rounded-full ring-1 ring-hair transition group-enabled:group-hover:-translate-y-0.5', a.on ? 'bg-inv text-invfg' : 'bg-black/[.04] dark:bg-white/[.06]')}>
              <a.icon size={18} strokeWidth={1.5} className={cn(a.on && a.k === 'pin' && 'fill-current')} />
              {!!a.badge && <span key={a.badge} className="num pop-once absolute -right-1 -top-1 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-[#ef4444] px-1 text-[9.5px] font-semibold text-white">{a.badge}</span>}
            </motion.span>
            <span className="text-center text-[10.5px] leading-tight text-muted">{a.label}</span>
          </button>
        ))}
      </div>
    </Card>
  );
}
