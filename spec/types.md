# Standard types contract — `yaop-types/1`

The base types (product §4.1) and their properties are the same on every platform. They are
**not synced**: each client builds them from `fixtures/types/standard.json`, so a value written
on one device means the same thing on the others.

Tests: `fixtures/types/standard.json` is loaded by C++ (`pkmcore`), Kotlin and Go and checked
with the rules below (`tools/check.sh`).

## The file

```json
{ "version": 1, "palette": ["blue", …], "types": [
  { "id": "web", "labels": {"en": "Web link", "es": "Enlace web"}, "properties": [
    { "key": "category", "labels": {"en": "Category", "es": "Categoría"}, "kind": "select",
      "options": [ {"id": "article", "labels": {"en": "Article", "es": "Artículo"}, "color": "blue"}, … ] } ] } ] }
```

| Field | Rule |
|---|---|
| `id` | canonical `type_id` |
| `labels` | display name per language; `en` is always present and is the fallback |
| `properties[].key` | the key in `object.properties` (`spec/object.md`) |
| `properties[].kind` | `text`, `number`, `date`, `select`, `multi_select`, `checkbox`, `url`, `object`, `media` |
| `properties[].system` | `true`: filled by the app (file name, size, url…), not edited as a plain field |
| `properties[].options` | only for `select` / `multi_select`; may be empty when the options come from elsewhere (`collection.item_type_id`) |
| `options[].id` | the **wire value**: ASCII, lowercase, `_`; stable forever |
| `options[].color` | a name from `palette` (the 10 semantic names of `spec/text.md`) |

## Values on the wire

- `select` → the option id as a string: `"category": "article"`.
- `multi_select` → an array of option ids: `"topics": ["programming", "design"]`.
- An id the client does not know (a newer option, or one from a custom type) is **kept as it
  arrived** and shown as its raw id. Nothing rewrites it.
- **Legacy task status aliases** (`type_id == "task"`, `properties.status`): older builds wrote
  aliases for the three standard task statuses. Readers normalize them (trimmed, case-insensitive)
  to their canonical id and leave every other value untouched (so custom options like `"waiting"`
  survive; non-task objects such as `project` with `"completed"` are never rewritten):
  - `opt_done`, `done`, `hecho`, `completada`, `completed` → `done`
  - `opt_in_progress`, `in_progress`, `doing`, `en_progreso` → `in_progress`
  - `opt_todo`, `todo` → `todo`
  Fixture: `fixtures/types/task_status_aliases.json`.
- Options are never renamed by id. A new option is a new id; a label may change.

## Filled by the client

- `image.colors`: when an image is imported and has no `colors` yet, the client may fill up to 3
  ids from its pixels (each pixel goes to the nearest reference color; shares of at least 12 %,
  largest first). Local, no AI. A value the user set is never overwritten. C++:
  `pkm::dominantColorIds`.

## Rules

1. Option ids are unique inside a property; property keys are unique inside a type.
2. Every option color is in `palette`.
3. `select` / `multi_select` are the only kinds with `options`.
4. The order in the file is the display order.
5. A synced type with the same `id` as a standard type (a user who added a property) **extends**
   it: the client shows the standard properties first, then the synced ones whose `key` is not a
   standard key. The standard definitions themselves always come from this file. For a standard
   `select` / `multi_select` key, the synced copy may add options: the standard options come
   first (label and color from this file), then the synced ones whose `id` is not a standard id.
   Standard options cannot be removed. The kind of a standard key and its standard options come from
   this file, whatever the synced copy says. Fixture: `fixtures/types/extend_standard.json`.
6. Properties belong to a type, never to one object: adding a property on any client adds it to
   the type op (for a standard type, an op with the new key, which rule 5 extends). Older Android
   builds kept definitions on the object (`custom_property_defs` at the object root); readers move
   them to the type once and no client writes them.
   Custom types carry their property definitions in the type op (`{id, key, name, kind,
   options?: [{id, label, color}]}`), with the same value rules.
7. The type op (kind `type`) is `{id, name, labels?, icon?, color?, properties, default_template_id?}`:
   - `name` is the display name every client reads; `labels` (`{en, es}`) is optional and, when a
     client has it, wins for that language. Writers always write `name` (the label of the user's
     language) and keep `labels` if they have it.
   - `icon` is an icon name (ASCII, e.g. `recipe`) or one emoji; empty or absent = the default.
   - `color` is read like a tag colour (`spec/object.md` §Tag colours): a palette name or a hex.
   - A property's kind is `kind`. Older Android ops wrote `type`: readers take `kind`, else `type`;
     writers write `kind`.
   - Keys a client does not model are sent back as they arrived.
   Fixture: `fixtures/types/custom_type_ops.json` (the shapes desktop, Android and web wrote).

## Changing the contract

Adding a property or an option is compatible: add it to the file and bump nothing. Removing or
renaming an id is a wire break (product §16.4) and needs a migration in every client.
