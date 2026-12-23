import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { profilesApi } from '@/api/profiles';
import type { ProfileIn, ProfilePatchIn } from '@/types/profiles';

export const PROFILES_QUERY_KEY = ['profiles'] as const;

export function useProfiles(includeArchived = false) {
  return useQuery({
    queryKey: [...PROFILES_QUERY_KEY, { includeArchived }],
    queryFn: () => profilesApi.list(includeArchived),
  });
}

export function useCreateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ProfileIn) => profilesApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PROFILES_QUERY_KEY });
    },
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: ProfilePatchIn }) =>
      profilesApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PROFILES_QUERY_KEY });
    },
  });
}

export function useArchiveProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => profilesApi.toggleArchive(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PROFILES_QUERY_KEY });
    },
  });
}
