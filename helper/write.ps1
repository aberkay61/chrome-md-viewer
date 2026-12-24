# Save helper of the Markdown Viewer extension.
# The browser starts it on every save and sends one message: { path, base64 }. Reply: { ok } or { ok, code, detail }.
# It only overwrites existing .md / .markdown files. It never creates, deletes or runs a file.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Read-Bytes([int]$count) {
  $buffer = New-Object byte[] $count
  $have = 0
  while ($have -lt $count) {
    $n = $stdin.Read($buffer, $have, $count - $have)
    if ($n -le 0) { throw 'incomplete message' }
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
  # Spellings that could lead to another file, such as ".." or a trailing space or dot, are refused.
  try { if ([IO.Path]::GetFullPath($path) -ne $path) { return $false } } catch { return $false }
  return ([IO.Path]::GetExtension($path) -in '.md', '.markdown') -and [IO.File]::Exists($path)
}

function Open-Target([string]$path) {
  for ($attempt = 0; ; $attempt++) {
    try { return [IO.File]::Open($path, 'Open', 'ReadWrite', 'Read') }
    catch {
      # An antivirus or sync program may lock the file for a moment.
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
      if ($n -le 0) { throw 'could not read the file' }
      $have += $n
    }
    try {
      # If the disk is full, this fails before any content is changed.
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
  if ($length -le 0 -or $length -gt 100MB) { throw 'invalid message size' }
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
