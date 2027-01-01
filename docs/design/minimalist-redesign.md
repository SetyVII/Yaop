# YAOP — Rediseño Minimalista (Referencia Aprobada)

Decisiones de UX, arquitectura de información y sistema visual aprobadas sobre la estética **ElevenLabs warm-minimal** de YAOP ([stitch.md](stitch.md), [web/src/styles/tokens.css](../../web/src/styles/tokens.css), [desktop/qml/Theme.qml](../../desktop/qml/Theme.qml)).

- **Proyecto de referencia en Google Stitch:** [Minimalist ElevenLabs PKM Redesign](https://stitch.google.com/projects/17921216486383218668)
- **Estado:** Referencia aprobada para futuras iteraciones e implementación en `web/`, `desktop/` y `mobile/`.

---

## 1. Consistencia del botón `+` y acciones primarias

Una sola acción primaria negra (`#0C0A09`, texto `#FFFFFF`) por pantalla. Nunca duplicar el CTA `+ Nuevo` dentro del contenido de la página.

| Contexto | Posición y forma del `+` | Función |
|---|---|---|
| **Escritorio / Web** | Único pill negro `+ Nuevo` en la cabecera de la barra lateral (`236px`) | Crear objeto / nota |
| **Escritorio / Web (acciones secundarias en cabecera)** | Píldora fantasma con borde `1px #E7E5E4` (ej. `Gestionar tipos`, `+ Nueva consulta`) | Acciones secundarias sin competir con `+ Nuevo` |
| **Android — Navegación (dock)** | Botón circular negro central `(+)` en el **slot 3 de 5** (`Inicio \| Diario \| (+) \| Tareas \| Buscar`). Nunca duplicar como FAB flotante al costado. Al abrir se gira a `(×)`. | Abre la hoja flotante `22px` de **Captura rápida** (input instantáneo arriba + cuadrícula `3×2` con iconos de línea sólidos, sin emojis) |
| **Android — Editor abierto (sin dock)** | Extremo derecho de la barra fija de edición de 1 fila (`TT \| ☑ \| @ \| # \| 🎙 \| 🖼 \| +`) | Insertar bloques dentro de la nota activa |

---

## 2. Consistencia de producto, colores y tipografía

Fuente de verdad visual: [stitch.md](stitch.md) y `DESIGN.md` en Stitch.

- **Superficies (piedra cálida, nunca grises azulados):** lienzo `#FFFFFF`, barra lateral / dock `#FAFAFA`, superficie sutil `#F5F4F1`, selección/activo `#EFECE7`, bordes `1px` `#E7E5E4` / `#F0EEEC` / `#D6D3D1`.
- **Tinta:** `#0C0A09` (títulos y CTA), `#292524` (cuerpo), `#57534E` (secundario), `#78716C` (atenuado), `#A8A29E` (sutil). **Nunca negro puro `#000000`.**
- **Color solo en el contenido:** paleta pastel de 10 pares (`spec/fixtures/types/standard.json`), **orbes pastel** en web/escritorio e **iconos de línea en color sólido** en Android. Sin emojis decorativos, sin degradados en el cromo, sin sombras coloreadas.
- **Tipografía:**
  - Web/Escritorio: *Geist* (títulos 600, `lh 1.14`), *Inter* (UI/cuerpo `14px`, `lh 1.65`), *Geist Mono* (atajos, fechas, contadores).
  - Android: *Inter Tight* (títulos/cuerpo) + *IBM Plex Mono* (`11px` MAYÚSCULAS `+10%` tracking en cabeceras de sección y dock).
- **Fidelidad al modelo de datos (`spec/fixtures/types/standard.json`):**
  - `Nota`: solo `Etiquetas` (sin campo `Estado`).
  - `Tarea`: `Estado` (`Sin empezar / En curso / Hecha`), `Vence`, `Prioridad` (`Baja / Media / Alta`), `Etiquetas`.
  - `Proyecto`: `Estado` (`Activo / En pausa / Completado`), `Etiquetas`.
  - `Enlace web`: checkbox `Revisado`, dominio/URL, portada local, `Etiquetas`.

---

## 3. Arquitectura de información (Escritorio / Web)

### Barra lateral unificada (`236px`, idéntica en todas las vistas)
1. **Cabecera:** marca `yaop` + único `+ Nuevo` (pill negro) + buscador compacto `Buscar… ⌘K`.
2. **Bloque superior — Tu día (solo 3 ítems):**
   - `Hoy`
   - `Tareas` *(con contador de pendientes)*
   - `Por revisar` *(con badge solo si > 0)*
3. **Bloque medio (condicional):** `Fijados` *(solo si hay objetos fijados)*.
4. **Bóveda — `Todos los tipos` (fila clicable):**
   - **Elimina los botones redundantes `Objetos` y `Tipos`.** Pulsar `Todos los tipos` abre la biblioteca unificada (`Galería | Lista | Tabla` + `Gestionar tipos`).
   - Debajo se listan los tipos activos con contador (`Notas`, `Proyectos`, `Libros`, `Enlaces web`, `Personas`, `Audio`, `Etiquetas`, **`Consultas`**). `Consultas` vive aquí, nunca en el bloque superior.
5. **Pie fijo (siempre anclado al fondo):** indicador `E2EE · Sincronizado` + iconos discretos para **`Grafo`**, **`Papelera`** y **`Ajustes`**.

### Barra de pestañas (`42px`)
- **Sin botón de texto «Explorar»:** a la derecha solo el icono discreto de panel contextual (`◫`) y `⋯` en objetos.

### Panel derecho contextual
- **En `Hoy` (`Día`):**
  - **Tira semanal compacta** (`L–D`) bajo cabecera desplegable `Diciembre 2026 ▾` (en vez de mes completo permanente).
  - **`Tareas de hoy`** (máx. 5 + `Ver todas →`).
  - **`Hábitos`** en lista vertical escalable (máx. 4–5 pendientes con anillo de progreso + racha, completados agrupados en `N completados ▾` + `Todos →`).
  - **`Creados hoy`** en filas compactas de 1 línea.
- **En una nota abierta (solo 2 pestañas, nunca 4 cortadas):** control segmentado **`Conexiones | Detalles`**:
  - **`Conexiones`:** micro-buscador inline (`Filtrar conexiones…`) + píldoras de tipo con contador + botón icono para desplegar/plegar el mini-grafo local + **`Referencias (N)`** (con agrupación `×N` y fragmento contextual de 1 línea) + **`Contiene (N)`** colapsable.
  - **`Detalles`:** **`Índice`** (pista vertical limpia con indicador activo, sin badges `H2/H3`) + **`Propiedades`** + **`Información`** (fechas, palabras, historial de versiones, `Cambiar tipo`, `Duplicar`).

---

## 4. Escritura sin ruido: Propiedades plegadas, Etiquetas y Alta escala

- **Propiedades ocultables por defecto (Desktop y Móvil):** bajo el título se muestra solo **una píldora resumen** (`Activo · @Clara · 8 propiedades ▾`), dejando 75–85 % del lienzo libre para escribir incluso con 8+ propiedades. Al tocarla se despliegan con scroll interno.
- **Etiquetas del objeto vs. Etiquetas de bloque:**
  - **Objeto:** píldoras **pastel llenas** fijas bajo el título (`#diseño`, `#producto`).
  - **Bloque:** micro-chips **más pequeños y ligeros** (borde `1px` y tipografía mono, ej. `#arquitectura`, `#pendiente`) al final del bloque concreto, sin competir visualmente con las etiquetas principales.
- **Visualización con muchos elementos (`14+ referencias`, `18+ creados`):**
  - Micro-buscador inline (`Filtrar…`) + píldoras de tipo con contador (`Todos · 18`, `Notas · 7`, `Enlaces · 6`…).
  - Filas compactas de 1 línea agrupadas por franja (`TARDE`, `MAÑANA`) dentro de tarjetas limpias (`22px` en móvil, `16px` en escritorio).

---

## 5. Flujo Android Móvil (`390×844`)

- **Dock inferior de 5 espacios (`#FAFAFA`, borde superior `1px #E7E5E4`):** `Inicio | Diario | (+) | Tareas | Buscar`.
- **`Diario`:** `Diciembre 2026 ▾` + tira semanal con puntos de actividad + selector `Diario | Referencias · N | Creados · N` + pastilla plegable inferior `Tareas de hoy · Hábitos ▾`.
- **`Nota abierta`:** selector de 2 pestañas (`Contenido | Conexiones · N`), propiedades plegadas en 1 píldora bajo el título, tags de bloque ligeros y barra fija de edición de 1 fila en la base.
- **`Tareas`:** tocar una tarea abre una **hoja inferior (`22px`)** para editar con un pulgar `Estado`, `Vence`, `Prioridad`, vínculos/etiquetas y acceso `Abrir editor completo →`.
- **`Buscar`:** sustituye las pestañas rígidas `Espacio | Tipos | Sets` por buscador inmediato + 1 fila de chips de alcance (`Todo`, `Notas`, `Tareas`, `Enlaces`…) + `RECIENTES` + `CONSULTAS` (tira horizontal) + `TIPOS` (cuadrícula 2 columnas + `GESTIONAR`).

---

## 6. Pantallas aprobadas en Stitch (`projects/17921216486383218668`)

### Escritorio / Web (`1440×900`, Fila 1 del lienzo)
| # | Pantalla | Node ID | Qué referencia |
|---|---|---|---|
| 01 | `[Desktop] 01 · Vista Hoy` | `node_6594791928257364626` | Barra lateral unificada, tira semanal desplegable, tareas del día y hábitos escalables |
| 02 | `[Desktop] 02 · Tareas` | `node_14599212981255338943` | Filtros por estado, creación inline, grupos por vencimiento y completadas plegadas |
| 03 | `[Desktop] 03 · Todos los tipos (Galería)` | `node_8108552928802684332` | `Todos los tipos` clicable, sin `+ Nuevo` duplicado, `Galería \| Lista \| Tabla` y tarjetas por tipo |
| 04 | `[Desktop] 04 · Consultas (Tabla)` | `node_2799531723844568990` | Consultas bajo `Todos los tipos`, reglas inline y tabla fiel al modelo (`Revisado` en Enlaces web) |
| 05 | `[Desktop] 05 · Nota abierta (Propiedades plegadas + Conexiones)` | `node_3070669752868873878` | Propiedades plegadas (`8 propiedades ▾`), tags de objeto vs. bloque e inspector con 14 referencias filtrables |
| 06 | `[Desktop] 06 · Nota abierta (Índice y Detalles)` | `node_2520444883212930393` | Nota estándar sin `Estado`, pestaña `Detalles` con `Índice`, propiedades y metadatos |
| 07 | `[Desktop] 07 · Grafo` | `node_18230216972812922765` | Grafo 2D plano estilo ElevenLabs, leyenda filtrable, vecindario resaltado e inspector |

### Android Móvil (`390×844`, Fila 2 del lienzo)
| # | Pantalla | Node ID | Qué referencia |
|---|---|---|---|
| 01 | `[Android] 01 · Inicio` | `node_7662377894156049720` | Resumen diario móvil |
| 02 | `[Android] 02 · Diario y Calendario` | `node_9769112316083778051` | Dock de 5 espacios, tira semanal, `Diario \| Referencias \| Creados` y pastilla plegable de tareas/hábitos |
| 03 | `[Android] 03 · Diario (18 Creados)` | `node_12196128734979784314` | Escalado de muchos creados con micro-filtro, chips con contador y filas agrupadas `TARDE / MAÑANA` |
| 04 | `[Android] 04 · Nota (Propiedades plegadas + Tags bloque)` | `node_15990782398711133335` | Máximo espacio de escritura, propiedades plegadas, tags de objeto vs. bloque y barra de edición de 1 fila |
| 05 | `[Android] 05 · Tareas y Edición rápida` | `node_2180974118297610963` | Hoja inferior `22px` de edición rápida de tarea con un pulgar |
| 06 | `[Android] 06 · Captura rápida (+)` | `node_11613931902623211839` | Panel flotante del botón `(+)` central con entrada instantánea y cuadrícula `3×2` sin emojis |
| 07 | `[Android] 07 · Buscar y Bóveda` | `node_4319903641748220880` | Buscador móvil unificado sin pestañas `Espacio \| Tipos \| Sets` + dock de 5 espacios |

---

## 7. Mapa rápido para implementación futura

- **Web (`web/src/`):** `views/Shell.tsx` (barra lateral unificada + pie + quitar botón «Explorar»), `views/Inspector.tsx` (2 pestañas `Conexiones | Detalles`, filtro inline en conexiones, grafo local plegable), `views/DayPanel.tsx` (tira semanal desplegable + hábitos escalables), `views/Library.tsx` & `views/Sets.tsx`, editor (propiedades plegadas + diferenciación visual de tags de bloque).
- **Desktop (`desktop/qml/`):** `ShellSidebar.qml` (quitar `Objetos`/`Tipos` sueltos, hacer `ALL TYPES` clicable, mover `Consultas` bajo tipos y utilidades al pie), `editor/EditorRail.qml` (reducir de 4 pestañas cortadas a 2: `Conexiones | Detalles`), `DayHabits.qml` (límite visible + completados plegados), `MiniMonth.qml` (modo tira semanal desplegable).
- **Android (`mobile/app/src/main/java/org/yaop/ui/`):** `spaces/SpacesScreen.kt` (sustituir `HomeSectionMode` `SPACE/TYPES/SETS` por buscador unificado), `editor/ObjectDetailScreen.kt` (2 pestañas `Contenido | Conexiones` + píldora plegable de propiedades + tags de bloque), `tasks/TasksScreen.kt` (hoja inferior de edición rápida), `main/CaptureCards.kt` (input instantáneo + iconos de línea sin emojis sobre el `(+)` central de `MainAppContainer.kt`), `daily/DailyScreen.kt` (tira semanal + filtro inline en `Creados`/`Referencias`).
