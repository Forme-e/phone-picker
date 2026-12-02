# Windows 自带 OCR（Windows.Media.Ocr）桥：给本地服务用，不联网
# 用法：powershell.exe -NoProfile -ExecutionPolicy Bypass -File ocr.ps1 -Image "C:\a.jpg"
#       powershell.exe ... -List
param(
  [string]$Image,
  [string]$Out,
  [switch]$List
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime

# 触发 WinRT 类型投影
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

# WinRT IAsyncOperation -> Task
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($op, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}

if ($List) {
  [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag }
  exit 0
}

if (-not $Image -or -not (Test-Path -LiteralPath $Image)) {
  Write-Output '{"ok":false,"error":"找不到图片"}'
  exit 0
}

# 优先中文，没有就退回系统默认
$engine = $null
foreach ($tag in @('zh-Hans-CN', 'zh-Hans', 'zh-CN')) {
  try {
    $lang = New-Object Windows.Globalization.Language $tag
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
    if ($engine) { break }
  } catch { }
}
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if (-not $engine) {
  Write-Output '{"ok":false,"error":"系统缺少 OCR 语言包"}'
  exit 0
}

$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Image)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

# 按行输出，保留换行结构便于找型号
$lines = @()
foreach ($line in $result.Lines) { $lines += $line.Text }

$payload = [ordered]@{ ok = $true; lang = $engine.RecognizerLanguage.LanguageTag; lines = $lines }
$json = $payload | ConvertTo-Json -Compress -Depth 4

# 写 UTF-8 文件交给 node 读，避免 stdout 代码页把中文搞成乱码
if ($Out) {
  [System.IO.File]::WriteAllText($Out, $json, (New-Object System.Text.UTF8Encoding $false))
}
Write-Output $json
