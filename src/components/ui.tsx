import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion';
import { Activity, Bolt, Check, ShieldCheck, UserX } from 'lucide-react';
import { cn } from '@/utils/cn';
import { VERDICT } from '@/lib/format';
import { useNow, useFresh } from '@/lib/selectors';
import type { Topic, VerdictStatus } from '@/lib/types';

export function Card({ children, className, i = 0, lift = true, id }: { children: ReactNode; className?: string; i?: number; lift?: boolean; id?: string }) {
  return (
    <motion.section
      id={id}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.06 * i, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className={cn('card', lift && 'lift', className)}
    >
      {children}
    </motion.section>
  );
}

export function CardHead({ title, sub, right, className }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold leading-tight tracking-tight">{title}</h3>
        {sub !== undefined && <p className="mt-1 truncate text-[12px] text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/** micro freshness indicator: a dot that pulses on every event + computed "Ns ago" */
export function Fresh({ topic, className, label = true }: { topic: Topic; className?: string; label?: boolean }) {
  const ts = useFresh(topic);
  const now = useNow(1000);
  const stale = ts ? now - ts > 10_000 : true;
  const secs = ts ? Math.max(0, Math.round((now - ts) / 1000)) : null;
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[10.5px] text-muted', className)} title={`${topic} stream`}>
      <span key={ts} className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: stale ? '#9ca3af' : '#4ADE80', animation: 'dot-pulse 0.9s ease-out 1' }} />
      {label && <span className="num">{secs === null ? <span className="skel inline-block h-2 w-8 align-middle" /> : `${secs}s ago`}</span>}
    </span>
  );
}

export const Skel = ({ className }: { className?: string }) => <div className={cn('skel', className)} />;

const ICONS = { user: UserX, shield: ShieldCheck, bolt: Bolt, pulse: Activity, check: Check } as const;
export function VerdictIcon({ status, size = 14 }: { status: VerdictStatus; size?: number }) {
  const I = ICONS[VERDICT[status].icon];
  return <I size={size} strokeWidth={2} />;
}

export function VerdictChip({ status, confidence, className, compact }: { status: VerdictStatus; confidence?: number; className?: string; compact?: boolean }) {
  const m = VERDICT[status];
  return (
    <motion.span
      key={status}
      initial={{ scale: 0.85, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 380, damping: 22 }}
      className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold', className)}
      style={{ background: `${m.color}22`, color: m.color, boxShadow: `inset 0 0 0 1px ${m.color}44` }}
    >
      <VerdictIcon status={status} size={12} />
      {compact ? m.short : m.label}
      {confidence !== undefined && <span className="num opacity-80">{Math.round(confidence * 100)}%</span>}
    </motion.span>
  );
}

/** animated number with count-up tween and a flash highlight (green improved / amber worsened) */
export function Num({ value, d = 0, better = 'up', className, prefix = '', suffix = '' }: { value: number; d?: number; better?: 'up' | 'down' | 'none'; className?: string; prefix?: string; suffix?: string }) {
  const reduced = useReducedMotion();
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => `${prefix}${v.toFixed(d)}${suffix}`);
  const prev = useRef(value);
  const [flash, setFlash] = useState<{ k: number; c: string } | null>(null);
  useEffect(() => {
    const c = animate(mv, value, { duration: reduced ? 0 : 0.8, ease: [0.22, 1, 0.36, 1] });
    if (Math.abs(value - prev.current) >= Math.pow(10, -d) * 0.5 && better !== 'none') {
      const up = value > prev.current;
      setFlash({ k: Date.now(), c: (up && better === 'up') || (!up && better === 'down') ? 'flash-good' : 'flash-bad' });
    }
    prev.current = value;
    return () => c.stop();
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span key={flash?.k ?? 0} className={cn('num inline-block', flash?.c, className)}>
      <motion.span>{text}</motion.span>
    </span>
  );
}

export function MagBtn({ children, className, style: userStyle, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  const x = useSpring(0, { stiffness: 300, damping: 20 });
  const y = useSpring(0, { stiffness: 300, damping: 20 });
  const reduced = useReducedMotion();
  return (
    <motion.button
      {...(rest as object)}
      style={{ ...(userStyle as object), x, y }}
      onMouseMove={(e) => {
        if (reduced) return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - r.left - r.width / 2) * 0.08);
        y.set((e.clientY - r.top - r.height / 2) * 0.18);
      }}
      onMouseLeave={() => {
        x.set(0);
        y.set(0);
      }}
      className={className}
    >
      {children}
    </motion.button>
  );
}

export function Sparkline({ data, w = 90, h = 26, color = '#4ADE80', fill = true, className }: { data: number[]; w?: number; h?: number; color?: string; fill?: boolean; className?: string }) {
  if (data.length < 2) return <Skel className={className} />;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const rng = max - min || 1;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, h - 3 - ((v - min) / rng) * (h - 6)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={className} aria-hidden>
      {fill && <path d={`${d} L${w},${h} L0,${h} Z`} fill={color} opacity={0.14} />}
      <path d={d} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.2} fill={color} />
    </svg>
  );
}

export function IconBtn({ children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-full tile transition hover:scale-105 active:scale-95', className)}>
      {children}
    </button>
  );
}

export function Avatar({ name, size = 28, color }: { name: string; size?: number; color?: string }) {
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.38, background: color ?? `linear-gradient(135deg, hsl(${hue} 55% 45%), hsl(${(hue + 40) % 360} 60% 35%))` }}
    >
      {name
        .split(/[\s-]/)
        .map((p) => p[0])
        .join('')
        .slice(0, 2)}
    </span>
  );
}
