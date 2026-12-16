; SClang AVR8 toolchain installer (Inno Setup 6+).
; Build with installer\build-installer.ps1 or:
;   iscc /DStageDir=<stage> /DOutputDir=<dist> installer\sclang-toolchain.iss

#define MyAppName "SClang Toolchain"
#define MyAppVersion "0.5.0"
#define MyAppGccVersion "16.2.0"
#define MyAppPublisher "JobsonAndrew"
#define MyAppURL "https://github.com/JobsonAndrew/SClang"
#define MyAppExeName "avr-gcc.exe"

#ifndef StageDir
  #define StageDir "stage"
#endif
#ifndef OutputDir
  #define OutputDir "dist"
#endif

[Setup]
AppId={{DFC6067B-F2C0-4923-9D44-0A8F872525B9}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion} (GCC {#MyAppGccVersion})
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}
VersionInfoVersion=0.5.0.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription={#MyAppName} Setup
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoTextVersion={#MyAppVersion}
DefaultDirName=C:\sclang-toolchain
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
LicenseFile={#StageDir}\licenses\GPL-3.0.txt
OutputDir={#OutputDir}
OutputBaseFilename=SClang-Toolchain-{#MyAppVersion}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
ChangesEnvironment=yes
DisableProgramGroupPage=no
UninstallDisplayName={#MyAppName}
UninstallDisplayIcon={app}\bin\{#MyAppExeName}

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "addtopath"; Description: "Добавить каталог bin тулчейна в системный PATH"; GroupDescription: "Дополнительные задачи:"; Flags: checkedonce

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\SClang Toolchain README"; Filename: "{app}\README.txt"
Name: "{group}\SClang Examples"; Filename: "{app}\examples"
Name: "{group}\SClang Command Prompt"; Filename: "{cmd}"; Parameters: "/k ""{app}\sclang-env.cmd"""; WorkingDir: "{app}"; IconFilename: "{app}\bin\avr-gcc.exe"
Name: "{group}\Uninstall SClang Toolchain"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\README.txt"; Description: "Открыть README тулчейна"; Flags: shellexec nowait postinstall skipifsilent unchecked

[Code]
const
  EnvKey = 'SYSTEM\CurrentControlSet\Control\Session Manager\Environment';
  MarkerKey = 'Software\SClang\Toolchain';
  MarkerValue = 'PathAdded';

function NormalizeDir(S: string): string;
begin
  Result := S;
  while (Length(Result) > 0) and (Result[Length(Result)] = '\') do
    Delete(Result, Length(Result), 1);
end;

function PathContains(Path, Dir: string): Boolean;
begin
  Result := Pos(';' + Lowercase(NormalizeDir(Dir)) + ';',
                 ';' + Lowercase(Path) + ';') > 0;
end;

procedure AddToPath();
var
  Path: string;
  Dir: string;
begin
  Dir := NormalizeDir(ExpandConstant('{app}\bin'));
  if not RegQueryStringValue(HKLM, EnvKey, 'Path', Path) then
    Path := '';
  if PathContains(Path, Dir) then
    Exit;
  if Path <> '' then
    Path := Dir + ';' + Path
  else
    Path := Dir;
  RegWriteExpandStringValue(HKLM, EnvKey, 'Path', Path);
  RegWriteDWordValue(HKLM, MarkerKey, MarkerValue, 1);
end;

procedure RemoveFromPath();
var
  Path, Dir, Item, NewPath: string;
  I: Integer;
begin
  if not RegQueryStringValue(HKLM, EnvKey, 'Path', Path) then
    Exit;
  Dir := Lowercase(NormalizeDir(ExpandConstant('{app}\bin')));
  NewPath := '';
  while Path <> '' do
  begin
    I := Pos(';', Path);
    if I = 0 then
    begin
      Item := Path;
      Path := '';
    end
    else
    begin
      Item := Copy(Path, 1, I - 1);
      Delete(Path, 1, I);
    end;
    if (Item <> '') and (Lowercase(NormalizeDir(Item)) <> Dir) then
    begin
      if NewPath <> '' then
        NewPath := NewPath + ';';
      NewPath := NewPath + Item;
    end;
  end;
  RegWriteExpandStringValue(HKLM, EnvKey, 'Path', NewPath);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and WizardIsTaskSelected('addtopath') then
    AddToPath();
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Added: DWord;
begin
  if CurUninstallStep = usUninstall then
  begin
    if RegQueryDWordValue(HKLM, MarkerKey, MarkerValue, Added) and (Added <> 0) then
    begin
      RemoveFromPath();
      RegDeleteValue(HKLM, MarkerKey, MarkerValue);
      RegDeleteKeyIfEmpty(HKLM, MarkerKey);
    end;
  end;
end;
