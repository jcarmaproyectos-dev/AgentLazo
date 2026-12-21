Unicode True
!include "MUI2.nsh"
Name "AgentBridge"
OutFile "release\AgentBridge-Windows-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\AgentBridge"
RequestExecutionLevel user
SetCompressor /SOLID zlib
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\AgentBridge.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"
Section
  SetOutPath "$INSTDIR"
  File /r "release\win-unpacked\*.*"
  CreateShortcut "$SMPROGRAMS\AgentBridge.lnk" "$INSTDIR\AgentBridge.exe"
  CreateShortcut "$DESKTOP\AgentBridge.lnk" "$INSTDIR\AgentBridge.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentBridge" "DisplayVersion" "0.5.1"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentBridge" "DisplayName" "AgentBridge"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentBridge" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  Delete "$DESKTOP\AgentBridge.lnk"
  Delete "$SMPROGRAMS\AgentBridge.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentBridge"
  !include "release\uninstall-files.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
