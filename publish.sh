#!/bin/bash
# Script para publicar OpenProject VSCode Extension en ambos marketplaces

set -e

echo "🚀 OpenProject VSCode Extension - Publisher"
echo "==========================================="
echo ""

# Verificar versión actual
CURRENT_VERSION=$(node -p "require('./package.json').version")
echo "📦 Versión actual: $CURRENT_VERSION"
echo ""

# Preguntar tipo de actualización
echo "Selecciona tipo de actualización:"
echo "1) patch  ($CURRENT_VERSION → próximo patch)"
echo "2) minor  ($CURRENT_VERSION → próximo minor)"
echo "3) major  ($CURRENT_VERSION → próximo major)"
echo "4) Mantener versión actual"
read -p "Opción (1-4): " VERSION_CHOICE

# Compilar
echo ""
echo "🔨 Compilando..."
npm run compile

# Publicar según elección
case $VERSION_CHOICE in
  1)
    echo "📤 Publicando patch en VS Marketplace..."
    vsce publish patch
    ;;
  2)
    echo "📤 Publicando minor en VS Marketplace..."
    vsce publish minor
    ;;
  3)
    echo "📤 Publicando major en VS Marketplace..."
    vsce publish major
    ;;
  4)
    echo "📤 Publicando versión actual en VS Marketplace..."
    vsce publish
    ;;
  *)
    echo "❌ Opción inválida"
    exit 1
    ;;
esac

# Obtener nueva versión
NEW_VERSION=$(node -p "require('./package.json').version")
echo "✅ Publicado en VS Marketplace: v$NEW_VERSION"

# Publicar en Open VSX si existe token
if [ -z "$OVSX_PAT" ]; then
  echo ""
  echo "⚠️  Variable OVSX_PAT no encontrada"
  echo "Para publicar en Open VSX Registry, configura:"
  echo "  export OVSX_PAT='tu_token_aqui'"
  echo ""
  read -p "¿Tienes un token de Open VSX para usar ahora? (y/n): " HAS_TOKEN
  
  if [ "$HAS_TOKEN" = "y" ]; then
    read -sp "Pega tu Open VSX token: " OVSX_TOKEN
    echo ""
    export OVSX_PAT=$OVSX_TOKEN
  else
    echo "ℹ️  Saltando publicación en Open VSX"
    exit 0
  fi
fi

# Publicar en Open VSX
echo ""
echo "📤 Publicando en Open VSX Registry..."
VSIX_FILE="openproject-vscode-$NEW_VERSION.vsix"

if [ ! -f "$VSIX_FILE" ]; then
  echo "❌ Archivo $VSIX_FILE no encontrado"
  exit 1
fi

ovsx publish "$VSIX_FILE" -p "$OVSX_PAT"
echo "✅ Publicado en Open VSX Registry"

echo ""
echo "🎉 ¡Publicación completada!"
echo ""
echo "📊 Verifica en:"
echo "  • VS Marketplace: https://marketplace.visualstudio.com/items?itemName=nicolasramos.openproject-vscode"
echo "  • Open VSX: https://open-vsx.org/extension/nicolasramos/openproject-vscode"
