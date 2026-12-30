@echo off
cd /d "%~dp0"
where git >nul 2>nul || (echo Pehle Git install karein: https://git-scm.com/download/win & pause & exit /b 1)
set "WORK=%TEMP%\orbit-deploy-%RANDOM%"
git clone https://github.com/flowwork387-png/orbit.git "%WORK%" || goto fail
robocopy "%~dp0." "%WORK%" /E /XD .git node_modules dev-dist data /XF update-app.bat .env >nul
if errorlevel 8 goto fail
cd /d "%WORK%"
git add -A
git diff --cached --quiet && (echo Koi nayi tabdeeli nahi. & pause & exit /b 0)
git -c user.name=flowwork387-png -c user.email=flowwork387-png@users.noreply.github.com commit -m "Update app" || goto fail
git push || goto fail
echo.
echo HO GAYA. Vercel mein Ready ka intezar karein.
pause
exit /b 0
:fail
echo.
echo Masla aaya. Is window ka screenshot bhejein.
pause
exit /b 1
