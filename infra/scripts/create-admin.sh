#!/usr/bin/env sh
# Cria um usuário administrador (Linux/VPS). Uso: ./infra/scripts/create-admin.sh dono@loja.com.br
set -eu
EMAIL="${1:?informe o e-mail}"
printf "Senha do administrador (mín. 12 caracteres): "
stty -echo; read -r PASS; stty echo; printf "\n"
[ "${#PASS}" -ge 12 ] || { echo "Senha curta demais"; exit 1; }
cd "$(dirname "$0")/../../apps/backend"
npx medusa user -e "$EMAIL" -p "$PASS"
