@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 20 or newer first.
  pause
  exit /b 1
)
call npm install --ignore-scripts
if errorlevel 1 goto fail
call npm test
if errorlevel 1 goto fail
call npm run build
if errorlevel 1 goto fail
echo.
echo Open chrome://extensions, enable Developer mode, choose Load unpacked,
echo and select the dist folder in this directory.
pause
exit /b 0
:fail
echo Build failed. See the error above and README.md.
pause
exit /b 1
