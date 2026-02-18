# 📦 Guía de Compilación y Publicación - OpenProject VSCode Extension

## Pre-requisitos

1. **Instalar vsce** (VSCode Extension Manager):
```bash
npm install -g @vscode/vsce
```

## 🔨 Compilar la Extensión

### 1. Build del código TypeScript
```bash
npm run compile
```

### 2. Crear el paquete .vsix
```bash
vsce package
```

Esto generará un archivo: `openproject-vscode-0.1.0.vsix`

## 📤 Opciones de Distribución

### **Opción A: Instalación Local/Interna**

**Instalar en tu VSCode:**
```bash
code --install-extension openproject-vscode-0.1.0.vsix
```

**Distribuir a otros usuarios:**
- Envía el archivo `.vsix` por email/Slack/repositorio interno
- Ellos lo instalan con: `code --install-extension openproject-vscode-0.1.0.vsix`
- O desde VSCode: `Extensions → ... → Install from VSIX...`

### **Opción B: Publicar en Visual Studio Marketplace** (Público)

#### Paso 1: Crear cuenta de Publisher
1. Ve a https://marketplace.visualstudio.com/manage
2. Inicia sesión con cuenta de Microsoft/GitHub
3. Crea un publisher (debe coincidir con `"publisher": "nicolasramos"` en package.json)

#### Paso 2: Generar Personal Access Token (PAT)
1. Ve a https://dev.azure.com
2. User Settings → Personal Access Tokens
3. New Token con scopes:
   - **Marketplace: Manage**
4. Copia el token (¡no se muestra de nuevo!)

#### Paso 3: Login con vsce
```bash
vsce login nicolasramos
# Pega tu PAT cuando lo pida
```

#### Paso 4: Publicar
```bash
vsce publish
```

O publicar con incremento de versión:
```bash
vsce publish patch  # 0.1.0 → 0.1.1
vsce publish minor  # 0.1.0 → 0.2.0
vsce publish major  # 0.1.0 → 1.0.0
```

### **Opción C: GitHub Releases** (Recomendado para privado)

1. **Tag y push:**
```bash
git tag v0.1.0
git push origin v0.1.0
```

2. **Crear release en GitHub:**
   - Ve a Releases → Draft new release
   - Selecciona tag `v0.1.0`
   - Arrastra el archivo `.vsix`
   - Publish release

3. **Usuarios instalan desde:**
   - Descargan `.vsix` desde GitHub Releases
   - `code --install-extension openproject-vscode-0.1.0.vsix`

## 🔄 Actualizar la Extensión

1. **Incrementa versión** en `package.json`:
```json
"version": "0.2.0"
```

2. **Actualiza CHANGELOG.md**

3. **Recompila y empaqueta:**
```bash
npm run compile
vsce package
```

4. **Publica** (según la opción que uses)

## ✅ Verificación antes de publicar

```bash
# Lint
npm run lint

# Compilar
npm run compile

# Empaquetar (prueba)
vsce package --no-git-tag-version
```

## 📝 Checklist Pre-Publicación

- [ ] README.md actualizado
- [ ] CHANGELOG.md con cambios de versión
- [ ] Versión incrementada en package.json
- [ ] Icon (resources/icon.png) existe
- [ ] License actualizada
- [ ] Todos los errores de compilación resueltos
- [ ] Probado en Extension Development Host
- [ ] .vsignore configurado (excluir archivos innecesarios)

## 🚀 Quickstart

**Para distribución inmediata:**
```bash
npm install -g @vscode/vsce
npm run compile
vsce package
code --install-extension openproject-vscode-0.1.0.vsix
```
