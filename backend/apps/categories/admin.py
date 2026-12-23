from django.contrib import admin

from apps.categories.models import Category, Tag


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = (
        'name',
        'type',
        'parent',
        'profile',
        'icon',
        'color',
        'is_archived',
        'created_at',
    )
    list_filter = ('type', 'is_archived', 'profile')
    search_fields = ('name', 'parent__name', 'profile__name')
    list_select_related = ('profile', 'parent')
    readonly_fields = ('created_at', 'updated_at')
    ordering = ('profile', 'type', 'name')


@admin.register(Tag)
class TagAdmin(admin.ModelAdmin):
    list_display = (
        'name',
        'profile',
        'color',
        'is_archived',
        'created_at',
    )
    list_filter = ('is_archived', 'profile')
    search_fields = ('name', 'profile__name')
    list_select_related = ('profile',)
    readonly_fields = ('created_at', 'updated_at')
    ordering = ('profile', 'name')
