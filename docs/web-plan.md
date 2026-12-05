# Plan de Implementación — YAOP Web (`web/`)

Guía completa, fase por fase, para implementar el cliente Web de **YAOP** (local-first, cifrado E2EE en el navegador, conectado al backend Go en `server/`) siguiendo el diseño **YAOP × ElevenLabs UI** guardado en [`docs/design/yaop-elevenlabs.figcraft`](design/yaop-elevenlabs.figcraft).

Pensado para ejecutarse en sesiones ordenadas (Mistral Vibe con DeepSeek 1017 / GLM 5.3 / GLM Flash, o Claude Code), con **criterios de salida verificables (Gates)** al final de cada fase.

---

## 0. Autoridad y Reglas No Negociables

Cuando haya duda entre documentos, manda este orden (`AGENTS.md`):
1. [`docs/product.md`](product.md) — decisiones de producto (lo marcado `REJECTED` no se construye).
2. [`spec/*.md`](../spec/) + [`spec/fixtures/`](../spec/fixtures/) — contratos de red, cripto, merge y consultas (ley para las plataformas).
3. [`ARCHITECTURE.md`](../ARCHITECTURE.md) y código de referencia en [`server/internal/simclient/`](../server/internal/simclient/) y [`server/internal/api/`](../server/internal/api/).

### Reglas obligatorias de seguridad para Web (`docs/product.md` §15 y §18)
- **Deshabilitado por defecto en el servidor**: solo se sirve mediante flag explícito (p. ej. `-serve-web <dir>`) pensado para LAN o VPN.
- **CSP estricto y cero terceros**: `default-src 'self'`, sin CDNs, sin Google Fonts remotas, sin analytics ni scripts externos. Las fuentes (`Geist`, `Inter`, `Geist Mono`) se sirven localmente embebidas en el bundle (con fallback limpio del sistema).
- **Vault Key (VK) solo en memoria**:
  - **PROHIBIDO** guardar la VK en `localStorage`, `sessionStorage` o IndexedDB sin cifrar.
  - Bloqueo automático por inactividad (configurable, p. ej. 15 min) y borrado inmediato de la VK al cerrar la pestaña o pulsar «Bloquear bóveda».
- **Cifrado y lógica 100% en cliente**: el servidor permanece ciego. Descifrado, merge HLC, búsqueda full-text, backlinks, consultas, grafo y vista previa ocurren en el navegador.
- **Build reproducible**: salida determinista con hashes verificables (`sha256sum` del dist).
- **No tocar**: `desktop/`, `mobile/`, ni `docs/design/yaop.figcraft`.

---

## 1. Diseño de Referencia (`docs/design/yaop-elevenlabs.figcraft`)

Si el agente tiene conectado el **MCP de FigCraft**:
1. Abrir `/home/sety/Projects/yaop/docs/design/yaop-elevenlabs.figcraft` con `open_file` (o verificar en `doc.list`).
2. Inspeccionar estructura con `inspect_document` (2 páginas: **Página 1** con 52 pantallas en 15 filas; **Página 2** `Sistema de Diseño`).
3. Usar `screenshot` y `get_node` sobre las pantallas relevantes de cada fase para copiar proporciones, radios, sombras, tipografía y micro-detalles.

### Mapa de las 52 pantallas en `yaop-elevenlabs.figcraft`
- **Página 2 (`Sistema de Diseño`)**: tokens de color, 7 orbes pastel radiales por tipo, escala tipográfica, primitivas y componentes custom PKM.
- **Fila 1 (`01`–`03`)**: Diario de Hoy, Biblioteca de Objetos/Consultas, Objeto Libro + menú de bloques `/`.
- **Fila 2 (`04`–`08`)**: Paleta de Comandos `⌘K`, Grafo de Conocimiento, 3 vistas Android.
- **Fila 3 (`09`–`11`)**: Enlace Web (OpenGraph + Revisado), Imagen (Visor + OCR + Referencias), Libros (Estantería + Tabla).
- **Fila 4 (`12`–`14`)**: Audio (Estudio, Capítulos, Notas), PDF (Visor, Miniaturas, Notas), Vistas Laterales / Panel Dividido (Split).
- **Fila 5 (`15`–`17`)**: Calendario, Hábitos, Editor de Tipos y Propiedades.
- **Fila 6 (`18`–`20`)**: Pizarra / Whiteboard, Persona (Perfil + Backlinks), Ajustes + Emparejamiento QR + E2EE.
- **Fila 7 (`21`–`23`)**: Menú `@` (fechas, tipos, crear) + `#` + Hover Preview; Catálogo de bloques puestos (imagen, weblink, tabla, toggle, código, LaTeX, colores); Acciones de bloque (`+`, `⋮⋮`), barra flotante de texto y propiedades sueltas.
- **Fila 8 (`24`–`28`)**: Bandeja «Por revisar», Consultas + Kanban de Tareas, 3 vistas Android (Editor + toolbar móvil, Onboarding BIP39 24 palabras, Bloqueo PIN/Biometría).
- **Fila 9 (`29`–`31`)**: Día con barra de pestañas + Sidebar de `Tipos de objeto` + Panel derecho `Explorar`; Galería de Enlaces Web (favicon, dominio, `↗`, etiquetas); Lightbox Dividido (`2 / 30 < >`).
- **Fila 10 (`32`–`34`)**: Galería de Libros (portadas verticales y extractos de bloques); Galería de Imágenes (mosaico cuadrado) + `Explorar`; Modal Quick-View de Nota con Hover Preview + fade-out (`1 / 7 < >`).
- **Fila 11 (`35`–`37`)**: Editor avanzado (toggles anidados con guías verticales, encabezados dentro de toggle, LaTeX centrado, chips de fecha y rango fecha-hora); Modal de Configuración completo + Hub de `Tipos de objeto`; **Modo Oscuro ElevenLabs**.
- **Fila 12 (`38`–`40`)**: Etiquetas en cabecera de nota + etiquetas de bloque (inline y margen) + inspector lateral; Página de etiqueta (`#local-first`: objetos + bloques etiquetados); Índice y gestor de etiquetas (jerarquía, colores pastel, fusión).
- **Fila 13 (`41`–`46`, móvil `390 × 844`)**: Biblioteca de Objetos en cuadrícula + consultas guardadas y CTA «Crear objeto»; Calendario (segmentado Mes/Semana/Día, rejilla mensual con puntos de actividad y agenda); Grafo de Conocimiento (lienzo con orbes, leyenda por tipo y conexiones más fuertes); Paleta de Búsqueda `⌘K` como hoja inferior con resultados y comandos; Ajustes / Sync E2EE (perfil, estado de sync, seguridad, bloqueo de bóveda); **Modo Oscuro ElevenLabs** del Diario.
- **Fila 14 (`47`–`49`, tableta `1024 × 768`)**: Diario de Hoy con sidebar de tipos + editor + panel `Explorar` de 288 px; Editor de Bloques con riel de iconos, barra de formato flotante y panel de vista previa/propiedades/enlaces; Biblioteca de Objetos en tarjetas de tipo con inspector de tipo (propiedades y vistas guardadas).
- **Fila 15 (`50`–`52`, tableta `1024 × 768` / vertical `768 × 1024`)**: Calendario con rejilla, mapa de actividad de 12 semanas, hábitos con barras de progreso y resumen del mes; Objeto Libro vertical con portada, etiquetas, citas, extractos y panel de propiedades; **Modo Oscuro** del editor de tableta con panel `Explorar`.

### Tokens visuales base (Claro + Oscuro)
| Token | Claro (`light`) | Oscuro (`dark`, pantalla `37`) | Uso |
|---|---|---|---|
| `--bg-canvas` | `#FFFFFF` | `#0F0E0D` | Lienzo principal / editor |
| `--bg-sidebar` | `#FAFAFA` | `#151413` | Sidebar, barra de pestañas, panel `Explorar` |
| `--bg-subtle` | `#F5F4F1` | `#1C1A18` | Pills secundarias, tarjetas sutiles, inputs |
| `--bg-active` | `#EFECE7` | `#24211E` | Elemento seleccionado en navegación / tabs |
| `--border` | `#E7E5E4` | `#292624` | Bordes 1px |
| `--border-subtle` | `#F0EEEC` | `#262320` | Divisores internos |
| `--ink-primary` | `#0C0A09` | `#F5F5F4` | Títulos y texto principal |
| `--ink-body` | `#292524` | `#D6D3D1` | Cuerpo editorial |
| `--ink-secondary` | `#57534E` | `#A8A29E` | Etiquetas y texto secundario |
| `--ink-muted` | `#78716C` | `#78716C` | Metadatos y placeholders |
| `--cta-bg` / `--cta-fg` | `#0C0A09` / `#FFFFFF` | `#FFFFFF` / `#0C0A09` | Botón pill primario |
| `--ok` | `#047857` (`#ECFDF5`) | `#34D399` (`rgba(16,185,129,0.16)`) | Estado E2EE / revisado |
| `--danger` | `#DC2626` | `#F87171` | Acciones destructivas / revocar |

- **Tipografía**: `Geist` (`300 Light` en títulos con `letter-spacing: -0.025em`), `Inter` (`400/500/600` UI y cuerpo), `Geist Mono` (`400/500` metadatos, atajos, contadores).
- **Orbes pastel radiales por tipo**: Diario/E2EE (`#A7F3D0 → #38BDF8`), Proyecto (`#FDE68A → #FB923C`), Libro (`#DDD6FE → #818CF8`), Audio/Voz (`#FBCFE8 → #A78BFA`), Persona (`#FED7AA → #F472B6`), Enlace Web (`#CCFBF1 → #2DD4BF`), Nota (`#E2E8F0 → #64748B`).
- **Animaciones**: 120–180 ms, curva `cubic-bezier(0.2, 0.8, 0.2, 1)`, exclusivamente `transform` y `opacity`, respetando `prefers-reduced-motion`.

---

## 2. Stack y Arquitectura de `web/`

Mantener dependencias mínimas, auditables y de alto rendimiento:
- **Build & Test**: Vite + TypeScript (`strict: true`) + Vitest.
- **UI**: React 19 (o Preact) + CSS custom properties (tokens únicos en `web/src/styles/tokens.css`, sin frameworks pesados).
- **Criptografía**:
  - WebCrypto nativo (`SubtleCrypto`) para HKDF-SHA256, HMAC-SHA256 y SHA-256.
  - `@noble/ciphers` (XChaCha20-Poly1305, auditado, zero-deps, puro JS) y `@noble/curves` (X25519).
  - `fzstd` (descompresión zstd ligera) + compresión zstd o envelope `0x01` según tamaño.
- **Renderizado especializado (carga lazy / code-splitting)**:
  - KaTeX local (LaTeX), Shiki/Prism ligero local (código), `pdfjs-dist` local (PDF), Canvas 2D / WebGL ligero (Grafo y Whiteboard).
  - Virtualización de listas largas (`@tanstack/react-virtual` o virtualizador ligero propio).

### Estructura objetivo
```text
web/
  index.html
  vite.config.ts
  tsconfig.json
  package.json
  src/
    core/                  # 100% puro, sin DOM ni React, testeado contra spec/fixtures/
      crypto/              # bip39.ts, hkdf.ts, aead.ts, envelope.ts, wireid.ts, pairing.ts
      model/               # types.ts, object.ts, blocks.ts, spans.ts, standardtypes.ts
      merge/               # hlc.ts, stamp.ts, merge.ts
      query/               # query.ts (filtros, orden, agrupación)
      search/              # fts.ts (índice local en memoria / Web Worker)
      storage/             # vaultdb.ts (IndexedDB cifrado con VK en memoria), outbox.ts
      sync/                # client.ts, engine.ts, stream.ts, assets.ts
    state/                 # Store reactivo (tabs, split pane, tema, sesión/lock, workspace)
    styles/                # tokens.css, motion.css, reset.css, fonts/
    components/            # Primitivas ElevenLabs (Orb, Pill, SplitButton, Modal, Popover, Tabs)
    editor/                # Editor de bloques completo + menús (/ @ #) + hover preview
    views/                 # Diario, Calendario, Enlaces Web + Lightbox, Libros, Imágenes,
                           # Audio, PDF, Por Revisar, Consultas (Kanban/Tabla/Galería/Lista),
                           # Grafo, Etiquetas (página + gestor), Persona, Configuración
    i18n/                  # es.ts, en.ts (cero cadenas literales sueltas en componentes)
  tests/                   # Suites contra ../spec/fixtures/ + integración
```

---

## 3. Plan de Implementación por Fases

### Fase 1 — Núcleo Puro: Cripto, Modelo, Merge y Consultas
**Objetivo**: compatibilidad binaria y semántica 100% exacta con Go (`simclient`), Kotlin y C++.

**Tareas**:
1. Inicializar `web/` con Vite, TypeScript estricto y Vitest.
2. Implementar `web/src/core/crypto/` siguiendo `spec/crypto.md`:
   - `bip39.ts`: cargar `spec/fixtures/crypto/bip39_english.txt` embebido; `entropyToMnemonic` / `mnemonicToEntropy` con validación estricta de checksum SHA-256 (sin "best effort").
   - `hkdf.ts`: `deriveSubkey(vk, domain)` con `salt = "yaop-vault/1"` para los 7 dominios (`objects`, `ops`, `snapshots`, `assets`, `thumbs`, `derived`, `ids`).
   - `aead.ts`: `AEAD_XCHACHA20_POLY1305` (HChaCha20 + RFC 8439 ChaCha20-Poly1305) con nonce aleatorio de 24 bytes y AAD.
   - `wireid.ts`: `HMAC-SHA256(subkey("ids"), real_id)` truncado a 16 bytes hex minúscula.
   - `envelope.ts`: formato `0x01` (raw) y `0x02` (zstd) con `key_epoch` autenticado y AAD `"<domain>/<wire_id>"`.
   - `pairing.ts`: QR JSON estricto, X25519, código corto de 6 dígitos (`yaop-pairing/1`), `vk-transfer` y `enroll_key`; también decoder estricto del setup QR.
3. Implementar `web/src/core/model/` (`spec/object.md`, `spec/text.md`, `spec/types.md`).
4. Implementar `web/src/core/merge/` (`spec/merge.md`): HLC determinista, `stampWire` y `mergeWire` (con `field_hlc`, `block_hlc`, `deleted_blocks`, `block_anchor`).
5. Implementar `web/src/core/query/` (`spec/query.md`): operadores, filtros compuestos, orden y agrupación.

**Gate de salida Fase 1**:
- Tests automáticos que leen directamente `../spec/fixtures/crypto/`, `hlc/`, `stamp/`, `merge/`, `query/`, `object/`, `types/`.
- `cd web && npm test` en **100% verde**.
- Commit sugerido: `web:core: crypto, merge and query passing spec fixtures`.

---

### Fase 2 — Almacenamiento Local-First Cifrado, Sync Real y Servidor Hardened
**Objetivo**: la app funciona offline, cifra todo en IndexedDB usando la VK en memoria, y sincroniza en tiempo real contra `server/cmd/yaop-server`.

**Tareas**:
1. `web/src/core/storage/vaultdb.ts`:
   - Almacén IndexedDB donde **cada registro se guarda cifrado** (envelope `objects` / `assets`) usando la VK en memoria.
   - Al cerrar sesión o bloquear por inactividad, se limpia la VK y la caché descifrada en memoria (`Uint8Array.fill(0)`).
   - `outbox.ts`: cola persistente (cifrada) que colapsa ediciones repetidas del mismo objeto antes de subir.
2. `web/src/core/search/fts.ts`:
   - Índice invertido local en memoria (o Web Worker) construido al desbloquear la bóveda y actualizado incrementalmente en cada guardado (latencia objetivo < 16 ms en 5.000 objetos).
   - Índices secundarios para: backlinks, menciones `@`, etiquetas de objeto y **etiquetas de bloque** (`#tag`).
3. `web/src/core/sync/`:
   - Cliente HTTP contra `server/internal/api/` (`GET /v1/sync/status`, `GET /v1/sync/bootstrap`, `POST /v1/sync/pull`, `POST /v1/sync/push`, `GET /v1/sync/stream` SSE/WS, `/v1/devices/*`, `/v1/pairing/*`, `/v1/assets/*`).
   - Ciclo completo de sincronización idempotente (`op_id`), manejo de `429 rate_limited` con `Retry-After`, saltando ops corruptas sin bloquear el pull (`ARCHITECTURE.md` regla 5).
   - Descarga/subida cifrada de assets y portadas WebP con caché local.
4. `server/` (cambio mínimo y opt-in según §18):
   - Añadir flag opcional `-serve-web <dir>` (vacío / deshabilitado por defecto).
   - Cuando está activo, servir archivos estáticos de `<dir>` con cabeceras de seguridad estrictas: `Content-Security-Policy` sin terceros, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`.

**Gate de salida Fase 2**:
- Test de integración contra `yaop-server` en local: crear objeto en cliente web → push cifrado → pull desde un segundo cliente (o `simclient`) → merge sin conflictos y contenido idéntico.
- Verificar en DevTools/tests que `localStorage` y `IndexedDB` no contienen jamás la VK ni texto plano.
- `cd web && npm test` y `./tools/check.sh` en verde.
- Commit sugerido: `web:sync: encrypted IndexedDB, sync loop and opt-in server static hosting`.

---

### Fase 3 — Shell ElevenLabs, Onboarding E2EE y Editor de Bloques Completo
**Objetivo**: experiencia de escritura principal al nivel del cliente de escritorio, fiel a `yaop-elevenlabs.figcraft` (pantallas `01`, `03`, `14`, `20`–`23`, `27`–`29`, `34`, `35`, `37`, `38`).

**Tareas**:
1. **Sistema de diseño y temas (`web/src/styles/` + `web/src/components/`)**:
   - Tokens claro + oscuro (`[data-theme="dark"]`), fuentes embebidas, orbes radiales, pills, split-button `+ Nuevo | ▾`, modales, popovers y transiciones fluidas.
   - i18n completo `es.ts` / `en.ts`.
2. **Onboarding y Bloqueo local (`20`, `27`, `28`)**:
   - Flujo inicial: crear bóveda (mostrar 24 palabras BIP39 + confirmación obligatoria de palabras aleatorias + aviso de irrecuperabilidad §15.2), restaurar con 24 palabras, o emparejar escaneando/pegando QR + código corto de 6 dígitos.
   - Pantalla de bloqueo por PIN/inactividad y botón de bloqueo rápido en el footer de la sidebar.
3. **Shell de escritorio (`29`, `14`, `37`)**:
   - Barra superior de pestañas (`‹ ›`, pestañas con icono y `×`, `+`, toggle de panel dividido `◫`).
   - Sidebar con selector de bóveda (`Notas ↕`), `+ Nuevo` + lupa `⌕`, `Calendario`, `Tareas`, `Por revisar (N)`, `Fijados`, lista completa de **`Tipos de objeto`** con contadores en hover (`8 •••`) y barra inferior compacta (`E2EE · 0 pend.`, ajustes, tema claro/oscuro, bloqueo).
   - Panel lateral derecho intercambiable: **`Explorar`** (`Gráfico`, `Buscar`, `Contenido relevante`), **Inspector de propiedades/etiquetas** o **segundo objeto en Split View**.
4. **Editor de bloques completo (`21`, `22`, `23`, `34`, `35`, `38`)**:
   - Atajos de teclado fieles a [`docs/keyboard.md`](keyboard.md) y conversión Markdown al inicio de bloque (`# `, `- `, `[] `, `> `, `` ``` ``, `---`).
   - **Cabecera del objeto**: chip de tipo, título `Geist Light`, **fila de etiquetas `#` arriba** con pills pasteles + popover `+ Etiqueta` (buscar, crear y elegir color).
   - **Bloques soportados**: párrafo, H1–H3, listas (viñeta, numerada, checklist), **toggles anidados con líneas guía verticales y encabezados dentro**, cita, callout, código con selector de lenguaje y copiar, LaTeX (`$...$` inline y `$$...$$` centrado), tabla nativa, divisor, imagen colocada (`WebP`, tamaño, pie de foto), tarjeta weblink (completa / compacta / enlace), audio y referencia de archivo/PDF.
   - **Etiquetas de bloque (`38`)**: `#etiqueta` inline dentro del texto y pills de etiqueta en el margen derecho del bloque (`+#`), reflejadas en el inspector `# Etiquetas en esta nota`.
   - **Interacciones del editor**:
     - Menú `/` (bloques), menú `@` (objetos, tipos por slug, fechas relativas `@hoy`/`@mañana`, rangos fecha-hora y `+ Crear "..." como Tipo`), menú `#` (etiquetas).
     - Tiradores `+` y `⋮⋮` con menú contextual (convertir en, duplicar, color de bloque, mover, copiar enlace al bloque) y drag & drop de bloques.
     - Barra flotante oscura al seleccionar texto (`B`, `I`, `U`, `S`, código, enlace, color, resaltar).
     - **Hover Preview Card con desvanecido inferior (*fade-out*)** y mini-barra `✎ | ⤢` al pasar sobre cualquier mención.
     - Propiedades sueltas colapsables cuando un objeto cambia de tipo (§16.1).

**Gate de salida Fase 3**:
- Escribir, anidar toggles, etiquetar nota y bloques, mencionar objetos/fechas, recargar la página (desbloqueando de nuevo), y comprobar persistencia cifrada + sync con `yaop-server`.
- Fluidez: escribir en una nota de 1.000 bloques sin lag visible (< 16 ms por pulsación, usando virtualización/render memoizado por bloque).
- Commit sugerido: `web:editor: ElevenLabs shell, E2EE onboarding and full block editor`.

---

### Fase 4 — Galerías, Vistas Especializadas, Etiquetas, Grafo y Configuración
**Objetivo**: paridad funcional con las 40 pantallas de escritorio/Android de `yaop-elevenlabs.figcraft` (y con las filas 13–15 de móvil y tableta para las vistas adaptativas).

**Tareas**:
1. **Calendario y Diario (`15`, `29`, `34`)**:
   - Switcher `Mes | Semana | Tres días | Día` + `‹ Hoy ›`.
   - Vista de Día con cabecera en dos niveles (`Viernes` + `Hoy`, fecha + `Semana N`), sub-tabs `Todo | Nota diaria | Creado Hoy`, cápsula de nota de voz / `•••` y botón `☐ Revisado`.
   - Modal Quick-View de nota con paginador `1 / N ‹ ›`.
2. **Galerías con micro-detalles (`09`–`13`, `24`, `30`–`33`)**:
   - Barra común de tipo: icono grande + título + `⌕`, `•••`, split-button `+ Nuevo | ▾`; barra de vistas `Vista general | Todo` + cápsula `N | Filtrar  ⇅  ▤  ⊞ ▾  ⚙`.
   - **Enlaces web (`30`, `31`)**: cuadrícula de 4 columnas (chip, portada 16:9 o estado `Sin portada OpenGraph`, favicon + dominio + `↗`, etiqueta/`Vacío`) + **Lightbox Dividido 50/50 (`2 / 30 ‹ ›`)** con visor/reproductor a la izquierda y ficha editable a la derecha.
   - **Bandeja «Por revisar» (`24`)**: cola de enlaces pendientes con filtros (`Sin revisar`, `Revisados`, `Artículo`, `Vídeo`, `Podcast`) y acción rápida `✓ Marcar revisado`.
   - **Libros (`11`, `32`)**: tarjetas con portada vertical centrada **o** vista previa de bloques indentados cuando no tiene portada, más pie `○ Autor` y `◇ Etiquetas`, y vista Tabla alternativa.
   - **Imágenes (`10`, `33`)**: mosaico cuadrado 3×3 limpio + visor con referencias y OCR.
   - **Audio (`12`) y PDF (`13`)**: reproductor con forma de onda, capítulos y notas con marcas de tiempo; visor PDF con miniaturas y notas sincronizadas.
3. **Consultas (Sets), Tareas, Hábitos y Persona (`16`, `19`, `25`)**:
   - Constructor visual de consultas (`Tipo = Tarea AND Proyecto = @...`, `Orden`, `Agrupar`) con vistas **Kanban / Tabla / Galería / Lista** y arrastrar tarjetas entre columnas en Kanban.
   - Cuadrícula semanal de Hábitos y rachas; perfil de Persona con enlaces entrantes.
4. **Sistema de Etiquetas completo (`39`, `40`)**:
   - **Página de etiqueta (`#local-first`)**: filtros (`Todo`, `Objetos`, `Bloques etiquetados`), cuadrícula de objetos y lista de **bloques sueltos etiquetados** con breadcrumb a su nota origen (`Ir al bloque ↗`).
   - **Índice y Gestor de etiquetas (`40`)**: tabla con soporte jerárquico (`#padre/hijo`), contadores separados de Objetos y Bloques, inspector lateral para renombrar, cambiar color pastel, asignar padre y **fusionar etiquetas**.
5. **Paleta `⌘K`, Grafo, Whiteboard y Modal de Configuración (`04`, `05`, `17`, `18`, `20`, `36`)**:
   - Paleta `⌘K` instantánea (buscar objetos, etiquetas, comandos y crear al vuelo).
   - Grafo local interactivo en Canvas 2D (zoom, pan, filtro por tipo, vista previa lateral).
   - Pizarra / Whiteboard básica con nodos arrastrables de objetos y conectores.
   - **Modal de Configuración (`36`)**: buscador interno, secciones (`Bóveda y Cuenta`, `General`, `Espacio`, `Integraciones`), **Hub de `Tipos de objeto`** (personalizados + básicos + editor de propiedades `17`), emparejamiento QR, dispositivos, backup `.yaop` y exportación Markdown (con confirmación explícita §15.6).

**Gate de salida Fase 4**:
- Navegación completa sin errores en consola ni warnings de TypeScript (`tsc --noEmit`).
- Todos los flujos principales probados en modo claro y modo oscuro.
- Commit sugerido: `web:views: galleries, lightbox, kanban queries, tags, graph and settings`.

---

### Fase 5 (Final) — Pulido, Rendimiento, Auditoría §18 y Verificación E2E
**Objetivo**: cliente listo para uso diario real junto a Desktop y Android.

**Tareas**:
1. **Auditoría de rendimiento**:
   - Code-splitting por ruta/visor pesado (PDF, KaTeX, Whiteboard, Grafo).
   - Verificar bundle inicial ligero, cero re-renders innecesarios al teclear en el editor, animaciones suaves a 60 fps.
2. **Auditoría de seguridad §18**:
   - Comprobar con DevTools Network que hay **0 peticiones a dominios de terceros**.
   - Comprobar cabeceras CSP desde `yaop-server -serve-web web/dist`.
   - Comprobar que bloquear la bóveda o cerrar la pestaña limpia la VK de memoria y que IndexedDB solo almacena blobs cifrados.
3. **Verificación cruzada**:
   - Levantar `yaop-server`, sincronizar cambios entre `web` y `simclient`/Desktop (edición simultánea → merge HLC sin pérdida).
4. **Documentación mínima**:
   - Añadir `web/README.md` (desarrollo, build reproducible con `sha256sum`, cómo servirlo en LAN/VPN con `yaop-server -serve-web`).

**Gate final**:
- `cd web && npm run typecheck && npm test && npm run build` en verde.
- `./tools/check.sh` en verde.
- Commit sugerido: `web: polish, §18 hardening and build docs`.

---

## 4. Prompts Listos para Mistral Vibe (por fase)

### Recomendación de modelo por fase
- **Fase 1 y Fase 2**: `DeepSeek 1017` (máxima precisión en cripto, fixtures y sync).
- **Fase 3 y Fase 4**: `GLM 5.3` o `DeepSeek 1017` (UI cuidada, editor y galerías).
- **Fase 5 y fixes cortos**: `GLM Flash` (rápido y económico).

### Prompts de cada turno
- **Turno 1 (Fase 1)**:
  > Lee `AGENTS.md`, `ARCHITECTURE.md`, `docs/product.md` (§15 y §18) y `docs/web-plan.md`. Ejecuta únicamente la **Fase 1** de `docs/web-plan.md`. No avances a la Fase 2 hasta que `cd web && npm test` pase todos los vectores reales de `spec/fixtures/` en verde.
- **Turno 2 (Fase 2)**:
  > Fase 1 aprobada. Ejecuta únicamente la **Fase 2** de `docs/web-plan.md` (IndexedDB cifrado con VK solo en memoria, búsqueda local FTS, cliente de sync contra `server/` y flag opcional `-serve-web` con CSP §18). Verifica con `cd web && npm test` y `./tools/check.sh`.
- **Turno 3 (Fase 3)**:
  > Fase 2 aprobada. Abre `/home/sety/Projects/yaop/docs/design/yaop-elevenlabs.figcraft` con el MCP de FigCraft (si está disponible) para revisar Página 2 y las pantallas `01, 03, 14, 21–23, 27–29, 34, 35, 37, 38`. Ejecuta únicamente la **Fase 3** de `docs/web-plan.md` (shell ElevenLabs claro+oscuro, onboarding BIP39/QR y editor de bloques completo).
- **Turno 4 (Fase 4)**:
  > Fase 3 aprobada. Revisa en `yaop-elevenlabs.figcraft` las pantallas `04, 05, 09–13, 15–19, 24, 25, 30–33, 36, 39, 40`. Ejecuta únicamente la **Fase 4** de `docs/web-plan.md` (calendario, galerías + lightbox dividido, consultas Kanban, etiquetas, grafo y modal de configuración).
- **Turno 5 (Fase 5)**:
  > Fase 4 aprobada. Ejecuta la **Fase 5 (Final)** de `docs/web-plan.md`: code-splitting, auditoría de rendimiento y seguridad §18, `npm run typecheck && npm test && npm run build`, `./tools/check.sh` y `web/README.md`.
