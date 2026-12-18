param(
  [int]$Port = 0,
  [ValidateSet('all', 'unit', 'e2e')]
  [string]$Suite = 'all'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

$edgeCandidates = @(
  'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
)
$edge = $edgeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) {
  Write-Error 'Microsoft Edge (msedge.exe) was not found.'
  exit 1
}

$tcp = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
$tcp.Start()
$boundPort = ([System.Net.IPEndPoint]$tcp.LocalEndpoint).Port

$serverJob = [PowerShell]::Create()
$null = $serverJob.AddScript({
  param($tcp, $repoRoot)
  $mimeMap = @{
    '.html' = 'text/html; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.mjs'  = 'application/javascript; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
  }
  while ($true) {
    try {
      $client = $tcp.AcceptTcpClient()
      $client.ReceiveTimeout = 1500
      try {
        $stream = $client.GetStream()
        $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
        $reqLine = $reader.ReadLine()
        if ([string]::IsNullOrEmpty($reqLine)) { continue }
        while ($true) {
          $hdr = $reader.ReadLine()
          if ([string]::IsNullOrEmpty($hdr)) { break }
        }
        $reqPath = '/tests/index.html'
        if ($reqLine -match '^[A-Z]+\s+([^\s?]+)') {
          $reqPath = $Matches[1]
        }
        $rel = $reqPath.TrimStart('/').Replace('/', '\')
        if ([string]::IsNullOrWhiteSpace($rel)) { $rel = 'tests\index.html' }
        $fullPath = [System.IO.Path]::GetFullPath((Join-Path $repoRoot $rel))
        if (-not $fullPath.StartsWith($repoRoot, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $fullPath -PathType Leaf)) {
          $notFound = [System.Text.Encoding]::ASCII.GetBytes("HTTP/1.1 404 Not Found`r`nContent-Length: 0`r`nConnection: close`r`n`r`n")
          $stream.Write($notFound, 0, $notFound.Length)
        } else {
          $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
          $ct = if ($mimeMap.ContainsKey($ext)) { $mimeMap[$ext] } else { 'application/octet-stream' }
          $body = [System.IO.File]::ReadAllBytes($fullPath)
          $headerBytes = [System.Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: $ct`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n")
          $stream.Write($headerBytes, 0, $headerBytes.Length)
          $stream.Write($body, 0, $body.Length)
        }
        $stream.Flush()
      } finally {
        $client.Close()
      }
    } catch {
      break
    }
  }
}).AddArgument($tcp).AddArgument($repoRoot)
$asyncResult = $serverJob.BeginInvoke()

$suitesToRun = @()
if ($Suite -eq 'all' -or $Suite -eq 'unit') {
  $suitesToRun += @{ Name = 'Unit & Scale Tests'; Path = '/tests/index.html'; PassTitle = 'PASS - Shiftline Tests' }
}
if ($Suite -eq 'all' -or $Suite -eq 'e2e') {
  $suitesToRun += @{ Name = 'End-to-End UI Tests'; Path = '/tests/e2e.html'; PassTitle = 'PASS - Shiftline E2E Tests' }
}

$overallExit = 0
try {
  foreach ($s in $suitesToRun) {
    $userDataDir = Join-Path ([System.IO.Path]::GetTempPath()) ("shiftline-test-edge-" + [Guid]::NewGuid().ToString('N'))
    $stdoutFile = Join-Path ([System.IO.Path]::GetTempPath()) ("shiftline-test-dom-" + [Guid]::NewGuid().ToString('N') + ".html")
    $stderrFile = Join-Path ([System.IO.Path]::GetTempPath()) ("shiftline-test-err-" + [Guid]::NewGuid().ToString('N') + ".log")
    try {
      Write-Host "=== $($s.Name) ==="
      $url = "http://127.0.0.1:$boundPort$($s.Path)"
      $edgeArgs = @(
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        "--user-data-dir=$userDataDir",
        '--virtual-time-budget=6000',
        '--dump-dom',
        $url
      )
      $proc = Start-Process -FilePath $edge -ArgumentList $edgeArgs -NoNewWindow -PassThru -RedirectStandardOutput $stdoutFile -RedirectStandardError $stderrFile
      if (-not $proc.WaitForExit(25000)) {
        try { $proc.Kill() } catch {}
        Write-Error "Timed out waiting for $($s.Name)."
        $overallExit = 1
        continue
      }
      $domText = if (Test-Path $stdoutFile) { Get-Content -Raw -Path $stdoutFile -Encoding UTF8 } else { '' }

      if ($domText -match '<div id="summary"[^>]*>([^<]+)</div>') {
        Write-Host "Summary: $($Matches[1])"
      } else {
        Write-Error "$($s.Name) did not produce a summary in DOM.`n$domText"
        $overallExit = 1
        continue
      }

      $itemMatches = [regex]::Matches($domText, '<li class="(pass|fail)">([^<]+)</li>')
      foreach ($m in $itemMatches) {
        Write-Host $m.Groups[2].Value
      }

      if ($domText -notmatch [regex]::Escape("<title>$($s.PassTitle)</title>")) {
        Write-Error "One or more tests failed in $($s.Name)."
        $overallExit = 1
      }
    } finally {
      Remove-Item -Force -ErrorAction SilentlyContinue $stdoutFile, $stderrFile
      if (Test-Path $userDataDir) {
        Remove-Item -Recurse -Force $userDataDir -ErrorAction SilentlyContinue
      }
    }
  }
  exit $overallExit
} finally {
  $tcp.Stop()
  $serverJob.Dispose()
}
