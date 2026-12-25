from django.db import models


class AccountType(models.TextChoices):
    CHECKING = 'checking', 'Conta corrente'
    SAVINGS = 'savings', 'Poupança'
    WALLET = 'wallet', 'Carteira'
    INVESTMENT = 'investment', 'Investimento'
    OTHER = 'other', 'Outra'


class Account(models.Model):
    profile = models.ForeignKey(
        'profiles.Profile',
        on_delete=models.PROTECT,
        related_name='accounts',
    )
    name = models.CharField(max_length=100)
    account_type = models.CharField(
        max_length=20,
        choices=AccountType.choices,
        default=AccountType.CHECKING,
    )
    institution = models.CharField(max_length=40, null=True, blank=True)
    icon = models.CharField(max_length=40, default='landmark')
    color = models.CharField(max_length=20, default='#2563EB')
    initial_balance_cents = models.BigIntegerField(default=0)
    include_in_balance = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False)
    is_archived = models.BooleanField(default=False)
    display_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'accounts'
        ordering = ['display_order', '-is_default', 'name']
        verbose_name = 'Conta'
        verbose_name_plural = 'Contas'
        constraints = [
            models.UniqueConstraint(
                fields=['profile', 'name'],
                name='uq_account_profile_name',
            ),
        ]
        indexes = [
            models.Index(
                fields=['profile', 'is_archived', 'include_in_balance'],
                name='idx_accounts_profile_active',
            ),
        ]

    def __str__(self) -> str:
        return self.name
