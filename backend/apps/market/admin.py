from django.contrib import admin

from apps.market.models import MarketCacheEntry


@admin.register(MarketCacheEntry)
class MarketCacheEntryAdmin(admin.ModelAdmin):
    list_display = (
        'id',
        'cache_key',
        'category',
        'fetched_at',
        'expires_at',
        'updated_at',
    )
    list_filter = ('category',)
    search_fields = ('cache_key', 'source_url')
    ordering = ('-fetched_at',)
    readonly_fields = ('created_at', 'updated_at')
