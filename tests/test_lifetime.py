"""The server stops itself once the last tab is gone, and never sooner.

The grace period is shortened here so the suite stays quick; the real values
are checked on their own."""

from __future__ import annotations

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from dossier.api import lifetime
from dossier.api.lifetime import TabWatch

GRACE = 0.1


def run(scenario, **options):
    """Run a scenario against a live watch; returns how often it asked to stop."""
    async def go():
        stops = []
        watch = TabWatch(**{"grace": GRACE, "lost_grace": GRACE * 5, **options})
        watch.enable(lambda: stops.append(1))
        await scenario(watch, stops)
        return len(stops)
    return asyncio.run(go())


def test_the_real_waits():
    watch = TabWatch()
    assert (watch.grace, watch.lost_grace) == (10, 600)


def test_stops_after_the_last_tab_closes():
    async def scenario(watch, stops):
        watch.tab_opened()
        watch.tab_closed()
        await asyncio.sleep(GRACE / 2)
        assert stops == []
        await asyncio.sleep(GRACE)
    assert run(scenario) == 1


def test_a_refresh_cancels_the_shutdown():
    async def scenario(watch, _stops):
        watch.tab_opened()
        watch.tab_closed()
        await asyncio.sleep(GRACE / 2)
        watch.tab_opened()
        await asyncio.sleep(GRACE * 2)
    assert run(scenario) == 0


def test_closing_one_of_two_tabs_keeps_it_running():
    async def scenario(watch, _stops):
        watch.tab_opened()
        watch.tab_opened()
        watch.tab_closed()
        await asyncio.sleep(GRACE * 2)
    assert run(scenario) == 0


def test_waits_for_a_running_request_then_stops():
    async def scenario(watch, stops):
        watch.tab_opened()
        watch.request_started()
        watch.tab_closed()
        await asyncio.sleep(GRACE * 2)
        assert stops == []
        watch.request_finished()
        await asyncio.sleep(GRACE * 2)
    assert run(scenario) == 1


def test_waits_for_background_work_then_stops():
    async def scenario(watch, stops):
        working = [True]
        watch.busy = lambda: working[0]
        watch.tab_opened()
        watch.tab_closed()
        await asyncio.sleep(GRACE * 3)
        assert stops == []
        working[0] = False
        await asyncio.sleep(GRACE * 2)
    assert run(scenario) == 1


def test_a_request_during_the_countdown_gets_the_full_grace_again():
    # The launcher checks /api/health, then opens a tab. The server must not
    # go away between the two.
    async def scenario(watch, stops):
        watch.tab_opened()
        watch.tab_closed()
        await asyncio.sleep(GRACE * 0.7)
        watch.request_started()
        watch.request_finished()
        await asyncio.sleep(GRACE * 0.7)
        assert stops == []
    assert run(scenario) == 0


def test_a_tab_the_browser_unloaded_gets_the_long_grace():
    # Memory Saver drops a background tab's connection without a goodbye.
    async def scenario(watch, stops):
        watch.tab_opened()
        watch.tab_opened()
        watch.tab_closed(lost=True)
        watch.tab_closed()
        await asyncio.sleep(GRACE * 3)
        assert stops == []
        await asyncio.sleep(GRACE * 4)
    assert run(scenario) == 1


def test_gives_up_if_no_browser_ever_arrives():
    async def scenario(watch, stops):
        watch.request_started()  # the launcher asking whether it is up
        watch.request_finished()
        await asyncio.sleep(GRACE * 2)
        assert stops == []
        await asyncio.sleep(GRACE * 3)
    assert run(scenario, arrival=GRACE * 4) == 1


def test_does_nothing_unless_enabled():
    async def go():
        watch = TabWatch(grace=0)
        watch.tab_opened()
        watch.tab_closed()
        await asyncio.sleep(0.05)
    asyncio.run(go())


# --- over HTTP ---------------------------------------------------------------------

OWN = {"origin": "http://testserver"}


@pytest.fixture
def served():
    app = FastAPI()
    watch = lifetime.install(app)
    app.get("/busy")(lambda: {"requests": watch.requests})
    with TestClient(app) as client:
        yield client, watch


def test_a_page_counts_as_a_tab_and_a_request_as_a_request(served):
    client, watch = served
    with client.websocket_connect("/api/tab", headers=OWN):
        assert client.get("/busy").json() == {"requests": 1}
        assert (watch.tabs, watch.requests) == (1, 0)


@pytest.mark.parametrize("code, lost", [(4001, False), (1001, True), (1006, True)])
def test_only_a_goodbye_counts_as_closing_the_tab(served, monkeypatch, code, lost):
    client, watch = served
    seen = []
    monkeypatch.setattr(watch, "tab_closed", lambda lost=False: seen.append(lost))
    with client.websocket_connect("/api/tab", headers=OWN) as ws:
        ws.close(code)
    client.get("/busy")
    assert seen == [lost]


def test_another_site_cannot_hold_the_server_open(served):
    client, watch = served
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/api/tab", headers={"origin": "http://evil.example"}):
            pass
    assert watch.tabs == 0
