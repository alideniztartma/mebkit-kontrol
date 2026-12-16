@echo off
title MEBKIT Kontrol Merkezi
cd /d "%~dp0"
py -3 --version >nul 2>nul && (py -3 serve.py & goto :eof)
python --version >nul 2>nul && (python serve.py & goto :eof)
echo Python bulunamadi; uygulama dogrudan tarayicida aciliyor...
reg query "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" >nul 2>nul && (start "" chrome "%~dp0index.html" & goto :eof)
reg query "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" >nul 2>nul && (start "" chrome "%~dp0index.html" & goto :eof)
start "" msedge "%~dp0index.html"
