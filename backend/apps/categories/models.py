from django.core.exceptions import ValidationError
from django.db import models


class CategoryType(models.TextChoices):
    EXPENSE = 'expense', 'Despesa'
    INCOME = 'income', 'Receita'


class Category(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='categories',
    )
    parent = models.ForeignKey(
        'self',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='subcategories',
    )
    name = models.CharField(max_length=80)
    type = models.CharField(max_length=10, choices=CategoryType.choices)
    icon = models.CharField(max_length=40, default='tag')
    color = models.CharField(max_length=20, default='#64748B')
    is_archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'categories'
        ordering = ['name']
        verbose_name = 'Categoria'
        verbose_name_plural = 'Categorias'
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(parent__isnull=True)
                    | ~models.Q(parent=models.F('id'))
                ),
                name='ck_category_parent_not_self',
            ),
            models.UniqueConstraint(
                fields=['profile', 'type', 'name'],
                condition=models.Q(parent__isnull=True),
                name='uq_categories_root_name',
            ),
            models.UniqueConstraint(
                fields=['profile', 'parent', 'name'],
                condition=models.Q(parent__isnull=False),
                name='uq_categories_sub_name',
            ),
        ]
        indexes = [
            models.Index(
                fields=['profile', 'type', 'parent', 'is_archived'],
                name='idx_categories_profile_type',
            ),
        ]

    def clean(self) -> None:
        super().clean()
        if self.parent_id is None:
            return
        if self.pk is not None and self.parent_id == self.pk:
            raise ValidationError(
                {'parent': 'Uma categoria não pode ser pai de si mesma.'}
            )
        parent = self.parent
        if parent.parent_id is not None:
            raise ValidationError(
                {
                    'parent': (
                        'A hierarquia de categorias suporta no máximo '
                        '2 níveis.'
                    )
                }
            )
        if self.profile_id and parent.profile_id != self.profile_id:
            raise ValidationError(
                {'parent': 'A categoria pai deve pertencer ao mesmo perfil.'}
            )
        if parent.type != self.type:
            raise ValidationError(
                {'type': 'A subcategoria deve ter o mesmo tipo do pai.'}
            )

    def __str__(self) -> str:
        return self.name


class Tag(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='tags',
    )
    name = models.CharField(max_length=60)
    color = models.CharField(max_length=20, default='#64748B')
    is_archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'tags'
        ordering = ['name']
        verbose_name = 'Tag'
        verbose_name_plural = 'Tags'
        constraints = [
            models.UniqueConstraint(
                fields=['profile', 'name'],
                name='uq_tag_profile_name',
            ),
        ]

    def __str__(self) -> str:
        return self.name
