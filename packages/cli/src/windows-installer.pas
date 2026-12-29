{ What the installer does beyond copying files. windows-installer.ts writes the constants before this. }

{ Scanners hold new files for a moment, so moving a folder may need a few tries. }
function MoveFolder(const Source, Target: String): Boolean;
var
  Tries: Integer;
begin
  Result := RenameFile(Source, Target);
  for Tries := 1 to 20 do begin
    if Result then exit;
    Sleep(250);
    Result := RenameFile(Source, Target);
  end;
end;

function FindWindowEx(Parent, After: HWND; ClassName, Title: NativeInt): HWND; external 'FindWindowExW@user32.dll stdcall';
function GetProp(Window: HWND; Name: String): THandle; external 'GetPropW@user32.dll stdcall';
function SendMessageTimeout(Window: HWND; Msg: UINT; First, Second: NativeInt; Flags, Timeout: UINT; var Answer: NativeInt): NativeInt; external 'SendMessageTimeoutW@user32.dll stdcall';

function AppWindow: HWND;
begin
  Result := 0;
  repeat
    Result := FindWindowEx(0, Result, 0, 0);
  until (Result = 0) or (GetProp(Result, WindowMark) <> 0);
end;

{ Asks the running app to end, as Windows does when the user signs out: its quit guards decide. Restart Manager would do
  the same, but not for an x64 app on ARM: a service of Windows holds its files too. }
function CloseApp: Boolean;
var
  Window: HWND;
  Agreed, Ignored: NativeInt;
  Tries: Integer;
begin
  Window := AppWindow;
  if Window <> 0 then begin
    if SendMessageTimeout(Window, $11 { WM_QUERYENDSESSION }, 0, 1 { ENDSESSION_CLOSEAPP }, 0, 10000, Agreed) = 0 then Agreed := 0;
    SendMessageTimeout(Window, $16 { WM_ENDSESSION }, Agreed, 1, 0, 10000, Ignored);
    for Tries := 1 to 40 do begin
      if (Agreed = 0) or (AppWindow = 0) then break;
      Sleep(250);
    end;
  end;
  Result := AppWindow = 0;
end;

{ A folder with a running program in it cannot move, so an app that moved is closed and stays closed. }
function MoveAppAside(const Silent: Boolean): Boolean;
var
  Folder, Reason: String;
begin
  Folder := ExpandConstant('{app}\app');
  if DirExists(Folder) then DelTree(Folder + '.old', True, True, True);
  repeat
    Result := not DirExists(Folder) or (CloseApp and MoveFolder(Folder, Folder + '.old'));
    if Result or Silent then exit;
    if AppWindow = 0 then
      Reason := SetupMessage(msgErrorCloseApplications) + #13#10#13#10 + Folder
    else if IsUninstaller then
      Reason := FmtMessage(SetupMessage(msgUninstallAppRunningError), [AppTitle])
    else
      Reason := FmtMessage(SetupMessage(msgSetupAppRunningError), [AppTitle]);
  until MsgBox(Reason, mbError, MB_OKCANCEL) <> IDOK;
end;

{ The folder the shortcuts point to. The first shortcut is made right after the files were copied, complete, beside the old
  app, so this is where the two swap. An update that stops before it leaves the old app whole. Only an Abort in a constant
  ends Setup and undoes what it did; after an exception in AfterInstall it would go on. }
function InstalledApp(Unused: String): String;
begin
  Result := ExpandConstant('{app}\app');
  if not DirExists(Result + '.new') then exit;
  if not MoveAppAside(WizardSilent) then begin
    Log('The app is still open, so it was not updated.');
    Abort;
  end;
  if not MoveFolder(Result + '.new', Result) then begin
    RenameFile(Result + '.old', Result);
    Log('The new version could not be put in place.');
    if not WizardSilent then MsgBox(SetupMessage(msgSetupAborted), mbError, MB_OK);
    Abort;
  end;
  DelTree(Result + '.old', True, True, True);
end;

{ Lets new terminals find the app's commands, or no longer. }
procedure OfferCommands(const Offer: Boolean);
var
  Path, Rest, Entry, Kept, Commands: String;
  Split: Integer;
begin
  Commands := ExpandConstant('{app}\bin');
  if not RegQueryStringValue(HKCU, 'Environment', 'Path', Path) then Path := '';
  Rest := Path;
  Kept := '';
  while Rest <> '' do begin
    Split := Pos(';', Rest);
    if Split = 0 then Split := Length(Rest) + 1;
    Entry := Copy(Rest, 1, Split - 1);
    Delete(Rest, 1, Split);
    if (Entry <> '') and (CompareText(RemoveBackslash(Entry), Commands) <> 0) then Kept := Kept + Entry + ';';
  end;
  if Offer then Kept := Kept + Commands + ';';
  Delete(Kept, Length(Kept), 1);
  { Leaves the user's own entries exactly as they are when there is nothing of the app's to add or remove. }
  if Offer = (Pos(';' + Lowercase(Commands) + ';', ';' + Lowercase(Path) + ';') > 0) then exit;
  RegWriteExpandStringValue(HKCU, 'Environment', 'Path', Kept);
end;

function OwnsProtocol(const Key: String): Boolean;
var
  Owner, Command: String;
begin
  Result := RegQueryStringValue(HKCU, Key, 'SparkOwner', Owner) and
    (Owner = AppModel) and
    RegQueryStringValue(HKCU, Key + '\shell\open\command', '', Command) and
    (CompareText(Command, '"' + ExpandConstant('{app}\app\') + ProtocolProgram + '" "%1"') = 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Names: TArrayOfString;
  I: Integer;
begin
  Result := '';
  Names := Protocols;
  for I := 0 to GetArrayLength(Names) - 1 do
    if RegKeyExists(HKCR, Names[I]) and not OwnsProtocol('Software\Classes\' + Names[I]) then begin
      Result := 'Another application has registered the protocol ' + Names[I] + '.';
      exit;
    end;
end;

procedure RemoveProtocols;
var
  Names: TArrayOfString;
  I: Integer;
  Key: String;
begin
  Names := Protocols;
  for I := 0 to GetArrayLength(Names) - 1 do begin
    Key := 'Software\Classes\' + Names[I];
    if OwnsProtocol(Key) then RegDeleteKeyIncludingSubkeys(HKCU, Key);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then OfferCommands(HasCommands);
end;

{ Passwords and tokens the app keeps in Windows' Credential Manager. }
procedure RemoveCredentials;
var
  Output: TExecOutput;
  Status, Line, Start: Integer;
  Target: String;
begin
  if not ExecAndCaptureOutput(ExpandConstant('{sys}\cmdkey.exe'), '/list', '', SW_HIDE, ewWaitUntilTerminated, Status, Output) then exit;
  for Line := 0 to GetArrayLength(Output.StdOut) - 1 do begin
    Start := Pos(CredentialPrefix, Output.StdOut[Line]);
    if Start = 0 then continue;
    Target := Trim(Copy(Output.StdOut[Line], Start, Length(Output.StdOut[Line])));
    Exec(ExpandConstant('{sys}\cmdkey.exe'), '/delete:"' + Target + '"', '', SW_HIDE, ewWaitUntilTerminated, Status);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Folders: TArrayOfString;
  Folder: Integer;
begin
  if CurUninstallStep <> usUninstall then exit;
  if not MoveAppAside(UninstallSilent) then Abort;
  RemoveProtocols;
  OfferCommands(False);
  if UninstallSilent then exit;
  if MsgBox(FmtMessage(CustomMessage('DeleteData'), [AppTitle]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) <> IDYES then exit;
  RemoveCredentials;
  RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Spark\' + AppModel);
  Folders := DataFolders;
  for Folder := 0 to GetArrayLength(Folders) - 1 do
    DelTree(ExpandConstant(Folders[Folder]), True, True, True);
end;
