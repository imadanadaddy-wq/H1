# VCW 새 PC 설치 (형 2026-12-17: 빈 PC에 Violet · 에이전트 · 헬퍼와 그것들에 필요한 파일 전부)
# INSTALL.cmd가 관리자 권한으로 이 파일을 돌려요. 다시 돌려도 돼요 (깔린 것은 건너뛰고, 에이전트 로그인 · 기록은 그대로 둬요).
# 받은 설치 파일은 서명이 맞아야(그 회사 인증서) 깔아요. 바탕은 V1 때 쓰던 setup.cmd.
$ErrorActionPreference = 'Stop'
$Server = '__VCW_SERVER__'
$Pc = '__PC__'
$Kit = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Join-Path $env:USERPROFILE 'VCW'
$Dl = Join-Path $Root 'downloads'
$LogPath = Join-Path $Kit 'setup-log.txt'
$PyDir = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312'
$CW = 'https://raw.githubusercontent.com/imadanadaddy-wq/CW/main/installers/'   # V1 때 올린 설치 파일 (예비 주소)
$InstallTimeoutMinutes = 10

# 프로그램: 공식 주소 먼저, 안 되면 예비 주소. Interactive = 조용한 설치 옵션을 몰라서 창을 띄움 (직접 눌러 설치)
$Packages = @(
  @{ Name = 'Visual C++ 2013 (x64)'; File = 'vcredist_2013_x64.exe'; Installed = @('Microsoft Visual C++ 2013 Redistributable (x64)*')
     Urls = @('https://aka.ms/highdpimfc2013x64enu', ($CW + 'vcredist_2013_x64.exe')); Signer = 'Microsoft Corporation'; Args = '/install /quiet /norestart'; Ok = @(0, 3010, 1641, 1638) },
  @{ Name = 'Visual C++ 2015-2022 (x64)'; File = 'VC_redist.x64.exe'; Installed = @('Microsoft Visual C++ 2015-20* Redistributable (x64)*', 'Microsoft Visual C++ v14 Redistributable (x64)*')
     Urls = @('https://aka.ms/vs/17/release/vc_redist.x64.exe', ($CW + 'VC_redist.x64.exe')); Signer = 'Microsoft Corporation'; Args = '/install /quiet /norestart'; Ok = @(0, 3010, 1641, 1638) },
  @{ Name = 'Nexon Launcher'; File = 'NexonLauncherSetup.exe'; Installed = @('Nexon Launcher')
     Urls = @("$Server/dl/NexonLauncherSetup.exe", ($CW + 'NexonLauncherSetup.exe')); Signer = 'NEXON Korea Corporation'; Args = '/S'; Ok = @(0) },
  @{ Name = 'FixPing'; File = 'FixPingSetup.exe'; Installed = @('FixPing*')
     Urls = @('https://fixping.com/download/FixPingSetup.exe', ($CW + 'FixPingSetup.exe')); Signer = 'Kinasov Anton Vladimirovich'; Args = '/S'; Ok = @(0) },
  @{ Name = 'Discord'; File = 'DiscordSetup.exe'; Installed = @('Discord')
     Urls = @('https://discord.com/api/downloads/distributions/app/installers/latest?channel=stable&platform=win&arch=x64'); Signer = 'Discord Inc.'; Args = '-s'; Ok = @(0) },
  @{ Name = '리모트티'; File = 'RemoteT_install.exe'; Installed = @('리모트T*', '*RemoteT*')
     Urls = @("$Server/dl/RemoteT_install.exe"); Signer = 'Tsoft'; Interactive = $true }
)
# 받아서 풀기만 하는 파일 (VCW DOWNLOAD 탭과 같은 파일)
$Files = @(
  @{ Name = 'Violet 런처'; Url = "$Server/dl/battlement.zip"; To = 'violet'; Shortcut = 'Violet' },
  @{ Name = 'MapleTile'; Url = "$Server/dl/MapleTile.zip"; To = 'MapleTile' },
  @{ Name = '24122024 (보안 프로그램)'; Url = "$Server/dl/24122024.rar"; To = '24122024' }
)

$results = New-Object System.Collections.ArrayList
function Log([string]$Text) {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Text
  Write-Host $line
  Add-Content -LiteralPath $LogPath -Value $line -Encoding UTF8
}
function Result([string]$Name, [string]$Status, [string]$Detail) { Log ('{0}  {1}  {2}' -f $Status, $Name, $Detail); [void]$results.Add([pscustomobject]@{ Name = $Name; Status = $Status; Detail = $Detail }) }

function Test-Installer([string]$Path, [string]$Signer) {
  $st = [System.IO.File]::OpenRead($Path); $b = New-Object byte[] 2; try { $n = $st.Read($b, 0, 2) } finally { $st.Dispose() }
  if ($n -ne 2 -or $b[0] -ne 0x4D -or $b[1] -ne 0x5A) { return '실행 파일이 아님 (웹 페이지가 왔을 수 있음)' }
  $sig = Get-AuthenticodeSignature -LiteralPath $Path
  if ($sig.Status -ne 'Valid') { return "서명 상태 $($sig.Status)" }
  if ($sig.SignerCertificate.Subject.IndexOf($Signer, [StringComparison]::OrdinalIgnoreCase) -lt 0) { return "다른 회사 서명: $($sig.SignerCertificate.Subject)" }
  return $null
}
function Get-Installed([string[]]$Patterns) {
  $keys = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
  $all = Get-ItemProperty -Path $keys -ErrorAction SilentlyContinue
  foreach ($p in $Patterns) { $e = $all | Where-Object { $_.DisplayName -like $p } | Select-Object -First 1; if ($e) { return ('' + $e.DisplayName) } }
  return $null
}
function Get-File([string[]]$Urls, [string]$Target, [string]$Signer) {
  foreach ($u in $Urls) {
    try {
      Log "받기  $u"
      $c = New-Object System.Net.WebClient
      $c.Headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
      $c.DownloadFile($u, "$Target.part"); $c.Dispose()
      if ($Signer) { $why = Test-Installer "$Target.part" $Signer; if ($why) { Remove-Item -LiteralPath "$Target.part" -Force; Log "버림  $why"; continue } }
      Move-Item -LiteralPath "$Target.part" -Destination $Target -Force
      return $Target
    } catch { Log ("안 됨  " + $_.Exception.Message) }
  }
  return $null
}

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
New-Item -ItemType Directory -Force -Path $Root, $Dl | Out-Null
Log "=== VCW 설치 시작 · PC $Pc · $Server ==="

# 1) 프로그램
$later = @()
foreach ($p in $Packages) {
  $have = Get-Installed $p.Installed
  if ($have) { Result $p.Name 'OK' "이미 깔림 ($have)"; continue }
  $f = Join-Path $Dl $p.File
  if (-not ((Test-Path -LiteralPath $f) -and -not (Test-Installer $f $p.Signer))) { $f = Get-File $p.Urls $f $p.Signer }
  if (-not $f) { Result $p.Name 'FAILED' '받지 못함'; continue }
  if ($p.Interactive) { $later += $p; Result $p.Name 'LATER' '마지막에 설치 창을 띄워요 (직접 눌러 설치)'; continue }
  try {
    $proc = Start-Process -FilePath $f -ArgumentList $p.Args -WorkingDirectory $Dl -PassThru
    $null = $proc.Handle
    if (-not $proc.WaitForExit($InstallTimeoutMinutes * 60000)) { Result $p.Name 'FAILED' "$InstallTimeoutMinutes분 넘게 안 끝남 (그대로 두고 넘어감)"; continue }
    if ($p.Ok -contains $proc.ExitCode) { Result $p.Name 'OK' ("설치 (종료 코드 " + $proc.ExitCode + ")") } else { Result $p.Name 'FAILED' ("종료 코드 " + $proc.ExitCode) }
  } catch { Result $p.Name 'FAILED' $_.Exception.Message }
}

# 2) 파일 (Violet 런처 등): 받아서 VCW 폴더에 풀어요
foreach ($x in $Files) {
  $to = Join-Path $Root $x.To
  if ((Test-Path -LiteralPath $to) -and (Get-ChildItem -LiteralPath $to -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 1)) { Result $x.Name 'OK' "이미 있음 ($to)"; continue }
  $name = [IO.Path]::GetFileName(($x.Url -split '\?')[0])
  $f = Get-File @($x.Url) (Join-Path $Dl $name) $null
  if (-not $f) { Result $x.Name 'FAILED' '받지 못함'; continue }
  try {
    New-Item -ItemType Directory -Force -Path $to | Out-Null
    if ($name -like '*.zip') { Expand-Archive -LiteralPath $f -DestinationPath $to -Force }
    else { & tar.exe -xf $f -C $to; if ($LASTEXITCODE -ne 0) { throw "풀지 못함 (WinRAR로 직접 풀어 주세요: $f)" } }
    $detail = "풀었음 ($to)"
    if ($x.Shortcut) {
      $exe = Get-ChildItem -LiteralPath $to -Recurse -Filter '*.exe' | Select-Object -First 1
      if ($exe) {
        $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) ($x.Shortcut + '.lnk')))
        $lnk.TargetPath = $exe.FullName; $lnk.WorkingDirectory = $exe.DirectoryName; $lnk.Save()
        $detail += ", 바탕화면 바로가기 '" + $x.Shortcut + "'"
      }
    }
    Result $x.Name 'OK' $detail
  } catch { Result $x.Name 'FAILED' $_.Exception.Message }
}

# 3) Python 3.12 (이 사용자에게만, 관리자 필요 없음) + 브라우저 도구 + Firefox
if (-not (Test-Path (Join-Path $PyDir 'pythonw.exe'))) {
  $f = $null
  foreach ($v in '3.12.10', '3.12.9', '3.12.8') { if (-not $f) { $f = Get-File @("https://www.python.org/ftp/python/$v/python-$v-amd64.exe") (Join-Path $Dl 'python312.exe') 'Python Software Foundation' } }
  if ($f) {
    $proc = Start-Process -FilePath $f -ArgumentList '/quiet InstallAllUsers=0 PrependPath=1 Include_launcher=0 Include_test=0 Include_doc=0 Shortcuts=0' -PassThru -Wait
    if (Test-Path (Join-Path $PyDir 'pythonw.exe')) { Result 'Python 3.12' 'OK' '설치' } else { Result 'Python 3.12' 'FAILED' ("종료 코드 " + $proc.ExitCode) }
  } else { Result 'Python 3.12' 'FAILED' '받지 못함' }
} else { Result 'Python 3.12' 'OK' '이미 깔림' }
$py = Join-Path $PyDir 'python.exe'
if (Test-Path $py) {
  & $py -m pip install --quiet --disable-pip-version-check playwright
  if ($LASTEXITCODE -eq 0) { Result '브라우저 도구 (playwright)' 'OK' '' } else { Result '브라우저 도구 (playwright)' 'FAILED' "pip 종료 코드 $LASTEXITCODE" }
  & $py -m playwright install firefox
  if ($LASTEXITCODE -eq 0) { Result 'Firefox (에이전트용)' 'OK' '' } else { Result 'Firefox (에이전트용)' 'FAILED' "종료 코드 $LASTEXITCODE" }
}

# 4) 에이전트 · 헬퍼: VCW 폴더로 복사 (firefox-profile · 기록은 그대로). 예전 V1 에이전트의 Violet 로그인이 있으면 가져와요
foreach ($d in 'agent', 'helper') {
  $src = Join-Path $Kit $d; $dst = Join-Path $Root $d
  New-Item -ItemType Directory -Force -Path $dst | Out-Null
  Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force
}
$prof = Join-Path $Root 'agent\firefox-profile'
if (-not (Test-Path $prof)) {
  $old = Get-ChildItem -Path (Join-Path $env:USERPROFILE 'Downloads'), (Join-Path $env:USERPROFILE 'Desktop'), (Join-Path $env:USERPROFILE 'Documents') -Directory -Recurse -Depth 4 -Filter 'firefox-profile' -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.Parent.FullName 'violet_read.py') } | Select-Object -First 1
  if ($old) { Copy-Item -LiteralPath $old.FullName -Destination $prof -Recurse -Force; Remove-Item -LiteralPath (Join-Path $prof 'parent.lock') -Force -ErrorAction SilentlyContinue; Result 'Violet 로그인 (예전 에이전트)' 'OK' ("가져옴: " + $old.FullName) }
}
Result '에이전트 · 헬퍼' 'OK' "$Root\agent, $Root\helper"

# 5) Claude Code (헬퍼의 서포터, 문제가 있을 때만 깨어남)
$claude = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
if ((Test-Path $claude) -or (Get-Command claude -ErrorAction SilentlyContinue)) { Result 'Claude Code' 'OK' '이미 깔림' }
else {
  try { & ([scriptblock]::Create((Invoke-RestMethod -UseBasicParsing 'https://claude.ai/install.ps1'))); if (Test-Path $claude) { Result 'Claude Code' 'OK' '설치 (로그인은 직접 한 번)' } else { Result 'Claude Code' 'FAILED' '설치 뒤 claude.exe가 안 보임' } }
  catch { Result 'Claude Code' 'FAILED' $_.Exception.Message }
}

# 6) Windows가 켜질 때 헬퍼가 시작 (헬퍼가 에이전트를 켜고, 꺼지면 다시 켜요)
try {
  $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'VCW helper.lnk'))
  $lnk.TargetPath = Join-Path $PyDir 'pythonw.exe'; $lnk.Arguments = '"' + (Join-Path $Root 'helper\helper_watch.py') + '"'; $lnk.WorkingDirectory = Join-Path $Root 'helper'; $lnk.Save()
  Result '시작 프로그램' 'OK' 'VCW helper'
} catch { Result '시작 프로그램' 'FAILED' $_.Exception.Message }

foreach ($p in $later) { try { Start-Process -FilePath (Join-Path $Dl $p.File) | Out-Null; Log ("설치 창을 띄웠어요: " + $p.Name) } catch { Log ("설치 창을 못 띄움: " + $p.Name + " " + $_.Exception.Message) } }

Log '--- 결과 ---'
foreach ($r in $results) { Log ('{0,-7} {1}  {2}' -f $r.Status, $r.Name, $r.Detail) }
Log '--- 남은 일 (직접) ---'
Log '1. Nexon 런처에 로그인하고 메이플스토리 클래식 월드를 설치'
Log "2. 바탕화면 'Violet'을 켜고 로그인, 이 컴퓨터 이름을 $Pc 으로"
Log '3. 잠시 뒤 뜨는 에이전트 Firefox 창에서 game.violet.cx 로그인 (한 번)'
Log '4. 명령 창(cmd)에서 claude 를 한 번 실행해 로그인 (서포터용, 안 해도 에이전트는 돌아요)'
Log "5. VCW PC 탭의 PC $Pc 에서 에이전트 · 헬퍼가 초록인지 확인"
Log "기록: $LogPath"
$failed = @($results | Where-Object { $_.Status -eq 'FAILED' }).Count
try { Read-Host '끝. 엔터를 누르면 이 창이 닫혀요' | Out-Null } catch { }
if ($failed) { exit 1 }
exit 0
