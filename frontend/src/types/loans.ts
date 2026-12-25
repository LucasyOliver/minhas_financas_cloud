export type LoanDirection = 'lent' | 'borrowed';

export type LoanDirectionFilter = 'all' | LoanDirection;

export type LoanStatus = 'open' | 'paid' | 'cancelled';

export type LoanStatusFilter = LoanStatus | 'all';

export interface LoanOut {
  id: number;
  direction: LoanDirection;
  counterparty_name: string;
  description: string;
  principal_cents: number;
  interest_rate_bps: number | null;
  total_expected_cents: number;
  start_date: string;
  due_date: string | null;
  installments_count: number;
  status: LoanStatus;
  paid_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  paid_cents: number;
  remaining_cents: number;
  progress_percent: number;
  payments_count: number;
  is_overdue: boolean;
}

export interface LoanPaymentOut {
  id: number;
  loan_id: number;
  amount_cents: number;
  payment_date: string;
  notes: string;
  transaction_id: number | null;
  transaction_description: string | null;
  created_at: string;
  updated_at: string;
}

export interface LoanDetailOut extends LoanOut {
  payments: LoanPaymentOut[];
}

export interface LoansSummaryOut {
  open_lent_count: number;
  open_borrowed_count: number;
  paid_count: number;
  cancelled_count: number;
  total_receivable_cents: number;
  total_payable_cents: number;
  net_balance_cents: number;
}

export interface LoansListOut {
  items: LoanOut[];
  summary: LoansSummaryOut;
}

export interface LoanCreateIn {
  direction: LoanDirection;
  counterparty_name: string;
  description?: string;
  principal_cents: number;
  interest_rate_bps?: number | null;
  total_expected_cents?: number | null;
  start_date: string;
  due_date?: string | null;
  installments_count?: number;
  notes?: string;
}

export interface LoanPatchIn {
  direction?: LoanDirection;
  counterparty_name?: string;
  description?: string;
  principal_cents?: number;
  interest_rate_bps?: number | null;
  clear_interest_rate?: boolean;
  total_expected_cents?: number;
  start_date?: string;
  due_date?: string | null;
  clear_due_date?: boolean;
  installments_count?: number;
  notes?: string;
}

export interface LoanStatusIn {
  status: LoanStatus;
}

export interface LoanPaymentIn {
  amount_cents: number;
  payment_date: string;
  notes?: string;
  create_transaction?: boolean;
  account_id?: number | null;
  category_id?: number | null;
}

export interface LoanPaymentResultOut {
  loan: LoanOut;
  payment: LoanPaymentOut;
}
