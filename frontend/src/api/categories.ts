import { apiRequest } from '@/api/client';
import type {
  CategoriesListParams,
  CategoryIn,
  CategoryOut,
  CategoryPatchIn,
  TagArchiveIn,
  TagIn,
  TagOut,
  TagPatchIn,
} from '@/types/categories';

export const categoriesApi = {
  list: (params: CategoriesListParams = {}) =>
    apiRequest<CategoryOut[]>('/categories', {
      params: {
        type: params.type,
        include_archived: params.include_archived,
        year: params.year,
        month: params.month,
        include_pending: params.include_pending,
        date_reference: params.date_reference,
      },
    }),

  create: (payload: CategoryIn) =>
    apiRequest<CategoryOut>('/categories', {
      method: 'POST',
      body: payload,
    }),

  update: (categoryId: number, payload: CategoryPatchIn) =>
    apiRequest<CategoryOut>(`/categories/${categoryId}`, {
      method: 'PATCH',
      body: payload,
    }),

  toggleArchive: (categoryId: number) =>
    apiRequest<CategoryOut>(`/categories/${categoryId}/archive`, {
      method: 'POST',
    }),

  remove: (categoryId: number) =>
    apiRequest<void>(`/categories/${categoryId}`, {
      method: 'DELETE',
    }),
};

export const tagsApi = {
  list: (includeArchived = false) =>
    apiRequest<TagOut[]>('/tags', {
      params: {
        include_archived: includeArchived,
      },
    }),

  create: (payload: TagIn) =>
    apiRequest<TagOut>('/tags', {
      method: 'POST',
      body: payload,
    }),

  update: (tagId: number, payload: TagPatchIn) =>
    apiRequest<TagOut>(`/tags/${tagId}`, {
      method: 'PATCH',
      body: payload,
    }),

  archive: (tagId: number, isArchived?: boolean | null) => {
    const payload: TagArchiveIn =
      isArchived === undefined ? {} : { is_archived: isArchived };
    return apiRequest<TagOut>(`/tags/${tagId}/archive`, {
      method: 'POST',
      body: payload,
    });
  },

  remove: (tagId: number) =>
    apiRequest<void>(`/tags/${tagId}`, {
      method: 'DELETE',
    }),
};
