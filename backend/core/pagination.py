from rest_framework.pagination import CursorPagination, PageNumberPagination


class BoundedPageNumberPagination(PageNumberPagination):
    """Offset pagination with a strict server-enforced maximum page size."""

    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 200


class AuditLogCursorPagination(CursorPagination):
    """Cursor-based pagination for high-volume AuditLog streams."""

    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 200
    ordering = ('-created_at', '-id')


class QRScanCursorPagination(CursorPagination):
    """Cursor-based pagination for high-volume QRScanEvent streams."""

    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 200
    ordering = ('-scanned_at', '-id')
