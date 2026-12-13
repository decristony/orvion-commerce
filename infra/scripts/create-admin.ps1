<#
.SYNOPSIS
  Cria um usuário administrador da loja de forma segura (sem senha no histórico do terminal).
.EXAMPLE
  ./infra/scripts/create-admin.ps1 -Email dono@loja.com.br
#>
param(
  [Parameter(Mandatory = $true)][string]$Email
)
$ErrorActionPreference = 'Stop'
if ($Email -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { throw "E-mail inválido: $Email" }

$secure = Read-Host -AsSecureString "Senha do administrador (mín. 12 caracteres)"
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  if ($plain.Length -lt 12) { throw "A senha precisa ter pelo menos 12 caracteres." }
  Push-Location (Join-Path $PSScriptRoot '..\..\apps\backend')
  try {
    npx medusa user -e $Email -p $plain
    if ($LASTEXITCODE -ne 0) { throw "Falha ao criar o usuário (código $LASTEXITCODE)." }
  } finally { Pop-Location }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  Remove-Variable plain -ErrorAction SilentlyContinue
}
Write-Host "Administrador $Email criado. Acesse http://localhost:9000/app"
