@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 24 is required. & pause & exit /b 1)
if not exist ".env" (echo Configure .env as described in GSC.md or INSIGHTS.md first. & pause & exit /b 1)
set "out=report-%RANDOM%-%RANDOM%.json"
if not "%~1"=="" goto native
echo Google Search Console: read verified social profiles and search metrics.
node --env-file=.env gsc.mjs --all --ai --out "%out%"
goto finish
:native
echo Read public metrics for the posts in "%~f1" using the configured provider APIs.
choice /C YN /M "Continue"
if errorlevel 2 exit /b 0
node --env-file=.env insights.mjs "%~f1" --out "%out%"
:finish
if exist "%out%" (echo Import "%out%" into SNS Blaster. & explorer.exe /select,"%CD%\%out%") else (echo No report was created.)
pause
