"""Local preview server that disables browser caching, so edited JS modules always reload.

usage (from the repo root): python3 site/tools/serve.py [port]
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class NoCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
root = Path(__file__).resolve().parents[2]
print(f'Serving {root} at http://localhost:{port}  (no cache)')
ThreadingHTTPServer(('', port), partial(NoCache, directory=str(root))).serve_forever()
