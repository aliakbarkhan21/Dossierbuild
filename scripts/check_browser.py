"""Check the real static build, without FastAPI, personal data or external traffic.

Build with `cd web && npm run build:browser`, or use `npm run build:site` for
the combined homepage and editor with --site. This runs against a disposable
loopback server and fresh Chromium contexts. No running Dossierbuild is used.
"""

from __future__ import annotations

import argparse
import io
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Page, expect, sync_playwright
from pypdf import PdfReader

DIST = Path(__file__).resolve().parents[1] / "web" / "dist-browser"
NAME = "Robin Example"
EMAIL = "robin@example.test"
PAPER_POINTS = {
    "a4": (595, 842), "letter": (612, 792), "a5": (420, 595),
    "b5": (499, 709), "legal": (612, 1008), "executive": (522, 756),
}
TEMPLATES = {
    "classic": "Classic", "modern": "Modern", "minimal": "Minimalist", "compact": "Compact",
    "executive": "Executive", "gazette": "Gazette", "sidebar": "Sidebar",
    "boardroom": "Boardroom", "atelier": "Atelier", "editorial": "Editorial",
}


class Static(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIST), **kwargs)

    def log_message(self, *args):
        pass


def button(page: Page, label: str):
    return page.get_by_role("button", name=label, exact=True)


def saved(page: Page):
    expect(page.get_by_text("Saved in this browser", exact=True)).to_be_visible()


def print_check(page: Page, size: str, expected: list[str], *, multipage=False):
    if page.context.browser.browser_type.name != "chromium":
        # Playwright's PDF API only works with Chromium. Still verify that the
        # print stylesheet exposes the document even on the mobile Edit tab.
        page.emulate_media(media="print")
        document = page.get_by_role("article", name="Résumé preview")
        expect(document).to_be_visible()
        expect(button(page, "Print / Save as PDF")).to_be_hidden()
        for value in expected:
            expect(document).to_contain_text(value)
        page.emulate_media(media="screen")
        return
    data = page.pdf(prefer_css_page_size=True, print_background=True)
    pdf = PdfReader(io.BytesIO(data))
    dimensions = PAPER_POINTS[size]
    for sheet in pdf.pages:
        assert all(abs(float(actual) - target) < 2 for actual, target in
                   zip((sheet.mediabox.width, sheet.mediabox.height), dimensions))
    text = " ".join(" ".join(sheet.extract_text() for sheet in pdf.pages).split())
    for value in expected:
        assert value.casefold() in text.casefold(), f"Missing {value!r} in {size} PDF"
    assert text.casefold().count(expected[0].casefold()) == 1, "Gallery or duplicate document printed"
    assert all(sheet.extract_text().strip() for sheet in pdf.pages), "Printed a blank page"
    assert "Saved in this browser" not in text and "Contact details" not in text
    if multipage:
        assert len(pdf.pages) >= 2


def homepage_check(browser, origin: str):
    # Block external fonts on the marketing page. The editor has local fonts.
    with browser.new_context(viewport={"width": 390, "height": 810}) as ctx:
        ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin + "/")
                  else route.abort())
        page = ctx.new_page()
        page.set_default_timeout(5_000)
        page.goto(origin)
        links = page.locator('a[href="/app/"]')
        assert links.count() >= 4
        for selector in ["header", ".hero", "footer"]:
            expect(page.locator(selector + ' a[href="/app/"]').first).to_be_attached()
        page.locator('.hero a[href="/app/"]').click()
        expect(page).to_have_url(origin + "/app/")
        button(page, "Start blank").click()
        page.get_by_role("textbox", name="Full name").fill(NAME)
        saved(page)
        for width in (320, 390, 768, 1024):
            page.set_viewport_size({"width": width, "height": 820})
            assert page.evaluate("document.body.scrollWidth <= innerWidth"), width
            expect(button(page, "Design")).to_be_in_viewport()
        page.get_by_role("link", name="Dossierbuild home").click()
        expect(page).to_have_url(origin + "/")
        page.locator('header a[href="/app/"]').click()
        expect(page.get_by_role("textbox", name="Full name")).to_have_text(NAME)
        page.reload()
        expect(page.get_by_role("textbox", name="Full name")).to_have_text(NAME)


def exercise(browser, origin: str, prefix: str = ""):
    editor = origin + prefix + "/"
    errors = []
    allowed = {"/", "/favicon.ico", "/apple-touch-icon.png", "/mark.png"}
    assets = DIST / prefix.lstrip("/") / "assets"
    allowed.update("/assets/" + p.name for p in assets.iterdir())
    allowed = {prefix + path for path in allowed}

    def check_request(route):
        request = route.request
        url = urlsplit(request.url)
        if (request.method != "GET" or request.url != origin + url.path
                or url.path not in allowed):
            errors.append(f"Unexpected {request.method} request to {url.path}")
            route.abort()
        else:
            route.continue_()

    def watch(page):
        page.set_default_timeout(5_000)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on("websocket", lambda ws: errors.append("Unexpected WebSocket"))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)

    def context(width=1280):
        ctx = browser.new_context(viewport={"width": width, "height": 820}, service_workers="block")
        ctx.route("**/*", check_request)
        ctx.on("page", watch)
        return ctx

    desktop = context()
    page = desktop.new_page()
    page.goto(editor)
    button(page, "Start blank").click()
    page.get_by_role("textbox", name="Full name").fill(NAME)
    page.get_by_role("textbox", name="Email").fill(EMAIL)
    expect(page.get_by_role("heading", name=NAME)).to_be_visible()
    page.get_by_role("button", name="Experience").click()
    button(page, "Add role").click()
    page.get_by_role("textbox", name="Role, role 1").fill("Designer")
    button(page, "Add bullet").click()
    page.get_by_role("textbox", name="Bullet 1").fill("Created 17 typefaces")
    saved(page)
    page.reload()
    expect(page.get_by_role("textbox", name="Bullet 1")).to_have_text("Created 17 typefaces")
    print_check(page, "a4", [NAME, EMAIL, "Designer", "Created 17 typefaces"])
    desktop.set_offline(True)
    paper = page.get_by_label("Paper size")
    paper.select_option("letter")
    button(page, "Undo").click()
    expect(paper).to_have_value("a4")
    button(page, "Redo").click()
    expect(paper).to_have_value("letter")
    saved(page)
    print_check(page, "letter", [NAME, EMAIL, "Designer"])
    button(page, "Design").click()
    button(page, "Modern").click()
    button(page, "Style").click()
    button(page, "Navy").click()
    for name, value in [("Typeface", "book"), ("Layout", "panel"), ("Margins", "tight"),
                        ("Line spacing", "airy"), ("Date format", "numeric")]:
        page.get_by_role("combobox", name=name, exact=True).select_option(value)
    page.get_by_label("Type size", exact=True).press("ArrowRight")
    page.get_by_label("Show headline").uncheck()
    button(page, "Sections").click()
    button(page, "Move Experience up").click()
    page.get_by_label("Experience heading").fill("Work & café")
    button(page, "Hide Experience").click()
    preview = page.locator(".browser-document .cv-sheet")
    expect(preview).not_to_contain_text("Designer")
    button(page, "Undo").click()
    expect(preview).to_contain_text("Work & café")
    button(page, "Reset design").click()
    expect(paper).to_have_value("a4")
    expect(preview).to_have_attribute("data-template", "classic")
    button(page, "Undo").click()
    expect(preview).to_have_attribute("data-layout", "panel")
    saved(page)
    print_check(page, "letter", [NAME, EMAIL, "Designer", "Work & café"])
    button(page, "Edit").click()
    button(page, "File").click()
    with page.expect_download() as download:
        button(page, "Download editable backup").click()
    backup = download.value.path().read_bytes()
    content = json.loads(backup)
    assert content["profile"]["basics"]["name"] == NAME
    design = content["design"]
    assert design["order"][0] == "experience" and design["labels"]["experience"] == "Work & café"
    assert design["scale"] == 101 and design["accent"] == "navy" and not design["show_headline"]
    assert design["fonts"] == "book" and design["leading"] == "airy" and design["margin"] == "tight"
    desktop.set_offline(False)

    stale = desktop.new_page()
    stale.goto(editor)
    expect(stale.get_by_role("textbox", name="Full name")).to_have_text(NAME)
    page.get_by_role("textbox", name="Bullet 1").fill("Updated in the first tab")
    saved(page)
    stale.get_by_role("textbox", name="Full name").fill("Conflicting change")
    expect(stale.get_by_role("alert")).to_contain_text("Another tab")
    stale.close()
    page.reload()
    expect(page.get_by_role("textbox", name="Bullet 1")).to_have_text("Updated in the first tab")
    button(page, "File").click()
    page.once("dialog", lambda dialog: dialog.accept())
    button(page, "Clear this résumé").click()
    button(page, "Start blank").wait_for()
    assert desktop.storage_state(indexed_db=True)["origins"][0]["indexedDB"][0]["stores"][0]["records"] == []
    expect(button(page, "Undo")).to_have_count(0)
    page.reload()
    button(page, "Try the example").click()
    saved(page)
    button(page, "Design").click()
    desktop.set_offline(True)
    for key, title in TEMPLATES.items():
        button(page, title).click()
        expect(preview).to_have_attribute("data-template", key)
        for size in ("a4", "letter"):
            paper.select_option(size)
            print_check(page, size, ["Priya Raman", "priya.raman@example.com", "+44 7700 900318",
                                     "Ridgeway Systems", "Ledgerline", "Python", "S3 Glacier"], multipage=True)
    button(page, "Classic").click()
    for size in ("a5", "b5", "legal", "executive"):
        paper.select_option(size)
        print_check(page, size, ["Priya Raman", "priya.raman@example.com", "S3 Glacier"])
    saved(page)
    desktop.close()

    phone = context(390)
    page = phone.new_page()
    page.goto(editor)
    with page.expect_file_chooser() as picker:
        button(page, "Open a backup").click()
    picker.value.set_files({"name": "backup.json", "mimeType": "application/json", "buffer": backup})
    saved(page)
    expect(page.get_by_role("textbox", name="Full name")).to_have_text(NAME)
    expect(page.get_by_label("Paper size")).to_have_value("letter")
    print_check(page, "letter", [NAME, EMAIL, "Created 17 typefaces", "Work & café"])
    button(page, "Design").click()
    expect(button(page, "Modern")).to_have_attribute("aria-pressed", "true")
    button(page, "Style").click()
    expect(page.get_by_label("Date format")).to_have_value("numeric")
    expect(button(page, "Navy")).to_have_attribute("aria-pressed", "true")
    button(page, "Preview").click()
    expect(page.locator(".browser-document")).to_contain_text("Work & café")
    button(page, "Design").click()
    expect(page.get_by_role("combobox", name="Layout", exact=True)).to_have_value("panel")
    button(page, "Preview").click()
    expect(page.get_by_role("heading", name=NAME)).to_be_visible()
    button(page, "Edit").click()
    button(page, "File").click()
    with page.expect_file_chooser() as picker:
        button(page, "Open a backup").click()
    picker.value.set_files({"name": "invalid.json", "mimeType": "application/json", "buffer": b"{}"})
    expect(page.get_by_text("Couldn’t open the backup")).to_be_visible()
    page.reload()
    expect(page.get_by_role("textbox", name="Full name")).to_have_text(NAME)
    phone.close()

    # Abort a real write after the previous row has been scheduled for deletion.
    # The old row should survive and the new edits should remain downloadable.
    failed = context()
    page = failed.new_page()
    page.goto(editor)
    button(page, "Start blank").click()
    page.get_by_role("textbox", name="Full name").fill(NAME)
    saved(page)
    page.evaluate("""() => {
        const add = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function(...args) {
            IDBObjectStore.prototype.add = add;
            throw new DOMException('No space', 'QuotaExceededError');
        };
    }""")
    page.get_by_role("textbox", name="Full name").fill("Unsaved edit")
    expect(page.get_by_role("alert")).to_contain_text("couldn’t be saved")
    with page.expect_download() as download:
        button(page, "Download backup").click()
    recovered = json.loads(download.value.path().read_bytes())
    assert recovered["profile"]["basics"]["name"] == "Unsaved edit"
    previous = failed.new_page()
    previous.goto(editor)
    expect(previous.get_by_role("textbox", name="Full name")).to_have_text(NAME)
    previous.close()
    button(page, "Retry save").click()
    saved(page)
    page.reload()
    expect(page.get_by_role("textbox", name="Full name")).to_have_text("Unsaved edit")
    failed.close()

    blocked = context()
    blocked.add_init_script("Object.defineProperty(window, 'indexedDB', { value: undefined })")
    page = blocked.new_page()
    page.goto(editor)
    button(page, "Start blank").click()
    page.get_by_role("textbox", name="Full name").fill(NAME)
    expect(page.get_by_role("alert")).to_contain_text("this tab only")
    expect(page.get_by_text("Saved in this browser", exact=True)).to_have_count(0)
    print_check(page, "a4", [NAME])
    blocked.close()
    assert not errors, errors
    print(browser.browser_type.name, "passed: offline editing, save/reopen, undo/redo, print layout, two tabs,")
    print("ten templates, six sizes, design backup, mobile restore, deletion, storage recovery and network checks.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--webkit", action="store_true", help="Use WebKit and check print media without PDF export")
    parser.add_argument("--site", action="store_true", help="Test the GitHub Pages artifact and /app/ paths")
    args = parser.parse_args()
    if args.site:
        DIST = DIST.parent / "dist-site"
    if not (DIST / "index.html").is_file():
        raise SystemExit("Build the browser edition first with cd web && npm run build:browser")
    with ThreadingHTTPServer(("127.0.0.1", 0), Static) as server, sync_playwright() as playwright:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            engine = playwright.webkit if args.webkit else playwright.chromium
            with engine.launch() as browser:
                origin = f"http://127.0.0.1:{server.server_port}"
                if args.site:
                    homepage_check(browser, origin)
                exercise(browser, origin, "/app" if args.site else "")
        finally:
            server.shutdown()
