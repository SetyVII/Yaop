# Recorrido de bienvenida — diseño

Cómo se presenta YAOP la primera vez. Hecho en **móvil**; web y escritorio pendientes.

Autoridad: [docs/product.md](product.md) §21.1 (el tutorial son **objetos reales y borrables**,
es/en; este documento lo concreta), §2 (principios), §21.2 (accesibilidad), §21.3 (glosario).
Cuando algo choque, manda `product.md`.

Diseño visual: el canvas «Recorrido de bienvenida» (Claude Design), que se generó desde
`docs/design/yaop-elevenlabs.figcraft` y se adaptó a la app real (tema, iconos Lucide,
disposición).

---

## 1. Principio: objetos reales y una guía encima

El recorrido son **tres objetos reales** (un texto, un canvas y una web) y una **guía de marcas
sobre la app real** (*coach-marks*) que señala dónde está cada cosa y pide probarla.

- Los objetos son contenido normal: se editan, se sincronizan, se borran.
- La guía es estado local del dispositivo; nunca viaja por sync.
- Los pasos de «prueba a…» se completan **haciendo** la acción de verdad, con «Ya lo hice» de
  respaldo.

Esta versión sustituye al diseño anterior de cinco misiones como tareas. Se eligió la guía sobre
la app porque enseña dónde está cada control (barra, ajustes, fijados), y eso no se puede
enseñar con objetos solos. Las anclas se mantienen con un solo modifier por elemento
(§4), y solo miden mientras su paso está activo.

Sigue descartado:

| Se descarta | Motivo |
|---|---|
| Carrusel de pantallas antes de tener datos | Enseña sin que el usuario haga nada. |
| Gamificación (rachas, insignias, confeti) | No está en el producto; añade estado y ruido. |
| Animaciones nuevas | Compiten con el scroll; la guía no anima nada. |
| Bloquear la app | La capa oscura deja pasar los toques: el usuario puede hacer lo que se le pide. |

---

## 2. Inicio de la app (onboarding)

Pantalla de bienvenida: cada camino lleva una línea que dice para qué sirve.

| Botón | Pista |
|---|---|
| Crear un vault nuevo | Empiezas de cero. Te daremos 24 palabras para recuperarlo. |
| Restaurar con mi frase | Ya tienes un vault: escribe tus 24 palabras. |
| Iniciar sesión en mi servidor | Tu servidor guarda una copia cifrada; entra con tu contraseña. |
| Añadir este dispositivo desde otro | Escanea el código que muestra tu otro dispositivo. |

El paso del servidor empieza con dos tarjetas:

- **Sin servidor**: todo en este dispositivo y funciona sin red. Al tocarla, termina.
- **Con servidor**: sincroniza cifrado entre tus dispositivos. Al tocarla, despliega el escaneo
  del código de configuración y los campos de URL y token.

Solo **crear** un vault (`OnboardingMachine.Step.Server.fresh`) arranca el recorrido. Restaurar,
iniciar sesión y emparejar no lo arrancan, porque ya hay contenido real.

---

## 3. Los pasos

| # | Paso | Dónde | Ancla | Se completa con |
|---|---|---|---|---|
| – | Bienvenido a YAOP | Inicio | — (tarjeta centrada) | Empezar / Saltar |
| 1 | Aquí está tu diario | Inicio | tarjeta del diario de hoy | Siguiente |
| 2 | Tus tareas de hoy | Inicio | tarjeta de tareas | Siguiente |
| 3 | Todo lo que creas es un objeto (texto, canvas, web) | Inicio | sección Continuar | Siguiente |
| 4 | Esto es una web | objeto `tut.web` | su tarjeta de enlace | Siguiente |
| 5 | Este es el editor de texto | objeto `tut.welcome` | su primer párrafo | Siguiente |
| 6 | Aquí tienes tu barra de herramientas | `tut.welcome` | barra del editor | Siguiente |
| 7 | Prueba a tocar + | `tut.welcome` | barra del editor | abrir el panel de bloques |
| 8 | Prueba a escribir / | `tut.welcome` | barra del editor | `/` al principio de un párrafo |
| 9 | Prueba a escribir @ | `tut.welcome` | barra del editor | consulta `@` abierta |
| 10 | Prueba a escribir # | `tut.welcome` | barra del editor | consulta `#` abierta |
| 11 | Prueba a buscar | pestaña Buscar | campo de búsqueda | ≥ 2 letras durante 1,5 s |
| 12 | Aquí están tus ajustes | Inicio | «Personalizar inicio» | abrir los ajustes |
| 13 | Aquí están tus fijados | Inicio | sección Fijados | Siguiente |
| 14 | Prueba a fijar | objeto `tut.canvas` | botón de opciones | `tut.canvas` pasa a fijado |
| 15 | Hecho: ya está en Fijados | Inicio | sección Fijados | Siguiente |
| – | Ya sabes moverte | Inicio | — | Terminar |

Reglas:

1. Cada paso lleva la app a su sitio («Dónde»); si ya está ahí, no toca el foco ni el teclado.
2. Si el ancla no está en pantalla, la tarjeta se centra. En los pasos de la barra añade «Toca
   cualquier línea de texto y aparecerá».
3. Tras la acción de un «prueba a…» se espera 1,2 s antes de avanzar, para que se vea el
   resultado.
4. «Saltar» lleva a la tarjeta final; «Terminar» cierra el recorrido.
5. El progreso son puntos (15), con el paso actual más largo. Bienvenida y final no cuentan.

Copy completo: `strings_tour.xml` (es/en).

---

## 4. Contrato de datos

Ids estables. La siembra es idempotente: si el objeto existe, no se toca.

| Id | Objeto |
|---|---|
| `tut.welcome` | texto «Bienvenido a YAOP» (`note`), **fijado**, dos párrafos; el primero tiene id `tut.welcome.p1` |
| `tut.canvas` | canvas «Mi primer canvas» (`whiteboard`), sin fijar |
| `tut.web` | web «Local-first software» (`weblink`) con `url`, `site_name`, `reviewed: true` y un bloque `bookmark` con título, descripción y dominio, para que se vea sin red |

Estado local (SharedPreferences `yaop_tour`, nunca sincronizado):

| Clave | Para qué |
|---|---|
| `step` | nombre del paso actual (`TourStep`); vacío = sin recorrido |
| `seed_pending` | hay que sembrar antes de empezar |

Reglas de siembra:

- Tras **crear** un vault, en el dispositivo que lo crea.
- Desde Ajustes → «Ver el recorrido de bienvenida». Vuelve a sembrar lo que falte (lo editado se
  queda) y empieza de nuevo.
- Nunca automáticamente después de que el usuario lo borre.

---

## 5. Implementación (móvil)

Todo en `mobile/app/src/main/java/org/yaop/ui/tutorial/`:

| Archivo | Qué |
|---|---|
| `TourStep.kt` | pasos, lugares, anclas y señales; funciones puras (`next`, `number`, `completedBy`, `parse`); test en `TourStepTest` |
| `TourState.kt` | paso actual, siembra pendiente, señal completada y bounds de las anclas |
| `TourAnchorModifier.kt` | `Modifier.tourAnchor(anchor)`: mide solo si el paso actual lo busca |
| `TourOverlay.kt` | capa oscura con hueco y borde, tarjeta arriba o abajo según el espacio |
| `TourHost.kt` | siembra, navegación por paso, escucha del fijado, pausa tras la señal |
| `TourSeed.kt` | crea los tres objetos |

Dónde se engancha:
- Navegación: `MainAppContainer.tourGoTo`.
- Anclas y señales:
  - `HomeScreen`, que además se desplaza hasta el ancla.
  - `BlockItemView`, `EditorToolbar`, `BlockListEditor` (+ / @ #), `SpacesScreen` y `VaultSheet`.
  - `WhiteboardScreen`.

---

## 6. Reglas de UI/UX

1. **Saltable** desde el primer segundo y **reanudable**: el paso se guarda.
2. **No bloquea**: los toques atraviesan la capa oscura; solo la tarjeta recibe toques.
3. **Copy**: un verbo, dos frases como máximo, palabras del glosario (§21.3).
4. **Movimiento**: ninguna animación nueva.
5. **Accesibilidad (§21.2, OPEN)**: la tarjeta anuncia su texto (`liveRegion`), los puntos
   tienen descripción («Paso N de 15»), botones ≥ 44 dp, sin tamaños que impidan escalar.
6. **Borrable de verdad**: los objetos se borran como cualquier otro.
7. **Cero telemetría**.

---

## 7. Casos límite

| Caso | Qué pasa |
|---|---|
| Vault restaurado o emparejado | No se siembra; Ajustes ofrece el recorrido. |
| Se cierra la app a mitad | Al volver, el recorrido sigue en el mismo paso. |
| Los objetos sincronizan a otro dispositivo | Son contenido normal; la guía solo la ve el dispositivo que la empezó. |
| El ancla está fuera de pantalla | Inicio se desplaza hasta ella; en otras pantallas la tarjeta se centra. |
| Diálogos y hojas (ajustes, opciones) | Se pintan encima de la guía; por eso se señala el botón que los abre, no su contenido. |
| `tut.canvas` ya estaba fijado al llegar al paso 14 | El paso se completa solo. |
| Tablet | La guía navega con el panel doble; las anclas valen igual. Sin probar en tablet. |

---

## 8. Abierto

- **Web y escritorio**: misma guía y mismos ids, cada uno con su capa y sus anclas.
- **Copy compartido**: hoy vive en recursos de Android. Con una segunda plataforma, pasarlo a
  `spec/fixtures/tutorial/tour.json` (`labels: {en, es}`).
- **Hábitos, bandeja de entrada y colecciones** como pasos extra.
- **Accesibilidad** (§21.2, OPEN): el recorrido no la bloquea, pero no la resuelve.
