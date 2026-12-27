# Windows x64, JDK 17, Ubuntu 24.04 under WSL. No system SDK or administrator rights required.
[CmdletBinding()]
param([string]$Jdk = 'C:\Program Files\Java\jdk-17')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$kit = Join-Path $root '.verify\android-tools'
$id = [guid]::NewGuid().ToString('N').Substring(0, 8)
$dist = Join-Path $kit "out\$id"
$jars = Join-Path $kit 'ubuntu\usr\share\java'
$platform = Join-Path $kit 'android-35.jar'
$java = Join-Path $Jdk 'bin\java.exe'
$signer = @('-Duser.language=en', '-cp', "$jars\apksigner-31.0.2.jar;$jars\apksig-0.9.jar", 'com.android.apksigner.ApkSignerTool')
function Get-LaticeFileDigest([string]$Path) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $file = [System.IO.File]::OpenRead($Path)
    try {
        return [BitConverter]::ToString($sha.ComputeHash($file)).Replace('-', '')
    } finally {
        $file.Dispose()
        $sha.Dispose()
    }
}
function Invoke-AndroidTool {
    param([string]$File, [string[]]$Options)
    & $File @Options
    if ($LASTEXITCODE -ne 0) { throw "Android build failed: $File (exit $LASTEXITCODE)" }
}
function Invoke-AndroidStage([string]$Stage) {
    Invoke-AndroidTool 'wsl.exe' @('-e', 'python3', 'scripts/package-android.py', $Stage, $id)
}

function Protect-LaticePackage {
    # Only the two child processes below see the random password. It is never a command-line argument.
    Add-Type -AssemblyName System.Security
    $dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'latice\signing'
    [void][IO.Directory]::CreateDirectory($dir)
    $store = Join-Path $dir 'app.latice.reader.p12'
    $secret = Join-Path $dir 'app.latice.reader.dpapi'
    $fresh = -not [IO.File]::Exists($store)
    if ($fresh -ne (-not [IO.File]::Exists($secret))) {
        throw 'Incomplete signing identity. Restore the existing key and protected password before rebuilding.'
    }
    if ($fresh -and (Test-Path -LiteralPath (Join-Path $root 'latice-Android.apk'))) {
        throw 'An APK already exists. Restore its original signing identity before making an update.'
    }
    if ($fresh) {
        $bytes = [byte[]]::new(32)
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    } else {
        $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($secret), $null, 'CurrentUser')
    }
    # Password is restricted to one process tree, never set in the user or machine environment.
    $prior = $env:LATICE_LOCAL_APK_PASS
    try {
        $env:LATICE_LOCAL_APK_PASS = [Convert]::ToBase64String($bytes)
        if ($fresh) {
            $blob = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')
            $pending = Join-Path $dir "latice-$id.dpapi"
            [IO.File]::WriteAllBytes($pending, $blob)
            Invoke-AndroidTool "$Jdk\bin\keytool.exe" @('-genkeypair', '-noprompt', '-storetype', 'PKCS12',
                '-keystore', $store, '-alias', 'latice', '-storepass:env', 'LATICE_LOCAL_APK_PASS',
                '-keyalg', 'RSA', '-keysize', '3072', '-sigalg', 'SHA256withRSA',
                '-validity', '12000', '-dname', 'CN=latice Personal Android')
            [IO.File]::Move($pending, $secret)
        }
        # Include v1 as well as v2 and v3 for compatibility. This does not change the manifest's min API 26.
        Invoke-AndroidTool $java ($signer + @('sign', '--ks', $store, '--ks-key-alias', 'latice',
            '--ks-pass', 'env:LATICE_LOCAL_APK_PASS', '--ks-type', 'PKCS12', '--min-sdk-version', '23',
            '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true',
            '--v4-signing-enabled', 'false', '--out', "$dist\signed.apk", "$dist\aligned.apk"))
    } finally {
        $env:LATICE_LOCAL_APK_PASS = $prior
        [Array]::Clear($bytes, 0, $bytes.Length)
    }
}

Push-Location -LiteralPath $root
try {
    if (-not [IO.File]::Exists($java)) { throw 'Set -Jdk to a JDK 17 directory.' }
    Invoke-AndroidStage 'resources'
    $sources = @(Get-ChildItem -Path 'android\src', "$dist\gen" -File -Filter '*.java' -Recurse | ForEach-Object { $_.FullName })
    Invoke-AndroidTool "$Jdk\bin\javac.exe" (@('-J-Duser.language=en', '-encoding', 'UTF-8', '--release', '8',
        '-classpath', $platform, '-d', "$dist\classes") + $sources)
    Invoke-AndroidTool "$Jdk\bin\jar.exe" @('--create', '--file', "$dist\classes.jar", '-C', "$dist\classes", '.')
    Invoke-AndroidTool $java @('-cp', "$kit\r8.jar", 'com.android.tools.r8.D8', '--release',
        '--min-api', '26', '--lib', $platform, '--output', $dist, "$dist\classes.jar")
    Invoke-AndroidStage 'assemble'
    Protect-LaticePackage
    $report = Invoke-AndroidTool $java ($signer + @('verify', '--verbose', '--print-certs', '--min-sdk-version', '23', "$dist\signed.apk"))
    $report | Where-Object { $_ -match '^Verified using|certificate SHA-256 digest' }
    foreach ($scheme in 'v1','v2','v3') {
        if (-not ($report -match "^Verified using $scheme scheme .*: true$")) { throw "Failed to verify $scheme" }
    }
    Invoke-AndroidTool $java ($signer + @('verify', "$dist\signed.apk"))
    Invoke-AndroidStage 'verify'
    $target = Join-Path $root 'latice-Android.apk'
    Copy-Item -LiteralPath "$dist\signed.apk" -Destination $target -Force
    if ((Get-LaticeFileDigest $target) -ne (Get-LaticeFileDigest "$dist\signed.apk")) {
        throw 'APK copy mismatch'
    }
    Write-Host ('latice-Android.apk SHA-256  ' + (Get-LaticeFileDigest $target))
} finally {
    Pop-Location
}
