# Markdown Görüntüleyici'nin yazma yardımcısı.
# Tarayıcı her kayıtta başlatır, tek bir ileti gönderir: { path, base64 }. Yanıt: { ok } ya da { ok, code, detail }.
# Yalnızca var olan .md / .markdown dosyasının üzerine yazar; dosya oluşturmaz, silmez, çalıştırmaz.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Read-Bytes([int]$count) {
  $buffer = New-Object byte[] $count
  $have = 0
  while ($have -lt $count) {
    $n = $stdin.Read($buffer, $have, $count - $have)
    if ($n -le 0) { throw 'ileti yarım kaldı' }
    $have += $n
  }
  return , $buffer
}

function Send-Reply($reply) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($json.Serialize($reply))
  $stdout.Write([BitConverter]::GetBytes([int]$bytes.Length), 0, 4)
  $stdout.Write($bytes, 0, $bytes.Length)
  $stdout.Flush()
}

function Test-Target([string]$path) {
  if ($path -notmatch '^([A-Za-z]:\\|\\\\[^\\?.])' -or $path.IndexOf(':', 2) -ge 0) { return $false }
  # "..", sondaki boşluk ya da nokta gibi, başka bir dosyaya götürebilecek yazımlar kabul edilmez.
  try { if ([IO.Path]::GetFullPath($path) -ne $path) { return $false } } catch { return $false }
  return ([IO.Path]::GetExtension($path) -in '.md', '.markdown') -and [IO.File]::Exists($path)
}

function Open-Target([string]$path) {
  for ($attempt = 0; ; $attempt++) {
    try { return [IO.File]::Open($path, 'Open', 'ReadWrite', 'Read') }
    catch {
      # Virüs tarayıcısı ya da eşitleme programı dosyayı kısa süre kilitleyebilir.
      if ((Get-Code $_.Exception) -ne 'locked' -or $attempt -ge 4) { throw }
      Start-Sleep -Milliseconds 250
    }
  }
}

function Get-Code($exception) {
  $base = $exception.GetBaseException()
  if ($base -is [UnauthorizedAccessException]) { return 'denied' }
  switch ($base.HResult -band 0xFFFF) {
    32 { return 'locked' }
    33 { return 'locked' }
    39 { return 'full' }
    112 { return 'full' }
  }
  return 'failed'
}

function Write-Target([string]$path, [byte[]]$content) {
  $file = Open-Target $path
  try {
    $old = New-Object byte[] $file.Length
    $have = 0
    while ($have -lt $old.Length) {
      $n = $file.Read($old, $have, $old.Length - $have)
      if ($n -le 0) { throw 'dosya okunamadı' }
      $have += $n
    }
    try {
      # Yer yoksa burada, içerik daha değişmeden anlaşılır.
      if ($content.Length -gt $old.Length) { $file.SetLength($content.Length) }
      $file.Position = 0
      $file.Write($content, 0, $content.Length)
      $file.SetLength($content.Length)
      $file.Flush($true)
    }
    catch {
      $failure = $_
      try {
        $file.Position = 0
        $file.Write($old, 0, $old.Length)
        $file.SetLength($old.Length)
        $file.Flush($true)
      }
      catch { }
      throw $failure
    }
  }
  finally { $file.Dispose() }
}

Add-Type -AssemblyName System.Web.Extensions
$json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$json.MaxJsonLength = [int]::MaxValue
try {
  $length = [BitConverter]::ToInt32((Read-Bytes 4), 0)
  if ($length -le 0 -or $length -gt 100MB) { throw 'ileti boyu geçersiz' }
  $message = $json.DeserializeObject([Text.Encoding]::UTF8.GetString((Read-Bytes $length)))
  if (-not (Test-Target $message['path'])) { Send-Reply @{ ok = $false; code = 'path' } }
  else {
    Write-Target $message['path'] ([Convert]::FromBase64String($message['base64']))
    Send-Reply @{ ok = $true }
  }
}
catch {
  Send-Reply @{ ok = $false; code = (Get-Code $_.Exception); detail = $_.Exception.GetBaseException().Message }
}
