"""A server for docs/ and a Chrome page on it, for the tests."""
import functools
import io
import sys
import threading
import time
from collections import Counter
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

DOCS = Path(__file__).resolve().parent.parent / 'docs'

sys.path.insert(0, str(DOCS.parent / 'tools'))
import update_sw  # noqa: E402

update_sw.update()      # what is tested is what is pushed


class Handler(SimpleHTTPRequestHandler):
    missing = set()     # names of files that are not found, which the browser may remember
    asked = Counter()
    replaced = {}       # name: bytes to send instead of the file, as after a release
    age = 0             # seconds that the browser may remember the files, as with GitHub Pages
    silent = set()      # names of files that are not answered until they are taken away from here
    halted = set()      # the same, but the headers come

    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

    def log_message(self, *_):
        pass

    def send_head(self):
        name = self.path.rsplit('/', 1)[-1]
        self.asked[name] += 1
        self.wait_for(name, self.silent)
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

    @staticmethod
    def wait_for(name, names):
        while name in names:
            time.sleep(0.05)

    def copyfile(self, source, outputfile):
        self.wfile.flush()
        self.wait_for(self.path.rsplit('/', 1)[-1], self.halted)
        super().copyfile(source, outputfile)

    def end_headers(self):
        self.send_header('Cache-Control', 'public, max-age=600' if self.is_missing else f'public, max-age={self.age}' if self.age else 'no-store')
        super().end_headers()


class Server(ThreadingHTTPServer):
    request_queue_size = 128

    def handle_error(self, request, client_address):
        pass    # Chrome closed the page while a file was on its way


# Tests do not need the network of the visit counter. Not tab.route(): it turns off Chrome's cache, and sw.js then lets every
# request by, so nothing works offline.
NO_COUNTER = '--host-resolver-rules=MAP gc.zgo.at ~NOTFOUND'


@contextmanager
def page(path='index.html', headless=True, args=(), before=None, **context_options):
    """Yields (page, problems): problems collects script errors and console errors. before(page) comes before it is opened.
    Without a service worker, which would ask for files of its own, unless service_workers='allow'."""
    server = Server(('127.0.0.1', 0), functools.partial(Handler, directory=str(DOCS)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    problems = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel='chrome', headless=headless, args=[NO_COUNTER, *args])
            tab = browser.new_context(**{'service_workers': 'block', **context_options}).new_page()
            tab.on('pageerror', lambda e: problems.append(f'{e.name}: {e.message}\n{e.stack}'))
            tab.on('console', lambda m: problems.append(m.text) if m.type == 'error'
                   and not any(name in m.location.get('url', '') for name in ('favicon', 'gc.zgo.at')) else None)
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
