#!/bin/sh
# MapleTile.exe 만들기 (리눅스의 mingw-w64)
cd "$(dirname "$0")" && x86_64-w64-mingw32-gcc -O2 -Wall -Wno-misleading-indentation -municode -mwindows -static -s -o "${1:-MapleTile.exe}" maple_tile.c -ldwmapi -lshell32 -ladvapi32 -lpsapi -lpowrprof -lgdi32 -lwinhttp
