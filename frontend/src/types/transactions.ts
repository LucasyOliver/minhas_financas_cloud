import type { TagOut } from '@/types/categories';

export type TxType = 'income' | 'expense' | 'transfer' | 'invoice_payment';
export type CreateTxType = 'income' | 'expense' | 'transfer';
export type RecurrenceType = 'variable' | 'fixed' | 'installment';
export type RecurrenceFrequency =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'yearly';
export type RecurrenceScope = 'only_this' | 'this_and_future' | 'all';
export type InstallmentAmountMode = 'per_installment' | 'total_divided';
export type DateReference = 'transaction' | 'due' | 'effective';
export type TransactionStatusFilter = 'all' | 'effective' | 'pending';
export type TransactionSortBy =
  | 'date_due_asc'
  | 'date_due_desc'
  | 'date_transaction_desc'
  | 'amount_desc'
  | 'amount_asc';

export interface RecurrenceConfigIn {
  frequency?: RecurrenceFrequency;
  interval_count?: number;
  end_date?: string | null;
  total_installments?: number | null;
  start_installment?: number;
  amount_mode?: InstallmentAmountMode;
}

export interface TransactionCreateIn {
  type: CreateTxType;
  description: string;
  amount_cents: number;
  date_transaction: string;
  date_due?: string | null;
  date_effective?: string | null;
  is_effective?: boolean;
  account_id?: number | null;
  destination_account_id?: number | null;
  credit_card_id?: number | null;
  category_id?: number | null;
  tag_ids?: number[];
  recurrence_type?: RecurrenceType;
  recurrence?: RecurrenceConfigIn | null;
  notes?: string | null;
  ignore_in_totals?: boolean;
}

export interface TransactionPatchIn {
  description?: string | null;
  amount_cents?: number | null;
  date_transaction?: string | null;
  date_due?: string | null;
  date_effective?: string | null;
  is_effective?: boolean | null;
  account_id?: number | null;
  destination_account_id?: number | null;
  credit_card_id?: number | null;
  category_id?: number | null;
  tag_ids?: number[] | null;
  notes?: string | null;
  ignore_in_totals?: boolean | null;
}

export interface TransactionOut {
  id: number;
  type: TxType;
  description: string;
  amount_cents: number;
  date_transaction: string;
  date_due: string;
  date_effective: string | null;
  is_effective: boolean;
  account_id: number | null;
  account_name: string | null;
  destination_account_id: number | null;
  destination_account_name: string | null;
  credit_card_id: number | null;
  credit_card_name: string | null;
  invoice_id: number | null;
  category_id: number | null;
  category_name: string | null;
  category_color: string | null;
  category_icon: string | null;
  parent_category_name: string | null;
  recurrence_type: RecurrenceType;
  recurrence_rule_id: number | null;
  installment_number: number | null;
  installment_total: number | null;
  is_recurrence_override: boolean;
  tags: TagOut[];
  notes: string | null;
  ignore_in_totals: boolean;
  has_attachment: boolean;
  attachment_filename: string | null;
  created_at: string;
}

export interface TransactionListSummaryOut {
  income_effective_cents: number;
  income_pending_cents: number;
  expense_effective_cents: number;
  expense_pending_cents: number;
  net_effective_cents: number;
  net_projected_cents: number;
}

export interface TransactionListOut {
  items: TransactionOut[];
  total: number;
  page: number;
  page_size: number;
  summary: TransactionListSummaryOut;
}

export interface ToggleEffectiveIn {
  is_effective: boolean;
  date_effective?: string | null;
}

export interface BatchEffectiveIn {
  transaction_ids: number[];
  is_effective: boolean;
  date_effective?: string | null;
}

export interface TransactionBatchUpdateIn {
  transaction_ids: number[];
  category_id?: number | null;
  clear_category?: boolean;
  add_tag_ids?: number[] | null;
  ignore_in_totals?: boolean | null;
}

export interface TransactionBatchDeleteIn {
  transaction_ids: number[];
}

export interface TransactionBatchResultOut {
  affected_count: number;
  transaction_ids: number[];
}

export interface TransactionsListParams {
  year?: number;
  month?: number;
  date_start?: string;
  date_end?: string;
  date_reference?: DateReference;
  type?: TxType;
  status?: TransactionStatusFilter;
  recurrence_type?: RecurrenceType;
  account_id?: number;
  credit_card_id?: number;
  invoice_id?: number;
  category_id?: number;
  tag_ids?: number[];
  debit_only?: boolean;
  credit_only?: boolean;
  search?: string;
  sort_by?: TransactionSortBy;
  page?: number;
  page_size?: number;
}
