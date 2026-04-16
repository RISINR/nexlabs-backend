$lines = Get-Content 'index.js' -Encoding UTF8
$newLines = @($lines[0..813]) + @($lines[964..($lines.Count-1)])
$newLines | Set-Content 'index.js' -Encoding UTF8
Write-Host "Cleanup complete: Kept lines 1-814 and 965+, removed 815-964"
