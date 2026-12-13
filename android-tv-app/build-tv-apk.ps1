$ErrorActionPreference = "Stop"

$projectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$appDir = $PSScriptRoot
$sdkDir = Join-Path $projectRoot ".android-sdk"
$jdkDir = (Get-ChildItem "C:\Program Files\Microsoft\jdk-17*" -Directory | Select-Object -First 1).FullName

if (-not $jdkDir) { throw "OpenJDK 17 not found in C:\Program Files\Microsoft\jdk-17*" }

$env:JAVA_HOME = $jdkDir
$env:PATH = "$jdkDir\bin;$env:PATH"

$buildTools = Join-Path $sdkDir "build-tools\34.0.0"
$androidJar = Join-Path $sdkDir "platforms\android-34\android.jar"
$aapt2 = Join-Path $buildTools "aapt2.exe"
$d8 = Join-Path $buildTools "d8.bat"
$zipalign = Join-Path $buildTools "zipalign.exe"
$apksigner = Join-Path $buildTools "apksigner.bat"

$buildDir = Join-Path $appDir "build"
$compiledResDir = Join-Path $buildDir "compiled_res"
$genDir = Join-Path $buildDir "gen"
$objDir = Join-Path $buildDir "obj"
$dexDir = Join-Path $buildDir "dex"
$outApk = Join-Path $projectRoot "installer\SeedWave-TV.apk"

Remove-Item -Recurse -Force $buildDir -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $compiledResDir, $genDir, $objDir, $dexDir | Out-Null

Write-Host "[1/6] Compiling TV resources with aapt2..."
& $aapt2 compile --dir (Join-Path $appDir "res") -o (Join-Path $compiledResDir "res.zip")

Write-Host "[2/6] Linking TV APK resources..."
$unalignedApk = Join-Path $buildDir "unaligned-tv.apk"
& $aapt2 link -I $androidJar `
  --manifest (Join-Path $appDir "AndroidManifest.xml") `
  --java $genDir `
  -o $unalignedApk `
  (Join-Path $compiledResDir "res.zip")

Write-Host "[3/6] Compiling TV Java sources..."
$javaFiles = @(Get-ChildItem -Recurse -Path (Join-Path $appDir "src"), $genDir -Filter "*.java" | ForEach-Object { $_.FullName })
& "$jdkDir\bin\javac.exe" -encoding UTF-8 -source 11 -target 11 -classpath $androidJar -d $objDir $javaFiles

Write-Host "[4/6] Converting bytecode to DEX..."
$classFiles = @(Get-ChildItem -Recurse -Path $objDir -Filter "*.class" | ForEach-Object { $_.FullName })
& $d8 --lib $androidJar --output $dexDir $classFiles

Write-Host "[5/6] Packaging classes.dex into TV APK..."
$jarExe = Join-Path $jdkDir "bin\jar.exe"
Push-Location $dexDir
& $jarExe uf $unalignedApk "classes.dex"
Pop-Location

$alignedApk = Join-Path $buildDir "aligned-tv.apk"
& $zipalign -f -p 4 $unalignedApk $alignedApk

Write-Host "[6/6] Signing SeedWave-TV.apk..."
$keystore = Join-Path $projectRoot "android-app\seedwave-release.jks"
if (-not (Test-Path $keystore)) {
  & "$jdkDir\bin\keytool.exe" -genkeypair -v `
    -keystore $keystore `
    -storepass seedwave123 `
    -keypass seedwave123 `
    -alias seedwave `
    -keyalg RSA -keysize 2048 -validity 10000 `
    -dname "CN=SeedWave, OU=Music, O=SeedWave, L=Home, S=Home, C=RU"
}

& $apksigner sign `
  --ks $keystore `
  --ks-key-alias seedwave `
  --ks-pass pass:seedwave123 `
  --key-pass pass:seedwave123 `
  --out $outApk `
  $alignedApk

& $apksigner verify --verbose $outApk
Write-Host "SUCCESS! Signed TV APK ready at: $outApk"
