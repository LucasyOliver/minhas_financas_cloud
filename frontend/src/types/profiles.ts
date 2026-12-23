export interface ProfileOut {
  id: number;
  name: string;
  icon: string;
  color: string;
  is_default: boolean;
  is_archived: boolean;
  created_at: string;
}

export interface ProfileIn {
  name: string;
  icon?: string;
  color?: string;
  is_default?: boolean;
}

export interface ProfilePatchIn {
  name?: string;
  icon?: string;
  color?: string;
  is_default?: boolean;
}
