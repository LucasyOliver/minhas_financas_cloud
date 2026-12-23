from pathlib import Path

from core.exceptions import DomainError
from django.core.management.base import BaseCommand, CommandError

from apps.backups.services import restore_backup_from_zip_path


class Command(BaseCommand):
    help = (
        'Importa um arquivo de backup .zip (SQLite do Desktop ou JSON '
        'portátil) para o banco de dados e storage configurados.'
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            'zip_path',
            type=str,
            help='Caminho do arquivo de backup .zip a ser importado.',
        )

    def handle(self, *args, **options) -> None:
        raw_path = str(options['zip_path'])
        target_path = Path(raw_path).expanduser().resolve()
        if not target_path.is_file():
            raise CommandError(
                f'Arquivo de backup não encontrado: {target_path}'
            )

        try:
            result = restore_backup_from_zip_path(target_path)
        except DomainError as exc:
            raise CommandError(f'[{exc.code}] {exc.detail}') from exc

        self.stdout.write(
            self.style.SUCCESS(
                f'Backup importado com sucesso (formato: '
                f'{result.source_format}).'
            )
        )
        self.stdout.write(
            f'Backup de segurança criado: {result.safety_backup_filename}'
        )
        self.stdout.write(
            f'Anexos restaurados: {result.restored_attachments_count}'
        )

        if result.imported_records:
            total = sum(result.imported_records.values())
            self.stdout.write(f'Total de registros importados: {total}')
            for table_name, count in result.imported_records.items():
                if count > 0:
                    self.stdout.write(f'  - {table_name}: {count}')
