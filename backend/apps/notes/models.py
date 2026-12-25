from django.db import models


class FinancialNote(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='financial_notes',
    )
    title = models.CharField(max_length=140)
    content = models.TextField(blank=True, default='')
    color = models.CharField(max_length=20, default='#3B82F6')
    is_pinned = models.BooleanField(default=False)
    reminder_date = models.DateField(null=True, blank=True)
    is_archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'financial_notes'
        ordering = ['-is_pinned', '-updated_at', '-id']
        verbose_name = 'Nota financeira'
        verbose_name_plural = 'Notas financeiras'
        indexes = [
            models.Index(
                fields=['profile', 'is_archived', '-is_pinned'],
                name='idx_notes_prof_arch_pin',
            ),
        ]

    def __str__(self) -> str:
        return self.title
