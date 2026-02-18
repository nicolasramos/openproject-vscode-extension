# 🚀 Publicar en Marketplaces - OpenProject VSCode Extension

## 📊 Dos Marketplaces Principales

1. **Visual Studio Marketplace** (oficial Microsoft) - VSCode, Visual Studio
2. **Open VSX Registry** (código abierto) - VSCodium, Gitpod, Eclipse Theia

## 1️⃣ Visual Studio Marketplace

### Paso 1: Crear cuenta de Publisher en Azure DevOps

1. **Accede a Azure DevOps:**
   - Ve a https://dev.azure.com
   - Inicia sesión con Microsoft Account (o crea una)

2. **Crear Personal Access Token (PAT):**
   - Click en tu avatar (arriba derecha) → **User Settings** → **Personal Access Tokens**
   - Click **+ New Token**
   - **Name:** `vsce-publish-token`
   - **Organization:** All accessible organizations
   - **Expiration:** 1 año (o custom)
   - **Scopes:** 
     - ✅ **Marketplace** → **Manage** (¡IMPORTANTE!)
   - Click **Create**
   - ⚠️ **COPIA EL TOKEN AHORA** - no se mostrará de nuevo

3. **Crear Publisher:**
   - Ve a https://marketplace.visualstudio.com/manage
   - Click **+ Create Publisher**
   - **Publisher ID:** `nicolasramos` (debe coincidir con package.json)
   - **Display Name:** Nicolas Ramos (o el que prefieras)
   - **Description:** Herramientas de productividad
   - Click **Create**

### Paso 2: Login con vsce

```bash
vsce login nicolasramos
```

Cuando te pida el token, pega el PAT que copiaste.

### Paso 3: Publicar

**Primera publicación:**
```bash
vsce publish
```

**Publicar con incremento automático de versión:**
```bash
vsce publish patch  # 0.1.0 → 0.1.1
vsce publish minor  # 0.1.0 → 0.2.0
vsce publish major  # 0.1.0 → 1.0.0
```

**Solo empaquetar sin publicar:**
```bash
vsce package
```

### Paso 4: Verificar publicación

1. Ve a https://marketplace.visualstudio.com/manage/publishers/nicolasramos
2. Deberías ver tu extensión listada
3. La extensión estará disponible en ~5-10 minutos

Los usuarios podrán instalarla con:
```bash
code --install-extension nicolasramos.openproject-vscode
```

O desde VSCode: Extensions → Buscar "OpenProject"

---

## 2️⃣ Open VSX Registry (VSCodium)

Open VSX es la alternativa de código abierto, usada por VSCodium, Gitpod, Eclipse Theia.

### Paso 1: Crear cuenta en Open VSX

1. Ve a https://open-vsx.org/
2. Click **Log in** (arriba derecha)
3. Inicia sesión con **GitHub**
4. Acepta los permisos

### Paso 2: Firmar Publisher Agreement (REQUERIDO)

⚠️ **IMPORTANTE:** Antes de publicar, debes firmar el acuerdo con Eclipse Foundation.

1. Ve a https://open-vsx.org/user-settings/publisher-agreement
2. Lee el **Publisher Agreement**
3. Click **Sign Publisher Agreement**
4. Completa la información:
   - Full name
   - Email
   - Organización (opcional)
5. Acepta los términos
6. ✅ Verás "Publisher Agreement signed successfully"

### Paso 3: Generar Access Token

1. Ve a https://open-vsx.org/user-settings/tokens
2. Click **Generate New Token**
3. **Description:** `openproject-extension-publish`
4. Click **Generate**
5. ⚠️ **COPIA EL TOKEN** - no se mostrará de nuevo

### Paso 4: Instalar ovsx CLI

```bash
npm install -g ovsx
```

### Paso 5: Publicar en Open VSX

**Publicar con token:**
```bash
ovsx publish openproject-vscode-0.1.0.vsix -p YOUR_OPENVSX_TOKEN
```

O guardar el token como variable de entorno:
```bash
export OVSX_PAT="YOUR_OPENVSX_TOKEN"
ovsx publish openproject-vscode-0.1.0.vsix
```

### Paso 6: Claim Namespace (IMPORTANTE)

⚠️ **Proceso oficial para verificar tu namespace:**

Cuando publicas por primera vez, automáticamente te conviertes en **contributor** del namespace, pero el namespace queda como **"unverified"** (sin verificar). Para que tus extensiones aparezcan como **verificadas** con el shield icon ✅, debes **reclamar la propiedad (ownership)** del namespace.

**¿Cómo reclamar ownership?**

El proceso ES PÚBLICO y se hace mediante GitHub Issue para transparencia:

1. **Crear un issue en:**
   - Repositorio: https://github.com/EclipseFdn/open-vsx.org/issues/new/choose
   - Template: "Namespace Request"

2. **Completar información:**
   - Namespace que quieres reclamar: `nicolasramos`
   - Razón: "Soy el autor/maintainer de las extensiones en este namespace"
   - Evidencia: Link a tu repositorio GitHub, sitio web, etc.

3. **Esperar aprobación:**
   - El equipo de Eclipse Foundation revisará
   - Normalmente se aprueba en 1-3 días laborables
   - Una vez aprobado, serás **owner** del namespace

**Diferencia entre Contributor y Owner:**

- **Contributor** (automático al crear namespace):
  - Puede publicar extensiones
  - Las extensiones aparecen **unverified** ⚠️ hasta que haya un owner

- **Owner** (requiere claim via GitHub issue):
  - Las extensiones aparecen **verified** ✅
  - Puede añadir/remover otros miembros del namespace
  - Control total sobre quién puede publicar

**Alternativa temporal:**
Si no quieres esperar, puedes publicar como **contributor** y las extensiones funcionarán, pero mostrarán un warning de "unverified" hasta que reclames ownership.

### Paso 7: Verificar publicación

1. Ve a https://open-vsx.org/extension/nicolasramos/openproject-vscode
2. La extensión estará disponible inmediatamente

---

## 🔄 Flujo de Actualización (Ambos Marketplaces)

### 1. Incrementa versión en package.json

```json
{
  "version": "0.2.0"
}
```

### 2. Actualiza CHANGELOG.md

```markdown
## [0.2.0] - 2026-02-13
### Added
- Nueva funcionalidad X
### Fixed
- Bug Y corregido
```

### 3. Compila y empaqueta

```bash
npm run compile
vsce package
```

### 4. Publica en ambos marketplaces

```bash
# Visual Studio Marketplace
vsce publish

# Open VSX Registry
ovsx publish openproject-vscode-0.2.0.vsix -p $OVSX_PAT
```

---

## 📋 Checklist Pre-Publicación

Antes de publicar por primera vez:

- [ ] **README.md** completo y actualizado
  - Capturas de pantalla
  - Instrucciones de uso
  - Configuración requerida
- [ ] **CHANGELOG.md** con versión inicial
- [ ] **LICENSE** correcta (MIT recomendado)
- [ ] **Icon** (resources/icon.png) - mínimo 128x128px
- [ ] **Repository URL** en package.json
- [ ] **.vscodeignore** configurado (excluir archivos innecesarios)
- [ ] No hay errores de compilación
- [ ] Probado en Extension Development Host
- [ ] Versión en package.json es correcta

---

## 🎯 Comandos Rápidos

### Publicar en ambos marketplaces:

```bash
# 1. Compilar
npm run compile

# 2. Incrementar versión y publicar en VS Marketplace
vsce publish patch

# 3. Publicar en Open VSX (usa el .vsix generado por vsce)
ovsx publish openproject-vscode-*.vsix -p $OVSX_PAT
```

### Variables de entorno recomendadas:

```bash
# Añade a ~/.zshrc o ~/.bashrc
export VSCE_PAT="tu_azure_devops_token"
export OVSX_PAT="tu_openvsx_token"
```

---

## ⚠️ Errores Comunes

### Visual Studio Marketplace

**Error: "Publisher not found"**
- Verifica que el `publisher` en package.json coincida exactamente
- Crea el publisher en https://marketplace.visualstudio.com/manage

**Error: "Personal access token is invalid"**
- El PAT debe tener scope **Marketplace > Manage**
- Asegúrate de copiar el token completo

### Open VSX Registry

**Error: "You must sign a Publisher Agreement"**
- Ve a https://open-vsx.org/user-settings/publisher-agreement
- Firma el acuerdo con Eclipse Foundation
- Es un paso único, solo se hace una vez

**Error: "Namespace not found"**
- Claim el namespace en https://open-vsx.org/user-settings/namespaces

**Error: "Invalid token"**
- Genera un nuevo token en https://open-vsx.org/user-settings/tokens

---

## 📊 Estadísticas

Después de publicar, puedes ver estadísticas:

- **VS Marketplace:** https://marketplace.visualstudio.com/manage/publishers/nicolasramos
- **Open VSX:** https://open-vsx.org/user-settings/extensions

---

## 🔒 Seguridad de Tokens

**Nunca** subas tus tokens al repositorio. Usa:

- Variables de entorno
- `.env` (añadido a `.gitignore`)
- Secrets en CI/CD (GitHub Actions, GitLab CI)

