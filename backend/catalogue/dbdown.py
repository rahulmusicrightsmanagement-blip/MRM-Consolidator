"""v2.7.0: the database server does not answer (busy, restarting, no network). The API then says so – 503, in words the
screen shows – where it was "Request failed (500)" for every page. How long it is left alone: mrm/postgres/base.py."""
import sys

from django.core.signals import got_request_exception
from django.db import InterfaceError, OperationalError, connection
from django.dispatch import receiver
from django.http import JsonResponse

from mrm.postgres.base import PAUSE

MESSAGE = "The database server does not answer right now, so nothing can be loaded or saved. Please try again in a minute."


@receiver(got_request_exception, dispatch_uid="catalogue.dbdown")
def _note(sender, request=None, **kwargs):
    """Called while the error is handled, wherever it came up (a view, or a middleware that asks who is signed in). With
    a connection still open it is something else: a lock, a query cancelled."""
    if request is not None and isinstance(sys.exc_info()[1], (OperationalError, InterfaceError)) \
            and (connection.connection is None or connection.connection.closed):
        request.database_down = True


class DatabaseDownMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if not getattr(request, "database_down", False):
            return response
        response = JsonResponse({"error": MESSAGE, "database": "down"}, status=503)
        response["Retry-After"] = str(PAUSE)
        return response
