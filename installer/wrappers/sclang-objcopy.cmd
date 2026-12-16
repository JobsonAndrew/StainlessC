@echo off
setlocal
set "SCLANG_BIN=%~dp0"
set "PATH=%SCLANG_BIN%;%PATH%"
"%SCLANG_BIN%avr-objcopy.exe" %*
