export type LoanDirection = 'lent' | 'borrowed';

export type LoanDirectionFilter = 'all' | LoanDirection;

export type LoanStatus = 'open' | 'paid' | 'cancelled';

export type LoanStatusFilter = LoanStatus | 'all';

export type LoanCetMode = 'monthly' | 'annual';

export interface LoanInstallmentOut {
  transaction_id: number;
  installment_number: number;
  installment_total: number;
  description: string;
  amount_cents: number;
  date_due: string;
  date_effective: string | null;
  is_effective: boolean;
  is_overdue: boolean;
  account_id: number | null;
  account_name: string | null;
}

export interface LoanInstallmentToggleIn {
  payment_date?: string | null;
}

export interface LoanOut {
  id: number;
  direction: LoanDirection;
  counterparty_name: string;
  description: string;
  principal_cents: number;
  cet_mode: LoanCetMode;
  interest_rate_bps: number | null;
  cet_monthly_bps: number | null;
  cet_annual_bps: number | null;
  total_expected_cents: number;
  start_date: string;
  due_date: string | null;
  final_due_date: string | null;
  installments_count: number;
  start_installment: number;
  generated_installments_count: number;
  paid_installments_count: number;
  installment_cents: number;
  total_interest_cents: number;
  account_id: number | null;
  account_name: string | null;
  category_id: number | null;
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  has_materialized_installments: boolean;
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
  installments: LoanInstallmentOut[];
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
  cet_mode?: LoanCetMode;
  interest_rate_bps?: number | null;
  total_expected_cents?: number | null;
  start_date: string;
  due_date?: string | null;
  installments_count?: number;
  start_installment?: number;
  account_id?: number | null;
  category_id?: number | null;
  notes?: string;
}

export interface LoanPatchIn {
  direction?: LoanDirection;
  counterparty_name?: string;
  description?: string;
  principal_cents?: number;
  cet_mode?: LoanCetMode | null;
  interest_rate_bps?: number | null;
  clear_interest_rate?: boolean;
  total_expected_cents?: number;
  start_date?: string;
  due_date?: string | null;
  clear_due_date?: boolean;
  installments_count?: number;
  start_installment?: number | null;
  account_id?: number | null;
  category_id?: number | null;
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
  transaction_id?: number | null;
}

export interface LoanPaymentResultOut {
  loan: LoanOut;
  payment: LoanPaymentOut;
}
