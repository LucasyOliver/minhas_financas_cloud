from decouple import config
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = (
        'Garante a existência de um superusuário administrativo de forma '
        'idempotente a partir de variáveis de ambiente ou flags CLI.'
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            '--username',
            type=str,
            default=None,
            help='Nome de usuário do administrador (override ADMIN_USERNAME).',
        )
        parser.add_argument(
            '--password',
            type=str,
            default=None,
            help='Senha do administrador (override ADMIN_PASSWORD).',
        )
        parser.add_argument(
            '--email',
            type=str,
            default=None,
            help='E-mail do administrador (override ADMIN_EMAIL).',
        )
        parser.add_argument(
            '--update-password',
            action='store_true',
            help='Atualiza a senha caso o usuário já exista.',
        )

    def handle(self, *args, **options) -> None:
        raw_username = (
            options['username']
            if options['username'] is not None
            else config('ADMIN_USERNAME', default='')
        )
        raw_password = (
            options['password']
            if options['password'] is not None
            else config('ADMIN_PASSWORD', default='')
        )
        raw_email = (
            options['email']
            if options['email'] is not None
            else config('ADMIN_EMAIL', default='')
        )

        username = raw_username.strip()
        password = raw_password
        email = raw_email.strip()

        if not username or not password:
            return

        user_model = get_user_model()
        existing = user_model.objects.filter(username=username).first()

        if existing is None:
            user_model.objects.create_superuser(
                username=username,
                email=email,
                password=password,
            )
            self.stdout.write(
                self.style.SUCCESS(
                    f'Superusuário "{username}" criado com sucesso.'
                )
            )
            return

        if options['update_password']:
            existing.set_password(password)
            update_fields = ['password']
            if email and existing.email != email:
                existing.email = email
                update_fields.append('email')
            existing.save(update_fields=update_fields)
            self.stdout.write(
                self.style.SUCCESS(
                    f'Senha do superusuário "{username}" atualizada.'
                )
            )
