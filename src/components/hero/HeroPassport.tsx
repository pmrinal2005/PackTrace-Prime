import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion';
import { ChevronLeft, ChevronRight, FlaskConical, Pin, RotateCw, Thermometer, Zap } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useStore } from '@/lib/store';
import { useCarousel, useCounts, useFleetMedianSlope, useNow, useSelected } from '@/lib/selectors';
import { USER } from '@/lib/config';
import { RISK_COLOR, VERDICT, greeting, heatColor, heroSubtitle } from '@/lib/format';
import { Fresh, Num, Skel, VerdictIcon } from '../ui';
import { BatteryPack } from './BatteryPack';

function Reveal({ k, children, className }: { k: string; children: ReactNode; className?: string }) {
  return (
    <span className={cn('mask-reveal', className)}>
      <motion.span key={k} initial={{ y: '105%' }} animate={{ y: 0 }} transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }} className="inline-block">
        {children}
      </motion.span>
    </span>
  );
}

function Chip({ icon, children, label }: { icon: ReactNode; children: ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid h-8 w-8 place-items-center rounded-xl text-muted">{icon}</span>
      <div className="leading-tight">
        <div className="text-[13px] font-semibold">{children}</div>
        <div className="text-[11px] text-muted">{label}</div>
      </div>
    </div>
  );
}

export function VerdictBadge({ status, confidence }: { status: keyof typeof VERDICT; confidence: number }) {
  const m = VERDICT[status];
  return (
    <motion.div
      key={status}
      initial={{ opacity: 0, scale: 0.8, rotate: -4 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 20 }}
      className="relative inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12.5px] font-semibold"
      style={{ background: `${m.color}24`, color: m.color, boxShadow: `inset 0 0 0 1px ${m.color}55` }}
      aria-label={`Verdict ${m.label}, confidence ${Math.round(confidence * 100)} percent`}
    >
      <span className="pointer-events-none absolute inset-0 rounded-full" style={{ color: m.color, animation: 'pulse-ring 2.2s ease-out infinite' }} />
      <VerdictIcon status={status} size={15} />
      {m.label}
      <span className="num rounded-full bg-black/10 px-1.5 py-0.5 text-[11px] dark:bg-white/10">{Math.round(confidence * 100)}%</span>
    </motion.div>
  );
}

export function HeroPassport() {
  const b = useSelected();
  const ids = useCarousel(5);
  const select = useStore((s) => s.select);
  const pinned = useStore((s) => s.pinned);
  const segments = useStore((s) => s.segments);
  const edgeFlashAt = useStore((s) => s.edgeFlashAt);
  const c = useCounts();
  const median = useFleetMedianSlope();
  const now = useNow(30_000);
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const prevIdx = useRef(0);

  const idx = b ? Math.max(0, ids.indexOf(b.battery_id)) : 0;
  const dir = idx >= prevIdx.current ? 1 : -1;
  useEffect(() => {
    prevIdx.current = idx;
  }, [idx]);

  // keep selection inside the lens-filtered carousel
  const lens = useStore((s) => s.lens);
  useEffect(() => {
    if (ids.length && b && !ids.includes(b.battery_id)) select(ids[0]);
  }, [lens, ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (d: number) => {
    if (!ids.length) return;
    select(ids[(idx + d + ids.length) % ids.length]);
  };
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || e.metaKey || e.ctrlKey) return;
      if (e.key === 'j' || e.key === 'J') goRef.current(1);
      if (e.key === 'k' || e.key === 'K') goRef.current(-1);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // mouse parallax tilt (±8°)
  const rx = useSpring(useMotionValue(0), { stiffness: 120, damping: 18 });
  const ry = useSpring(useMotionValue(0), { stiffness: 120, damping: 18 });
  const onMove = (e: React.MouseEvent) => {
    if (reduced || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    ry.set(((e.clientX - r.left) / r.width - 0.5) * 16);
    rx.set(-((e.clientY - r.top) / r.height - 0.5) * 16);
  };

  const windowsCount = useMemo(() => (b ? segments.filter((s) => s.battery_id === b.battery_id && s.end).length : 0), [segments, b]);
  const risk = b?.risk ?? 'nominal';
  const critical = risk === 'critical' || (edgeFlashAt > 0 && now - edgeFlashAt < 6000 && risk === 'risk');

  const hour = new Date(now).getHours();

  return (
    <div ref={ref} onMouseMove={onMove} onMouseLeave={() => { rx.set(0); ry.set(0); }} className="relative flex min-h-[470px] flex-1 flex-col">
      {/* risk-tinted spotlight */}
      <div className="pointer-events-none absolute inset-0 -z-0 overflow-hidden rounded-[32px]">
        <div className="absolute right-[-6%] top-[18%] h-[78%] w-[70%] rounded-full opacity-[.16] blur-3xl transition-colors duration-1000 dark:opacity-[.3]" style={{ background: RISK_COLOR[risk] }} />
        <div className="absolute left-[30%] top-[-30%] hidden h-[120%] w-[26%] -rotate-[18deg] bg-gradient-to-b from-white/10 to-transparent blur-sm dark:block" />
      </div>

      <div className="relative z-10 pt-1">
        <p className="text-[13px] text-muted">
          {greeting(hour)}, <span className="font-semibold text-ink">{USER.firstName}</span> 👋
          <span className="mx-1.5 opacity-40">·</span>
          <span className="num font-semibold text-ink">{c.atRisk}</span> batteries need attention
          <span className="mx-1.5 opacity-40">·</span>
          <span className="num font-semibold text-ink">{c.disputes}</span> disputes open
        </p>

        {b ? (
          <div className="mt-5 lg:max-w-[48%]">
            <p className="text-[13px] font-medium text-muted">
              <Reveal k={b.chemistry + b.capacity_kwh}>
                {b.chemistry} · {b.capacity_kwh} kWh
              </Reveal>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
              <h1 className="display text-[52px] font-semibold leading-none tracking-[-0.04em] sm:text-[64px]" style={{ transform: 'skewX(-7deg)' }}>
                <Reveal k={b.battery_id} className="pr-2">{b.battery_id}</Reveal>
              </h1>
              {pinned.includes(b.battery_id) && <Pin size={16} className="fill-current" aria-label="Pinned" />}
            </div>
            <div className="mt-3"><VerdictBadge status={b.verdict.status} confidence={b.verdict.confidence} /></div>
            <p className="mt-3 max-w-[340px] text-[14px] leading-snug text-muted" aria-live="polite">
              <Reveal k={heroSubtitle(b, median, windowsCount)}>{heroSubtitle(b, median, windowsCount)}</Reveal>
            </p>
            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-3 lg:w-[calc(100%+12vw)] lg:max-w-[560px]">
              <Chip icon={<RotateCw size={18} strokeWidth={1.5} />} label="Cycles"><Num value={b.cycle_count} better="none" /></Chip>
              <Chip icon={<Zap size={18} strokeWidth={1.5} />} label="Capacity"><Num value={b.capacity_kwh} /> kWh</Chip>
              <Chip icon={<FlaskConical size={18} strokeWidth={1.5} />} label="Chemistry">{b.chemistry}</Chip>
              <Chip icon={<Thermometer size={18} strokeWidth={1.5} />} label="Pack Temp">
                <span style={{ color: heatColor(b.pack_temp_c) }}><Num value={b.pack_temp_c} d={1} better="down" />°C</span>
              </Chip>
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            <Skel className="h-4 w-28" />
            <Skel className="h-14 w-72" />
            <Skel className="h-8 w-56" />
            <Skel className="h-4 w-80" />
          </div>
        )}
      </div>

      {/* 3D-style pack */}
      <div className="relative z-0 mt-2 lg:absolute lg:-right-3 lg:top-[58%] lg:mt-0 lg:w-[64%] lg:-translate-y-1/2" style={{ perspective: 1100 }}>
        <AnimatePresence mode="popLayout" custom={dir} initial={false}>
          {b ? (
            <motion.div
              key={b.battery_id}
              custom={dir}
              initial={{ x: dir * 140, opacity: 0, rotate: dir * 3 }}
              animate={{ x: 0, opacity: 1, rotate: 0 }}
              exit={{ x: -dir * 140, opacity: 0, rotate: -dir * 3 }}
              transition={{ type: 'spring', stiffness: 130, damping: 20 }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.25}
              onDragEnd={(_, i) => {
                if (i.offset.x < -70) go(1);
                else if (i.offset.x > 70) go(-1);
              }}
              style={{ touchAction: 'pan-y' }}
            >
              <motion.div style={{ rotateX: rx, rotateY: ry, transformStyle: 'preserve-3d' }}>
                <div className="float-y">
                  <BatteryPack modules={b.modules} risk={b.risk} currentA={b.charge_current_a} dtdt={b.thermal_derivative_c_per_min} critical={critical} />
                </div>
              </motion.div>
            </motion.div>
          ) : (
            <Skel className="aspect-[16/10] w-full" />
          )}
        </AnimatePresence>
      </div>

      {/* carousel controls */}
      <button onClick={() => go(-1)} aria-label="Previous flagged battery (K)" className="absolute left-0 top-[64%] z-20 grid h-10 w-10 place-items-center rounded-full bg-surface ring-1 ring-hair backdrop-blur transition hover:scale-110 dark:bg-white/10 lg:top-[58%]">
        <ChevronLeft size={18} strokeWidth={1.5} />
      </button>
      <button onClick={() => go(1)} aria-label="Next flagged battery (J)" className="absolute right-0 top-[64%] z-20 grid h-10 w-10 place-items-center rounded-full bg-surface ring-1 ring-hair backdrop-blur transition hover:scale-110 dark:bg-white/10 lg:top-[58%]">
        <ChevronRight size={18} strokeWidth={1.5} />
      </button>
      <div className="relative z-20 mt-2 flex items-center justify-center gap-2 pb-1 lg:mt-auto">
        {ids.map((id, i) => (
          <button key={id} onClick={() => select(id)} aria-label={`Show ${id}`} className="py-2">
            <motion.span layout className="block h-1.5 rounded-full" animate={{ width: i === idx ? 26 : 7, opacity: i === idx ? 1 : 0.35, background: i === idx ? 'var(--text)' : 'var(--muted)' }} />
          </button>
        ))}
        {b && <span className="ml-3 hidden sm:block"><Fresh topic="passport" /></span>}
      </div>
    </div>
  );
}
