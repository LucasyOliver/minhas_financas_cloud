from django.db import migrations

from apps.profiles.seed import seed_default_profile


class Migration(migrations.Migration):
    dependencies = [
        ('profiles', '0001_initial'),
    ]

    operations = [
        migrations.RunPython(
            seed_default_profile,
            reverse_code=migrations.RunPython.noop,
        ),
    ]
