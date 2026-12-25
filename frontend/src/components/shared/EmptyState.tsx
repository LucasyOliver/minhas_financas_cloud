import * as React from 'react';

import { type DomainKey, getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  title?: string;
  description: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  domain?: DomainKey;
  compact?: boolean;
  className?: string;
}

function EmptyIllustration({
  compact,
  icon,
  domain,
}: {
  compact: boolean;
  icon?: React.ReactNode;
  domain: DomainKey;
}) {
  const theme = getDomainTheme(domain);

  return (
    <div
      className={cn(
        'relative flex items-center justify-center',
        compact ? 'h-16 w-24' : 'h-24 w-32',
      )}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 128 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full"
      >
        {/* Círculo de fundo cinza-azulado suave */}
        <circle
          cx="64"
          cy="50"
          r="34"
          className="fill-slate-200/75 dark:fill-slate-800/80"
        />
        {/* Nuvem superior esquerda */}
        <path
          d="M22 40H39C41.7614 40 44 37.7614 44 35C44 32.4596 42.1051 30.3638 39.6536 30.0442C38.6788 26.5546 35.4757 24 31.6667 24C27.2044 24 23.5625 27.5159 23.3447 31.9225C20.8965 32.4384 19 34.6095 19 37.2C19 38.7464 20.3431 40 22 40Z"
          className="fill-slate-100 stroke-slate-300/80 dark:fill-slate-900 dark:stroke-slate-700/80"
          strokeWidth="1.25"
        />
        {/* Nuvem inferior direita */}
        <path
          d="M89 68H105C107.209 68 109 66.2091 109 64C109 61.9665 107.482 60.2896 105.519 60.0332C104.738 57.2412 102.176 55.2 99.1333 55.2C95.5635 55.2 92.65 58.0127 92.4758 61.538C90.5172 61.9507 89 63.6876 89 65.76C89 66.9971 89.8954 68 91 68H89Z"
          className="fill-slate-100 stroke-slate-300/80 dark:fill-slate-900 dark:stroke-slate-700/80"
          strokeWidth="1.25"
        />
        {/* Pontos sutis de composição */}
        <circle
          cx="96"
          cy="28"
          r="2.5"
          className="fill-slate-300 dark:fill-slate-700"
        />
        <circle
          cx="29"
          cy="66"
          r="2"
          className="fill-slate-300/90 dark:fill-slate-700/90"
        />
        {!icon && (
          <>
            {/* Cartão minimalista central quando não há ícone customizado */}
            <rect
              x="44"
              y="33"
              width="40"
              height="34"
              rx="8"
              className="fill-[var(--surface-card)] stroke-slate-300/90 dark:stroke-slate-700"
              strokeWidth="1.5"
            />
            <rect
              x="52"
              y="43"
              width="16"
              height="3.5"
              rx="1.75"
              className="fill-slate-300 dark:fill-slate-600"
            />
            <rect
              x="52"
              y="50.5"
              width="24"
              height="3"
              rx="1.5"
              className="fill-slate-200 dark:fill-slate-700"
            />
            <rect
              x="52"
              y="57"
              width="12"
              height="3"
              rx="1.5"
              className="fill-slate-200 dark:fill-slate-700"
            />
          </>
        )}
      </svg>

      {icon && (
        <span
          className={cn(
            'absolute flex items-center justify-center rounded-2xl border border-[var(--border-hairline)] shadow-2xs',
            theme.badge,
            compact ? 'h-10 w-10' : 'h-12 w-12',
          )}
        >
          {icon}
        </span>
      )}
    </div>
  );
}

export function EmptyState({
  title = 'Nada aqui ainda',
  description,
  icon,
  actionLabel,
  onAction,
  domain = 'dashboard',
  compact = false,
  className,
}: EmptyStateProps) {
  const theme = getDomainTheme(domain);

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-2.5 px-4 py-6' : 'gap-3.5 px-6 py-10',
        className,
      )}
    >
      <EmptyIllustration compact={compact} icon={icon} domain={domain} />

      <div className="space-y-1">
        <h3
          className={cn(
            'font-medium tracking-tight text-slate-800 dark:text-slate-100',
            compact ? 'text-sm' : 'text-[15px]',
          )}
        >
          {title}
        </h3>
        <p
          className={cn(
            'mx-auto max-w-sm leading-relaxed text-[var(--text-secondary)]',
            compact ? 'text-xs' : 'text-sm',
          )}
        >
          {description}
        </p>
      </div>

      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className={cn(
            'mt-1 inline-flex items-center justify-center rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 cursor-pointer',
            compact ? 'h-8 px-3.5 text-xs' : 'h-9 px-4 text-sm',
            theme.cta,
          )}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
