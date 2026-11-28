!addplugindir /x86-unicode "${PLUGINS_DIR}"

!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"

Unicode true
RequestExecutionLevel user

Name "PrintDesk"
Caption "PrintDesk 1.0.0 Portable"
Icon "${ICON_PATH}"
OutFile "${OUT_FILE}"

SilentInstall silent
AutoCloseWindow true
CRCCheck off
SetCompress off

VIProductVersion "1.0.0.0"
VIAddVersionKey /LANG=1033 "ProductName" "PrintDesk"
VIAddVersionKey /LANG=1033 "FileDescription" "PrintDesk Portable - Cyber Cafe Print Management System"
VIAddVersionKey /LANG=1033 "CompanyName" "Jpbiswaranjan"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright (c) 2026 Jpbiswaranjan - PrintDesk"
VIAddVersionKey /LANG=1033 "FileVersion" "1.0.0.0"
VIAddVersionKey /LANG=1033 "ProductVersion" "1.0.0"
VIAddVersionKey /LANG=1033 "OriginalFilename" "PrintDesk-Portable.exe"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "PrintDesk Portable requires 64-bit Windows 10 or Windows 11."
    Abort
  ${EndIf}
FunctionEnd

Section "Main"
  InitPluginsDir

  SetOutPath "$PLUGINSDIR"
  File "/oname=$PLUGINSDIR\app-64.7z" "${APP_ARCHIVE}"

  CreateDirectory "$PLUGINSDIR\app"
  SetOutPath "$PLUGINSDIR\app"
  Nsis7z::Extract "$PLUGINSDIR\app-64.7z"
  Delete "$PLUGINSDIR\app-64.7z"

  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_DIR", "$EXEDIR").r0'
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_FILE", "$EXEPATH").r0'

  ${GetParameters} $R0
  ExecWait '"$PLUGINSDIR\app\PrintDesk.exe" $R0'
SectionEnd
