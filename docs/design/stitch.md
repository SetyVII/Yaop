# YAOP — design system for Google Stitch

Source of truth: `web/src/styles/tokens.css`, `web/src/components/ui.css`,
`mobile/app/src/main/java/org/yaop/ui/theme/*.kt`, and the approved minimalist UX/IA reference in
[minimalist-redesign.md](minimalist-redesign.md) ([Stitch project](https://stitch.google.com/projects/17921216486383218668)).
If they change, update these files.

How to use it in Stitch:

1. **Theme panel:** set it as described in §1.
2. **First prompt:** paste the block in §2 and then say which screen you want.
3. **When a result goes off-pattern:** paste only the relevant section from §3 ("apply these
   button rules", etc.).

---

## 1. Stitch theme settings

| Setting | Value |
|---|---|
| Mode | Light (dark has its own tokens in §3.2; ask for it explicitly) |
| Primary / accent color | `#0C0A09` |
| Font | Inter (headings: Geist) |
| Roundness | Fully rounded on buttons/chips; 16 px on cards (web) / 22 px (mobile) |

Do **not** let Stitch generate a Material palette from the accent color: there is no secondary
or tertiary color, and the surface is pure white, not pink or cream.

---

## 2. Base prompt (paste as is)

```
Design system for "YAOP", a personal knowledge management app (notes, journal, books, people,
links, projects, tags). Calm, editorial, warm-minimal style inspired by ElevenLabs.

COLOR
- Pure white canvas #FFFFFF; sidebar/dock #FAFAFA; subtle panels #F5F4F1; active/selected
  #EFECE7. Warm stone greys only, never cool blue-greys.
- Ink: titles #0C0A09, body #292524, secondary #57534E, muted #78716C, faint #A8A29E.
- Borders 1px: #E7E5E4 (default), #F0EEEC (subtle), #D6D3D1 (strong/focus).
- Single primary action: black pill #0C0A09 with white text (hover #292524). No brand color,
  no gradients on chrome, no colored shadows.
- Success #047857 on #ECFDF5; danger #DC2626 on #FEF2F2.
- Color appears only in content: tags, type icons, text highlights, using a 10-pair pastel
  palette (pastel background + dark ink of the same hue):
  blue #DBEAFE/#1D4ED8, red #FEE2E2/#B91C1C, orange #FFEDD5/#C2410C,
  yellow #FEF3C7/#A16207, green #DCFCE7/#15803D, teal #CCFBF1/#0F766E,
  cyan #CFFAFE/#0E7490, purple #EDE9FE/#6D28D9, pink #FCE7F3/#BE185D, gray #F1F0EE/#57534E.
- Each object type has a glossy pastel "orb" (small sphere with radial gradient, white
  specular highlight top-left, soft colored glow): journal mint→sky, project yellow→orange,
  book lavender→indigo, person peach→pink, web link mint→teal, note slate, image rose,
  pdf slate dark, tag green→emerald, audio pink→violet.

TYPE
- Headings: Geist, weight 600, tight line-height 1.14. Page title 30–36px.
- UI and body: Inter. Base 14px, small 13px, captions 11–12px, body text line-height 1.65.
- Mono (shortcuts, dates, code): Geist Mono.

SHAPE & SPACE
- Radii: 6/8/12/16/22px; inputs 10px; cards 16px; buttons, chips, segmented controls are
  full pills.
- Spacing scale 4/8/12/16/24/32/48/64.
- Shadows soft and warm (rgba(12,10,9,…)), very low opacity; cards mostly rely on a 1px border.

COMPONENTS
- Primary button: black pill, 13px Inter medium, 8×16 padding. Ghost button: transparent,
  1px #E7E5E4 border, #57534E text. Danger: red pill.
- Chip/pill: #F5F4F1 fill, 1px #F0EEEC border, #57534E text, 3×10 padding. Tag chips use the
  pastel pair of their color.
- Segmented control: pill track #F5F4F1, white elevated thumb with tiny shadow.
- Inputs: white/subtle fill, 1px #E7E5E4 border, radius 10; on focus border #D6D3D1 plus a
  4px soft ring rgba(12,10,9,0.06).
- Lists: quiet rows, orb + title + muted metadata, hover #F5F4F1, selected #EFECE7.

LAYOUT (desktop web, 1440×900)
- Left sidebar 236px (#FAFAFA), tab bar 42px, centered content column max 700px,
  optional right inspector 300–400px.

TONE
- Lots of white space, little chrome, no decorative illustrations, no emoji icons,
  thin line icons inheriting text color. UI copy in Spanish.
```

### Mobile add-on (Android, append when designing phone screens)

```
MOBILE (Android, 390×844)
- Same colors. Font: Inter Tight for everything (titles 600, body 15/22.5sp, small 13sp).
- Labels and section headers: IBM Plex Mono medium 10.5sp, UPPERCASE, +10% letter spacing.
  Button text: IBM Plex Mono medium 12sp, +8% letter spacing.
- Radii: 14 on controls and menus, 22 on cards, bottom sheets and dialogs.
- Bottom dock on #FAFAFA with 1px #E7E5E4 top border. Light status and navigation bars.
- Object types shown as a solid colored icon instead of an orb: note #475569, book #6D28D9,
  person #DB2777, link #0F766E, image #E11D48, journal #0284C7, tag #059669,
  project/task #EA580C, habit #047857, audio #9333EA, pdf #334155.
- Links, mentions and active indicators: #1D4ED8.
- Editor: one-row toolbar above the keyboard on #FAFAFA; date and object mentions render
  as small pastel pills inline in text.
- Motion feel: iOS-like springs with slight bounce.
```

---

## 3. Full reference

### 3.1 Light tokens

| Role | Token | Value |
|---|---|---|
| Canvas | `--bg-canvas` | `#FFFFFF` |
| Sidebar / dock | `--bg-sidebar` | `#FAFAFA` |
| Subtle surface | `--bg-subtle` | `#F5F4F1` |
| Active / selected | `--bg-active` | `#EFECE7` |
| Elevated (cards, dialogs) | `--bg-elevated` | `#FFFFFF` |
| Floating (inverted toast) | `--bg-floating` / `--fg-floating` | `#161413` / `#FAFAF9` |
| Scrim | `--bg-scrim` | `rgba(12,10,9,0.38)` |
| Border / subtle / strong | `--border*` | `#E7E5E4` / `#F0EEEC` / `#D6D3D1` |
| Ink primary / body / secondary / muted / faint | `--ink-*` | `#0C0A09` / `#292524` / `#57534E` / `#78716C` / `#A8A29E` |
| CTA / hover / text | `--cta-*` | `#0C0A09` / `#292524` / `#FFFFFF` |
| OK / soft | `--ok*` | `#047857` / `#ECFDF5` |
| Danger / soft | `--danger*` | `#DC2626` / `#FEF2F2` |

### 3.2 Dark tokens (web)

| Role | Value |
|---|---|
| Canvas / sidebar / subtle / active / elevated | `#0F0E0D` / `#151413` / `#1C1A18` / `#24211E` / `#1A1816` |
| Border / subtle / strong | `#292624` / `#262320` / `#3A3633` |
| Ink primary / body / secondary / muted / faint | `#F5F5F4` / `#D6D3D1` / `#A8A29E` / `#78716C` / `#57534E` |
| CTA | white pill `#FFFFFF`, text `#0C0A09`, hover `#E7E5E4` |
| OK / danger | `#34D399` / `#F87171` |
| Pastel pairs | background = the 400 tone at 18 % alpha, ink = the 300 tone (e.g. blue `rgba(96,165,250,.18)` / `#93C5FD`) |

### 3.3 Content palette (light)

| Name | Background | Ink |
|---|---|---|
| blue | `#DBEAFE` | `#1D4ED8` |
| red | `#FEE2E2` | `#B91C1C` |
| orange | `#FFEDD5` | `#C2410C` |
| yellow | `#FEF3C7` | `#A16207` |
| green | `#DCFCE7` | `#15803D` |
| teal | `#CCFBF1` | `#0F766E` |
| cyan | `#CFFAFE` | `#0E7490` |
| purple | `#EDE9FE` | `#6D28D9` |
| pink | `#FCE7F3` | `#BE185D` |
| gray | `#F1F0EE` | `#57534E` |

Colored blocks/callouts use the background at 60 % opacity.

### 3.4 Type orbs (web)

Radial gradient `120% 120% at 20% 15%`, from → to:
journal `#A7F3D0→#38BDF8`, project `#FDE68A→#FB923C`, book `#DDD6FE→#818CF8`,
audio `#FBCFE8→#A78BFA`, person `#FED7AA→#F472B6`, web `#CCFBF1→#2DD4BF`,
note `#E2E8F0→#64748B`, image `#FECDD3→#F43F5E`, pdf `#CBD5E1→#334155`,
tag `#BBF7D0→#10B981`. Plus a white specular spot top-left and a soft glow of the end color.

### 3.5 Type scale (web)

11 / 12 / 13 / 14 (base) / 15 / 17 / 22 / 28 / 36 px. Line height 1.14 tight, 1.35 snug,
1.65 body.

### 3.6 Shadows

- sm `0 1px 2px rgba(12,10,9,.05)`
- md `0 6px 16px -8px rgba(12,10,9,.16), 0 2px 6px rgba(12,10,9,.05)`
- lg `0 24px 60px -24px rgba(12,10,9,.28), 0 8px 24px -12px rgba(12,10,9,.16)`

### 3.7 Motion

Web: ease `cubic-bezier(.2,.8,.2,1)`, 120 / 160 / 220 ms. Mobile: springs: snappy
(damping 0.82, stiffness 700) for micro-interactions, bouncy (0.72 / 380) for indicators and
the dock, and an almost-no-bounce spring for screens.

### 3.8 What NOT to generate

- Material 3 role cards (Primary / Secondary / Tertiary containers), tonal palettes,
  pink or cream surfaces such as `#FDF8F8`.
- Fonts Red Hat, Instrument Sans, Source Code Pro, Roboto.
- Blue or purple primary buttons, gradient headers, glassmorphism, colored shadows.
- Pure black `#000000`: ink is always the warm `#0C0A09`.
