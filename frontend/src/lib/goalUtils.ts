export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatGoalDateBR(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const datePart = isoDate.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export interface DaysRemainingBadgeInfo {
  label: string;
  tone: 'neutral' | 'today' | 'overdue';
}

export function formatDaysRemainingInfo(
  daysRemaining: number | null,
): DaysRemainingBadgeInfo | null {
  if (daysRemaining === null || !Number.isFinite(daysRemaining)) {
    return null;
  }
  if (daysRemaining === 0) {
    return { label: 'hoje', tone: 'today' };
  }
  if (daysRemaining === 1) {
    return { label: 'falta 1 dia', tone: 'neutral' };
  }
  if (daysRemaining > 1) {
    return { label: `faltam ${daysRemaining} dias`, tone: 'neutral' };
  }
  const overdueDays = Math.abs(daysRemaining);
  return {
    label:
      overdueDays === 1
        ? 'vencido há 1 dia'
        : `vencido há ${overdueDays} dias`,
    tone: 'overdue',
  };
}
