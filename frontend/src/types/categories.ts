export type CategoryType = 'expense' | 'income';

export interface CategoryIn {
  name: string;
  type: CategoryType;
  parent_id?: number | null;
  icon?: string;
  color?: string;
}

export interface CategoryPatchIn {
  name?: string;
  icon?: string;
  color?: string;
}

export interface CategoryOut {
  id: number;
  parent_id: number | null;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  is_archived: boolean;
  subcategories: CategoryOut[];
}

export interface CategoriesListParams {
  type?: CategoryType;
  include_archived?: boolean;
}

export interface TagIn {
  name: string;
  color?: string;
}

export interface TagPatchIn {
  name?: string;
  color?: string;
}

export interface TagOut {
  id: number;
  name: string;
  color: string;
  is_archived: boolean;
  usage_count: number;
}
