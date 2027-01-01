from concurrent.futures import ThreadPoolExecutor
import logging
import time

from django.core.cache import cache

logger = logging.getLogger(__name__)

_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix='parms-bg')


class CircuitOpenError(RuntimeError):
    """Raised when an external service circuit breaker is currently open."""


class CircuitBreaker:
    """
    Cache-backed circuit breaker (shared across AWS instances when Redis is configured).
    States: closed -> open (after failure_threshold) -> half_open (after recovery_timeout).
    """

    def __init__(self, name: str, failure_threshold: int = 5, recovery_timeout: int = 60):
        self.name = name
        self.failure_threshold = failure_threshold
        self.recovery_timeout = recovery_timeout

    @property
    def _state_key(self) -> str:
        return f'cb:{self.name}:state'

    @property
    def _fails_key(self) -> str:
        return f'cb:{self.name}:fails'

    @property
    def _opened_key(self) -> str:
        return f'cb:{self.name}:opened_at'

    def _get_state(self) -> str:
        try:
            state = cache.get(self._state_key) or 'closed'
            if state == 'open':
                opened_at = cache.get(self._opened_key) or 0
                if (time.time() - float(opened_at)) >= self.recovery_timeout:
                    return 'half_open'
            return state
        except Exception:
            return 'closed'

    def record_success(self):
        try:
            cache.delete_many([self._state_key, self._fails_key, self._opened_key])
        except Exception:
            pass

    def record_failure(self):
        try:
            fails = int(cache.get(self._fails_key) or 0) + 1
            cache.set(self._fails_key, fails, timeout=max(self.recovery_timeout * 2, 120))
            if fails >= self.failure_threshold:
                cache.set(self._state_key, 'open', timeout=self.recovery_timeout * 2)
                cache.set(self._opened_key, time.time(), timeout=self.recovery_timeout * 2)
                logger.warning('Circuit breaker opened for %s after %s failures', self.name, fails)
        except Exception:
            pass

    def call(self, fn, *args, fallback=None, **kwargs):
        state = self._get_state()
        if state == 'open':
            logger.warning('Circuit breaker %s is OPEN; serving fallback', self.name)
            if fallback is not None:
                return fallback() if callable(fallback) else fallback
            raise CircuitOpenError(f'Service "{self.name}" temporarily unavailable.')

        try:
            result = fn(*args, **kwargs)
            self.record_success()
            return result
        except Exception:
            self.record_failure()
            if fallback is not None:
                return fallback() if callable(fallback) else fallback
            raise


razorpay_breaker = CircuitBreaker('razorpay', failure_threshold=5, recovery_timeout=60)
email_breaker = CircuitBreaker('email', failure_threshold=5, recovery_timeout=60)
webhook_breaker = CircuitBreaker('webhook', failure_threshold=5, recovery_timeout=60)


def retry_with_backoff(fn, attempts: int = 2, base_delay: float = 0.2):
    """Run an idempotent callable with bounded exponential backoff retries."""
    last_exc = None
    for idx in range(max(1, attempts)):
        try:
            return fn()
        except Exception as exc:
            last_exc = exc
            if idx < attempts - 1:
                time.sleep(base_delay * (2 ** idx))
    raise last_exc


def enqueue_background_task(fn, *args, **kwargs):
    """
    Dispatch non-blocking work (emails, alerts, webhook retries).
    Uses a bounded ThreadPoolExecutor locally; replace with Celery/SQS worker
    in multi-instance production behind TASK_QUEUE_BACKEND.
    """
    def _runner():
        try:
            fn(*args, **kwargs)
        except Exception:
            logger.exception('Background task failed: %s', getattr(fn, '__name__', str(fn)))

    return _EXECUTOR.submit(_runner)
