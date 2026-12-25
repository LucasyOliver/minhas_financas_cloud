export interface NoteOut {
  id: number;
  title: string;
  content: string;
  color: string;
  is_pinned: boolean;
  reminder_date: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface NotesSummaryOut {
  active_count: number;
  pinned_count: number;
  archived_count: number;
}

export interface NotesListOut {
  items: NoteOut[];
  summary: NotesSummaryOut;
}

export interface NoteCreateIn {
  title: string;
  content?: string;
  color?: string;
  is_pinned?: boolean;
  reminder_date?: string | null;
}

export interface NotePatchIn {
  title?: string;
  content?: string;
  color?: string;
  is_pinned?: boolean;
  reminder_date?: string | null;
  clear_reminder_date?: boolean;
  is_archived?: boolean;
}

export interface NotePinIn {
  is_pinned?: boolean | null;
}

export interface NoteArchiveIn {
  is_archived?: boolean | null;
}
