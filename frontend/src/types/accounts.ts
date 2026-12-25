export type AccountType =
  | 'checking'
  | 'savings'
  | 'wallet'
  | 'investment'
  | 'other';

export interface AccountIn {
  name: string;
  account_type?: AccountType;
  institution?: string | null;
  icon?: string;
  color?: string;
  initial_balance_cents?: number;
  include_in_balance?: boolean;
  is_default?: boolean;
}

export interface AccountPatchIn {
  name?: string;
  account_type?: AccountType;
  institution?: string | null;
  icon?: string;
  color?: string;
  initial_balance_cents?: number;
  include_in_balance?: boolean;
  is_default?: boolean;
}

export interface AccountSummaryOut {
  id: number;
  name: string;
  account_type: AccountType;
  institution: string | null;
  icon: string;
  color: string;
  initial_balance_cents: number;
  include_in_balance: boolean;
  is_default: boolean;
  is_archived: boolean;
  display_order: number;
  opening_balance_cents: number;
  income_cents: number;
  expense_cents: number;
  transfer_in_cents: number;
  transfer_out_cents: number;
  current_balance_cents: number;
  projected_balance_cents: number;
}

export interface AccountsTotalsOut {
  income_effective_cents: number;
  expense_effective_cents: number;
  current_balance_cents: number;
  projected_balance_cents: number;
  all_accounts_balance_cents: number;
}

export interface AccountsListOut {
  items: AccountSummaryOut[];
  totals: AccountsTotalsOut;
}

export interface AdjustBalanceIn {
  target_balance_cents: number;
  date: string;
  description?: string;
  category_id?: number | null;
}

export interface AccountReorderIn {
  account_ids: number[];
}

export interface AccountsListParams {
  year?: number;
  month?: number;
  search?: string;
  include_archived?: boolean;
}
