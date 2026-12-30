@echo off
rem Starts this node and opens it in the browser. The first start asks for a name there.
title CYBERSPACE
node --no-warnings "%~dp0src\node\serve.mjs" --ask --open %*
pause
