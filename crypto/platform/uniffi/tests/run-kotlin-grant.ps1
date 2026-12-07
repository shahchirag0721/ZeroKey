param(
    [Parameter(Mandatory)] [string] $OutputDirectory,
    [Parameter(Mandatory)] [string] $PublicFrame
)

$ErrorActionPreference = 'Stop'
$out = (Resolve-Path -LiteralPath $OutputDirectory).Path
$fixture = (Resolve-Path -LiteralPath $PublicFrame).Path
$cache = Join-Path $env:USERPROFILE '.gradle/caches/modules-2/files-2.1'
$java = (Get-Command java.exe).Source

function Find-CachedJar($group, $name, $version) {
    $jar = Get-ChildItem -LiteralPath (Join-Path $cache "$group/$name/$version") -File -Recurse -Filter "$name-$version.jar" |
        Select-Object -First 1
    if (!$jar) { throw "Missing cached Gradle dependency $group/$name/$version" }
    return $jar.FullName
}

$stdlib = Find-CachedJar 'org.jetbrains.kotlin' 'kotlin-stdlib' '2.2.10'
$annotations = Find-CachedJar 'org.jetbrains' 'annotations' '23.0.0'
$jna = (Get-ChildItem -LiteralPath (Join-Path $env:USERPROFILE '.gradle/wrapper/dists/gradle-9.3.1-bin') -Recurse -File -Filter 'jna-5.17.0.jar' | Select-Object -First 1).FullName
if (!$jna) { throw 'Missing Gradle 9.3.1 JNA 5.17.0' }
$compilerClasspath = @(
    (Find-CachedJar 'org.jetbrains.kotlin' 'kotlin-compiler-embeddable' '2.2.10'),
    $stdlib,
    (Find-CachedJar 'org.jetbrains.kotlin' 'kotlin-script-runtime' '2.2.10'),
    (Find-CachedJar 'org.jetbrains.kotlin' 'kotlin-reflect' '1.6.10'),
    (Find-CachedJar 'org.jetbrains.kotlin' 'kotlin-daemon-embeddable' '2.2.10'),
    (Find-CachedJar 'org.jetbrains.kotlinx' 'kotlinx-coroutines-core-jvm' '1.8.0'),
    $annotations
) -join ';'
$runtimeClasspath = @($stdlib, $annotations, $jna) -join ';'
$generated = (Get-ChildItem -LiteralPath (Join-Path $out 'bindings') -Recurse -File -Filter 'zerokey_sdk_uniffi.kt' | Select-Object -First 1).FullName
if (!$generated) { throw 'Missing generated Kotlin binding' }
$dll = (Resolve-Path -LiteralPath (Join-Path $out 'windows-binding/zerokey_sdk_uniffi.dll')).Path
$temp = (New-Item -ItemType Directory -Force -Path (Join-Path $out 'java-temp')).FullName
$compiled = Join-Path $out 'grant-signature-kotlin-smoke.jar'

& $java '-Xmx256m' "-Djava.io.tmpdir=$temp" -cp $compilerClasspath org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -jvm-target 17 -classpath $runtimeClasspath -d $compiled $generated (Join-Path $PSScriptRoot 'GrantSignatureSmoke.kt')
if ($LASTEXITCODE) { throw "Kotlin compiler returned $LASTEXITCODE" }
& $java '-Xmx128m' "-Djava.io.tmpdir=$temp" "-Djna.tmpdir=$temp" "-Duniffi.component.zerokey_sdk_uniffi.libraryOverride=$dll" -cp "$compiled;$runtimeClasspath" GrantSignatureSmokeKt $fixture
if ($LASTEXITCODE) { throw "Kotlin/JVM fixture returned $LASTEXITCODE" }
