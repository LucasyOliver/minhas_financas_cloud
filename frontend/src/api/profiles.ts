import { apiRequest } from '@/api/client';
import type { ProfileIn, ProfileOut, ProfilePatchIn } from '@/types/profiles';

export const profilesApi = {
  list: (includeArchived = false) =>
    apiRequest<ProfileOut[]>('/profiles', {
      params: { include_archived: includeArchived },
    }),

  create: (payload: ProfileIn) =>
    apiRequest<ProfileOut>('/profiles', {
      method: 'POST',
      body: payload,
    }),

  update: (profileId: number, payload: ProfilePatchIn) =>
    apiRequest<ProfileOut>(`/profiles/${profileId}`, {
      method: 'PATCH',
      body: payload,
    }),

  toggleArchive: (profileId: number) =>
    apiRequest<ProfileOut>(`/profiles/${profileId}/archive`, {
      method: 'POST',
    }),
};
