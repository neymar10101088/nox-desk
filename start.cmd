@echo off
setlocal
pushd "%~dp0"
if exist "%LOCALAPPDATA%\Programs\NoxDesk\NoxDesk.exe" (
  start "" "%LOCALAPPDATA%\Programs\NoxDesk\NoxDesk.exe"
  popd
  exit /b 0
)
if exist "desktop\publish\NoxDesk.exe" (
  start "" "desktop\publish\NoxDesk.exe"
  popd
  exit /b 0
)
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Nox Desk requires Node.js 24 or newer. Install from https://nodejs.org/
  pause
  exit /b 1
)
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) < 24 ? 1 : 0)"
if errorlevel 1 (
  echo Please upgrade Node.js to version 24 or newer.
  pause
  exit /b 1
)
if exist "dist\server\index.js" if exist "dist\web\index.html" if not exist "node_modules\.package-lock.json" goto portable
if not exist "node_modules\.package-lock.json" (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto failed
)
call npm.cmd start -- --open
if errorlevel 1 goto failed
goto end

:portable
node.exe --disable-warning=ExperimentalWarning "dist\server\index.js" --open
if errorlevel 1 goto failed
goto end

:failed
echo Unable to start Nox Desk. See the error message above.
pause
popd
exit /b 1

:end
popd
endlocal
