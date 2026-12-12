param(
  [Parameter(Mandatory = $true)][string]$Source,
  [string]$Output,
  [int]$MaxChars = 6000,
  [switch]$CleanOnly,
  [int]$Tail = 0,
  [string]$Grep
)

# ASCII-only source: labels live in labels.zh-CN.json so Windows PowerShell 5.1
# (which parses BOM-less files as ANSI) never sees non-ASCII literals.
$ErrorActionPreference = 'Stop'

$script:labels = $null
function Get-Labels {
  if ($script:labels) { return $script:labels }
  $labelPath = Join-Path $PSScriptRoot 'labels.zh-CN.json'
  if (Test-Path -LiteralPath $labelPath) {
    try {
      $raw = [System.IO.File]::ReadAllText($labelPath, [System.Text.Encoding]::UTF8)
      $script:labels = $raw | ConvertFrom-Json
      return $script:labels
    } catch { }
  }
  $script:labels = [pscustomobject]@{
    title = 'Imported transcript: '; source = '- Source: '; format = '- Format: ';
    size = '- Source size: '; stats = '- Messages: user {0} / assistant {1} / tool calls {2}';
    cwd = '- Original cwd: '; session = '- Original session id: '; exported = '- Exported at: ';
    body = '## 1. Conversation'; timeline = '## 2. Tool call timeline';
    user = 'User'; assistant = 'Assistant'; truncated = '... [truncated, original {0} chars]'
  }
  return $script:labels
}

function Get-Prop($obj, [string]$name) {
  if ($null -eq $obj) { return $null }
  $val = $null
  if ($obj -is [System.Collections.IDictionary]) {
    if ($obj.Contains($name)) { $val = $obj[$name] } else { return $null }
  }
  else {
    $prop = $obj.PSObject.Properties[$name]
    if ($null -eq $prop) { return $null }
    $val = $prop.Value
  }
  # PowerShell unrolls arrays on return; comma-wrap so callers keep the array.
  if ($val -is [System.Array]) { return ,$val }
  return $val
}

function ConvertTo-PlainText($content) {
  if ($null -eq $content) { return '' }
  if ($content -is [string]) { return $content.Trim() }
  $blocks = @()
  if ($content -is [System.Array]) { $blocks = $content } else { $blocks = @($content) }
  $parts = New-Object System.Collections.Generic.List[string]
  foreach ($block in $blocks) {
    if ($block -is [string]) { $parts.Add($block); continue }
    if ($null -eq $block) { continue }
    $btype = [string](Get-Prop $block 'type')
    if ($btype -in @('thinking', 'reasoning', 'tool_use', 'tool_result', 'function_call', 'local_shell_call')) { continue }
    $found = $false
    foreach ($key in @('text', 'output', 'input_text', 'output_text')) {
      $val = Get-Prop $block $key
      if ($null -ne $val) {
        $s = [string]$val
        if ($s.Trim()) { $parts.Add($s); $found = $true; break }
      }
    }
    if (-not $found -and $btype -eq '') {
      $s = [string]$block
      if ($s.Trim()) { $parts.Add($s) }
    }
  }
  return (($parts -join [Environment]::NewLine).Trim())
}

$noiseTags = @('<environment_context', '<app-context', '<user_instructions', '<system-reminder', '<permissions instructions', '<agents_md')

function Test-IsNoise([string]$text) {
  if (-not $text) { return $true }
  $s = $text.Trim()
  if ($s.Length -lt 40) { return $false }
  foreach ($tag in $noiseTags) { if ($s.StartsWith($tag)) { return $true } }
  return $false
}

function ConvertTo-Stamp($value) {
  if ($null -eq $value) { return '' }
  if ($value -is [int] -or $value -is [long] -or $value -is [double] -or $value -is [decimal]) {
    try { return ([DateTimeOffset]::FromUnixTimeMilliseconds([int64]$value).LocalDateTime.ToString('yyyy-MM-dd HH:mm:ss')) }
    catch { return [string]$value }
  }
  $s = [string]$value
  if ($s.Length -gt 19) { return $s.Substring(0, 19).Replace('T', ' ') }
  return $s.Replace('T', ' ')
}

function Add-Event($list, [string]$role, [string]$kind, [string]$stamp, [string]$text, [string]$tool) {
  $list.Add([pscustomobject]@{ Role = $role; Kind = $kind; Stamp = $stamp; Text = $text; Tool = $tool })
}

if (-not (Test-Path -LiteralPath $Source)) { Write-Error "Source not found: $Source"; exit 2 }
if (-not $Output) {
  $base = [System.IO.Path]::GetFileNameWithoutExtension($Source)
  $Output = Join-Path (Split-Path -Parent $Source) ($base + '.imported.md')
}

$L = Get-Labels
$events = New-Object System.Collections.Generic.List[object]
$meta = @{}
$format = 'generic'

# --- format detection on raw text (no JSON parsing) ---
$head = New-Object System.Collections.Generic.List[string]
foreach ($line in [System.IO.File]::ReadLines($Source)) {
  if (-not $line) { continue }
  $head.Add($line)
  if ($head.Count -ge 20) { break }
}
$joined = ($head -join [Environment]::NewLine)
if ($joined -match '"response_item"' -or $joined -match '"session_meta"' -or $joined -match '"event_msg"') { $format = 'codex-rollout' }
elseif ($joined -match '"type"\s*:\s*"(user|assistant)"') { $format = 'claude-style' }
elseif ($joined -match '"role"') { $format = 'generic' }

# --- single pass over the file ---
foreach ($line in [System.IO.File]::ReadLines($Source)) {
  if (-not $line) { continue }
  if ($line.Length -gt 4000000) { continue }
  if ($format -eq 'codex-rollout') {
    if (-not ($line -match '"response_item"|"event_msg"|"session_meta"')) { continue }
  }
  elseif ($format -eq 'claude-style') {
    if (-not ($line -match '"message"|"summary"')) { continue }
  }
  else {
    if (-not ($line -match '"role"')) { continue }
  }

  $obj = $null
  try { $obj = $line | ConvertFrom-Json } catch { continue }
  if ($null -eq $obj) { continue }

  $t = [string](Get-Prop $obj 'type')
  $payload = Get-Prop $obj 'payload'
  $stamp = ConvertTo-Stamp (Get-Prop $obj 'timestamp')

  if ($format -eq 'codex-rollout') {
    if ($t -eq 'session_meta') {
      $meta['cwd'] = Get-Prop $payload 'cwd'
      $meta['session'] = Get-Prop $payload 'session_id'
      continue
    }
    if ($t -eq 'response_item') {
      $pt = [string](Get-Prop $payload 'type')
      if ($pt -eq 'message') {
        $role = [string](Get-Prop $payload 'role')
        $text = ConvertTo-PlainText -content (Get-Prop $payload 'content')
        if ($text -and ($role -eq 'user' -or $role -eq 'assistant') -and -not (Test-IsNoise $text)) {
          Add-Event $events $role 'message' $stamp $text ''
        }
      }
      elseif ($pt -in @('function_call', 'custom_tool_call', 'local_shell_call')) {
        $name = [string](Get-Prop $payload 'name')
        if (-not $name) { $name = [string](Get-Prop $payload 'tool_name') }
        if (-not $name) { $name = $pt }
        $args = Get-Prop $payload 'arguments'
        if ($null -eq $args) { $args = Get-Prop $payload 'input' }
        if ($null -eq $args) { $args = '' }
        Add-Event $events 'tool' 'tool' $stamp ([string]$args) $name
      }
      continue
    }
    if ($t -eq 'event_msg') {
      $pt = [string](Get-Prop $payload 'type')
      if ($pt -eq 'agent_message' -or $pt -eq 'user_message') {
        $role = 'assistant'; if ($pt -eq 'user_message') { $role = 'user' }
        $text = [string](Get-Prop $payload 'message')
        if (-not $text) { $text = [string](Get-Prop $payload 'text') }
        if ($text -and -not (Test-IsNoise $text)) { Add-Event $events $role 'message' $stamp $text.Trim() '' }
      }
      continue
    }
    continue
  }

  if ($format -eq 'claude-style') {
    if ($t -eq 'user' -or $t -eq 'assistant') {
      $msg = Get-Prop $obj 'message'
      $role = [string](Get-Prop $msg 'role')
      if (-not $role) { $role = $t }
      $content = Get-Prop $msg 'content'
      $text = ConvertTo-PlainText -content $content
      if ($text -and -not (Test-IsNoise $text)) { Add-Event $events $role 'message' $stamp $text '' }
      if ($content -is [System.Array]) {
        foreach ($block in $content) {
          if ([string](Get-Prop $block 'type') -eq 'tool_use') {
            $input = Get-Prop $block 'input'
            $json = ''
            if ($null -ne $input) { try { $json = $input | ConvertTo-Json -Depth 6 -Compress } catch { $json = [string]$input } }
            Add-Event $events 'tool' 'tool' $stamp $json ([string](Get-Prop $block 'name'))
          }
        }
      }
    }
    continue
  }

  $role = [string](Get-Prop $obj 'role')
  if ($role) {
    $content = Get-Prop $obj 'content'
    if ($null -eq $content) { $content = Get-Prop $obj 'text' }
    $text = ConvertTo-PlainText -content $content
    if ($text -and -not (Test-IsNoise $text)) { Add-Event $events $role 'message' $stamp $text '' }
  }
}

$kept = @($events | Where-Object { $_.Kind -eq 'message' })
if ($Grep) {
  $kept = @($kept | Where-Object { $_.Text -like ('*' + $Grep + '*') })
  $keepSet = New-Object System.Collections.Generic.HashSet[object]
  foreach ($k in $kept) { [void]$keepSet.Add($k) }
  $events = @($events | Where-Object { $_.Kind -ne 'message' -or $keepSet.Contains($_) })
  $kept = @($events | Where-Object { $_.Kind -eq 'message' })
}
if ($Tail -gt 0 -and $kept.Count -gt $Tail) {
  $tailSet = New-Object System.Collections.Generic.HashSet[object]
  foreach ($k in $kept[($kept.Count - $Tail)..($kept.Count - 1)]) { [void]$tailSet.Add($k) }
  $events = @($events | Where-Object { $_.Kind -ne 'message' -or $tailSet.Contains($_) })
}

function Clip-Text([string]$text, [int]$limit) {
  if ($limit -gt 0 -and $text.Length -gt $limit) {
    return $text.Substring(0, $limit) + [Environment]::NewLine + ([string](Get-Labels).truncated -f $text.Length)
  }
  return $text
}

$users = @($events | Where-Object { $_.Kind -eq 'message' -and $_.Role -eq 'user' }).Count
$assistants = @($events | Where-Object { $_.Kind -eq 'message' -and $_.Role -eq 'assistant' }).Count
$tools = @($events | Where-Object { $_.Kind -eq 'tool' }).Count

$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine($L.title + [System.IO.Path]::GetFileNameWithoutExtension($Source))
[void]$sb.AppendLine('')
[void]$sb.AppendLine($L.source + $Source)
[void]$sb.AppendLine($L.format + $format)
[void]$sb.AppendLine(($L.size -f ('{0:N1} KB' -f ((Get-Item -LiteralPath $Source).Length / 1KB))))
[void]$sb.AppendLine(($L.stats -f $users, $assistants, $tools))
if ($meta['cwd']) { [void]$sb.AppendLine($L.cwd + $meta['cwd']) }
if ($meta['session']) { [void]$sb.AppendLine($L.session + $meta['session']) }
[void]$sb.AppendLine($L.exported + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
[void]$sb.AppendLine('')
[void]$sb.AppendLine($L.body)
[void]$sb.AppendLine('')
foreach ($ev in $events) {
  if ($ev.Kind -ne 'message') { continue }
  $who = $ev.Role
  if ($ev.Role -eq 'user') { $who = $L.user } elseif ($ev.Role -eq 'assistant') { $who = $L.assistant }
  $suffix = ''
  if ($ev.Stamp) { $suffix = ' (' + $ev.Stamp + ')' }
  [void]$sb.AppendLine('### ' + $who + $suffix)
  [void]$sb.AppendLine('')
  [void]$sb.AppendLine((Clip-Text $ev.Text $MaxChars))
  [void]$sb.AppendLine('')
}
if (-not $CleanOnly) {
  [void]$sb.AppendLine($L.timeline)
  [void]$sb.AppendLine('')
  foreach ($ev in $events) {
    if ($ev.Kind -ne 'tool') { continue }
    [void]$sb.AppendLine('- ' + $ev.Stamp + ' **' + $ev.Tool + '** :: ' + (Clip-Text $ev.Text 300))
  }
  [void]$sb.AppendLine('')
}

$dir = Split-Path -Parent $Output
if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
[System.IO.File]::WriteAllText($Output, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))
Write-Output ('[ok] ' + $format + ' -> ' + $Output + ' (' + [math]::Round((Get-Item -LiteralPath $Output).Length / 1KB, 1) + ' KB)')
