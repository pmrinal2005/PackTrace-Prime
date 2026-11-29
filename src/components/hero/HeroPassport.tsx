import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
    <div className="flex items-center gap-2">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-black/[.035] text-muted dark:bg-white/[.05]">{icon}</span>
      <div className="leading-tight">
        <div className="text-[12.5px] font-semibold">{children}</div>
        <div className="text-[10.5px] text-muted">{label}</div>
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
      className="relative inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-semibold"
      style={{ background: `${m.color}24`, color: m.color, boxShadow: `inset 0 0 0 1px ${m.color}55` }}
      aria-label={`Verdict ${m.label}, confidence ${Math.round(confidence * 100)} percent`}
    >
      <span className="pointer-events-none absolute inset-0 rounded-full" style={{ color: m.color, animation: 'pulse-ring 2.2s ease-out infinite' }} />
      <VerdictIcon status={status} size={14} />
      {m.label}
      <span className="num rounded-full bg-black/10 px-1.5 py-0.5 text-[10.5px] dark:bg-white/10">{Math.round(confidence * 100)}%</span>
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
  const [selectedModule, setSelectedModule] = useState<number | null>(null);

  const idx = b ? Math.max(0, ids.indexOf(b.battery_id)) : 0;
  const dir = idx >= prevIdx.current ? 1 : -1;
  useEffect(() => {
    prevIdx.current = idx;
    setSelectedModule(null);
  }, [idx, b?.battery_id]);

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

  // mouse parallax tilt (±7°)
  const rx = useSpring(useMotionValue(0), { stiffness: 120, damping: 18 });
  const ry = useSpring(useMotionValue(0), { stiffness: 120, damping: 18 });
  const onMove = (e: React.MouseEvent) => {
    if (reduced || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    ry.set(((e.clientX - r.left) / r.width - 0.5) * 14);
    rx.set(-((e.clientY - r.top) / r.height - 0.5) * 14);
  };

  const windowsCount = useMemo(() => (b ? segments.filter((s) => s.battery_id === b.battery_id && s.end).length : 0), [segments, b]);
  const risk = b?.risk ?? 'nominal';
  const critical = risk === 'critical' || (edgeFlashAt > 0 && now - edgeFlashAt < 6000 && risk === 'risk');

  const hour = new Date(now).getHours();

  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={() => {
        rx.set(0);
        ry.set(0);
      }}
      data-testid="hero-passport"
      className="relative flex flex-1 flex-col justify-between rounded-[32px] px-2 pt-1 sm:px-3"
    >
      {/* Header row — editorial greeting & passport specs */}
      <div className="relative z-10">
        <p className="text-[12.5px] text-muted">
          {greeting(hour)}, <span className="font-semibold text-ink">{USER.firstName}</span> 👋
          <span className="mx-1.5 opacity-40">·</span>
          <span className="num font-semibold text-ink">{c.atRisk}</span> batteries need attention
          <span className="mx-1.5 opacity-40">·</span>
          <span className="num font-semibold text-ink">{c.disputes}</span> disputes open
        </p>

        {b ? (
          <div className="mt-2.5 flex flex-col gap-3 @[720px]:flex-row @[720px]:items-end @[720px]:justify-between">
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-muted">
                <Reveal k={b.chemistry + b.capacity_kwh}>
                  {b.chemistry} · {b.capacity_kwh} kWh
                </Reveal>
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3.5 gap-y-2">
                <h1 className="display text-[42px] font-semibold leading-none tracking-[-0.04em] sm:text-[52px]" style={{ transform: 'skewX(-7deg)' }}>
                  <Reveal k={b.battery_id} className="pr-2">{b.battery_id}</Reveal>
                </h1>
                {pinned.includes(b.battery_id) && <Pin size={16} className="fill-current" aria-label="Pinned" />}
                <VerdictBadge status={b.verdict.status} confidence={b.verdict.confidence} />
              </div>
              <p className="mt-1.5 max-w-[460px] text-[13px] leading-snug text-muted" aria-live="polite">
                <Reveal k={heroSubtitle(b, median, windowsCount)}>{heroSubtitle(b, median, windowsCount)}</Reveal>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
              <Chip icon={<RotateCw size={15} strokeWidth={1.6} />} label="Cycles"><Num value={b.cycle_count} better="none" /></Chip>
              <Chip icon={<Zap size={15} strokeWidth={1.6} />} label="Capacity"><Num value={b.capacity_kwh} /> kWh</Chip>
              <Chip icon={<FlaskConical size={15} strokeWidth={1.6} />} label="Chemistry">{b.chemistry}</Chip>
              <Chip icon={<Thermometer size={15} strokeWidth={1.6} />} label="Pack Temp">
                <span style={{ color: heatColor(b.pack_temp_c) }}><Num value={b.pack_temp_c} d={1} better="down" />°C</span>
              </Chip>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5">
            <Skel className="h-4 w-28" />
            <Skel className="h-12 w-72" />
            <Skel className="h-4 w-80" />
          </div>
        )}
      </div>

      {/* Strictly Centered Central Stage — Ambient Glow + 3D Battery Pack + Symmetric Carousel Arrows */}
      <div
        data-testid="hero-battery-stage"
        className="relative my-1.5 grid min-h-[260px] w-full flex-1 place-items-center px-11 sm:min-h-[320px] sm:px-12 md:min-h-[360px] xl:min-h-[395px]"
        style={{ perspective: 1200 }}
      >
        {/* Concentric Ambient Radial Glow — Dead-Center (50%, 50%) behind the battery */}
        <div
          data-testid="hero-ambient-glow"
          className="pointer-events-none absolute inset-0 grid place-items-center overflow-visible"
          aria-hidden="true"
        >
          <div
            className="h-[96%] w-[84%] max-w-[880px] rounded-full opacity-[.3] blur-3xl transition-colors duration-1000 dark:opacity-[.42]"
            style={{ background: `radial-gradient(circle at 50% 50%, ${RISK_COLOR[risk]} 0%, ${RISK_COLOR[risk]}80 46%, transparent 76%)` }}
          />
          <div className="absolute hidden h-[110%] w-[26%] -rotate-[18deg] bg-gradient-to-b from-white/10 to-transparent blur-md dark:block" />
        </div>

        {/* Left Carousel Button — Vertically centered inside central stage */}
        <button
          onClick={() => go(-1)}
          aria-label="Previous flagged battery (K)"
          data-testid="carousel-prev"
          className="absolute left-0.5 top-1/2 z-20 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-surface shadow-sm ring-1 ring-hair backdrop-blur transition hover:scale-110 active:scale-95 dark:bg-white/10 sm:left-1.5"
        >
          <ChevronLeft size={18} strokeWidth={1.6} />
        </button>

        {/* Bold, Prominently Scaled & Mathematically Centered 3D Battery Model (occupying ~74%–82% of central stage) */}
        <div
          data-testid="hero-battery-wrapper"
          className="relative z-10 flex w-full max-w-[740px] items-center justify-center sm:w-[88%] md:w-[84%] lg:w-[82%] xl:max-w-[850px] 2xl:max-w-[900px]"
        >
          <AnimatePresence mode="popLayout" custom={dir} initial={false}>
            {b ? (
              <motion.div
                key={b.battery_id}
                custom={dir}
                initial={{ x: dir * 120, opacity: 0, rotate: dir * 2.5 }}
                animate={{ x: 0, opacity: 1, rotate: 0 }}
                exit={{ x: -dir * 120, opacity: 0, rotate: -dir * 2.5 }}
                transition={{ type: 'spring', stiffness: 140, damping: 22 }}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.22}
                onDragEnd={(_, i) => {
                  if (i.offset.x < -70) go(1);
                  else if (i.offset.x > 70) go(-1);
                }}
                className="w-full"
                style={{ touchAction: 'pan-y' }}
              >
                <motion.div style={{ rotateX: rx, rotateY: ry, transformStyle: 'preserve-3d' }} className="w-full">
                  <div className="float-y w-full">
                    <BatteryPack
                      modules={b.modules}
                      risk={b.risk}
                      currentA={b.charge_current_a}
                      dtdt={b.thermal_derivative_c_per_min}
                      critical={critical}
                      selectedModule={selectedModule}
                      onSelectModule={setSelectedModule}
                    />
                  </div>
                </motion.div>
              </motion.div>
            ) : (
              <Skel className="aspect-[16/10] w-full" />
            )}
          </AnimatePresence>
        </div>

        {/* Right Carousel Button — Vertically centered inside central stage */}
        <button
          onClick={() => go(1)}
          aria-label="Next flagged battery (J)"
          data-testid="carousel-next"
          className="absolute right-0.5 top-1/2 z-20 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-surface shadow-sm ring-1 ring-hair backdrop-blur transition hover:scale-110 active:scale-95 dark:bg-white/10 sm:right-1.5"
        >
          <ChevronRight size={18} strokeWidth={1.6} />
        </button>
      </div>

      {/* Pagination dots + live stream indicator */}
      <div className="relative z-20 flex items-center justify-center gap-2 pb-16 md:pb-1">
        {ids.map((id, i) => (
          <button key={id} onClick={() => select(id)} aria-label={`Show ${id}`} className="py-1.5">
            <motion.span
              layout
              className="block h-1.5 rounded-full"
              animate={{
                width: i === idx ? 26 : 7,
                opacity: i === idx ? 1 : 0.35,
                background: i === idx ? 'var(--text)' : 'var(--muted)',
              }}
            />
          </button>
        ))}
        {b && <span className="ml-3 hidden sm:block"><Fresh topic="passport" /></span>}
      </div>
    </div>
  );
}
