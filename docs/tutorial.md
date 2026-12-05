# Recorrido de bienvenida — diseño

Cómo se presenta YAOP la primera vez, en móvil, web y escritorio.

Autoridad: [docs/product.md](product.md) §21.1 (el tutorial son **objetos reales y borrables**,
es/en → este documento lo concreta), §2 (principios), §5 (diario), §7 (consultas y conjuntos),
§19 (colecciones), §21.2 (accesibilidad), §21.3 (glosario). Cuando algo choque, manda `product.md`.

---

## 1. Principio: el recorrido es contenido, no chrome

El usuario nuevo no necesita un tour sobre la interfaz: necesita **algo dentro de la bóveda que
le enseñe el modelo usando el modelo**. Por eso el recorrido se siembra como objetos reales
(tareas, una nota, una etiqueta, un conjunto) y progresa cuando el usuario *hace* las cosas.

Qué se descarta y por qué:

| Se descarta | Motivo |
|---|---|
| Coach-marks / spotlight con anclas | Móvil no tiene ni un `testTag`; escritorio tiene 8 `objectName` y su onboarding vive en **otro motor QML** que se destruye; web no tiene ids por ítem de nav. El ancla se rompe con cada layout e idioma, y hay que mantenerla tres veces. |
| Carrusel de pantallas antes de tener datos | Enseña features sin valor: el usuario no recuerda nada y no ha hecho nada. |
| Modal bloqueante al terminar la bóveda | El primer minuto es el más frágil; un modal convierte "empezar" en "leer". |
| Gamificación (rachas, insignias, confeti) | No está en el producto; añade estado y ruido. |
| Auto-avance animado entre pasos | Rompe `reduceMotion` / `prefers-reduced-motion` y se siente como una presentación. |

Lo que el recorrido **sí** usa: objetos, tareas con `status`, una etiqueta, un conjunto guardado,
el diario de hoy, la captura rápida y los ajustes. Todo ya existe en las tres apps.

---

## 2. El recorrido en tres capas

```
   crear bóveda (onboarding actual, sin cambios)
              │
              ▼
   ①  RECEPCIÓN   diario de hoy creado  +  una tarjeta en Inicio: «Primer día · 0/5»
              │                       (Empezar el recorrido · Seguir a lo mío)
              ▼
   ②  RECORRIDO   5 misiones que son tareas reales + nota «Bienvenida» + conjunto «Recorrido»
              │    el progreso es el propio `status` de cada tarea (se sincroniza)
              ▼
   ③  GRADUACIÓN  tarjeta → «Recorrido completo»: «Borrar el recorrido» / «Volver a verlo»
```

**Capa 1 — Recepción.** Al terminar la creación de la bóveda (no al restaurar ni al emparejar),
aterrizar en **el diario de hoy ya creado y con el cursor dentro**, nunca en un inicio vacío. La
tarjeta «Primer día» es una sola pieza de chrome, descartable, que muestra `N/5` y abre el
recorrido. Es la única UI nueva fuera de los objetos.

**Capa 2 — Recorrido.** Cinco misiones (abajo) más:

- **Nota «Bienvenida»** — el mapa: qué es una bóveda, que todo está cifrado y que el servidor es
  opcional, y la lista de las 5 misiones. Sin menciones en su texto (ver §5: contaminaría la
  señal de "mención creada").
- **Etiqueta `Recorrido`** — objeto tipo Tag con id `tag_recorrido` (el `tagKey(name)` de
  `spec/object.md`); las misiones la llevan en su propiedad `tags` como `["Recorrido"]`, que es lo
  que guarda el contrato (el nombre, no el id).
- **Conjunto `Recorrido`** — objeto tipo Set con
  `properties.query = {version:1, types:["task"], filters:[{prop:"tags", op:"has_any", value:["Recorrido"]}], sort:[{prop:"tutorial_step", dir:"asc"}]}`
  → progreso en vivo y la vista que enseña qué es una consulta guardada (`spec/query.md`).

**Capa 3 — Graduación.** Con `5/5` la tarjeta pasa a «Recorrido completo · ahora es tuyo» con dos
acciones: **Borrar el recorrido** (manda a la papelera los 8 objetos del recorrido, 30 días como
cualquier cosa) y **Dejarlo**. En Ajustes queda «Volver a sembrar el recorrido», idempotente por
ids estables.

---

## 3. Las cinco misiones

Cada misión es **una tarea** (`type_id: "task"`) con su cuerpo de 1–2 frases. Rige: un verbo por
misión, dos frases como máximo, ninguna feature se nombra antes de usarla.

| # | Título (es / en) | Enseña | Se cumple cuando |
|---|---|---|---|
| 1 | Hoy, una línea / Today, one line | El diario es la puerta; se guarda solo | el diario de hoy tiene texto |
| 2 | Todo es un objeto / Everything is an object | Captura → objeto con tipo y editor | se crea un objeto que no es del recorrido |
| 3 | Conectar / Connect | Menciones `@` y retroenlaces | existe una mención en un objeto ajeno al recorrido |
| 4 | Etiqueta sólo si la eliges / A tag only when you pick it | `#` abre el selector; el texto no se convierte solo | existe una etiqueta en un bloque |
| 5 | Encontrar sin IA / Find without AI | Conjunto = consulta guardada, resultado en vivo | se abre un conjunto |

Copy completo (cuerpo de cada tarea y textos de chrome) vive **en el fixture** (§4), no en la UI.

Cobertura de `product.md` §21.1: diario → 1 · tipos → 2 · captura → 2 · menciones → 3 ·
etiquetas → 4 · consultas → 5 · colecciones → **no** (sólo existen en escritorio, §19): la nota
«Bienvenida» las menciona como siguiente paso, no como misión.

Tipografía del progreso: texto `3/5`, nunca una barra animada.

---

## 4. Contrato de datos

Fuente única: `spec/fixtures/tutorial/tour.json` (nuevo), con el grafo de objetos y el copy por
idioma con la forma de `spec/fixtures/types/standard.json` (`labels: {en, es}`). Cada plataforma
lo aplica una vez con su propio codec; nada de copy duplicado en recursos.

Ids estables (la siembra es idempotente; si el objeto existe, no se toca):

| Id | Objeto |
|---|---|
| `tut.welcome` | nota «Bienvenida» (`note`) |
| `tag_recorrido` | etiqueta «Recorrido» (`tag`, id canónico de `tagKey`) |
| `tut.set` | conjunto «Recorrido» (`set`, la consulta de §2) |
| `tut.1` … `tut.5` | las cinco misiones (`task`) |

Propiedades sueltas de cada misión (no se tocan los tipos base, §16.1):

| Propiedad | Tipo | Para qué |
|---|---|---|
| `tutorial_step` | número 1–5 | orden del conjunto y número visible |
| `tutorial_signal` | texto, una de `journal_text`, `object_created`, `mention_created`, `tag_picked`, `set_opened` | qué señal la completa |

`status` es la propiedad normal de tarea: **es el progreso y viaja por sync**. No hay estado de
tutorial en el servidor ni en el op log más allá de esos objetos.

Reglas de siembra:

- Sólo tras **crear** una bóveda nueva, en el dispositivo que la crea. Restaurar (24 palabras),
  emparejar (QR) e iniciar sesión **no siembran**: ya hay contenido real.
- Se salta si ya existe cualquier objeto con id `tut.*` o `tag_recorrido`, o si la preferencia
  local dice `tour.seeded = true`.
- Se puede volver a sembrar desde Ajustes; nunca automáticamente después de que el usuario lo
  borre.

---

## 5. Completado: automático con respaldo manual

Una función pura por plataforma, sin efectos:

```
tutorial::satisfied(signal, facts) -> bool        // desktop: pkmcore/tutorial.{h,cpp}
tutorialSatisfied(signal, facts)                  // mobile: ui/tutorial/
satisfied(signal, facts)                          // web: src/core/tutorial.ts
```

`facts` se calcula del store local, una vez, al abrir la sesión y al volver a Inicio (nunca por
tecla):

| Señal | Hecho que la cumple |
|---|---|
| `journal_text` | el objeto `journal` de hoy tiene algún bloque con texto |
| `object_created` | existe un objeto con `@created_at` posterior a `tut.welcome` que no empieza por `tut.` |
| `mention_created` | algún objeto ajeno al recorrido tiene un run de tipo mención |
| `tag_picked` | algún objeto tiene un run de etiqueta en un bloque (no la propiedad `tags`) |
| `set_opened` | hecho de UI: se abrió la vista del conjunto (flag local de sesión + preferencias) |

Reglas:

1. Cuando `satisfied` es cierto, la tarea pasa a `status: done` **una vez**, sin animación ni
   diálogo.
2. El usuario puede marcar o desmarcar la tarea a mano en cualquier momento: la tarea es la
   verdad. Desmarcar no vuelve a disparar la detección en esa sesión.
3. Si una señal no llega (p. ej. el usuario ya tenía menciones antes de empezar), la misión sigue
   abierta y se completa a mano; nunca se bloquea el final del recorrido.
4. Ninguna señal lee contenido para mostrarlo: sólo cuenta. Nada sale del dispositivo.

---

## 6. Por plataforma

| | Móvil (Compose) | Web (React) | Escritorio (Qt Quick) |
|---|---|---|---|
| Aterrizaje tras crear | `OnboardingScreen` `commit()` → hoy (`DailyScreen`) | `registerVault` → pestaña `today` | `onb.commit()` → `Main.qml` página `journal` de hoy |
| Tarjeta «Primer día» | `HomeScreen` (sección superior) | barra lateral, primer ítem de Fijados | `HomePage` |
| Dónde vive el recorrido | objeto fijado + conjunto | pestaña «Recorrido» + Fijados | ítem de `ShellSidebar` bajo Fijados |
| Preferencias locales | `HomePrefs` (`yaop_ui_prefs`) | `localStorage['yaop.tour']` | `Settings{category:"tutorial"}` (patrón del tip de teclado) |
| Volver a sembrar | Ajustes → `HomePane` | Ajustes → General | `SettingsSheet` |
| Función pura | `core/tutorial/TutorialPolicy.kt` | `core/tutorial.ts` | `pkmcore/tutorial` |

Notas por plataforma:

- **Móvil:** el tutorial no puede pintarse antes del desbloqueo (`LockScreen` precede a todo) ni
  mientras `hasVault == null` (pantalla en blanco). Se dispara en el callback `onDone()` del
  onboarding. Sin `testTag` nuevos no hay UI que anclar, así que no hacen falta.
- **Web:** `status !== 'ready'` no monta el shell, así que la tarjeta sólo puede existir ya dentro.
  El auto-bloqueo de 15 min no rompe nada: el recorrido es estado persistido (objetos + flag), se
  retoma donde estaba. Nunca guardar nada del recorrido junto a la VK.
- **Escritorio:** los objetos evitan el problema de raíz: no hace falta unificar el motor QML del
  onboarding con el del shell. Los popups son modales y atrapan foco: por eso el recorrido no
  abre ninguno. Las páginas son `Loader` perezosos (`everActive`): la tarjeta de Inicio no debe
  asumir que otra página existe.
- **i18n:** móvil y web ya tienen es/en. Escritorio **no tiene catálogos `.ts`** (ROADMAP): el copy
  del recorrido llega con el fixture y se elige por locale, sin esperar a la traducción de la UI.

---

## 7. Reglas de UI/UX

1. **Saltable desde el primer segundo** y reanudable: nunca se pierde el progreso ni se vuelve a
   empezar.
2. **No bloquea**: el recorrido nunca es un modal, nunca atrapa el foco ni cubre la navegación.
   El usuario puede escribir, salir, buscar y no volver.
3. **Una sola pieza de chrome**: la tarjeta. Todo lo demás son objetos con el editor normal.
4. **Progreso honesto**: `N/5` real, sin barra que se llene sola ni cuenta atrás.
5. **Cinco pasos, menos de 3 minutos**, cada uno por debajo de 30 s.
6. **Valor antes que instrucción**: la primera pantalla ya tiene el diario de hoy y su cursor.
7. **Copy**: un verbo, dos frases como máximo, cero jerga fuera del glosario (§21.3); se dice
   "objeto", "etiqueta", "conjunto" y se explica en la misma frase.
8. **Movimiento**: ninguna animación nueva que compita con el scroll; si se usa alguna, tokens
   (`--dur-*` / `Theme.fast|normal|slow` / `Motion.kt`) y respeto a `reduceMotion`.
9. **Accesibilidad (§21.2, OPEN)**: sin tamaños de texto fijos, etiquetas semánticas en la
   tarjeta, foco visible, objetivos ≥ 44 px, contraste del texto secundario ya existente. Los
   controles nuevos no deben cerrar la puerta a lo que venga.
10. **Borrable de verdad**: borrar el recorrido es un borrado normal (papelera, 30 días); nada de
    objetos escondidos ni resiembra silenciosa.
11. **Cero telemetría**: no hay analítica ni contadores remotos. La aceptación se mide en QA
    (§10), no en producción.

---

## 8. Estados y casos límite

| Caso | Qué pasa |
|---|---|
| Bóveda restaurada o emparejada | No se siembra. En Ajustes queda «Ver el recorrido de bienvenida». |
| El usuario borra la tarjeta antes de empezar | El recorrido sigue en Fijados; la tarjeta no vuelve a aparecer. |
| Borra el recorrido a medias | Se va a la papelera; Ajustes ofrece volver a sembrarlo. |
| El recorrido sincroniza a otro dispositivo | Es contenido normal: aparece el conjunto y las misiones. La **tarjeta** sólo la ve el dispositivo que sembró (flag local). |
| Bóveda vacía en un dispositivo emparejado | El primer arranque trae el bootstrap del servidor; la tarjeta no se pinta aunque no haya objetos todavía. |
| Cambio de idioma a mitad | Los títulos de las misiones son objetos: se quedan en el idioma en que se sembraron. La tarjeta y el cuerpo nuevo van al idioma actual. Aceptado. |
| Bloqueo de app activo | Se retoma tras desbloquear; nada se dispara antes. |
| Sin red / servidor apagado | Irrelevante: todo el recorrido es local (§15.7). |

---

## 9. Anti-alcance

- No hay conectar-servidor dentro del recorrido (`product.md` §21.1 ya lo pone en el onboarding,
  donde es saltable).
- No hay recorrido específico por look del escritorio (`noir`/`slate`/`sky`) ni por tamaño de
  ventana: son objetos.
- No se añaden `testTag`/`objectName` "por si un día hay coach-marks".
- No se toca el modelo: `tutorial_step`/`tutorial_signal` son propiedades sueltas (§16.1).
- No se traduce el escritorio: no hay catálogos todavía.

---

## 10. Plan y verificación

| Fase | Trabajo | Gate |
|---|---|---|
| 0 | `spec/fixtures/tutorial/tour.json` + test Go en `server/internal/simclient` que valide el grafo: ids únicos, el `has_any` de la consulta coincide con la etiqueta sembrada, cada `tutorial_signal` es una de las cinco, `tutorial_step` 1–5, bloques válidos (`spec/text.md`). | `go test ./...` en verde. |
| 1 | Escritorio: `pkmcore/tutorial` (función pura + test), siembra, tarjeta en `HomePage`, flag en `Settings`, entrada en Ajustes. QA con `--drive` + `--screenshot` de los estados: primer día, `2/5`, completo. | `yaop --selftest` y capturas deterministas de los 3 estados. |
| 2 | Móvil: `TutorialPolicy` (+ test), siembra en `onDone()`, tarjeta en `HomeScreen`, preferencias en `HomePrefs`. | `./gradlew testStressUnitTest` y una pasada manual en teléfono y tablet. |
| 3 | Web: `core/tutorial.ts` (+ test), siembra tras `registerVault`, tarjeta en el shell, `localStorage`. | `npm test` en `web/` y el flujo de creación de bóveda de punta a punta. |

Orden: contrato → escritorio (QA determinista, la iteración de copy más rápida) → móvil → web.

Aceptación: una persona que instala por primera vez completa `5/5` en menos de 4 minutos sin
abrir la documentación, y puede llegar a escribir su primera nota sin tocar el recorrido.

---

## 11. Abierto

- **Accesibilidad** (§21.2, OPEN): el recorrido se compromete a no bloquearla, pero no la resuelve.
- **Colecciones** (§19) como sexta misión cuando existan en las tres apps.
- **Catálogos `.ts`** del escritorio: cuando lleguen, el copy del fixture pasa a `.ts` si sigue
  haciendo falta.
- **Métricas**: si algún día se quiere saber si el recorrido funciona, será opt-in y local; hoy no
  hay nada.
