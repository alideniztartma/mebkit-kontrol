"""MEBKİT Kontrol Merkezi - yerel sunucu.
Uygulamayı http://localhost:8765 adresinde açar ve tarayıcıyı başlatır.
(Bluetooth ve 'uygulama olarak yükle' özellikleri localhost üzerinde en sorunsuz çalışır.)"""
import http.server, os, socketserver, sys, threading, webbrowser

PORT = 8765
os.chdir(os.path.dirname(os.path.abspath(__file__)))

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.webmanifest': 'application/manifest+json', '.js': 'text/javascript', '.svg': 'image/svg+xml'}
    def log_message(self, *a):
        pass

class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True

try:
    httpd = Server(('127.0.0.1', PORT), Handler)
except OSError:
    print(f'Port {PORT} kullanımda; uygulama zaten açık olabilir.')
    webbrowser.open(f'http://localhost:{PORT}/')
    sys.exit(0)

url = f'http://localhost:{PORT}/'
print('MEBKİT Kontrol Merkezi çalışıyor:', url)
print('Kapatmak için bu pencereyi kapatın (veya Ctrl+C).')
if '--no-browser' not in sys.argv:
    threading.Timer(0.6, lambda: webbrowser.open(url)).start()
try:
    httpd.serve_forever()
except KeyboardInterrupt:
    pass
