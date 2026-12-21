import functools, http.server, json, pathlib, threading
import pytest
from playwright.sync_api import sync_playwright

RADICE = pathlib.Path(__file__).resolve().parents[3]
MOCK = (pathlib.Path(__file__).parent / "mock_supabase.js").read_text()
CONFIG_OK = 'window.FESTIVAL_CONFIG={SUPABASE_URL:"https://test.supabase.co",SUPABASE_ANON_KEY:"sb_publishable_test"};'


class _Silenzioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


@pytest.fixture(scope="session")
def server():
    gestore = functools.partial(_Silenzioso, directory=str(RADICE))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), gestore)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def apri(server, browser):
    """apri("index.html", stato) -> pagina con Supabase finto e lo stato dato."""
    pagine = []

    def _apri(percorso, stato=None, config=CONFIG_OK):
        ctx = browser.new_context()
        pg = ctx.new_page()
        pg.errori = []
        pg.on("pageerror", lambda e: pg.errori.append(str(e)))
        pg.add_init_script(f"window.__MOCK = {json.dumps(stato or {})};")
        pg.route("**/supabase-js@2", lambda r: r.fulfill(body=MOCK, content_type="application/javascript"))
        pg.route("**/config.js*", lambda r: r.fulfill(body=config, content_type="application/javascript"))
        pg.route("**/fonts.googleapis.com/**", lambda r: r.abort())
        pg.route("**/fonts.gstatic.com/**", lambda r: r.abort())
        pg.goto(f"{server}/{percorso}")
        pg.wait_for_load_state("networkidle")
        pagine.append(ctx)
        return pg

    yield _apri
    for c in pagine:
        c.close()


def chiamate(pg):
    return pg.evaluate("window.__CALLS")


def scritture(pg, tabella=None):
    return [c for c in chiamate(pg) if "tabella" in c and (tabella is None or c["tabella"] == tabella)]


def rpc(pg, nome):
    return [c for c in chiamate(pg) if c.get("rpc") == nome]
