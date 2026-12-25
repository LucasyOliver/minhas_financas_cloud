from django.db import models


class Profile(models.Model):
    name = models.CharField(max_length=80, unique=True)
    icon = models.CharField(max_length=40, default='user')
    color = models.CharField(max_length=20, default='#2563EB')
    is_default = models.BooleanField(default=False)
    is_archived = models.BooleanField(default=False)
    preferences_json = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'profiles'
        ordering = ['-is_default', 'name']
        verbose_name = 'Perfil'
        verbose_name_plural = 'Perfis'

    def __str__(self) -> str:
        return self.name
