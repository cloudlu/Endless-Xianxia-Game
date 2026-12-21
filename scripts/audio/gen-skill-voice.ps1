<#
.SYNOPSIS
  S5 pre-recorded voice generator: synthesize skill names to wav via Windows SAPI (zh-CN voice).

.DESCRIPTION
  Invoked by scripts/audio/gen-skill-voice.mjs: the node side reads 24 skill names from game-metadata.js
  and writes a UTF-8 manifest ([{ id, text, out }]); this script calls SetOutputToWaveFile + Speak per item.
  Output: assets/audio/voice/skills/skill-<imageId>.wav (22.05kHz / 16-bit / mono, matching SAPI native format).
  Re-run only when assets are missing or lines change; generated wav files are committed so runtime never needs SAPI.

  IMPORTANT: this file must stay ASCII-only. Windows PowerShell 5.1 reads BOM-less .ps1 as ANSI,
  so any Chinese text (even in comments) would be garbled and break parsing. Chinese lines live in
  the manifest JSON (UTF-8) only.
#>
param(
    [Parameter(Mandatory = $true)][string]$Manifest,
    [int]$Rate = 2,          # SAPI speech rate -10..10; +2 makes skill names crisper
    [int]$Volume = 100
)

Add-Type -AssemblyName System.Speech
$items = Get-Content -Raw -Encoding UTF8 -LiteralPath $Manifest | ConvertFrom-Json

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $zh = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'zh*' } | Select-Object -First 1
    if (-not $zh) { throw 'No enabled zh-CN SAPI voice installed (need e.g. Microsoft Huihui Desktop).' }
    $synth.SelectVoice($zh.VoiceInfo.Name)
    $synth.Rate = $Rate
    $synth.Volume = $Volume
    Write-Output ("voice: " + $zh.VoiceInfo.Name + " (" + $zh.VoiceInfo.Culture.Name + ") rate=" + $Rate)
    foreach ($it in $items) {
        $dir = Split-Path -Parent $it.out
        if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        $synth.SetOutputToWaveFile($it.out)
        $synth.Speak([string]$it.text)
        $synth.SetOutputToNull()
    }
    Write-Output ("generated " + $items.Count + " voice clips")
} finally {
    $synth.Dispose()
}
