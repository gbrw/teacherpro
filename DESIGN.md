# Masar design system

One place for every colour, button and field. New screens use these; nothing is styled by hand when a class below fits.
Source of truth: `src/app/globals.css`.

## Colours (tokens)

Use the Tailwind names, never raw shades such as `text-red-600` or `bg-slate-100`.

| Token | Use |
|---|---|
| `background` / `foreground` | Page and body text |
| `card` | Panels, fields, secondary buttons |
| `muted` / `muted-foreground` | Quiet areas, hints, secondary text |
| `border` | Every outline |
| `primary` / `primary-foreground` | The main action, links, selection |
| `success` | Saved, passed, present |
| `warning` | Needs attention, late, near a limit |
| `danger` | Errors, failing, absent, delete |

- Text: `text-danger`. Soft background: `bg-danger/10`. Outline: `border-danger/30`. The same for `success` and `warning`.
- Each token already has a dark-mode value, and the five colour themes (Settings) change only `primary`, `sidebar`, `muted`, `border` and `background`. Do not add `dark:` overrides for these tokens.
- Solid badges (white text on a strong colour) may keep a fixed shade.
- **Exception:** the exam paper (`exam-paper.tsx`, `paper-edit.tsx`) and print or PDF pages stay black on white in every theme, so they keep fixed colours.

## Buttons

| Class | Use |
|---|---|
| `btn-primary` | The single main action in an area |
| `btn-secondary` | Every other action |
| `btn-sm` | Added to either one inside toolbars and dense editors (36px tall) |
| `icon-button` | Icon-only button (44px); always give it an `aria-label` |
| `<Button>` (`components/ui/button.tsx`) | The same styles as a React component, with `variant` default, outline or ghost |

A delete action is `btn-secondary` with `text-danger border-danger/40 hover:bg-danger/10`.

## Fields

- `control` on every `input`, `select` and `textarea` (44px, 12px corners, card background).
- `control control-sm` inside toolbars and dense editors (36px).
- A label with its field: `<label className="field"><span>Label</span><input className="control" /></label>`.
- Filters at the top of a list: `filter-bar` (two per row on phones).
- On phones the fields are 16px, so typing never zooms the page.

## Surfaces and layout

- `panel`: the container for a group of content (22px corners). Never put a panel inside a panel.
- `page-head`: the page title, one short sentence, and the actions beside it.
- Corners: 12px for controls (`rounded-xl`), 22px for panels. Avoid other radii in new code.
- Touch targets are at least 44px, except `btn-sm` and `control-sm` inside toolbars.

## Writing

The interface is Arabic and RTL. Buttons name their action («احفظ»، «أضف سؤالًا»). Errors say what went wrong and what to do.
