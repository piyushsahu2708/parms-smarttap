import logging
import os

logger = logging.getLogger(__name__)
_INITIALIZED = False


def init_opentelemetry():
    """
    Optionally initialize OpenTelemetry tracing when OTEL_ENABLED=true and
    opentelemetry packages are installed. Safe no-op otherwise.
    """
    global _INITIALIZED
    if _INITIALIZED:
        return False
    enabled = os.environ.get('OTEL_ENABLED', '').strip().lower() in ('1', 'true', 'yes', 'on')
    if not enabled:
        return False
    try:
        from opentelemetry import trace
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        service_name = os.environ.get('OTEL_SERVICE_NAME', 'parms-smarttap-api').strip()
        provider = TracerProvider(resource=Resource.create({'service.name': service_name}))
        endpoint = os.environ.get('OTEL_EXPORTER_OTLP_ENDPOINT', '').strip()
        if endpoint:
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

            provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint=endpoint)))
        trace.set_tracer_provider(provider)
        _INITIALIZED = True
        logger.info('OpenTelemetry tracing initialized for %s', service_name)
        return True
    except ImportError:
        logger.warning('OTEL_ENABLED=true but opentelemetry SDK is not installed.')
        return False
    except Exception:
        logger.exception('OpenTelemetry initialization failed')
        return False
