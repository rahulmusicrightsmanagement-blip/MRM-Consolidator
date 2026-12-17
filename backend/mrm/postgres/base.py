"""Django's PostgreSQL backend, for a server that at times does not answer (v2.7.0).

It costs MRM_DB_CONNECT_TIMEOUT seconds each time it is asked, and one page asks several times: with a few pages open
every thread of the app was waiting, and the app looked broken as a whole. So:
- after a try that failed, the next ones fail at once for PAUSE seconds;
- "is this open connection still good?", asked before each request's first query, has the same time limit. A stuck server
  still takes the question, so without a limit that request waits until the server is back."""
import select
import time

from django.db.backends.postgresql import base
from django.db.utils import OperationalError
from django.utils.asyncio import async_unsafe

PAUSE = 4
quiet_until = 0.0


def _quiet():
    global quiet_until
    quiet_until = time.monotonic() + PAUSE


def answers(pgconn, seconds):
    """Whether the server answers SELECT 1 on this connection in time. (psycopg's own calls cannot be given a limit.)"""
    until = time.monotonic() + seconds
    pgconn.send_query(b"SELECT 1")
    pgconn.flush()
    ready = select.poll()
    ready.register(pgconn.socket, select.POLLIN)
    good = False
    while True:
        while pgconn.is_busy():
            left = until - time.monotonic()
            if left <= 0 or not ready.poll(left * 1000):
                return False
            pgconn.consume_input()
        result = pgconn.get_result()
        if result is None:
            return good
        good = result.status == base.Database.pq.ExecStatus.TUPLES_OK


class DatabaseWrapper(base.DatabaseWrapper):
    @async_unsafe
    def get_new_connection(self, conn_params):
        if time.monotonic() < quiet_until:
            raise OperationalError("the database server did not answer a moment ago – not asked again yet")
        try:
            return super().get_new_connection(conn_params)
        except base.Database.OperationalError:
            _quiet()
            raise

    def is_usable(self):
        if self.connection is None:
            return False
        started = time.monotonic()
        seconds = int(self.settings_dict["OPTIONS"].get("connect_timeout") or 10)
        try:
            good = answers(self.connection.pgconn, seconds)
        except base.Database.Error:
            good = False   # closed by the server: a new one is opened
        if not good and time.monotonic() - started >= seconds:
            _quiet()
        return good
