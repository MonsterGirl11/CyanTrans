# Download an open-source Qwen2.5-Instruct GGUF model for CyanTrans.
#
# The model is NOT part of this repository or the installer. It is downloaded
# into the current Windows user's data directory, outside the repository and
# outside release/win-unpacked.
param(
  [string]$Destination = (Join-Path $env:LOCALAPPDATA 'CyanTrans\models\agent'),
  [string]$Source = 'hf-mirror',
  [switch]$Quality
)
$ErrorActionPreference = 'Stop'
$model = if ($Quality) {
  @{
    Name = 'qwen2.5-1.5b-instruct-q4_k_m.gguf'
    Expected = 1117320736
    Sha256 = '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
    Urls = @(
      'https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
      'https://modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/master/qwen2.5-1.5b-instruct-q4_k_m.gguf'
    )
  }
} else {
  @{
    Name = 'qwen2.5-0.5b-instruct-q4_0.gguf'
    Expected = 428730208
    Sha256 = '7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed'
    Urls = @(
      'https://hf-mirror.com/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_0.gguf',
      'https://modelscope.cn/models/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/master/qwen2.5-0.5b-instruct-q4_0.gguf'
    )
  }
}
Write-Host 'Qwen2.5-Instruct is licensed under Apache 2.0.'
Write-Host 'It is downloaded by you directly from the open-source community;'
Write-Host 'CyanTrans only provides a local inference interface.'
New-Item -ItemType Directory -Force $Destination | Out-Null
$file = Join-Path $Destination $model.Name
if ((Test-Path $file) -and (Get-Item $file).Length -eq $model.Expected) {
  Write-Host "Model already present: $file"
  return
}
$url = if ($Source -eq 'modelscope') { $model.Urls[1] } else { $model.Urls[0] }
Write-Host "Downloading $url"
curl.exe -L --fail --retry 3 --retry-delay 2 --connect-timeout 20 -o "$file.part" $url
if ((Get-Item "$file.part").Length -ne $model.Expected) {
  throw "Model size mismatch. Expected $($model.Expected) bytes."
}
$hash = (Get-FileHash "$file.part" -Algorithm SHA256).Hash.ToLower()
if ($hash -ne $model.Sha256) { throw "Model hash mismatch: $hash" }
Move-Item "$file.part" $file -Force
Write-Host "Model ready (outside the repository): $file"
