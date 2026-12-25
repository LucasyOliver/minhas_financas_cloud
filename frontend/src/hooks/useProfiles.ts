import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { profilesApi } from '@/api/profiles';
import type {
  ProfileIn,
  ProfileOut,
  ProfilePatchIn,
  ProfilePreferencesPatchIn,
} from '@/types/profiles';
import type { DashboardOut } from '@/types/reports';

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

export function useUpdateProfilePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: ProfilePreferencesPatchIn;
    }) => profilesApi.updatePreferences(id, payload),
    onSuccess: (updatedPreferences, variables) => {
      queryClient.setQueriesData<ProfileOut[]>(
        { queryKey: PROFILES_QUERY_KEY },
        (old) =>
          old
            ? old.map((profile) =>
                profile.id === variables.id
                  ? { ...profile, preferences: updatedPreferences }
                  : profile,
              )
            : old,
      );
      queryClient.setQueriesData<DashboardOut>(
        { queryKey: ['dashboard'] },
        (old) =>
          old
            ? { ...old, balance_config: updatedPreferences.balance_config }
            : old,
      );
      queryClient.invalidateQueries({ queryKey: PROFILES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['balance-breakdown'] });
      queryClient.invalidateQueries({
        queryKey: ['analytics', 'balance-projection'],
      });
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
