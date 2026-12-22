; Script do instalador do Sistema de Planejamento.
; Gera um unico arquivo .exe com assistente em portugues.
; Para recompilar: ISCC.exe planejamento.iss
; O servidor fica no computador DESKTOP-BLANF4U, na rede interna da empresa.

#define AppName "Sistema de Planejamento"
#define AppVer "1.0.0"
; ================= Troque aqui se o endereco do servidor mudar =================
#define Endereco "http://192.168.45.152:8766"
; ==============================================================================

[Setup]
AppId={{A7E3C1F2-5B4D-4E6A-9C8B-1234567890AB}
AppName={#AppName}
AppVersion={#AppVer}
AppPublisher=Planejamento
DefaultDirName={localappdata}\Planejamento
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=.
OutputBaseFilename=Instalar Sistema de Planejamento
SetupIconFile=planejamento.ico
UninstallDisplayIcon={app}\planejamento.ico
UninstallDisplayName={#AppName}
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
VersionInfoCompany=Planejamento
VersionInfoDescription=Instalador do Sistema de Planejamento
VersionInfoProductName={#AppName}
VersionInfoVersion={#AppVer}

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Messages]
WelcomeLabel2=Este assistente vai instalar o %1 neste computador.%n%nO programa abre em uma janela propria, direto na tela de login. Cada pessoa entra com o seu usuario e senha.%n%nOs dados continuam no computador servidor da empresa; nada e gravado aqui.
FinishedLabel=A instalacao terminou. Use o icone %1 para abrir o sistema.%n%nLembre-se: o computador servidor precisa estar ligado e na rede da empresa.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "Atalhos:"

[Files]
Source: "planejamento.ico"; DestDir: "{app}"; Flags: ignoreversion

[Dirs]
Name: "{app}\perfil"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{code:GetBrowser}"; Parameters: "{code:GetParams}"; IconFilename: "{app}\planejamento.ico"; WorkingDir: "{app}"; Comment: "Abrir o Sistema de Planejamento"
Name: "{autodesktop}\{#AppName}"; Filename: "{code:GetBrowser}"; Parameters: "{code:GetParams}"; IconFilename: "{app}\planejamento.ico"; WorkingDir: "{app}"; Comment: "Abrir o Sistema de Planejamento"; Tasks: desktopicon

[Run]
Filename: "{code:GetBrowser}"; Parameters: "{code:GetParams}"; Description: "Abrir o Sistema de Planejamento agora"; Flags: postinstall nowait skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\perfil"

[Code]
function GetBrowser(Param: String): String;
var
  Candidatos: array[0..3] of String;
  i: Integer;
begin
  Candidatos[0] := ExpandConstant('{commonpf32}\Microsoft\Edge\Application\msedge.exe');
  Candidatos[1] := ExpandConstant('{commonpf64}\Microsoft\Edge\Application\msedge.exe');
  Candidatos[2] := ExpandConstant('{commonpf64}\Google\Chrome\Application\chrome.exe');
  Candidatos[3] := ExpandConstant('{commonpf32}\Google\Chrome\Application\chrome.exe');
  Result := '';
  for i := 0 to 3 do
    if (Result = '') and FileExists(Candidatos[i]) then
      Result := Candidatos[i];
end;

function GetParams(Param: String): String;
begin
  Result := '--app={#Endereco} --user-data-dir="' + ExpandConstant('{app}\perfil') +
            '" --no-first-run --no-default-browser-check';
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if GetBrowser('') = '' then
  begin
    MsgBox('Este computador nao tem o Microsoft Edge nem o Google Chrome instalado.' + #13#10 +
           'Instale um dos dois e rode a instalacao novamente.', mbError, MB_OK);
    Result := False;
  end;
end;
