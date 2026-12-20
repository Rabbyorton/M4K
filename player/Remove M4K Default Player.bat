@echo off
rem M4K - remove the default-player registration for the current user.
reg delete "HKCU\Software\Classes\M4K.Video" /f >nul 2>&1
reg delete "HKCU\Software\M4K" /f >nul 2>&1
reg delete "HKCU\Software\RegisteredApplications" /v M4K /f >nul 2>&1
reg delete "HKCU\Software\Classes\.mkv\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.mp4\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.avi\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.mov\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.webm\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.m4v\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.ts\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.wmv\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.flv\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.mpg\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.mpeg\OpenWithProgids" /v M4K.Video /f >nul 2>&1
reg delete "HKCU\Software\Classes\.3gp\OpenWithProgids" /v M4K.Video /f >nul 2>&1
echo M4K registration removed. Pick your previous player in Windows Default Apps if needed.
pause
