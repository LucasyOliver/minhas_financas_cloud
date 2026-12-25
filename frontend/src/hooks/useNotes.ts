import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { notesApi, type NotesListParams } from '@/api/notes';
import { useAppState } from '@/stores/appStore';
import type {
  NoteArchiveIn,
  NoteCreateIn,
  NotePatchIn,
  NotePinIn,
} from '@/types/notes';

export function notesQueryKey(activeProfileId: number | null) {
  return ['notes', activeProfileId] as const;
}

export function useNotes(params: NotesListParams = {}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...notesQueryKey(activeProfileId), params],
    queryFn: () => notesApi.list(params),
  });
}

export function useNoteDetail(noteId: number | null) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...notesQueryKey(activeProfileId), 'detail', noteId],
    queryFn: () => notesApi.get(noteId as number),
    enabled: noteId !== null,
  });
}

export function useCreateNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: NoteCreateIn) => notesApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    },
  });
}

export function useUpdateNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: NotePatchIn }) =>
      notesApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    },
  });
}

export function useDeleteNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => notesApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    },
  });
}

export function usePinNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload?: NotePinIn;
    }) => notesApi.pin(id, payload ?? {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    },
  });
}

export function useArchiveNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload?: NoteArchiveIn;
    }) => notesApi.archive(id, payload ?? {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notes'] });
    },
  });
}
