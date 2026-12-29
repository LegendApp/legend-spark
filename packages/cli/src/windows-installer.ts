import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { byteHash } from "./artifacts.ts";
import { run } from "./commands.ts";
import { sparkHome } from "./local.ts";
import type { WindowsArchitecture } from "./platform.ts";
import { windowsFileTypes, windowsSchemes, type WindowsFileType } from "./windows-associations.ts";
import { windowsFileName, windowsVersion } from "./windows-release.ts";

/**
 * Each language's file in Inno Setup, and the one question that Inno has no words for. "%1" is the app's name.
 * The standard texts are Inno's own translations.
 */
const languages: Record<string, [file: string, deleteData: string]> = {
  en: ["Default", "Also delete the settings and data of %1 from this PC?%n%nYour own files stay either way."],
  ar: ["Languages\\Arabic", "هل تريد أيضًا حذف إعدادات %1 وبياناته من هذا الكمبيوتر؟%n%nستبقى ملفاتك الخاصة في كلتا الحالتين."],
  bg: ["Languages\\Bulgarian", "Да се изтрият ли и настройките и данните на %1 от този компютър?%n%nВашите собствени файлове остават и в двата случая."],
  ca: ["Languages\\Catalan", "Voleu suprimir també la configuració i les dades de %1 d'aquest ordinador?%n%nEls vostres fitxers es conserven en tots dos casos."],
  cs: ["Languages\\Czech", "Odstranit z tohoto počítače také nastavení a data aplikace %1?%n%nVaše vlastní soubory zůstanou v obou případech zachovány."],
  da: ["Languages\\Danish", "Skal indstillinger og data for %1 også slettes fra denne pc?%n%nDine egne filer bevares under alle omstændigheder."],
  de: ["Languages\\German", "Auch die Einstellungen und Daten von %1 von diesem PC löschen?%n%nIhre eigenen Dateien bleiben in jedem Fall erhalten."],
  es: ["Languages\\Spanish", "¿Eliminar también la configuración y los datos de %1 de este equipo?%n%nSus propios archivos se conservan en cualquier caso."],
  fi: ["Languages\\Finnish", "Poistetaanko tältä tietokoneelta myös sovelluksen %1 asetukset ja tiedot?%n%nOmat tiedostosi säilyvät joka tapauksessa."],
  fr: ["Languages\\French", "Supprimer aussi les réglages et les données de %1 de cet ordinateur ?%n%nVos propres fichiers sont conservés dans tous les cas."],
  he: ["Languages\\Hebrew", "האם למחוק מהמחשב הזה גם את ההגדרות והנתונים של %1?%n%nהקבצים שלך יישארו בכל מקרה."],
  hu: ["Languages\\Hungarian", "Törli a(z) %1 beállításait és adatait is erről a számítógépről?%n%nA saját fájljai mindkét esetben megmaradnak."],
  is: ["Languages\\Icelandic", "Viltu einnig eyða stillingum og gögnum %1 af þessari tölvu?%n%nÞínar eigin skrár verða áfram hvort sem er."],
  it: ["Languages\\Italian", "Eliminare anche le impostazioni e i dati di %1 da questo PC?%n%nI tuoi file restano in ogni caso."],
  ja: ["Languages\\Japanese", "%1 の設定とデータもこの PC から削除しますか?%n%nご自身のファイルはどちらの場合も残ります。"],
  ko: ["Languages\\Korean", "이 PC에서 %1의 설정과 데이터도 삭제하시겠습니까?%n%n사용자의 파일은 어느 쪽을 선택해도 그대로 유지됩니다."],
  lt: ["Languages\\Lithuanian", "Ar iš šio kompiuterio pašalinti ir „%1“ nustatymus bei duomenis?%n%nJūsų failai bet kuriuo atveju išliks."],
  nb: ["Languages\\Norwegian", "Vil du også slette innstillingene og dataene for %1 fra denne PC-en?%n%nDine egne filer beholdes uansett."],
  nl: ["Languages\\Dutch", "Ook de instellingen en gegevens van %1 van deze pc verwijderen?%n%nUw eigen bestanden blijven in beide gevallen bewaard."],
  pl: ["Languages\\Polish", "Czy usunąć z tego komputera także ustawienia i dane aplikacji %1?%n%nTwoje własne pliki pozostaną w obu przypadkach."],
  pt: ["Languages\\Portuguese", "Eliminar também as definições e os dados de %1 deste PC?%n%nOs seus próprios ficheiros mantêm-se em qualquer dos casos."],
  "pt-BR": ["Languages\\BrazilianPortuguese", "Excluir também as configurações e os dados de %1 deste PC?%n%nSeus próprios arquivos são mantidos de qualquer forma."],
  ru: ["Languages\\Russian", "Удалить с этого компьютера также настройки и данные %1?%n%nВаши собственные файлы останутся в любом случае."],
  sk: ["Languages\\Slovak", "Odstrániť z tohto počítača aj nastavenia a údaje aplikácie %1?%n%nVaše vlastné súbory zostanú v oboch prípadoch zachované."],
  sl: ["Languages\\Slovenian", "Želite iz tega računalnika izbrisati tudi nastavitve in podatke aplikacije %1?%n%nVaše lastne datoteke se v vsakem primeru ohranijo."],
  sv: ["Languages\\Swedish", "Vill du även ta bort inställningar och data för %1 från den här datorn?%n%nDina egna filer finns kvar i båda fallen."],
  th: ["Languages\\Thai", "ต้องการลบการตั้งค่าและข้อมูลของ %1 ออกจากพีซีเครื่องนี้ด้วยหรือไม่%n%nไฟล์ของคุณเองจะยังคงอยู่ไม่ว่าจะเลือกแบบใด"],
  tr: ["Languages\\Turkish", "%1 ayarları ve verileri de bu bilgisayardan silinsin mi?%n%nKendi dosyalarınız her durumda kalır."],
  uk: ["Languages\\Ukrainian", "Видалити з цього комп'ютера також налаштування та дані %1?%n%nВаші власні файли залишаться в будь-якому разі."],
  "zh-Hans": ["Languages\\ChineseSimplified", "是否同时从此电脑中删除 %1 的设置和数据?%n%n无论如何，您自己的文件都会保留。"],
  "zh-Hant": ["Languages\\ChineseTraditional", "是否同時從此電腦刪除 %1 的設定和資料?%n%n無論如何，您自己的檔案都會保留。"],
};

/** Everything an installer says about an app. */
export type InstallerFacts = {
  /** Windows knows the installed app by it, so an installer with the same one updates the app. */
  id: string;
  name: string;
  version: string;
  publisher?: string;
  /** The program's file name. */
  program: string;
  /** "Open with" offers the app for these. */
  fileTypes: WindowsFileType[];
  /** "Choose another app" also lists it for every other file. */
  opensAnyFile: boolean;
  schemes: string[];
  languages: string[];
  /** Commands for terminals and the programs they run, relative to the app's folder. */
  commands: { name: string; program: string }[];
};

/** Reads and checks what the installer needs from the app's configuration. */
export function installerFacts(expo: any, arch: WindowsArchitecture): InstallerFacts {
  const spark = expo.extra?.spark ?? {}, installer = spark.windows?.installer ?? {};
  if (typeof spark.projectId !== "string" || !spark.projectId || !expo.name || !expo.version) throw new Error("An installer needs the app's projectId, name and version in desktop.config.json.");
  const selected: string[] = installer.languages?.length ? installer.languages : ["en"];
  const unknown = selected.find(language => !Object.hasOwn(languages, language));
  if (unknown) throw new Error(`Windows installers don't speak "${unknown}". Choose from: ${Object.keys(languages).join(", ")}.`);
  return {
    id: spark.projectId, name: expo.name, version: expo.version, publisher: spark.windows?.publisher,
    program: `${windowsFileName(expo.name)}.exe`, ...windowsFileTypes(expo), schemes: windowsSchemes(expo), languages: selected,
    commands: (installer.commandLineTools ?? []).map((name: string) => {
      const helper = spark.helpers?.[name], bundle = typeof helper === "string" ? undefined : helper?.[`windows-${arch}`];
      if (!helper || (typeof helper !== "string" && !bundle)) throw new Error(`Command line tool ${name} has no helper for windows-${arch}.`);
      return { name, program: `Helpers\\${bundle ? `${name}.helper\\${bundle.executable.replaceAll("/", "\\")}` : `${name}.exe`}` };
    }),
  };
}

/** The names the host derives from a project's ID, for what it leaves in Windows. */
function sparkNames(id: string) {
  const key = createHash("sha256").update(id).digest("hex");
  const folder = Buffer.from(id).toString("hex").match(/.{1,100}/g)!.join("\\");
  return {
    appModel: `Spark.${key}`,
    windowMark: `Spark.Project.${key}`,
    credentialPrefix: `Spark/${id.length}:${id}/`,
    dataFolders: [`{localappdata}\\Spark\\${folder}`, `{localappdata}\\Spark\\${key}`],
  };
}

const pascal = (value: string) => `'${value.replaceAll("'", "''")}'`;
/** A value in a line of the script: a brace starts a constant, and a quote ends the value. */
const text = (value: string) => value.replaceAll("{", "{{").replaceAll('"', '""');
/** One line of a section: `Name: "value"; Name: "value"; Flags: a b`. */
const line = (values: Record<string, string>, flags = "") => [...Object.entries(values).map(([name, value]) => `${name}: "${value}"`), ...(flags ? [`Flags: ${flags}`] : [])].join("; ");

/** The script Inno Setup compiles. It names no folder of this computer: the compiler gets those on its command line. */
export function installerScript(facts: InstallerFacts, { arch, icon }: { arch: WindowsArchitecture; icon: boolean }) {
  const spark = sparkNames(facts.id), file = text(windowsFileName(facts.name));
  const program = `{app}\\app\\${text(facts.program)}`;
  const command = `""${program}"" ""%1""`;
  const registry = (key: string, name: string | undefined, value: string | undefined, flags: string) => line({
    Root: "HKCU", Subkey: key, ...(value === undefined ? {} : { ValueType: "string", ...(name ? { ValueName: name } : {}), ValueData: value }),
  }, flags);
  /** A class that opens what it is given with the app. */
  const opener = (key: string, description: string, cleanup = "uninsdeletekey") => [
    registry(key, undefined, description, cleanup),
    registry(`${key}\\DefaultIcon`, undefined, `${program},0`, ""),
    registry(`${key}\\shell\\open\\command`, undefined, command, ""),
  ];
  const classes = "Software\\Classes", capabilities = `Software\\Spark\\${spark.appModel}\\Capabilities`;
  const typeClass = (index: number) => `${text(facts.id)}.${index + 1}`;
  const extensions = facts.fileTypes.flatMap((type, index) => type.extensions.map(extension => ({ extension: `.${extension}`, type: typeClass(index) })));
  const application = `${classes}\\Applications\\${text(facts.program)}`;
  const languageID = (language: string) => language.replace("-", "");
  const architecture = arch === "arm64" ? "arm64" : "x64compatible";
  return `[Setup]
AppId=${text(facts.id)}
AppName=${text(facts.name)}
AppVersion=${text(facts.version)}
AppVerName=${text(facts.name)} ${text(facts.version)}
${facts.publisher ? `AppPublisher=${text(facts.publisher)}\n` : ""}VersionInfoVersion=${windowsVersion(facts.version).join(".")}
UninstallDisplayName=${text(facts.name)}
UninstallDisplayIcon=${program}
DefaultDirName={userpf}\\${file}
PrivilegesRequired=lowest
ArchitecturesAllowed=${architecture}
ArchitecturesInstallIn64BitMode=${architecture}
MinVersion=10.0.19041
DisableProgramGroupPage=yes
ShowLanguageDialog=no
WizardStyle=modern dynamic
${icon ? "SetupIconFile=icon.ico\n" : ""}SetupMutex=Setup.${createHash("sha256").update(facts.id).digest("hex")}
CloseApplications=no
ChangesAssociations=yes
ChangesEnvironment=yes
Compression=lzma2/normal
SolidCompression=yes

[Languages]
${facts.languages.map(language => line({ Name: languageID(language), MessagesFile: `compiler:${languages[language]![0]}.isl` })).join("\n")}

[CustomMessages]
${facts.languages.map(language => `${languageID(language)}.DeleteData=${languages[language]![1]}`).join("\n")}

[Tasks]
${line({ Name: "desktop", Description: "{cm:CreateDesktopIcon}" }, "unchecked")}

[InstallDelete]
${["app.new", "bin"].map(folder => line({ Type: "filesandordirs", Name: `{app}\\${folder}` })).join("\n")}

[Files]
${line({ Source: "{#AppFolder}\\*", DestDir: "{app}\\app.new" }, "ignoreversion recursesubdirs createallsubdirs")}
${facts.commands.map(({ name }) => line({ Source: `bin\\${name}.cmd`, DestDir: "{app}\\bin" }, "ignoreversion")).join("\n")}

[Icons]
${[line({ Name: `{userprograms}\\${file}` }), line({ Name: `{userdesktop}\\${file}`, Tasks: "desktop" })]
    .map(entry => `${entry}; ${line({ Filename: `{code:InstalledApp}\\${text(facts.program)}`, AppUserModelID: spark.appModel })}`).join("\n")}

[Registry]
${[
    ...facts.fileTypes.flatMap(({ name }, index) => opener(`${classes}\\${typeClass(index)}`, text(name))),
    // A choice beside the others. The default for a type is the user's own.
    ...extensions.flatMap(({ extension, type }) => [
      registry(`${classes}\\${extension}`, undefined, undefined, "uninsdeletekeyifempty"),
      registry(`${classes}\\${extension}\\OpenWithProgids`, type, "", "uninsdeletevalue uninsdeletekeyifempty"),
    ]),
    ...(extensions.length || facts.opensAnyFile ? [
      registry(application, "FriendlyAppName", text(facts.name), "uninsdeletekey"),
      registry(`${application}\\shell\\open\\command`, undefined, command, ""),
      // Without a list, Windows offers the app for every file.
      ...(facts.opensAnyFile ? [] : extensions.map(({ extension }) => registry(`${application}\\SupportedTypes`, extension, "", ""))),
    ] : []),
    ...facts.schemes.flatMap(scheme => [...opener(`${classes}\\${scheme}`, `URL:${text(facts.name)}`, ""), registry(`${classes}\\${scheme}`, "SparkOwner", spark.appModel, ""), registry(`${classes}\\${scheme}`, "URL Protocol", "", "")]),
    // Settings > Default apps lists the app with these.
    ...(extensions.length || facts.schemes.length ? [
      registry(capabilities, "ApplicationName", text(facts.name), "uninsdeletekey"),
      registry(capabilities, "ApplicationDescription", text(facts.name), ""),
      registry(capabilities, "ApplicationIcon", `${program},0`, ""),
      ...extensions.map(({ extension, type }) => registry(`${capabilities}\\FileAssociations`, extension, type, "")),
      ...facts.schemes.map(scheme => registry(`${capabilities}\\UrlAssociations`, scheme, scheme, "")),
      registry("Software\\RegisteredApplications", text(facts.id), capabilities, "uninsdeletevalue"),
    ] : []),
  ].join("\n")}

[Run]
${line({ Filename: program, Description: `{cm:LaunchProgram,${text(facts.name).replace(/[%,|}]/g, character => `%${character.charCodeAt(0).toString(16)}`)}}` }, "nowait postinstall skipifsilent")}

[UninstallDelete]
${["app.old", "app.new"].map(folder => line({ Type: "filesandordirs", Name: `{app}\\${folder}` })).join("\n")}

[Code]
const
  AppTitle = ${pascal(facts.name)};
  WindowMark = ${pascal(spark.windowMark)};
  AppModel = ${pascal(spark.appModel)};
  CredentialPrefix = ${pascal(spark.credentialPrefix)};
  HasCommands = ${facts.commands.length ? "True" : "False"};

  ProtocolProgram = ${pascal(facts.program)};

function Protocols: TArrayOfString;
begin
  Result := [${facts.schemes.map(pascal).join(", ")}];
end;

function DataFolders: TArrayOfString;
begin
  Result := [${spark.dataFolders.map(pascal).join(", ")}];
end;

${readFileSync(path.join(import.meta.dirname, "windows-installer.pas"), "utf8")}`;
}

/** Runs the app's own copy of a tool from anywhere. */
export const commandFile = (program: string) => `@"%~dp0..\\app\\${program}" %*\r\n`;

const innoSetup = { version: "7.1.1", sha256: "8a5a6711c3766a6e5fb74f280ba0e3551e719ce94538d901fdbd1f8f9920b3f0" };

/** Inno Setup's compiler, in a folder of its own that nothing else on this PC knows of. */
async function innoCompiler(root: string) {
  const { version, sha256 } = innoSetup, folder = path.join(sparkHome(), "tools", `inno-setup-${version}`), compiler = path.join(folder, "ISCC.exe");
  if (existsSync(compiler)) return compiler;
  console.log(`Downloading Inno Setup ${version}, which makes the installer…`);
  const response = await fetch(`https://github.com/jrsoftware/issrc/releases/download/is-${version.replaceAll(".", "_")}/innosetup-${version}-x64.exe`, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`Could not download Inno Setup: HTTP ${response.status}. Check the network connection and retry.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (byteHash(bytes) !== sha256) throw new Error(`Inno Setup ${version} does not match its pinned hash. Nothing was run.`);
  mkdirSync(path.dirname(folder), { recursive: true });
  const temporary = mkdtempSync(`${folder}-`);
  try {
    const setup = path.join(temporary, "setup.exe"), unpacked = path.join(temporary, "unpacked");
    writeFileSync(setup, bytes);
    // Portable: no registration, shortcuts or uninstaller.
    await run(root, [setup, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CURRENTUSER", "/PORTABLE=1", `/DIR=${unpacked}`], { capture: true });
    if (!existsSync(path.join(unpacked, "ISCC.exe"))) throw new Error("Inno Setup did not unpack.");
    rmSync(folder, { recursive: true, force: true });
    renameSync(unpacked, folder);
  } finally { rmSync(temporary, { recursive: true, force: true }); }
  return compiler;
}

/** Packs a finished release into one file that installs it. */
export async function makeWindowsInstaller(root: string, app: string, folder: string, name: string, { script, facts, icon }: { script: string; facts: InstallerFacts; icon?: Buffer }) {
  const compiler = await innoCompiler(root);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(path.join(folder, "bin"), { recursive: true });
  for (const { name: command, program } of facts.commands) writeFileSync(path.join(folder, "bin", `${command}.cmd`), commandFile(program));
  if (icon) writeFileSync(path.join(folder, "icon.ico"), icon);
  // Inno reads a script as Unicode only with this mark.
  writeFileSync(path.join(folder, "installer.iss"), `\ufeff${script}`);
  await run(root, [compiler, "/Qp", `/DAppFolder=${app}`, `/O${folder}`, `/F${name}`, path.join(folder, "installer.iss")], { capture: true, label: "Making the installer" });
  return path.join(folder, `${name}.exe`);
}
