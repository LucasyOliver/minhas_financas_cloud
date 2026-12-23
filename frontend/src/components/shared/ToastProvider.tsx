import * as React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

import { cn } from '@/lib/utils';

export type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

export interface ToastApi {
  success: (title: string, description?: string, durationMs?: number) => string;
  error: (title: string, description?: string, durationMs?: number) => string;
  info: (title: string, description?: string, durationMs?: number) => string;
}

interface ToastContextValue {
  toast: ToastApi;
  dismiss: (id: string) => void;
}

const DEFAULT_DURATION_MS = 3500;
const MAX_VISIBLE_TOASTS = 5;

const ToastContext = React.createContext<ToastContextValue | null>(null);

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    container: string;
    iconWrapper: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  success: {
    container:
      'border-emerald-200/90 bg-white text-slate-900 dark:border-emerald-900/70 dark:bg-slate-900 dark:text-slate-100',
    iconWrapper:
      'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/80 dark:text-emerald-400',
    icon: CheckCircle2,
  },
  error: {
    container:
      'border-red-200/90 bg-white text-slate-900 dark:border-red-900/70 dark:bg-slate-900 dark:text-slate-100',
    iconWrapper:
      'bg-red-100 text-red-600 dark:bg-red-950/80 dark:text-red-400',
    icon: AlertCircle,
  },
  info: {
    container:
      'border-blue-200/90 bg-white text-slate-900 dark:border-blue-900/70 dark:bg-slate-900 dark:text-slate-100',
    iconWrapper:
      'bg-blue-100 text-blue-600 dark:bg-blue-950/80 dark:text-blue-400',
    icon: Info,
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const timersRef = React.useRef<Map<string, number>>(new Map());
  const counterRef = React.useRef<number>(0);

  const dismiss = React.useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = React.useCallback(
    (
      variant: ToastVariant,
      title: string,
      description?: string,
      durationMs: number = DEFAULT_DURATION_MS,
    ): string => {
      counterRef.current += 1;
      const id = `toast-${Date.now()}-${counterRef.current}`;

      setToasts((prev) => {
        const next = [...prev, { id, variant, title, description }];
        if (next.length <= MAX_VISIBLE_TOASTS) {
          return next;
        }
        const overflow = next.slice(0, next.length - MAX_VISIBLE_TOASTS);
        overflow.forEach((removed) => {
          const t = timersRef.current.get(removed.id);
          if (t !== undefined) {
            window.clearTimeout(t);
            timersRef.current.delete(removed.id);
          }
        });
        return next.slice(-MAX_VISIBLE_TOASTS);
      });

      if (durationMs > 0) {
        const timer = window.setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((item) => item.id !== id));
        }, durationMs);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [],
  );

  React.useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const toast = React.useMemo<ToastApi>(
    () => ({
      success: (title, description, durationMs) =>
        pushToast('success', title, description, durationMs),
      error: (title, description, durationMs) =>
        pushToast('error', title, description, durationMs),
      info: (title, description, durationMs) =>
        pushToast('info', title, description, durationMs),
    }),
    [pushToast],
  );

  const value = React.useMemo<ToastContextValue>(
    () => ({ toast, dismiss }),
    [toast, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notificações"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
      >
        {toasts.map((item) => {
          const style = VARIANT_STYLES[item.variant];
          const Icon = style.icon;
          return (
            <div
              key={item.id}
              role={item.variant === 'error' ? 'alert' : 'status'}
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-xl border px-3.5 py-3 shadow-lg backdrop-blur-xs transition-all',
                style.container,
              )}
            >
              <span
                className={cn(
                  'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                  style.iconWrapper,
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug text-slate-900 dark:text-slate-100">
                  {item.title}
                </p>
                {item.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Fechar notificação"
                className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast deve ser usado dentro de ToastProvider');
  }
  return ctx;
}
