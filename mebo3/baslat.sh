#!/usr/bin/env sh
cd "$(dirname "$0")"
echo 'Mebo 3: http://localhost:8000'
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
