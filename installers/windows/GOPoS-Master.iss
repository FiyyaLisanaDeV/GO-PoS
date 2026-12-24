; ============================================================================
; GO PoS — Windows Master Installer (Inno Setup 6)
; Menginstal seluruh kebutuhan aplikasi dalam 1 paket:
;   1. GO PoS Desktop (Tauri v2 + SQLite WAL + Web Hot-Patch)
;   2. Microsoft Edge WebView2 Runtime (otomatis jika belum terpasang)
;   3. Visual C++ Redistributable x64 (otomatis jika belum terpasang)
;   4. Opsional: Multi-Device LAN Sync Server (pos-sync-server.exe) + Firewall
; ============================================================================

#ifndef AppVersion
  #define AppVersion "2.6.2"
#endif

#define AppName "GO PoS"
#define AppPublisher "GO PoS"
#define AppExeName "GO PoS.exe"

[Setup]
AppId={{8E5F2C10-4A93-4D62-9B18-77C0A150E250}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} v{#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\GOPoS
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputDir=..\..\dist-windows
OutputBaseFilename=GO-PoS-v{#AppVersion}-Master-Setup
SetupIconFile=..\..\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\{#AppExeName}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "kasir"; Description: "Komputer Kasir / Klien (Aplikasi POS + Runtime)"
Name: "server"; Description: "Komputer Utama / Server Toko (Aplikasi POS + Server Sync LAN + Runtime)"
Name: "custom"; Description: "Kustom (Pilih komponen sendiri)"; Flags: iscustom

[Components]
Name: "app"; Description: "Aplikasi Kasir & Stok GO PoS (Wajib)"; Types: kasir server custom; Flags: fixed
Name: "runtime"; Description: "Runtime Sistem (WebView2 & Visual C++ x64 jika belum ada)"; Types: kasir server custom; Flags: fixed
Name: "syncserver"; Description: "Server Sinkronisasi LAN Multi-Perangkat (untuk sinkronisasi ke HP/PC lain)"; Types: server

[Tasks]
Name: "desktopicon"; Description: "Buat ikon pintasan di Desktop"; GroupDescription: "Pintasan:"; Components: app
Name: "firewallrule"; Description: "Buka Port Firewall 8080 (Jaringan Lokal / LAN)"; GroupDescription: "Server Sinkronisasi LAN:"; Components: syncserver
Name: "autostartsync"; Description: "Jalankan Server Sync otomatis saat Windows menyala"; GroupDescription: "Server Sinkronisasi LAN:"; Components: syncserver; Flags: unchecked

[Files]
; 1. Binary utama GO PoS (Cargo outputs kasmini-pos.exe, installed as GO PoS.exe)
Source: "..\..\target\release\kasmini-pos.exe"; DestDir: "{app}"; DestName: "{#AppExeName}"; Flags: ignoreversion; Components: app
Source: "..\..\src-tauri\icons\icon.ico"; DestDir: "{app}"; Flags: ignoreversion; Components: app

; 2. Runtime Dependencies (dibundel di folder deps\, dipasang aman via CurStepChanged)
Source: "deps\MicrosoftEdgeWebView2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Components: runtime
Source: "deps\vc_redist.x64.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Components: runtime

; 3. Multi-Device LAN Sync Server + launcher script
Source: "..\..\target\release\pos-sync-server.exe"; DestDir: "{app}\sync-server"; Flags: ignoreversion; Components: syncserver
Source: "start-sync-server.bat"; DestDir: "{app}\sync-server"; Flags: ignoreversion; Components: syncserver

[Dirs]
Name: "{commonappdata}\GOPoS\sync"; Components: syncserver; Permissions: users-modify

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExeName}"; IconFilename: "{app}\icon.ico"; Components: app
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExeName}"; IconFilename: "{app}\icon.ico"; Tasks: desktopicon
Name: "{group}\Jalankan Server Sync LAN"; Filename: "{app}\sync-server\start-sync-server.bat"; WorkingDir: "{app}\sync-server"; IconFilename: "{app}\icon.ico"; Components: syncserver
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"; Components: app

[Run]
; Buka Firewall port 8080 untuk LAN Sync
Filename: "netsh"; Parameters: "advfirewall firewall add rule name=""GO PoS LAN Sync"" dir=in action=allow protocol=TCP localport=8080 profile=private,domain"; StatusMsg: "Membuka akses Firewall LAN (port 8080)..."; Flags: runhidden waituntilterminated; Tasks: firewallrule

; Daftarkan & hidupkan ulang auto-start Task Scheduler untuk Sync Server (jika dicentang)
Filename: "schtasks"; Parameters: "/Create /TN ""GOPoS_SyncServer"" /TR ""\""{app}\sync-server\start-sync-server.bat\"" --service"" /SC ONSTART /RU SYSTEM /F"; StatusMsg: "Mendaftarkan layanan otomatis Server Sync..."; Flags: runhidden waituntilterminated; Tasks: autostartsync
Filename: "schtasks"; Parameters: "/Run /TN ""GOPoS_SyncServer"""; StatusMsg: "Menjalankan Server Sync LAN..."; Flags: runhidden; Tasks: autostartsync

; Jalankan GO PoS setelah selesai
Filename: "{app}\{#AppExeName}"; Description: "Jalankan {#AppName} sekarang"; Flags: nowait postinstall skipifsilent; Components: app

[UninstallRun]
Filename: "schtasks"; Parameters: "/Delete /TN ""GOPoS_SyncServer"" /F"; Flags: runhidden; RunOnceId: "RemoveSyncTask"
Filename: "netsh"; Parameters: "advfirewall firewall delete rule name=""GO PoS LAN Sync"""; Flags: runhidden; RunOnceId: "RemoveFirewallRule"

[Code]
function IsValidWebView2Version(const Version: String): Boolean;
begin
  Result := (Trim(Version) <> '') and (Trim(Version) <> '0.0.0.0');
end;

function NeedsWebView2(): Boolean;
var
  Version: String;
begin
  Version := '';
  if RegQueryStringValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) and IsValidWebView2Version(Version) then
  begin
    Result := False;
    Exit;
  end;
  if RegQueryStringValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) and IsValidWebView2Version(Version) then
  begin
    Result := False;
    Exit;
  end;
  if RegQueryStringValue(HKEY_CURRENT_USER, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) and IsValidWebView2Version(Version) then
  begin
    Result := False;
    Exit;
  end;
  Result := True;
end;

function NeedsVCRedist(): Boolean;
var
  Installed: Cardinal;
begin
  Result := not RegQueryDWordValue(HKEY_LOCAL_MACHINE, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Installed', Installed) or (Installed <> 1);
end;

function ExtractExecutablePath(const CmdLine: String): String;
var
  S: String;
  P: Integer;
begin
  S := Trim(CmdLine);
  if S = '' then
  begin
    Result := '';
    Exit;
  end;
  if S[1] = '"' then
  begin
    Delete(S, 1, 1);
    P := Pos('"', S);
    if P > 0 then
      Result := Copy(S, 1, P - 1)
    else
      Result := S;
  end
  else if FileExists(S) then
  begin
    Result := S;
  end
  else
  begin
    P := Pos(' ', S);
    if P > 0 then
      Result := Copy(S, 1, P - 1)
    else
      Result := S;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
  NsisUninstall: String;
  UninstallExe: String;
begin
  Result := '';
  { Hentikan aplikasi & sync server agar file bisa ditimpa tanpa error sharing violation }
  Exec('taskkill.exe', '/F /IM "GO PoS.exe" /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/F /IM "kasmini-pos.exe" /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/F /IM "pos-sync-server.exe" /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);

  { Bersihkan instalasi NSIS per-user lama jika ada agar tidak terjadi instalasi ganda (database AppData tetap aman) }
  if RegQueryStringValue(HKEY_CURRENT_USER, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\GO PoS', 'UninstallString', NsisUninstall) then
  begin
    UninstallExe := ExtractExecutablePath(NsisUninstall);
    if (UninstallExe <> '') and FileExists(UninstallExe) then
    begin
      Exec(UninstallExe, '/S', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  VcPath: String;
  Wv2Path: String;
begin
  if CurStep = ssPostInstall then
  begin
    if WizardIsComponentSelected('runtime') then
    begin
      { Pasang VC++ x64 jika belum ada (abaikan kode 1638 = versi lebih baru sudah terpasang, dan 3010 = reboot pending) }
      if NeedsVCRedist() then
      begin
        VcPath := ExpandConstant('{tmp}\vc_redist.x64.exe');
        if FileExists(VcPath) then
        begin
          WizardForm.StatusLabel.Caption := 'Memasang Visual C++ Runtime x64...';
          Exec(VcPath, '/install /quiet /norestart', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
          Log('vc_redist.x64.exe exit code: ' + IntToStr(ResultCode));
        end;
      end;

      { Pasang WebView2 jika belum ada (aman saat offline: tidak menggagalkan instalasi GO PoS) }
      if NeedsWebView2() then
      begin
        Wv2Path := ExpandConstant('{tmp}\MicrosoftEdgeWebView2Setup.exe');
        if FileExists(Wv2Path) then
        begin
          WizardForm.StatusLabel.Caption := 'Memasang Microsoft Edge WebView2 Runtime...';
          if not Exec(Wv2Path, '/silent /install', '', SW_HIDE, ewWaitUntilTerminated, ResultCode) or (ResultCode <> 0) then
          begin
            Log('WebView2 setup returned code ' + IntToStr(ResultCode) + ' (offline atau sudah terpasang).');
          end;
        end;
      end;
    end;
  end;
end;
