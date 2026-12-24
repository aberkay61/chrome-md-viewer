# Yazma yardımcısını yalnızca bu Windows kullanıcısı için kurar ya da kaldırır. Yönetici izni gerekmez.
param(
  [switch]$Kaldir,
  # Aşağıdakiler testler içindir.
  [string]$Eklenti = (Join-Path (Split-Path $PSScriptRoot) 'dist'),
  [string]$Hedef = (Join-Path $env:LOCALAPPDATA 'MarkdownGoruntuleyici'),
  [string]$Ad = 'com.mdgoruntuleyici.yaz',
  [string[]]$Tarayici = @('Google\Chrome', 'Microsoft\Edge')
)
$ErrorActionPreference = 'Stop'
$files = 'yaz.cmd', 'yaz.ps1', 'baglanti.json'
$keys = $Tarayici | ForEach-Object { "HKCU:\Software\$_\NativeMessagingHosts\$Ad" }

if ($Kaldir) {
  foreach ($key in $keys) { if (Test-Path $key) { Remove-Item $key } }
  foreach ($file in $files) {
    $path = Join-Path $Hedef $file
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
  }
  if ((Test-Path -LiteralPath $Hedef) -and -not (Get-ChildItem -LiteralPath $Hedef -Force)) { Remove-Item -LiteralPath $Hedef }
  'Kaldırıldı. İndirilenler dışındaki dosyalar kaydedilirken yine bir kez seçmen istenecek.'
  exit 0
}

if (-not (Test-Path -LiteralPath (Join-Path $Eklenti 'manifest.json'))) {
  "Eklenti bulunamadı: $Eklenti"
  "Bu dosyayı eklentinin klasöründen (yardimci) çalıştır."
  exit 1
}
# Paketlenmemiş eklentinin kimliği, klasörünün yolundan hesaplanır.
$folder = (Get-Item -LiteralPath $Eklenti).FullName.TrimEnd('\')
$folder = $folder.Substring(0, 1).ToUpperInvariant() + $folder.Substring(1)
$hash = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::Unicode.GetBytes($folder))
$id = -join ($hash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })

$null = New-Item -ItemType Directory -Force -Path $Hedef
foreach ($file in 'yaz.cmd', 'yaz.ps1') { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $Hedef -Force }
$manifest = [ordered]@{
  name = $Ad
  description = 'Markdown Görüntüleyici: açık olan .md dosyasının üzerine yazar'
  path = Join-Path $Hedef 'yaz.cmd'
  type = 'stdio'
  allowed_origins = @("chrome-extension://$id/")
} | ConvertTo-Json
$manifestPath = Join-Path $Hedef 'baglanti.json'
[IO.File]::WriteAllText($manifestPath, $manifest, (New-Object Text.UTF8Encoding $false))
foreach ($key in $keys) {
  $null = New-Item -Path $key -Force
  Set-Item -Path $key -Value $manifestPath
}
'Kuruldu. Artık "Üstüne kaydet" hangi klasörde olursa olsun sormadan yazar.'
'Son adım: tarayıcının eklentiler sayfasında eklentinin yenile düğmesine bas, açık .md sekmelerini yenile.'
"Eklenti klasörü: $folder"
