# latice 平板安装。Windows PowerShell 5.1 或 PowerShell 7，仅使用系统 .NET Framework 编译本地助手。
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [string]$Hdc,
    [string]$Hap
)
$ErrorActionPreference = 'Stop'

$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw '未找到 .NET Framework 编译器，请在 Windows x64 电脑上双击安装助手，或直接使用华为 DevEco Studio。'
}
if (-not $Hdc) { $Hdc = (Get-Command 'hdc.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
if ($Hdc) { $Hdc = (Resolve-Path -LiteralPath $Hdc).Path } else { $Hdc = '-' }
if ($Hap) { $Hap = (Resolve-Path -LiteralPath $Hap).Path } else { $Hap = '-' }
$mode = if ($CheckOnly) { '--check' } else { '--install' }
$tool = Join-Path ([IO.Path]::GetTempPath()) ('latice-huawei-' + [Guid]::NewGuid().ToString('N') + '.exe')
try {
    $source = Join-Path $PSScriptRoot 'InstallAssistant.cs'
    & $compiler /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 "/out:$tool" /r:System.Web.Extensions.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll $source
    if ($LASTEXITCODE -ne 0) { throw '无法编译本地检查助手。' }
    & $tool $mode $PSScriptRoot $Hap $Hdc
    if ($LASTEXITCODE -eq 2) { Write-Host '已取消。' }
    elseif ($LASTEXITCODE -ne 0) { throw '请根据上方信息检查签名包、工具和设备。' }
} finally {
    if (Test-Path -LiteralPath $tool -PathType Leaf) { Remove-Item -LiteralPath $tool }
}
