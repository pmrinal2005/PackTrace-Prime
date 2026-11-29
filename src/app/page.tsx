'use client';

import dynamic from 'next/dynamic';

const DashboardApp = dynamic(() => import('@/App'), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--muted)]">
      <div className="flex items-center gap-2.5 text-sm font-medium">
        <span className="h-2.5 w-2.5 animate-ping rounded-full bg-[#4ade80]" />
        Initializing PackTrace Prime…
      </div>
    </div>
  ),
});

export default function HomePage() {
  return <DashboardApp />;
}
