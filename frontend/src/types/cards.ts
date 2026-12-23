import type { TransactionOut } from '@/types/transactions';

export type CardBrand =
  | 'mastercard'
  | 'visa'
  | 'elo'
  | 'amex'
  | 'hipercard'
  | 'other';

export type ClosingMode = 'days_before_due' | 'fixed_day';

export type InvoiceStatus = 'open' | 'closed' | 'partially_paid' | 'paid';

export interface CreditCardIn {
  name: string;
  brand?: CardBrand;
  institution?: string | null;
  icon?: string;
  color?: string;
  credit_limit_cents: number;
  default_payment_account_id: number;
  closing_mode?: ClosingMode;
  closing_days_before_due?: number | null;
  closing_day?: number | null;
  due_day: number;
  is_default?: boolean;
}

export interface CreditCardPatchIn {
  name?: string | null;
  brand?: CardBrand | null;
  institution?: string | null;
  color?: string | null;
  credit_limit_cents?: number | null;
  default_payment_account_id?: number | null;
  closing_mode?: ClosingMode | null;
  closing_days_before_due?: number | null;
  closing_day?: number | null;
  due_day?: number | null;
  is_default?: boolean | null;
}

export interface InvoiceSummaryOut {
  id: number | null;
  reference_year: number;
  reference_month: number;
  closing_date: string;
  due_date: string;
  status: InvoiceStatus;
  gross_cents: number;
  refunds_cents: number;
  carryover_credit_cents: number;
  net_due_cents: number;
  paid_cents: number;
  remaining_cents: number;
}

export interface CardOverviewOut {
  id: number;
  name: string;
  brand: CardBrand;
  institution: string | null;
  icon: string;
  color: string;
  credit_limit_cents: number;
  open_amount_cents: number;
  available_limit_cents: number;
  current_invoice_open_cents: number;
  other_invoices_open_cents: number;
  default_payment_account_id: number;
  default_payment_account_name: string;
  closing_mode: ClosingMode;
  closing_days_before_due: number | null;
  closing_day: number | null;
  due_day: number;
  is_default: boolean;
  is_archived: boolean;
  invoice: InvoiceSummaryOut;
}

export interface CardsTotalsOut {
  total_available_limit_cents: number;
  total_month_expenses_cents: number;
  total_invoices_cents: number;
}

export interface CardsListOut {
  items: CardOverviewOut[];
  totals: CardsTotalsOut;
}

export interface CardsListParams {
  year?: number;
  month?: number;
  include_archived?: boolean;
}

export interface InvoicePaymentIn {
  account_id: number;
  amount_cents: number;
  payment_date: string;
  notes?: string | null;
}

export interface InvoicePaymentOut {
  id: number;
  account_id: number;
  account_name: string;
  transaction_id: number;
  amount_cents: number;
  payment_date: string;
  notes: string | null;
}

export interface InvoiceDetailOut {
  card_id: number;
  card_name: string;
  card_color: string;
  summary: InvoiceSummaryOut;
  transactions: TransactionOut[];
  payments: InvoicePaymentOut[];
}
