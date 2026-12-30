"""Simple local HTTP server for Ledger Personal Finance & Smart Budget.

Run: python serve.py
Then open http://localhost:8000 in Chrome, Edge, or Firefox.
Always use the same URL/port so your browser keeps the same IndexedDB database.
"""
import functools
import http.server
import os

PORT = 8000
ROOT = os.path.dirname(os.path.abspath(__file__))
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)

print(f"Ledger running at http://localhost:{PORT}")
print("Press Ctrl+C to stop. Your data stays saved inside your browser's IndexedDB.")
http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler).serve_forever()
