import { apiRequest } from '@/api/client';
import type {
  NoteArchiveIn,
  NoteCreateIn,
  NoteOut,
  NotePatchIn,
  NotePinIn,
  NotesListOut,
} from '@/types/notes';

export interface NotesListParams {
  include_archived?: boolean;
  only_pinned?: boolean;
  search?: string;
}

export const notesApi = {
  list: (params: NotesListParams = {}) =>
    apiRequest<NotesListOut>('/notes', {
      params: {
        include_archived: params.include_archived,
        only_pinned: params.only_pinned,
        search: params.search,
      },
    }),

  get: (noteId: number) => apiRequest<NoteOut>(`/notes/${noteId}`),

  create: (payload: NoteCreateIn) =>
    apiRequest<NoteOut>('/notes', {
      method: 'POST',
      body: payload,
    }),

  update: (noteId: number, payload: NotePatchIn) =>
    apiRequest<NoteOut>(`/notes/${noteId}`, {
      method: 'PATCH',
      body: payload,
    }),

  remove: (noteId: number) =>
    apiRequest<void>(`/notes/${noteId}`, {
      method: 'DELETE',
    }),

  pin: (noteId: number, payload: NotePinIn = {}) =>
    apiRequest<NoteOut>(`/notes/${noteId}/pin`, {
      method: 'POST',
      body: payload,
    }),

  archive: (noteId: number, payload: NoteArchiveIn = {}) =>
    apiRequest<NoteOut>(`/notes/${noteId}/archive`, {
      method: 'POST',
      body: payload,
    }),
};
