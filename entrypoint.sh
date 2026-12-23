#!/usr/bin/env bash
set -e

python backend/manage.py migrate --noinput
python backend/manage.py ensure_admin

exec gunicorn core.wsgi:application \
    --chdir backend \
    --bind "0.0.0.0:${PORT:-8080}" \
    --workers 1 \
    --threads 4 \
    --timeout 120 \
    --access-logfile - \
    --error-logfile -
