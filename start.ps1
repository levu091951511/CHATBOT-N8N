$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
function New-RandomSecret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [System.BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}
if (-not (Test-Path -LiteralPath '.env')) {
    $project = if ($env:COMPOSE_PROJECT_NAME) { $env:COMPOSE_PROJECT_NAME } else { 'internal-chatbot' }
    $volumes = @(docker volume ls --format "{{.Name}}")
    if ($LASTEXITCODE -ne 0) { throw "Docker is not available." }
    if (($volumes -contains "${project}_postgres_data") -or ($volumes -contains "${project}_n8n_data")) { throw 'Existing volumes found. Copy the previous .env here before starting. Do not regenerate keys.' }
    $config = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '.env.example'))
    foreach ($key in @('POSTGRES_ADMIN_PASSWORD','N8N_DB_PASSWORD','N8N_ENCRYPTION_KEY','N8N_RUNNERS_AUTH_TOKEN')) {
        $config = $config.Replace("__GENERATE_${key}__", (New-RandomSecret))
    }
    [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'), $config, [System.Text.UTF8Encoding]::new($false))
    Write-Host 'Created .env with random credentials. Keep this file private and back it up safely.'
}
$config = Get-Content -LiteralPath '.env' -Raw
if ($config -match '__GENERATE_[A-Z_]+__') { throw '.env still contains placeholders. Remove the uninitialized file and rerun start, or set strong credentials manually. Never remove .env for an existing database.' }
docker compose up -d --build --remove-orphans
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
docker compose ps
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host 'Initial setup: http://localhost:5678 (n8n), http://localhost:8080 (chatbot test page).'
