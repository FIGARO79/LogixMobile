# Guía de Usuario: Fases del Inventario Wall-to-Wall (W2W)

Esta guía explica de forma clara cómo funciona cada una de las etapas del inventario **Wall-to-Wall (W2W)** en **Logix** (plataforma web y aplicación móvil) y qué debe hacer el auditor en cada fase.

---

## Resumen de Etapas

| Etapa | Nombre | Tipo de Conteo | ¿Qué se cuenta? | ¿Se muestra stock del sistema? |
| :---: | :--- | :--- | :--- | :---: |
| **0** | Sin Inventario Activo | Bloqueado | Ninguno | No |
| **1** | Conteo General | Ciego | Todo el almacén | No |
| **2** | Primer Reconteo | Ciego | Solo ítems con diferencia tras Etapa 1 | No |
| **3** | Segundo Reconteo / Conciliación | Ciego | Solo ítems con diferencia tras Etapa 2 | No |
| **4** | Verificación Final | Asistido | Ítems críticos con diferencia tras Etapa 3 | **Sí** (`S`, `E1`, `E2`, `E3`) |

---

## Detalle de cada Fase

### Etapa 0 — Sin Inventario Activo
- El módulo W2W permanece bloqueado para evitar registros fuera de ciclo.
- Para comenzar, el administrador debe activar la **Etapa 1** desde el panel de administración web.

---

### Etapa 1 — Conteo General (Conteo Ciego)
- **Objetivo:** Levantar el inventario físico completo del almacén sin sesgos (no se muestra la cantidad teórica del sistema).
- **Cómo operar:**
  1. Inicie su sesión de conteo.
  2. Escanee o ingrese la **Ubicación física (BIN)**.
  3. Escanee o ingrese el **Código del producto (SKU / EAN)**.
  4. Ingrese la **Cantidad física contada** y guarde el registro.
- **Hallazgos:** Si un producto físico no figura en el maestro, el sistema permite registrarlo igualmente como **HALLAZGO**.
- **Trabajo sin conexión (App Móvil):** Si se pierde la señal Wi-Fi en el almacén, los conteos se guardan en el dispositivo y se sincronizan automáticamente al recuperar conexión.

---

### Etapa 2 — Primer Reconteo
- **Objetivo:** Verificar únicamente los productos que presentaron diferencias entre lo contado en la Etapa 1 y el inventario teórico del sistema.
- **Cómo operar:**
  - La aplicación muestra la **Lista de Reconteo** con filtros rápidos: **Pendientes**, **Cambio de ubicación** y **Todos**, además de búsqueda por SKU o ubicación.
  - Si un producto fue contado en una ubicación distinta a la registrada en el sistema, aparecerá resaltado con las etiquetas `SIS` (ubicación en sistema) y `★ ANT` (ubicación contada en la fase anterior).
  - Toque **Recontar**, verifique la ubicación física, ingrese la nueva cantidad contada y guarde.

---

### Etapa 3 — Segundo Reconteo / Conciliación
- **Objetivo:** Resolver las diferencias que persistieron después del Primer Reconteo.
- **Cómo operar:**
  - Utiliza la misma mecánica de lista y captura rápida que la Etapa 2, pero incluye únicamente los ítems que continúan con discrepancia.
  - Los ítems que ya cuadraron en etapas anteriores salen automáticamente de la lista.

---

### Etapa 4 — Verificación Final (Resolución Asistida)
- **Objetivo:** Cerrar de forma definitiva los ítems críticos que mantienen diferencias después de las tres rondas previas.
- **Diferencia clave respecto a las etapas anteriores:**
  - En esta fase, el conteo deja de ser ciego. Tanto en la lista como en el modal de captura se muestra el **historial completo** del producto:
    - **`S`:** Cantidad teórica en Sistema.
    - **`E1`:** Cantidad contada en Etapa 1.
    - **`E2`:** Cantidad contada en Etapa 2.
    - **`E3`:** Cantidad contada en Etapa 3.
  - Con esta información visible, el auditor o supervisor puede confirmar la cantidad real definitiva.

---

## Reglas Importantes en Todas las Fases

1. **Control de conteos duplicados:**
   - Si intenta registrar un producto que ya fue contado en la misma ubicación dentro de la fase actual (ya sea por usted o por otro auditor), la aplicación mostrará el aviso **Conteo Previo Detectado** indicando el auditor y la cantidad anterior.
   - Si desea actualizar el valor, pulse **Corregir** para reemplazar el registro previo en lugar de duplicarlo.

2. **Cambio de fase automático:**
   - Cuando el administrador avanza o cierra una etapa desde el servidor, la aplicación móvil cierra automáticamente su sesión activa y lo devuelve al menú principal para evitar registros en una fase cerrada.

3. **Actualización en tiempo real:**
   - Cada conteo o corrección registrada desde la app móvil o la web se refleja en vivo en el panel de conciliación administrativa.
