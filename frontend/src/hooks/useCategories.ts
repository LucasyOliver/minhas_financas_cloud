import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { categoriesApi, tagsApi } from '@/api/categories';
import { useAppState } from '@/stores/appStore';
import type {
  CategoriesListParams,
  CategoryIn,
  CategoryPatchIn,
  TagIn,
  TagPatchIn,
} from '@/types/categories';

export function categoriesQueryKey(activeProfileId: number | null) {
  return ['categories', activeProfileId] as const;
}

export function tagsQueryKey(activeProfileId: number | null) {
  return ['tags', activeProfileId] as const;
}

export function useCategories(params: CategoriesListParams = {}) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...categoriesQueryKey(activeProfileId), params],
    queryFn: () => categoriesApi.list(params),
  });
}

export function useCreateCategory() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: (payload: CategoryIn) => categoriesApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoriesQueryKey(activeProfileId) });
    },
  });
}

export function useUpdateCategory() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: CategoryPatchIn }) =>
      categoriesApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoriesQueryKey(activeProfileId) });
    },
  });
}

export function useArchiveCategory() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: (id: number) => categoriesApi.toggleArchive(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoriesQueryKey(activeProfileId) });
    },
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: (id: number) => categoriesApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: categoriesQueryKey(activeProfileId) });
    },
  });
}

export function useTags(includeArchived = false) {
  const { activeProfileId } = useAppState();
  return useQuery({
    queryKey: [...tagsQueryKey(activeProfileId), { includeArchived }],
    queryFn: () => tagsApi.list(includeArchived),
  });
}

export function useCreateTag() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: (payload: TagIn) => tagsApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: tagsQueryKey(activeProfileId) });
    },
  });
}

export function useUpdateTag() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: TagPatchIn }) =>
      tagsApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: tagsQueryKey(activeProfileId) });
    },
  });
}

export function useDeleteTag() {
  const queryClient = useQueryClient();
  const { activeProfileId } = useAppState();
  return useMutation({
    mutationFn: (id: number) => tagsApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: tagsQueryKey(activeProfileId) });
    },
  });
}

export function useArchiveTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      isArchived,
    }: {
      id: number;
      isArchived?: boolean | null;
    }) => tagsApi.archive(id, isArchived),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tags'] });
    },
  });
}
