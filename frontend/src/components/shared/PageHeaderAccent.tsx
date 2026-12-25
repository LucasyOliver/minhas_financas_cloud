import { type DomainKey, getDomainTheme } from '@/lib/domainTheme';
import { cn } from '@/lib/utils';

export interface PageHeaderAccentProps {
  domain: DomainKey;
  className?: string;
}

export function PageHeaderAccent({ domain, className }: PageHeaderAccentProps) {
  const theme = getDomainTheme(domain);
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block w-[3px] shrink-0 self-stretch rounded-full min-h-6',
        theme.bar,
        className,
      )}
    />
  );
}
