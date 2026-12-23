from django.db import models


class SavedFilterReportType(models.TextChoices):
    EXPENSE = 'expense', 'Despesas'
    INCOME = 'income', 'Receitas'
    CASHFLOW = 'cashflow', 'Fluxo de caixa'
    ALL = 'all', 'Todos'


class SavedFilter(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='saved_filters',
    )
    name = models.CharField(max_length=100)
    report_type = models.CharField(
        max_length=20,
        choices=SavedFilterReportType.choices,
        default=SavedFilterReportType.EXPENSE,
    )
    filter_config_json = models.TextField()
    is_favorite = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'saved_filters'
        ordering = ['-is_favorite', 'name']
        verbose_name = 'Filtro salvo'
        verbose_name_plural = 'Filtros salvos'
        constraints = [
            models.UniqueConstraint(
                fields=['profile', 'name'],
                name='uq_saved_filter_profile_name',
            ),
        ]
        indexes = [
            models.Index(
                fields=['profile', 'is_favorite', 'name'],
                name='idx_saved_filters_profile',
            ),
        ]

    def __str__(self) -> str:
        return self.name
