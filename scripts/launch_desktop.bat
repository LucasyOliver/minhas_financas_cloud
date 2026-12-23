@echo off
setlocal EnableExtensions

pushd "%~dp0.." >nul 2>&1
if errorlevel 1 (
    echo [ERRO] Nao foi possivel localizar a pasta raiz do projeto.
    exit /b 1
)

set "PROJECT_DIR=%CD%"
set "DATA_DIR=%PROJECT_DIR%\data"
set "LOG_FILE=%DATA_DIR%\desktop.log"
set "DIST_INDEX=%PROJECT_DIR%\frontend\dist\index.html"
set "PYTHONW_BIN=%PROJECT_DIR%\.venv\Scripts\pythonw.exe"
set "PYTHON_BIN=%PROJECT_DIR%\.venv\Scripts\python.exe"

if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"

if not exist "%DIST_INDEX%" (
    echo [%DATE% %TIME%] frontend\dist\index.html ausente; compilando frontend...>> "%LOG_FILE%"
    where npm >nul 2>&1
    if errorlevel 1 (
        echo [%DATE% %TIME%] ERRO: npm nao encontrado para compilar o frontend.>> "%LOG_FILE%"
        echo [ERRO] Node.js / npm nao encontrado. Execute: npm --prefix frontend run build
        popd >nul 2>&1
        exit /b 1
    )
    call npm --prefix "%PROJECT_DIR%\frontend" run build >> "%LOG_FILE%" 2>&1
    if errorlevel 1 (
        echo [%DATE% %TIME%] ERRO: falha ao executar npm --prefix frontend run build.>> "%LOG_FILE%"
        echo [ERRO] Falha ao compilar o frontend. Consulte %LOG_FILE%
        popd >nul 2>&1
        exit /b 1
    )
)

echo [%DATE% %TIME%] Iniciando Minhas Financas Desktop...>> "%LOG_FILE%"

if "%~1"=="" (
    if exist "%PYTHONW_BIN%" (
        "%PYTHONW_BIN%" "%PROJECT_DIR%\desktop.py" >> "%LOG_FILE%" 2>&1
        set "EXIT_CODE=%ERRORLEVEL%"
        goto :cleanup
    )
    if exist "%PYTHON_BIN%" (
        "%PYTHON_BIN%" "%PROJECT_DIR%\desktop.py" >> "%LOG_FILE%" 2>&1
        set "EXIT_CODE=%ERRORLEVEL%"
        goto :cleanup
    )
    where poetry >nul 2>&1
    if not errorlevel 1 (
        poetry run python "%PROJECT_DIR%\desktop.py" >> "%LOG_FILE%" 2>&1
        set "EXIT_CODE=%ERRORLEVEL%"
        goto :cleanup
    )
) else (
    if exist "%PYTHON_BIN%" (
        "%PYTHON_BIN%" "%PROJECT_DIR%\desktop.py" %*
        set "EXIT_CODE=%ERRORLEVEL%"
        goto :cleanup
    )
    if exist "%PYTHONW_BIN%" (
        "%PYTHONW_BIN%" "%PROJECT_DIR%\desktop.py" %*
        set "EXIT_CODE=%ERRORLEVEL%"
        goto :cleanup
    )
    where poetry >nul 2>&1
    if not errorlevel 1 (
        poetry run python "%PROJECT_DIR%\desktop.py" %*
        set "EXIT_CODE=%ERRORLEVEL%"
        goto :cleanup
    )
)

echo [%DATE% %TIME%] ERRO: Nenhum ambiente Python (.venv ou Poetry) encontrado.>> "%LOG_FILE%"
echo [ERRO] Ambiente Python nao encontrado. Execute: poetry install --with desktop
set "EXIT_CODE=1"

:cleanup
popd >nul 2>&1
exit /b %EXIT_CODE%
