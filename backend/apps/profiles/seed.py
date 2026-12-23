def seed_default_profile(apps, schema_editor) -> None:
    Profile = apps.get_model('profiles', 'Profile')
    has_default = Profile.objects.filter(
        is_default=True,
        is_archived=False,
    ).exists()
    profile, created = Profile.objects.get_or_create(
        name='Pessoal',
        defaults={
            'icon': 'user',
            'color': '#2563EB',
            'is_default': not has_default,
            'is_archived': False,
        },
    )
    if not created and not has_default and not profile.is_archived:
        profile.is_default = True
        profile.save(update_fields=['is_default'])
