"""A server for docs/ and a Chrome page on it, for the tests."""
import functools
import io
import threading
import time
from collections import Counter
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

DOCS = Path(__file__).resolve().parent.parent / 'docs'


class Handler(SimpleHTTPRequestHandler):
    missing = set()     # names of files that are not found, which the browser may remember
    asked = Counter()
    replaced = {}       # name: bytes to send instead of the file, as after a release
    silent = set()      # names of files that are not answered until they are taken away from here

    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

    def log_message(self, *_):
        pass

    def send_head(self):
        name = self.path.rsplit('/', 1)[-1]
        self.asked[name] += 1
        while name in self.silent:
            time.sleep(0.05)
        self.is_missing = name in self.missing
        if self.is_missing:
            return self.send_error(404)
        if name in self.replaced:
            self.send_response(200)
            self.send_header('Content-Type', self.guess_type(self.path))
            self.send_header('Content-Length', str(len(self.replaced[name])))
            self.end_headers()
            return io.BytesIO(self.replaced[name])
        return super().send_head()

    def end_headers(self):
        self.send_header('Cache-Control', 'public, max-age=600' if self.is_missing else 'no-store')
        super().end_headers()


class Server(ThreadingHTTPServer):
    request_queue_size = 128

    def handle_error(self, request, client_address):
        pass    # Chrome closed the page while a file was on its way


@contextmanager
def page(path='index.html', headless=True, args=(), before=None, **context_options):
    """Yields (page, problems): problems collects script errors and console errors. before(page) comes before it is opened.
    Without a service worker, which would ask for files of its own, unless service_workers='allow'."""
    server = Server(('127.0.0.1', 0), functools.partial(Handler, directory=str(DOCS)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    problems = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel='chrome', headless=headless, args=list(args))
            tab = browser.new_context(**{'service_workers': 'block', **context_options}).new_page()
            tab.on('pageerror', lambda e: problems.append(f'{e.name}: {e.message}\n{e.stack}'))
            tab.on('console', lambda m: problems.append(m.text) if m.type == 'error' and 'favicon' not in m.location.get('url', '') else None)
            if before:
                before(tab)
            tab.goto(f'http://127.0.0.1:{server.server_port}/{path}')
            yield tab, problems
            browser.close()
    finally:
        server.shutdown()


def wait_for_game(tab):
    """Chrome sometimes loses the graphics for a second just after it has started; the game waits, and so must a test."""
    tab.wait_for_function('globalThis.twtpb && performance.now() > 1500', timeout=30000)
    tab.wait_for_function('!twtpb.gameView.gfx.gl.isContextLost()', timeout=30000)
    tab.wait_for_timeout(200)
