@echo off
rem M4K - register as a video player for the current user (no admin needed).
set "M4KEXE=%~dp0M4K.exe"
reg add "HKCU\Software\Classes\M4K.Video" /ve /d "M4K Video" /f >nul
reg add "HKCU\Software\Classes\M4K.Video\DefaultIcon" /ve /d "\"%M4KEXE%\",0" /f >nul
reg add "HKCU\Software\Classes\M4K.Video\shell\open\command" /ve /d "\"%M4KEXE%\" \"%%1\"" /f >nul
reg add "HKCU\Software\M4K\Capabilities" /v ApplicationName /d "M4K" /f >nul
reg add "HKCU\Software\M4K\Capabilities" /v ApplicationDescription /d "M4K - modern anime video player" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .mkv /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.mkv\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .mp4 /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.mp4\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .avi /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.avi\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .mov /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.mov\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .webm /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.webm\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .m4v /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.m4v\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .ts /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.ts\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .wmv /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.wmv\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .flv /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.flv\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .mpg /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.mpg\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .mpeg /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.mpeg\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\M4K\Capabilities\FileAssociations" /v .3gp /d "M4K.Video" /f >nul
reg add "HKCU\Software\Classes\.3gp\OpenWithProgids" /v M4K.Video /d "" /f >nul
reg add "HKCU\Software\RegisteredApplications" /v M4K /d "Software\M4K\Capabilities" /f >nul
echo M4K is registered as a video player.
echo If Windows still opens another player, right-click a video, choose Open with, pick M4K, then Always.
echo You only need to do that once per file type.
pause
