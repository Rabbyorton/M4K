; M4K Player installer (NSIS 3, per-user, no admin needed)
; Build: makensis installer/m4k-setup.nsi  (after `node package.js`)
Unicode True
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!define APPNAME "M4K"
!define VERSION "3.2.4"
!define PUBLISHER "M4K"
!define SRC "..\dist-pack\M4K-win32-x64"
!define ICON "..\assets\icon\m4k.ico"

Name "M4K Player"
OutFile "..\dist-pack\M4K-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\M4K"
InstallDirRegKey HKCU "Software\M4K" "InstallDir"
BrandingText "M4K Player ${VERSION}"
VIProductVersion "3.2.4.0"
VIAddVersionKey "ProductName" "M4K Player"
VIAddVersionKey "CompanyName" "M4K"
VIAddVersionKey "FileDescription" "M4K Player Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\M4K.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch M4K Player"

Var OptDesktop
Var OptStartMenu
Var OptDefault
Var ChkDesktop
Var ChkStartMenu
Var ChkDefault

!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DirLeave
!insertmacro MUI_PAGE_DIRECTORY
Page custom OptionsPage OptionsPageLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; The uninstaller does RMDir /r $INSTDIR. If the user picks e.g. C:\Users\me\Documents, uninstall would wipe it.
; So the install folder always ends in \M4K (also applied for silent installs via /D=).
Function EnsureM4KDir
  loop_trim:
    StrCpy $0 $INSTDIR 1 -1
    ${If} $0 == "\"
      StrCpy $INSTDIR $INSTDIR -1
      Goto loop_trim
    ${EndIf}
  StrCpy $0 $INSTDIR 4 -4
  ${If} $0 != "\M4K"
    StrCpy $INSTDIR "$INSTDIR\M4K"
  ${EndIf}
FunctionEnd
Function DirLeave
  Call EnsureM4KDir
FunctionEnd

Function .onInit
  StrCpy $OptDesktop 1
  StrCpy $OptStartMenu 1
  StrCpy $OptDefault 1
FunctionEnd

Function OptionsPage
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 24u "Choose what setup should do:"
  Pop $0
  ${NSD_CreateCheckbox} 0 30u 100% 12u "Create a Desktop shortcut"
  Pop $ChkDesktop
  ${NSD_SetState} $ChkDesktop $OptDesktop
  ${NSD_CreateCheckbox} 0 48u 100% 12u "Create a Start Menu shortcut"
  Pop $ChkStartMenu
  ${NSD_SetState} $ChkStartMenu $OptStartMenu
  ${NSD_CreateCheckbox} 0 66u 100% 24u "Make M4K the default video player (Windows may ask you to confirm M4K once)"
  Pop $ChkDefault
  ${NSD_SetState} $ChkDefault $OptDefault
  nsDialogs::Show
FunctionEnd

Function OptionsPageLeave
  ${NSD_GetState} $ChkDesktop $OptDesktop
  ${NSD_GetState} $ChkStartMenu $OptStartMenu
  ${NSD_GetState} $ChkDefault $OptDefault
FunctionEnd

!macro AssocExt EXT
  WriteRegStr HKCU "Software\M4K\Capabilities\FileAssociations" ".${EXT}" "M4K.Video"
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "M4K.Video" ""
!macroend

!macro UnassocExt EXT
  DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "M4K.Video"
!macroend

Section "M4K Player" SecMain
  Call EnsureM4KDir
  ; v2.9.4: close running M4K first or M4K.exe stays locked/old (red icon)
  nsExec::ExecToLog 'taskkill /IM M4K.exe /F'
  nsExec::ExecToLog 'taskkill /IM m4k-parent.exe /F' ; helper host also locks files in the install folder
  Sleep 600
  SetOutPath "$INSTDIR"
  File "${ICON}"
  ; Preserve settings on upgrade
  ${If} ${FileExists} "$INSTDIR\settings.json"
    Delete "$INSTDIR\settings.json.bak"
    Rename "$INSTDIR\settings.json" "$INSTDIR\settings.json.bak"
  ${EndIf}
  File /r "${SRC}\*.*"
  ${If} ${FileExists} "$INSTDIR\settings.json.bak"
    Delete "$INSTDIR\settings.json"
    Rename "$INSTDIR\settings.json.bak" "$INSTDIR\settings.json"
  ${EndIf}

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\M4K" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "DisplayName" "M4K Player"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "DisplayIcon" "$INSTDIR\m4k.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "NoRepair" 1
  ; EstimatedSize in KB (~433 MB installed)
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K" "EstimatedSize" 443000

  ${If} $OptDesktop == 1
    CreateShortcut "$DESKTOP\M4K Player.lnk" "$INSTDIR\M4K.exe" "" "$INSTDIR\m4k.ico" 0
  ${EndIf}
  ${If} $OptStartMenu == 1
    CreateDirectory "$SMPROGRAMS\M4K"
    CreateShortcut "$SMPROGRAMS\M4K\M4K Player.lnk" "$INSTDIR\M4K.exe" "" "$INSTDIR\m4k.ico" 0
    CreateShortcut "$SMPROGRAMS\M4K\Uninstall M4K.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\Uninstall.exe" 0
  ${EndIf}

  ; v3.0.0: tell Explorer icons changed (SHCNE_ASSOCCHANGED) so the old red icon is not served from cache
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  ${If} $OptDefault == 1
    WriteRegStr HKCU "Software\Classes\M4K.Video" "" "M4K Video"
    WriteRegStr HKCU "Software\Classes\M4K.Video\DefaultIcon" "" '"$INSTDIR\m4k.ico"'
    WriteRegStr HKCU "Software\Classes\M4K.Video\shell\open\command" "" '"$INSTDIR\M4K.exe" "%1"'
    WriteRegStr HKCU "Software\M4K\Capabilities" "ApplicationName" "M4K"
    WriteRegStr HKCU "Software\M4K\Capabilities" "ApplicationDescription" "M4K - modern anime video player"
    !insertmacro AssocExt "mkv"
    !insertmacro AssocExt "mp4"
    !insertmacro AssocExt "avi"
    !insertmacro AssocExt "mov"
    !insertmacro AssocExt "webm"
    !insertmacro AssocExt "m4v"
    !insertmacro AssocExt "ts"
    !insertmacro AssocExt "wmv"
    !insertmacro AssocExt "flv"
    !insertmacro AssocExt "mpg"
    !insertmacro AssocExt "mpeg"
    !insertmacro AssocExt "3gp"
    WriteRegStr HKCU "Software\RegisteredApplications" "M4K" "Software\M4K\Capabilities"
    ; Windows protects UserChoice: open Default Apps for the one pick.
    ExecShell "open" "ms-settings:defaultapps?registeredAppUser=M4K"
  ${EndIf}
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /IM M4K.exe /F'
  nsExec::ExecToLog 'taskkill /IM m4k-parent.exe /F'
  Sleep 400
  Delete "$DESKTOP\M4K Player.lnk"
  RMDir /r "$SMPROGRAMS\M4K"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\M4K"
  DeleteRegKey HKCU "Software\Classes\M4K.Video"
  DeleteRegValue HKCU "Software\RegisteredApplications" "M4K"
  !insertmacro UnassocExt "mkv"
  !insertmacro UnassocExt "mp4"
  !insertmacro UnassocExt "avi"
  !insertmacro UnassocExt "mov"
  !insertmacro UnassocExt "webm"
  !insertmacro UnassocExt "m4v"
  !insertmacro UnassocExt "ts"
  !insertmacro UnassocExt "wmv"
  !insertmacro UnassocExt "flv"
  !insertmacro UnassocExt "mpg"
  !insertmacro UnassocExt "mpeg"
  !insertmacro UnassocExt "3gp"
  DeleteRegKey HKCU "Software\M4K"
  RMDir /r "$INSTDIR"
SectionEnd
