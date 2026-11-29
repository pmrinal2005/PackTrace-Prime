import { useEffect, useRef } from 'react';
import { cn } from '@/utils/cn';
import { startStream } from '@/lib/stream';
import { useStore } from '@/lib/store';
import { useNow } from '@/lib/selectors';
import { Sidebar, goTo } from './components/shell/Sidebar';
import { TopBar } from './components/shell/TopBar';
import { applyTheme } from './components/shell/ThemeToggle';
import { HeroPassport } from './components/hero/HeroPassport';
import { PackAnatomy } from './components/cards/PackAnatomy';
import { HealthGauge } from './components/cards/HealthGauge';
import { PackStatus } from './components/cards/PackStatus';
import { AttributionAgent } from './components/cards/AttributionAgent';
import { VerdictCard, MobileVerdictBar } from './components/cards/VerdictCard';
import { QuickActions } from './components/cards/QuickActions';
import { CustodyWindow } from './components/cards/CustodyWindow';
import { LastSwapCard } from './components/cards/LastSwapCard';
import { BottomStrip } from './components/cards/BottomStrip';
import { CustodyTimeline } from './components/fold2/CustodyTimeline';
import { LiveMap } from './components/fold2/LiveMap';
import { AlertFeed } from './components/fold2/AlertFeed';
import { FleetGrid } from './components/fold2/FleetGrid';
import { CorrelationMatrix } from './components/fold2/CorrelationMatrix';
import { PipelinePulse } from './components/fold2/PipelinePulse';
import { SafetyRadar } from './components/fold2/SafetyRadar';
import { CommandPalette, DemoDirector, EdgeLight, ReKeyMoment, SettingsPanel, Toasts } from './components/overlays/Overlays';
import { PassportDrawer } from './components/overlays/PassportDrawer';
import { EvidenceModal } from './components/overlays/EvidenceModal';

export default function App() {
  const theme = useStore((s) => s.theme);
  const pinned = useStore((s) => s.sidebarPinned);
  const last = useStore((s) => s.lastEventAt);
  const conn = useStore((s) => s.connection);
  const now = useNow(1000);
  const stale = conn === 'live' && now - last > 10_000;
  const gPressed = useRef(0);

  useEffect(() => startStream(), []);
  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        useStore.setState((s) => ({ palette: !s.palette }));
        return;
      }
      if (e.key === 'Escape') useStore.setState({ palette: false, drawer: false, evidence: false, settings: false });
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        document.getElementById('agent-input')?.focus();
        document.getElementById('agent-input')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } else if (e.key.toLowerCase() === 'd') useStore.setState((s) => ({ director: !s.director }));
      else if (e.key.toLowerCase() === 'g') gPressed.current = Date.now();
      else if (e.key.toLowerCase() === 'a' && Date.now() - gPressed.current < 900) goTo('alert-feed');
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  return (
    <div className={cn('relative min-h-screen', stale && 'stale')} id="top">
      <Sidebar />
      <main className={cn('relative z-10 px-3 pb-36 pt-4 md:pb-10 md:pl-[112px] md:pr-5', theme === 'dark' || pinned ? 'xl:pl-[256px]' : '', 'xl:pr-6')}>
        <div className="mx-auto max-w-[1640px]">
          <TopBar />

          {/* ---------- fold 1 ---------- */}
          <div className="mt-4 grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="@container flex min-w-0 flex-col gap-5 xl:col-span-8">
              <HeroPassport />
              <div className="grid grid-cols-1 gap-5 @[520px]:grid-cols-2 @[740px]:grid-cols-3">
                <PackAnatomy />
                <HealthGauge />
                <div className="@[520px]:col-span-2 @[740px]:col-span-1"><PackStatusWrap /></div>
              </div>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-5 md:grid-cols-2 xl:col-span-4 xl:flex xl:flex-col">
              <AttributionAgent />
              <VerdictCard />
              <QuickActions />
              <CustodyWindow />
              <div className="md:col-span-2 xl:col-span-1"><LastSwapCard /></div>
            </div>
          </div>
          <div className="mt-5"><BottomStrip /></div>

          {/* ---------- fold 2 ---------- */}
          <div className="mt-8 space-y-5">
            <CustodyTimeline />
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <LiveMap />
              <AlertFeed />
            </div>
            <FleetGrid />
            <CorrelationMatrix />
            <PipelinePulse />
            <SafetyRadar />
          </div>
        </div>
      </main>

      <MobileVerdictBar />
      <ReKeyMoment />
      <EdgeLight />
      <Toasts />
      <CommandPalette />
      <SettingsPanel />
      <DemoDirector />
      <PassportDrawer />
      <EvidenceModal />
    </div>
  );
}

function PackStatusWrap() {
  return <div className="h-full [&>section]:h-full"><PackStatus /></div>;
}
