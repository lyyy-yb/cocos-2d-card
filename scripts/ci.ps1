# ==============================================================================
# CI 门禁（PowerShell 版）：与 scripts/ci.sh 是同一套门禁，跑法不同而已。
#
# 门禁清单（任务书 0a-3.5）：
#   1. 编译零告警   —— javac 出的 warning 一条都不许有
#   2. 全量测试     —— sim-core + config-loader + game-server（连真库的集成测试）
#   3. 确定性       —— 同 seed 必同结果（DeterminismTest，含在全量测试内）
#   4. 对拍正向     —— Java 与 TypeScript 的战报校验和逐场一致
#   5. 对拍负向     —— 故意改坏战报，校验脚本必须 FAIL（证明它不是在空跑）
#   6. 配置全表校验 —— 启动期 ConfigValidator 全量校验（覆盖在全量测试内）
#   7. 版本对齐     —— 三版本号规则（覆盖在全量测试内）
#
# 用法：
#   pwsh -File scripts/ci.ps1
#
# 前置条件：本机 MySQL 在跑。集成测试连真库，
# 连不上数据库时第 2 步会红——这是故意的。
#
# 注意（PowerShell 5.1 的坑）：原生命令往 stderr 写东西（java -version 就是）
# 在 ErrorActionPreference=Stop 下会被当成终止性错误。
# 所以原生命令一律走 Invoke-Native：期间把偏好放宽成 Continue，
# 成功与否只看退出码。
# ==============================================================================

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ServeDir = Join-Path $RepoRoot 'serve'
$script:Step = 0

function Step([string]$Title) {
    $script:Step++
    Write-Output ''
    Write-Output ('=' * 78)
    Write-Output "[CI][$script:Step] $Title"
    Write-Output ('=' * 78)
}

function Fail([string]$Message) {
    Write-Output ''
    Write-Output "[CI][FAIL] $Message"
    exit 1
}

function Invoke-Native([scriptblock]$Action, [string]$What) {
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        # 先收进变量再打印：直接管道给 Select-Object -First N 会把上游进程掐死，
        # 那个进程的退出码会变成 -1，看着像命令失败了，其实是被人掐的。
        $out = & $Action 2>&1
        $rc = $LASTEXITCODE
        if ($out) {
            $out | ForEach-Object { Write-Output $_ }
        }
        if ($rc -ne 0) {
            Fail "$What 失败（退出码 $rc）"
        }
    } finally {
        $ErrorActionPreference = $old
    }
}

function Invoke-NativeIn([scriptblock]$Action, [string]$What, [string]$WorkDir) {
    Push-Location $WorkDir
    try {
        Invoke-Native $Action $What
    } finally {
        Pop-Location
    }
}

if ([string]::IsNullOrWhiteSpace($env:JAVA_HOME)) {
    $fallback = 'C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot'
    if (Test-Path $fallback) {
        $env:JAVA_HOME = $fallback
    }
}
if ([string]::IsNullOrWhiteSpace($env:JAVA_HOME)) {
    Fail '没有 JAVA_HOME：请先设置 JDK 17'
}

$LogDir = Join-Path ([System.IO.Path]::GetTempPath()) 'sanguo-ci'
New-Item -ItemType Directory -Force -Path $LogDir -ErrorAction Stop | Out-Null
$TestLog = Join-Path $LogDir 'mvn-test.log'

Step '环境自检（JDK / Maven / Node）'
Invoke-Native { & (Join-Path $env:JAVA_HOME 'bin\java.exe') -version } 'java -version'
Invoke-Native { mvn -v } 'mvn -v'
Invoke-Native { node -v } 'node -v'
Write-Output "[CI] 仓库根目录：$RepoRoot"

Step '编译 + 全量测试（连真库的集成测试）'
$old = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
Push-Location $ServeDir
try {
    & mvn clean test -B 2>&1 | Tee-Object -FilePath $TestLog
    $rc = $LASTEXITCODE
} finally {
    Pop-Location
    $ErrorActionPreference = $old
}
if ($rc -ne 0) {
    Fail "mvn clean test 失败（退出码 $rc），日志：$TestLog"
}

Step '编译零告警（javac 的 warning 一条都不许有）'
$Warnings = Select-String -Path $TestLog -Pattern '\.java:\d+: warning'
if ($Warnings) {
    $Warnings | ForEach-Object { $_.Line }
    Fail '编译有告警，见上'
}
Write-Output '[CI] 编译零告警 OK'

Step '对拍正向：重新生成战报样例，Java 与 TypeScript 的校验和逐场一致'
Invoke-NativeIn { mvn -q -pl tools -am install '-DskipTests' } 'mvn install（tools 及其依赖）' $ServeDir
$DumpDir = Join-Path $ServeDir 'build'
$ConfigDir = Join-Path $RepoRoot 'shared-config'
# -D 开头的参数一定要加引号：PowerShell 会把没加引号的 -Dexec.mainClass=xxx 从点号处切开，
# 切出来的后半截会被 Maven 当成生命周期阶段。
Invoke-NativeIn { mvn -q -pl tools exec:java '-Dexec.mainClass=com.game.tools.BattleDumpMain' "-Dexec.args=$DumpDir $ConfigDir" } 'BattleDumpMain（生成对拍样例）' $ServeDir
Invoke-NativeIn { node serve/tools/verify-checksum.mjs serve/build/battle-report.json } 'verify-checksum.mjs（对拍正向）' $RepoRoot

Step '对拍负向：故意改坏战报，校验脚本必须 FAIL'
Invoke-NativeIn { node serve/tools/verify-negative.mjs } 'verify-negative.mjs（对拍负向）' $RepoRoot

Step 'proto 契约检查：禁 map / 必须是 proto3 / 契约文件完好'
Invoke-NativeIn { & 'C:\Program Files\Git\bin\bash.exe' (Join-Path $RepoRoot 'scripts\check-proto.sh') } 'check-proto.sh（proto 契约检查）' $RepoRoot

Step '导表幂等：重新导出 person/term，配置表不得有任何变化'
$ExcelDir = Join-Path $RepoRoot 'config-excel'
Invoke-NativeIn { mvn -q -pl config-pipeline exec:java '-Dexec.mainClass=com.game.pipeline.ExportMain' "-Dexec.args=$ExcelDir $ConfigDir" } 'ExportMain（导表）' $ServeDir
$Diff = & git -C $RepoRoot diff --exit-code -- shared-config 2>&1
if ($LASTEXITCODE -ne 0) {
    $Diff | ForEach-Object { Write-Output $_ }
    Fail '导表后配置表变了：导表必须幂等，且 shared-config 只能由导表产出'
}
Write-Output '[CI] 导表幂等 OK'

Write-Output ''
Write-Output ('=' * 78)
Write-Output '[CI] 全部门禁通过'
Write-Output '  1. 编译零告警   OK'
Write-Output '  2. 全量测试     OK'
Write-Output '  3. 确定性       OK（在全量测试内）'
Write-Output '  4. 对拍正向     OK'
Write-Output '  5. 对拍负向     OK'
Write-Output '  6. 配置全表校验 OK（在全量测试内）'
Write-Output '  7. 版本对齐     OK（在全量测试内）'
Write-Output ('=' * 78)
