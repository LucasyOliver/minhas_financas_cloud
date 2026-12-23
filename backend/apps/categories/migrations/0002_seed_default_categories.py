from django.db import migrations

from apps.categories.seed import DEFAULT_CATEGORIES


def seed_default_categories_migration(apps, schema_editor) -> None:
    Profile = apps.get_model('profiles', 'Profile')
    Category = apps.get_model('categories', 'Category')

    default_profile = (
        Profile.objects.filter(name='Pessoal').first()
        or Profile.objects.filter(is_default=True).first()
    )
    if default_profile is None:
        return

    for item in DEFAULT_CATEGORIES:
        root_category, _ = Category.objects.get_or_create(
            profile_id=default_profile.id,
            parent=None,
            type=item['type'],
            name=item['name'],
            defaults={
                'icon': item['icon'],
                'color': item['color'],
            },
        )
        for sub in item['subcategories']:
            Category.objects.get_or_create(
                profile_id=default_profile.id,
                parent=root_category,
                name=sub['name'],
                defaults={
                    'type': item['type'],
                    'icon': sub['icon'],
                    'color': sub['color'],
                },
            )


class Migration(migrations.Migration):
    dependencies = [
        ('profiles', '0002_seed_default_profile'),
        ('categories', '0001_initial'),
    ]

    operations = [
        migrations.RunPython(
            seed_default_categories_migration,
            reverse_code=migrations.RunPython.noop,
        ),
    ]
