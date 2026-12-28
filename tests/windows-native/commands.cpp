#include "TemporaryFolder.h"
#include "Test.h"
#include <Commands.h>

using namespace winrt;
using namespace winrt::SparkProcesses;
using winrt::SparkFileSystem::Save;

static constexpr std::string_view npm = R"(@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
) ELSE (
  SET "_prog=node"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\node_modules\@a\tool\bin\tool.js" %*
)";
static constexpr std::string_view pnpm = R"(@SETLOCAL
@IF EXIST "%~dp0\node.exe" (
  "%~dp0\node.exe"  "%~dp0\global\5\node_modules\tool\cli.mjs" %*
) ELSE (
  node  "%~dp0\global\5\node_modules\tool\cli.mjs" %*
)
)";

int main() {
  EXPECT(ShimProgram(npm) == R"(node_modules\@a\tool\bin\tool.js)");
  EXPECT(ShimProgram(pnpm) == R"(global\5\node_modules\tool\cli.mjs)");
  EXPECT(ShimProgram(R"(@"%~dp0node_modules\bun\bin\bun.exe" %*)") == R"(node_modules\bun\bin\bun.exe)");
  for (const auto text : {"@echo off\r\necho hello", "", "%*", " %*", "\" %*", "node \"%APPDATA%\\a.js\" %*", "\"%~dp0%NAME%\\a.js\" %*", "echo \"%~dp0a.js\"%*"}) EXPECT(ShimProgram(text).empty());

  winrt::SparkFileSystem::TemporaryFolder folder;
  const auto system = folder.path / L"system", tools = folder.path / L"t\u00F6 ols", script = tools / L"node_modules" / L"@a" / L"tool" / L"bin" / L"tool.js";
  std::filesystem::create_directories(system / L"folder.exe");
  std::filesystem::create_directories(script.parent_path());
  SetEnvironmentVariableW(L"PATH", (L"relative;;\"" + system.native() + L"\";" + tools.native()).c_str());
  Save(script, "");
  Save(tools / L"tool.cmd", npm);
  Save(tools / L"other.cmd", "@echo off\r\necho %*");
  Save(system / L"app.exe", "");
  Save(tools / L"app.cmd", npm);

  // A script needs Node, from beside it or from PATH.
  EXPECT(ResolveCommand(L"tool").empty() && ResolveCommand(L"folder").empty() && ResolveCommand(L"other").empty() && ResolveCommand(L"missing").empty());
  Save(system / L"node.exe", "");
  EXPECT(ResolveCommand(L"tool") == tools / L"tool.cmd" && ResolveCommand(L"tool.cmd") == tools / L"tool.cmd");
  auto program = ProgramOf(tools / L"tool.cmd", SearchFolders());
  EXPECT(program && program->program == system / L"node.exe" && program->script == script);
  Save(tools / L"node.exe", "");
  EXPECT(ProgramOf(tools / L"tool.cmd", SearchFolders())->program == tools / L"node.exe");

  EXPECT(ResolveCommand(L"app") == system / L"app.exe" && ResolveCommand(L"app.exe") == system / L"app.exe" && ResolveCommand(L"APP") == system / L"APP.exe");
  Save(tools / L"direct.cmd", R"(@"%~dp0..\system\app.exe" %*)");
  program = ProgramOf(tools / L"direct.cmd", SearchFolders());
  EXPECT(program && program->program == system / L"app.exe" && program->script.empty());
  EXPECT(!ProgramOf(system / L"app.exe", SearchFolders()) && !ProgramOf(tools / L"missing.cmd", SearchFolders()));
  std::filesystem::remove(script);
  EXPECT(ResolveCommand(L"tool").empty());
  SetEnvironmentVariableW(L"PATH", nullptr);
  EXPECT(ResolveCommand(L"app").empty());
  return spark::Finish();
}
