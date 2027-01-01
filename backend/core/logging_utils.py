import contextvars
from datetime import datetime, timezone
import json
import logging
import re

_request_id_ctx = contextvars.ContextVar('request_id', default='-')

_REDACTED = '[REDACTED]'
_SENSITIVE_KEY_RE = re.compile(
    r'(password|passwd|secret|token|authorization|api[_-]?key|otp|cookie|signature|credential|dsn)',
    re.IGNORECASE,
)
_BEARER_RE = re.compile(r'(Bearer\s+)[A-Za-z0-9._\-]+', re.IGNORECASE)
_KV_SECRET_RE = re.compile(
    r'((?:password|secret|token|otp|api_key)=)([^\s&,"\']+)',
    re.IGNORECASE,
)


def set_request_id(request_id: str):
    return _request_id_ctx.set(request_id or '-')


def get_request_id() -> str:
    return _request_id_ctx.get()


def reset_request_id(token):
    try:
        _request_id_ctx.reset(token)
    except Exception:
        pass


def redact_text(value: str) -> str:
    if not value:
        return value
    out = _BEARER_RE.sub(rf'\1{_REDACTED}', value)
    out = _KV_SECRET_RE.sub(rf'\1{_REDACTED}', out)
    return out


def redact_data(obj):
    if isinstance(obj, dict):
        cleaned = {}
        for k, v in obj.items():
            if _SENSITIVE_KEY_RE.search(str(k)):
                cleaned[k] = _REDACTED
            else:
                cleaned[k] = redact_data(v)
        return cleaned
    if isinstance(obj, (list, tuple)):
        return [redact_data(item) for item in obj]
    if isinstance(obj, str):
        return redact_text(obj)
    return obj


class StructuredJsonFormatter(logging.Formatter):
    """JSON log formatter with request_id propagation and automatic secret redaction."""

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            'ts': datetime.now(timezone.utc).isoformat(),
            'level': record.levelname,
            'logger': record.name,
            'request_id': getattr(record, 'request_id', get_request_id()),
            'message': redact_text(record.getMessage()),
        }
        for attr in ('event', 'method', 'path', 'status_code', 'duration_ms', 'user_id', 'ip', 'details'):
            val = getattr(record, attr, None)
            if val is not None:
                payload[attr] = redact_data(val)
        if record.exc_info:
            payload['exception'] = redact_text(self.formatException(record.exc_info))
        return json.dumps(payload, default=str)


def record_security_event(event: str, request=None, user=None, details=None, level=logging.WARNING):
    sec_logger = logging.getLogger('security')
    ip = ''
    path = ''
    method = ''
    if request is not None:
        xff = request.META.get('HTTP_X_FORWARDED_FOR', '')
        ip = xff.split(',')[0].strip() if xff else (request.META.get('REMOTE_ADDR') or '')
        path = getattr(request, 'path', '')
        method = getattr(request, 'method', '')
    uid = getattr(user, 'id', None) if getattr(user, 'is_authenticated', False) else None
    sec_logger.log(
        level,
        event,
        extra={
            'event': event,
            'user_id': uid,
            'ip': ip,
            'path': path,
            'method': method,
            'details': redact_data(details or {}),
        },
    )
