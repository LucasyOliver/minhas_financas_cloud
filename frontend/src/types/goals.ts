export type GoalStatus = 'active' | 'completed' | 'archived';

export type GoalSortBy =
  | 'target_date'
  | 'progress'
  | 'target_cents'
  | 'name'
  | 'recent';

export type GoalContributionKind = 'deposit' | 'withdrawal';

export interface GoalOut {
  id: number;
  name: string;
  icon: string;
  color: string;
  target_cents: number;
  initial_cents: number;
  target_date: string | null;
  status: GoalStatus;
  completed_at: string | null;
  notes: string;
  linked_account_id: number | null;
  linked_account_name: string | null;
  created_at: string;
  updated_at: string;
  contributions_total_cents: number;
  current_cents: number;
  remaining_cents: number;
  progress_percent: number;
  days_remaining: number | null;
  ideal_monthly_cents: number | null;
  contributions_count: number;
}

export interface GoalContributionOut {
  id: number;
  goal_id: number;
  kind: GoalContributionKind;
  /** Assinado: positivo para depósito, negativo para resgate. */
  amount_cents: number;
  contribution_date: string;
  notes: string;
  transaction_id: number | null;
  transaction_description: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoalDetailOut extends GoalOut {
  contributions: GoalContributionOut[];
}

export interface GoalsSummaryOut {
  active_count: number;
  completed_count: number;
  archived_count: number;
  total_target_cents: number;
  total_current_cents: number;
  total_remaining_cents: number;
  overall_progress_percent: number;
}

export interface GoalsListOut {
  items: GoalOut[];
  summary: GoalsSummaryOut;
}

export interface GoalCreateIn {
  name: string;
  target_cents: number;
  initial_cents?: number;
  target_date?: string | null;
  icon?: string;
  color?: string;
  linked_account_id?: number | null;
  notes?: string;
}

export interface GoalPatchIn {
  name?: string;
  icon?: string;
  color?: string;
  target_cents?: number;
  initial_cents?: number;
  target_date?: string | null;
  clear_target_date?: boolean;
  linked_account_id?: number | null;
  clear_linked_account?: boolean;
  notes?: string;
}

export interface GoalStatusIn {
  status: GoalStatus;
}

export interface GoalContributionIn {
  kind?: GoalContributionKind;
  amount_cents: number;
  contribution_date: string;
  notes?: string;
  create_transaction?: boolean;
  account_id?: number | null;
  destination_account_id?: number | null;
  category_id?: number | null;
}

export interface GoalContributionResultOut {
  goal: GoalOut;
  contribution: GoalContributionOut;
}
