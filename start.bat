@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
set "NPM_EXE=%ProgramFiles%\nodejs\npm.cmd"
if exist "%NODE_EXE%" (
  "%NODE_EXE%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
  if not errorlevel 1 goto check_game
)
set "NODE_EXE=node"
set "NPM_EXE=npm.cmd"
where node >nul 2>&1
if errorlevel 1 goto node_required
"%NODE_EXE%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto node_required

:check_game
if not exist node_modules\express\package.json goto install
if not exist node_modules\socket.io\package.json goto install
if not exist node_modules\zod\package.json goto install
"%NODE_EXE%" server/client-build.mjs --check
if not errorlevel 1 goto run
if exist node_modules\.bin\vite.cmd if exist node_modules\.bin\tsc.cmd goto build

:install
if not exist "%NPM_EXE%" (
  where "%NPM_EXE%" >nul 2>&1
  if errorlevel 1 goto npm_required
)
call "%NPM_EXE%" ci --include=dev --no-audit --no-fund
if errorlevel 1 goto failed
:build
call "%NPM_EXE%" run build
if errorlevel 1 goto failed

:run
if /i "%~1"=="--no-browser" (
  "%NODE_EXE%" server/index.ts
) else (
  "%NODE_EXE%" server/index.ts --open
)
if errorlevel 1 goto failed
exit /b 0

:node_required
echo Будь ласка, встановіть Node.js 24 або новішу версію.
goto failed

:npm_required
echo Для першої підготовки з вихідного коду потрібен npm.
goto failed

:failed
echo Запуск не завершено. Перегляньте повідомлення вище.
if /i not "%~1"=="--no-browser" pause
exit /b 1
