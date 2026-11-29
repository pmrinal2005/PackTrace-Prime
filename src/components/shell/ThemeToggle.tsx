import { Moon, Sun } from 'lucide-react';
import { useStore } from '@/lib/store';
import { cn } from '@/utils/cn';

export function applyTheme(theme: 'light' | 'dark') {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  localStorage.setItem('pt-theme', theme);
}

export function switchTheme(origin?: { x: number; y: number }) {
  const next = useStore.getState().theme === 'light' ? 'dark' : 'light';
  const apply = () => {
    applyTheme(next);
    useStore.setState({ theme: next });
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduced) return apply();
  const x = origin?.x ?? window.innerWidth / 2;
  const y = origin?.y ?? window.innerHeight / 2;
  const vt = doc.startViewTransition(apply);
  vt.ready.then(() => {
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 650, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' },
    );
  });
}

export function ThemeToggle({ className }: { className?: string }) {
  const theme = useStore((s) => s.theme);
  return (
    <button
      aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        switchTheme({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
      className={cn('relative flex h-9 w-[78px] items-center rounded-full bg-tile p-1 ring-1 ring-hair', className)}
    >
      <span
        className="absolute h-7 w-9 rounded-full bg-surface shadow transition-all duration-300 dark:bg-white/15"
        style={{ left: theme === 'light' ? 4 : 38 }}
      />
      <span className="relative grid h-7 w-9 place-items-center"><Sun size={15} strokeWidth={1.5} /></span>
      <span className="relative grid h-7 w-9 place-items-center"><Moon size={15} strokeWidth={1.5} /></span>
    </button>
  );
}
