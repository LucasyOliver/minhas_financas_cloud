import * as React from 'react';

import { cn } from '@/lib/utils';
import { AccountIcon } from '@/pages/Accounts/AccountFormDialog';

export interface InstitutionBrandMeta {
  id: string;
  label: string;
  bgColor: string;
  textColor: string;
  renderMark: (className: string) => React.ReactNode;
}

function normalizeText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface InstitutionMatcher extends InstitutionBrandMeta {
  patterns: RegExp[];
}

const INSTITUTIONS: InstitutionMatcher[] = [
  {
    id: 'itau',
    label: 'Itaú',
    bgColor: '#EC7000',
    textColor: '#FFFFFF',
    patterns: [/\bitau\b/, /\bitau\s+unibanco\b/, /\biti\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <text
          x="16"
          y="18.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="11.5"
          fontWeight="800"
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing="-0.5"
        >
          itaú
        </text>
        <rect x="8" y="22.5" width="16" height="2.4" rx="1.2" fill="#FFDD00" />
      </svg>
    ),
  },
  {
    id: 'nubank',
    label: 'Nubank',
    bgColor: '#820AD1',
    textColor: '#FFFFFF',
    patterns: [/\bnubank\b/, /\bnu\s+pagamentos\b/, /\bnupay\b/, /\bnu\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <path
          d="M7.5 21.5V14.2C7.5 11.9 9 10.5 11.2 10.5C13.4 10.5 14.9 11.9 14.9 14.2V21.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M17.1 10.5V17.8C17.1 20.1 18.6 21.5 20.8 21.5C23 21.5 24.5 20.1 24.5 17.8V10.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    id: 'mercado-pago',
    label: 'Mercado Pago',
    bgColor: '#009EE3',
    textColor: '#FFFFFF',
    patterns: [/\bmercado\s*pago\b/, /\bmercadopago\b/, /\bmp\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <text
          x="16"
          y="19"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="11.5"
          fontWeight="800"
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing="-0.4"
        >
          MP
        </text>
        <path
          d="M8.5 22.8C11.8 25 20.2 25 23.5 22.8"
          fill="none"
          stroke="#E0F2FE"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    id: 'inter',
    label: 'Inter',
    bgColor: '#FF7A00',
    textColor: '#FFFFFF',
    patterns: [/\bbanco\s+inter\b/, /\bintermedium\b/, /\binter\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <text
          x="16"
          y="19.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="10.2"
          fontWeight="800"
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing="-0.4"
        >
          inter
        </text>
      </svg>
    ),
  },
  {
    id: 'bradesco',
    label: 'Bradesco',
    bgColor: '#CC092F',
    textColor: '#FFFFFF',
    patterns: [/\bbradesco\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <path
          d="M7.5 18.5C9.5 12.2 13.8 9.2 19.8 9.6C22.4 9.8 24.3 11 25.2 12.6"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <rect x="12.5" y="15.5" width="2.6" height="7" rx="1.3" fill="#FFFFFF" />
        <rect x="17.2" y="13.5" width="2.6" height="9" rx="1.3" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    id: 'banco-do-brasil',
    label: 'Banco do Brasil',
    bgColor: '#F9D900',
    textColor: '#003882',
    patterns: [/\bbanco\s+do\s+brasil\b/, /\bb\s+brasil\b/, /\bbb\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <path
          d="M16 6.8L25.2 16L16 25.2L6.8 16Z"
          fill="none"
          stroke="#003882"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <text
          x="16"
          y="19.3"
          textAnchor="middle"
          fill="#003882"
          fontSize="9.5"
          fontWeight="900"
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing="-0.3"
        >
          BB
        </text>
      </svg>
    ),
  },
  {
    id: 'caixa',
    label: 'Caixa',
    bgColor: '#005CA9',
    textColor: '#FFFFFF',
    patterns: [/\bcaixa\b/, /\bcef\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <path
          d="M9.5 9.5L22.5 22.5"
          stroke="#FFFFFF"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
        <path
          d="M22.5 9.5L9.5 22.5"
          stroke="#F39200"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    id: 'santander',
    label: 'Santander',
    bgColor: '#EC0000',
    textColor: '#FFFFFF',
    patterns: [/\bsantander\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <path
          d="M16.2 7.5C14.7 10 14.8 12.2 16.4 14C17.8 15.6 18 17.5 16.5 19.6C19.8 18.8 21.8 16.3 21.3 13.3C20.9 10.8 18.7 9.1 16.2 7.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M12.5 12.2C10.5 14.3 10.2 17.5 11.8 19.7C13.3 21.8 16.4 22.8 19.8 22.1C22.4 21.6 24 19.9 24.2 17.9C22.2 19.8 19.1 20.5 16.3 19.8C13.8 19.2 12.4 17.1 12.5 14.7C12.5 13.7 12.8 12.9 12.5 12.2Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
  {
    id: 'btg-pactual',
    label: 'BTG Pactual',
    bgColor: '#0B1F3A',
    textColor: '#FFFFFF',
    patterns: [/\bbtg\b/, /\bpactual\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <text
          x="16"
          y="19.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="9.8"
          fontWeight="800"
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing="0.2"
        >
          BTG
        </text>
      </svg>
    ),
  },
  {
    id: 'c6-bank',
    label: 'C6 Bank',
    bgColor: '#18181B',
    textColor: '#FFFFFF',
    patterns: [/\bc6\b/, /\bc6bank\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <text
          x="16"
          y="19.8"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="11.5"
          fontWeight="800"
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing="-0.3"
        >
          C6
        </text>
      </svg>
    ),
  },
  {
    id: 'xp',
    label: 'XP',
    bgColor: '#111827',
    textColor: '#FACC15',
    patterns: [/\bxp\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <text
          x="16"
          y="18.8"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="11.5"
          fontWeight="900"
          fontFamily="Inter, system-ui, sans-serif"
          letterSpacing="0.2"
        >
          XP
        </text>
        <rect x="9.5" y="22" width="13" height="2.4" rx="1.2" fill="#FACC15" />
      </svg>
    ),
  },
  {
    id: 'picpay',
    label: 'PicPay',
    bgColor: '#21C25E',
    textColor: '#FFFFFF',
    patterns: [/\bpicpay\b/, /\bpic\s+pay\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <text
          x="14.5"
          y="20.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="13.5"
          fontWeight="900"
          fontFamily="Inter, system-ui, sans-serif"
        >
          P
        </text>
        <rect x="19.8" y="9" width="3.8" height="3.8" rx="0.9" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    id: 'sicredi',
    label: 'Sicredi',
    bgColor: '#3FA110',
    textColor: '#FFFFFF',
    patterns: [/\bsicredi\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <path
          d="M16 7.5C18.8 10.3 18.8 13.7 16 16C13.2 13.7 13.2 10.3 16 7.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M24.5 16C21.7 18.8 18.3 18.8 16 16C18.3 13.2 21.7 13.2 24.5 16Z"
          fill="#FFFFFF"
          opacity="0.88"
        />
        <path
          d="M16 24.5C13.2 21.7 13.2 18.3 16 16C18.8 18.3 18.8 21.7 16 24.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M7.5 16C10.3 13.2 13.7 13.2 16 16C13.7 18.8 10.3 18.8 7.5 16Z"
          fill="#FFFFFF"
          opacity="0.88"
        />
      </svg>
    ),
  },
  {
    id: 'sicoob',
    label: 'Sicoob',
    bgColor: '#003641',
    textColor: '#FFFFFF',
    patterns: [/\bsicoob\b/],
    renderMark: (cls) => (
      <svg viewBox="0 0 32 32" className={cls} aria-hidden="true">
        <path
          d="M16 7.8L24 22H8L16 7.8Z"
          fill="none"
          stroke="#00AE9D"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path
          d="M16 13L20 20H12L16 13Z"
          fill="#C9D200"
        />
      </svg>
    ),
  },
];

export function resolveInstitutionBrand(
  institution?: string | null,
  accountName?: string | null,
): InstitutionBrandMeta | null {
  const candidates = [normalizeText(institution), normalizeText(accountName)].filter(
    Boolean,
  );
  for (const text of candidates) {
    for (const item of INSTITUTIONS) {
      if (item.patterns.some((pattern) => pattern.test(text))) {
        return item;
      }
    }
  }
  return null;
}

export interface InstitutionBadgeProps {
  institution?: string | null;
  name?: string | null;
  icon?: string | null;
  color?: string | null;
  size?: 'sm' | 'md';
  className?: string;
  title?: string;
}

export function InstitutionBadge({
  institution,
  name,
  icon,
  color,
  size = 'sm',
  className,
  title,
}: InstitutionBadgeProps) {
  const brand = React.useMemo(
    () => resolveInstitutionBrand(institution, name),
    [institution, name],
  );

  const containerSize = size === 'md' ? 'h-10 w-10' : 'h-8 w-8';
  const svgSize = size === 'md' ? 'h-8 w-8' : 'h-7 w-7';
  const iconSize = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';

  if (brand) {
    return (
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full shadow-xs ring-1 ring-black/10 dark:ring-white/15 select-none',
          containerSize,
          className,
        )}
        style={{ backgroundColor: brand.bgColor, color: brand.textColor }}
        title={title ?? brand.label}
        aria-label={title ?? brand.label}
      >
        {brand.renderMark(svgSize)}
      </span>
    );
  }

  const fallbackBg = color || '#2563EB';
  const fallbackInitial = (institution?.trim() || name?.trim() || '').charAt(0).toUpperCase();

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full text-white shadow-xs ring-1 ring-black/5 dark:ring-white/10 select-none',
        containerSize,
        className,
      )}
      style={{ backgroundColor: fallbackBg }}
      title={title ?? (institution || name || undefined)}
    >
      {icon ? (
        <AccountIcon name={icon} className={iconSize} />
      ) : (
        <span className={cn('font-bold', size === 'md' ? 'text-sm' : 'text-xs')}>
          {fallbackInitial || 'C'}
        </span>
      )}
    </span>
  );
}
