@echo off
setlocal
if not defined LOCALAPPDATA goto failed
set "folder=%LOCALAPPDATA%\com.vardhana.academy"
set "file=%folder%\academy.sqlite3"
if exist "%file%" goto exists
if not exist "%~dp0Vardhana.sqlite3" goto failed
if not exist "%folder%\" mkdir "%folder%"
if not exist "%folder%\" goto failed
copy /b /-y "%~dp0Vardhana.sqlite3" "%file%" <nul >nul
if errorlevel 1 goto failed
fc /b "%~dp0Vardhana.sqlite3" "%file%" >nul
if errorlevel 1 goto failed
echo Data copied and verified. Install Vardhana Academy and create your administrator.
pause
exit /b 0
:exists
echo A workspace already exists. No files were replaced.
pause
exit /b 2
:failed
echo Setup could not verify the database. Check the extracted files and folder permissions.
pause
exit /b 1
