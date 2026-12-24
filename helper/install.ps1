# Installs or removes the save helper, only for the current Windows user. No administrator rights needed.
param(
  [switch]$Remove,
  # The options below are for tests.
  [string]$Extension = (Join-Path (Split-Path $PSScriptRoot) 'dist'),
  [string]$Target = (Join-Path $env:LOCALAPPDATA 'MarkdownViewerHelper'),
  [string]$HostName = 'com.aberkay61.markdown_viewer',
  [string[]]$Browsers = @('Google\Chrome', 'Microsoft\Edge'),
  [string]$Language = (Get-UICulture).TwoLetterISOLanguageName
)
$ErrorActionPreference = 'Stop'
$files = 'write.cmd', 'write.ps1', 'host.json'
$keys = $Browsers | ForEach-Object { "HKCU:\Software\$_\NativeMessagingHosts\$HostName" }

function Get-Message([string]$english, [string]$turkish) {
  if ($Language -eq 'tr') { $turkish } else { $english }
}

if ($Remove) {
  foreach ($key in $keys) { if (Test-Path $key) { Remove-Item $key } }
  foreach ($file in $files) {
    $path = Join-Path $Target $file
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
  }
  if ((Test-Path -LiteralPath $Target) -and -not (Get-ChildItem -LiteralPath $Target -Force)) { Remove-Item -LiteralPath $Target }
  Get-Message 'Removed. For files outside Downloads, you will be asked to choose the file once again when saving.' 'Kaldırıldı. İndirilenler dışındaki dosyalar kaydedilirken yine bir kez seçmen istenecek.'
  exit 0
}

if (-not (Test-Path -LiteralPath (Join-Path $Extension 'manifest.json'))) {
  Get-Message "Extension not found: $Extension" "Eklenti bulunamadı: $Extension"
  Get-Message "Run this file from the extension's own folder (helper)." 'Bu dosyayı eklentinin kendi klasöründen (helper) çalıştır.'
  exit 1
}
# The browser derives the ID of an unpacked extension from its folder path.
$folder = (Get-Item -LiteralPath $Extension).FullName.TrimEnd('\')
$folder = $folder.Substring(0, 1).ToUpperInvariant() + $folder.Substring(1)
$hash = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::Unicode.GetBytes($folder))
$id = -join ($hash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })

$null = New-Item -ItemType Directory -Force -Path $Target
foreach ($file in 'write.cmd', 'write.ps1') { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $Target -Force }
$manifest = [ordered]@{
  name = $HostName
  description = 'Markdown Viewer: overwrites the open .md file'
  path = Join-Path $Target 'write.cmd'
  type = 'stdio'
  allowed_origins = @("chrome-extension://$id/")
} | ConvertTo-Json
$manifestPath = Join-Path $Target 'host.json'
[IO.File]::WriteAllText($manifestPath, $manifest, (New-Object Text.UTF8Encoding $false))
foreach ($key in $keys) {
  $null = New-Item -Path $key -Force
  Set-Item -Path $key -Value $manifestPath
}
Get-Message 'Installed. "Save" now works in every folder without asking.' 'Kuruldu. Artık "Üstüne kaydet" hangi klasörde olursa olsun sormadan yazar.'
Get-Message "Last step: click the reload button of the extension on the browser's extensions page, then reload open .md tabs." 'Son adım: tarayıcının uzantılar sayfasında eklentinin yenile düğmesine bas, açık .md sekmelerini yenile.'
Get-Message "Extension folder: $folder" "Eklenti klasörü: $folder"
