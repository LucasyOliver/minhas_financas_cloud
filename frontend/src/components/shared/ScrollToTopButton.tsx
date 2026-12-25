import * as React from 'react';
import { ArrowUp } from 'lucide-react';

import { cn } from '@/lib/utils';

export interface ScrollToTopButtonProps {
  /** Container principal rolável (ex.: `<main>` no AppShell). Se omitido, observa `window`. */
  targetRef?: React.RefObject<HTMLElement | null>;
  /** Deslocamento vertical mínimo em pixels para exibir o botão. Default: 400. */
  threshold?: number;
  className?: string;
}

export function ScrollToTopButton({
  targetRef,
  threshold = 400,
  className,
}: ScrollToTopButtonProps) {
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    const container = targetRef?.current ?? null;

    const getScrollTop = (): number => {
      if (container) {
        return container.scrollTop;
      }
      return window.scrollY || document.documentElement.scrollTop || 0;
    };

    const handleScroll = () => {
      setVisible(getScrollTop() > threshold);
    };

    handleScroll();

    if (container) {
      container.addEventListener('scroll', handleScroll, { passive: true });
      return () => container.removeEventListener('scroll', handleScroll);
    }

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [targetRef, threshold]);

  const handleClick = () => {
    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

    const container = targetRef?.current ?? null;
    if (container) {
      container.scrollTo({ top: 0, behavior });
      return;
    }

    window.scrollTo({ top: 0, behavior });
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Voltar ao topo"
      title="Voltar ao topo"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      className={cn(
        'no-print fixed bottom-6 right-6 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--surface-card)] text-slate-600 shadow-sm transition-all duration-200 hover:bg-[var(--surface-subcard)] hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:text-slate-100 cursor-pointer',
        visible
          ? 'pointer-events-auto translate-y-0 opacity-100'
          : 'pointer-events-none translate-y-2 opacity-0',
        className,
      )}
    >
      <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
    </button>
  );
}
