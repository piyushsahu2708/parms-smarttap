import gzip
import logging
import time
import uuid

from django.conf import settings
from django.utils.cache import patch_vary_headers

from .logging_utils import reset_request_id, set_request_id

try:
    import brotli
except ImportError:
    brotli = None

access_logger = logging.getLogger('core.request')


class RequestContextLoggingMiddleware:
    """
    Assign/propagate X-Request-ID, record structured JSON access logs,
    and warn when latency exceeds API_P95_ALERT_MS for P95 alerting.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        incoming_id = (request.META.get('HTTP_X_REQUEST_ID') or '').strip()[:64]
        req_id = incoming_id or str(uuid.uuid4())
        token = set_request_id(req_id)
        started = time.monotonic()
        status_code = 500
        try:
            response = self.get_response(request)
            status_code = response.status_code
            response['X-Request-ID'] = req_id
            return response
        finally:
            duration_ms = round((time.monotonic() - started) * 1000.0, 2)
            p95_threshold = int(getattr(settings, 'API_P95_ALERT_MS', 800))
            uid = getattr(getattr(request, 'user', None), 'id', None) if getattr(getattr(request, 'user', None), 'is_authenticated', False) else None
            log_level = logging.WARNING if duration_ms >= p95_threshold else logging.INFO
            event_name = 'api_latency_alert' if duration_ms >= p95_threshold else 'http_request'
            access_logger.log(
                log_level,
                f'{request.method} {request.path} -> {status_code} ({duration_ms}ms)',
                extra={
                    'event': event_name,
                    'request_id': req_id,
                    'method': request.method,
                    'path': request.path,
                    'status_code': status_code,
                    'duration_ms': duration_ms,
                    'user_id': uid,
                },
            )
            reset_request_id(token)


class BrotliOrGZipMiddleware:
    """
    Compress eligible text/JSON/HTML/CSS/JS/SVG responses with Brotli when supported
    by the client, falling back to gzip. Skips streaming and already-encoded responses.
    """

    MIN_LENGTH = 256
    COMPRESSIBLE_TYPES = (
        'text/html',
        'text/css',
        'text/plain',
        'text/javascript',
        'application/javascript',
        'application/json',
        'image/svg+xml',
    )

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)

        if getattr(response, 'streaming', False):
            return response
        if response.has_header('Content-Encoding'):
            return response
        if not (200 <= response.status_code < 300):
            return response

        content_type = (response.get('Content-Type') or '').split(';', 1)[0].strip().lower()
        if content_type not in self.COMPRESSIBLE_TYPES:
            return response

        body = response.content
        if len(body) < self.MIN_LENGTH:
            return response

        patch_vary_headers(response, ('Accept-Encoding',))
        accept_encoding = (request.META.get('HTTP_ACCEPT_ENCODING') or '').lower()

        if brotli is not None and 'br' in accept_encoding:
            compressed = brotli.compress(body, quality=5)
            encoding = 'br'
        elif 'gzip' in accept_encoding:
            compressed = gzip.compress(body, compresslevel=5)
            encoding = 'gzip'
        else:
            return response

        if len(compressed) >= len(body):
            return response

        response.content = compressed
        response['Content-Encoding'] = encoding
        response['Content-Length'] = str(len(compressed))
        return response


class SecurityHeadersMiddleware:
    """Attach baseline CSP and Permissions-Policy headers to responses."""

    API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=()'

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if 'Permissions-Policy' not in response:
            response['Permissions-Policy'] = self.PERMISSIONS_POLICY
        if 'Content-Security-Policy' not in response:
            if request.path.startswith('/api/'):
                response['Content-Security-Policy'] = self.API_CSP
            else:
                response['Content-Security-Policy'] = (
                    "default-src 'self'; frame-ancestors 'none'; base-uri 'self'"
                )
        return response
