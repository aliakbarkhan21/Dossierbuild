"""Stop the server once its last browser tab has gone.

Every open page holds one WebSocket to /api/tab, and closes it with GOODBYE as the tab
closes. A tab left in the background sends nothing and needs to send nothing, so the
timers browsers slow down in hidden tabs cannot make it look closed. It is a WebSocket
rather than an SSE stream because a browser allows about six ordinary connections per
host, and a stream per tab would use them up.

A connection that ends without GOODBYE belongs to a tab the browser unloaded to save
memory, which is still on screen, or to a browser that crashed. Nothing tells the two
apart, so the server waits much longer before it stops.

The server stops when no tab is open, no request is running, nothing is `busy`, and none
of that has changed for the grace period. A first tab gets three minutes to
arrive.

Off unless DOSSIER_EXIT_WHEN_IDLE=1, which the launcher sets. A server started by hand
stays up.
"""

from __future__ import annotations

import asyncio
import os
import signal
import time
from collections.abc import Callable
from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket, WebSocketDisconnect

GRACE = 10.0
LOST_GRACE = 600.0
ARRIVAL = 180.0  # the browser never came
GOODBYE = 4001  # web/src/lib/tabLink.ts closes with this


class TabWatch:
    """Counts open tabs and running requests. Event-loop thread only."""

    def __init__(self, grace: float = GRACE, lost_grace: float = LOST_GRACE,
                 arrival: float = ARRIVAL) -> None:
        self.grace = grace
        self.lost_grace = lost_grace
        self.arrival = arrival
        self.tabs = 0
        self.requests = 0
        self.busy: Callable[[], bool] = lambda: False
        self._hold_until = 0.0
        self._stop: Callable[[], None] | None = None
        self._timer: asyncio.TimerHandle | None = None

    @property
    def enabled(self) -> bool:
        return self._stop is not None

    def enable(self, stop: Callable[[], None]) -> None:
        self._stop = stop
        self._hold_until = time.monotonic() + self.arrival  # the event loop's own clock

    def tab_opened(self) -> None:
        self.tabs += 1
        self._hold_until = 0.0
        self._reset()

    def tab_closed(self, lost: bool = False) -> None:
        self.tabs -= 1
        if lost:
            self._hold_until = asyncio.get_running_loop().time() + self.lost_grace
        self._reset()

    def request_started(self) -> None:
        self.requests += 1
        self._reset()

    def request_finished(self) -> None:
        self.requests -= 1
        self._reset()

    def _reset(self) -> None:
        if self._timer:
            self._timer.cancel()
            self._timer = None
        if self._stop and not self.tabs and not self.requests:
            loop = asyncio.get_running_loop()
            self._timer = loop.call_at(max(loop.time() + self.grace, self._hold_until), self._quiet)

    def _quiet(self) -> None:
        if self.busy():
            self._reset()
        elif self._stop:
            self._stop()


class CountRequests:
    """Plain ASGI, so a streamed reply counts until its last byte."""

    def __init__(self, app, watch: TabWatch) -> None:
        self.app = app
        self.watch = watch

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        self.watch.request_started()
        try:
            await self.app(scope, receive, send)
        finally:
            self.watch.request_finished()


def install(app: FastAPI) -> TabWatch:
    watch = TabWatch()
    app.state.lifetime = watch
    app.add_middleware(CountRequests, watch=watch)

    @app.websocket("/api/tab")
    async def tab(ws: WebSocket) -> None:
        # Browsers let any site open a socket to this machine; only our own page may
        # keep the server running.
        if urlsplit(ws.headers.get("origin", "")).netloc != ws.headers.get("host"):
            await ws.close()
            return
        await ws.accept()
        watch.tab_opened()
        lost = True
        try:
            while True:
                await ws.receive_text()
        except WebSocketDisconnect as gone:
            lost = gone.code != GOODBYE
        finally:
            watch.tab_closed(lost)

    if os.environ.get("DOSSIER_EXIT_WHEN_IDLE") == "1":
        # SIGINT lets uvicorn shut down properly instead of tearing its loop down from inside.
        watch.enable(lambda: signal.raise_signal(signal.SIGINT))
    return watch
