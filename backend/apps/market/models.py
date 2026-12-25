from django.db import models


class MarketCacheCategory(models.TextChoices):
    INDICATOR = 'indicator', 'Indicador'
    QUOTE = 'quote', 'Cotação'


class MarketCacheEntry(models.Model):
    cache_key = models.CharField(
        max_length=120,
        unique=True,
        db_index=True,
    )
    category = models.CharField(
        max_length=32,
        choices=MarketCacheCategory.choices,
        db_index=True,
    )
    payload_json = models.JSONField(default=dict)
    fetched_at = models.DateTimeField()
    expires_at = models.DateTimeField()
    source_url = models.CharField(max_length=300, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'market_cache_entries'
        ordering = ['-fetched_at']
        verbose_name = 'Cache de mercado'
        verbose_name_plural = 'Cache de mercado'

    def __str__(self) -> str:
        return f'{self.cache_key} ({self.category})'
