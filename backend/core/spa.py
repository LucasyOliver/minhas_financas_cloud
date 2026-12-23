from pathlib import Path

from django.conf import settings
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt


def spa_index_view(request: HttpRequest) -> HttpResponse:
    index_path = Path(settings.FRONTEND_DIST_DIR) / 'index.html'
    if not index_path.is_file():
        html = (
            '<!doctype html>'
            '<html lang="pt-BR">'
            '<head><meta charset="utf-8">'
            '<title>Minhas Finanças — Frontend não compilado</title></head>'
            '<body style="font-family:system-ui,sans-serif;padding:2rem;'
            'max-width:640px;margin:0 auto;line-height:1.5;">'
            '<h1>Frontend não compilado</h1>'
            '<p>O arquivo <code>frontend/dist/index.html</code> não foi '
            'encontrado.</p>'
            '<p>Compile o frontend antes de abrir o aplicativo:</p>'
            '<pre style="background:#111827;color:#f9fafb;padding:1rem;'
            'border-radius:0.5rem;">npm --prefix frontend run build</pre>'
            '</body></html>'
        )
        return HttpResponse(
            html,
            status=503,
            content_type='text/html; charset=utf-8',
        )

    html = index_path.read_text(encoding='utf-8')
    response = HttpResponse(html, content_type='text/html; charset=utf-8')
    response['Cache-Control'] = 'no-cache'
    return response


@csrf_exempt
def api_not_found_view(request: HttpRequest) -> JsonResponse:
    return JsonResponse(
        {
            'code': 'NOT_FOUND',
            'detail': 'Endpoint da API não encontrado.',
        },
        status=404,
    )
