# LogixMobile

Aplicación móvil para la gestión de inventario y logística, desarrollada con **React Native 0.83** y **TypeScript**, con integración para escáneres **Zebra DataWedge** y cámara (**Vision Camera**).

## 📱 Módulos Implementados

### 1. Stock (Consulta de Inventario)
- Búsqueda de ítems por código o descripción.
- Escaneo de códigos QR/Barras.
- Visualización de detalles: Ubicación (Bin), Cantidad Física, Bins Adicionales y clasificación ABC.

### 2. Conteos Cíclicos (Cycle Counts)
- Planificación diaria de conteos y selección de fecha mediante calendario.
- Lista de ítems programados, ingreso de cantidades físicas y guardado masivo.
- Indicadores visuales de estado (Pendiente, Contado, Guardado).

### 3. Inventario Wall-to-Wall (W2W)
- Gestión completa por etapas sincronizada con el servidor:
  - **Etapa 1 (Conteo General):** Conteo ciego con captura de ubicación (BIN), SKU/EAN, cantidad y registro de hallazgos.
  - **Etapas 2 y 3 (Reconteos / Conciliación):** Lista de reconteo con búsqueda, ordenamiento, filtros (*Pendientes*, *Cambio de ubicación*, *Todos*) y badges de discrepancia de ubicación (`SIS` vs `★ ANT`).
  - **Etapa 4 (Verificación Final):** Resolución asistida mostrando el historial completo (`S`, `E1`, `E2`, `E3`) en la lista y en el modal de captura.
- **Control de duplicados (`HTTP 409`):** Detecta conteos previos del mismo `(SKU, BIN)` en la fase actual (propios o de otro auditor) y permite **Corregir y Reemplazar** (`overwrite: true`).
- **Soporte Offline:** Caché local de catálogo maestro, persistencia de sesión y cola de sincronización automática al recuperar conectividad.
- 📖 Guía de usuario: [docs/GUIA_FASES_W2W.md](docs/GUIA_FASES_W2W.md) | [docs/GUIA_FASES_W2W.pdf](docs/GUIA_FASES_W2W.pdf)

### 4. Spot Check (Verificación Puntual)
- Verificación rápida de existencias y ubicaciones puntuales en almacén.

### 5. Auditoría de Picking (Picking Audit)
- Carga de pedidos por Número de Orden + Despatch e historial de pedidos recientes.
- Auditoría activa con escaneo de ítems contra requerimientos, feedback visual/vibración y cálculo de diferencias.
- Cierre de auditoría con conteo de bultos.

### 6. Inbound (Recepción) — ⚡ Optimizado
- Registro de entrada de mercancía con búsqueda optimizada de ítems (caché en memoria).
- Carga diferida (lazy loading), paginación, edición y eliminación de registros.

---

## 🛠️ Requisitos e Instalación

### Requisitos Previos
- Node.js > 18
- Java JDK 17
- Android Studio & SDK
- Dispositivo Android o Emulador

### Instalación de Dependencias
```bash
npm install
```

### Ejecutar en Desarrollo
1. **Verificar Dispositivos Conectados:**
   Asegúrate de que tu dispositivo tiene activada la "Depuración por USB" y ejecútalo para confirmar que es detectado:
   ```bash
   adb devices
   ```

2. **Iniciar Metro Bundler:**
   ```bash
   npm start
   ```
3. **Instalar en Android:**
   Si tienes un solo dispositivo:
   ```bash
   npm run android
   ```
   Si tienes múltiples dispositivos, usa el ID obtenido en `adb devices`:
   ```bash
   npx react-native run-android --device <ID_DEL_DISPOSITIVO>
   ```
   ```bash
   # o directamente con gradle
   cd android && ./gradlew installDebug
   ```

### Verificación de Código
```bash
npx tsc --noEmit   # Verificación de tipos TypeScript
npm run lint       # Linter (ESLint)
```
---

## 🚀 Generar APK de Producción (Release)

El proyecto está configurado para generar APKs firmados automáticamente y sincronizar la versión con `package.json`.

### 1. Actualizar Versión (Importante)
Para subir la versión de la app (necesario para actualizaciones), usa uno de los siguientes comandos en la raíz del proyecto:
```bash
npm version patch  # ej: 0.0.1 -> 0.0.2
# o
npm version minor  # ej: 0.0.1 -> 0.1.0
# o
npm version major  # ej: 0.0.1 -> 1.0.0
```
Esto actualizará automáticamente el `versionCode` y `versionName` en la configuración de Android.

### 2. Generar el APK
```bash
cd android && ./gradlew assembleRelease
```

### 3. Ubicación del archivo
El APK generado se llamará `LogixMobile.apk` y se encontrará en:

```bash
android/app/build/outputs/apk/release/app-release.apk
```

---

## 🔒 Seguridad
- **SSL/TLS:** Conexiones seguras forzadas (HTTPS) para APIs de producción.
- **Network Config:** Configuración de seguridad de red Android ajustada para permitir depuración local (Metro) pero exigir seguridad en remoto.

## 📄 Licencia
Privada - LogixMobile
