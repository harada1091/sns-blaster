@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (
  echo Drop the review.json exported by SNS Blaster onto this file.
  pause
  exit /b 1
)
where node >nul 2>nul || (echo Node.js 24 is required. & pause & exit /b 1)
echo This sends the selected draft texts to Google Gemini 4 Neon for review.
echo "%~f1"
choice /C YN /M "Review these drafts"
if errorlevel 2 exit /b 0
node "%~dp0neon.mjs" "%~f1" --out "%~dpn1.checked.json"
if errorlevel 1 (echo Check agy login, agy models, and the output filename.) else (echo Import "%~dpn1.checked.json" into SNS Blaster.)
pause
