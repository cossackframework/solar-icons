# @cossackframework/solar-icons

The [Solar icon set](https://github.com/saoudi-h/solar-icons) as data: 1,692 icons in 6 styles. Each value is the SVG markup inside `<svg>`. The package has no dependencies.

The `Icon` and `NamedIcon` components of [`@cossackframework/ui`](https://github.com/cossackframework/cossack) draw the icons.

## Install

```sh
pnpm add @cossackframework/solar-icons
```

## Usage

```ts
import { EyeIcon } from '@cossackframework/solar-icons/eye'       // all styles
import { EyeIconBold } from '@cossackframework/solar-icons/eye'   // one style

import { Icon, NamedIcon } from '@cossackframework/ui'
import { component } from '@cossackframework/renderer'

component(Icon, { entry: EyeIcon, style: 'bold', size: 24 })
component(NamedIcon, { name: 'eye', style: 'bold', size: 24 })
```

A bundler keeps only the exports that you import. `NamedIcon` contains every icon, so use it only when the name comes from data.

The names are `<Name>Icon` for the entry and `<Name>Icon<Style>` for one style, for example `EyeIconLineDuotone`.

### Upgrade to 0.9.0

Each icon is now one module. Import a style by its name, not by its path:

```diff
-import { EyeIcon } from '@cossackframework/solar-icons/eye/bold'
+import { EyeIconBold } from '@cossackframework/solar-icons/eye'
```

### Renamed icons

Upstream renamed 36 icons that this package had before 0.8.0, for example `cart-cross` to `cart-x`. The old names still work and are deprecated. `iconAliases` in `@cossackframework/solar-icons/registry` maps each old name to the new one. `iconNames` lists only the new names.

### Styles

Solar ships six styles. The `style` prop selects one; a missing style falls back to `line`.

| key           | Solar source folder |
|---------------|---------------------|
| `line`        | Linear              |
| `bold`        | Bold                |
| `duotone`     | BoldDuotone         |
| `broken`      | Broken              |
| `outline`     | Outline             |
| `line-duotone`| LineDuotone         |

## Build

`pnpm build` writes `dist` from the SVG files in `vendor/solar-icons`. To build only some icons, set `ICONS`:

```sh
ICONS=eye,arrow-right,settings pnpm build
```

## Vendored source & attribution

The raw SVGs under `vendor/solar-icons/` are vendored from the upstream
[Solar icon set](https://github.com/saoudi-h/solar-icons) (`packages/core/svgs`, version 2.3.0).

- Upstream repository: https://github.com/saoudi-h/solar-icons
- Vendored at upstream commit: `15d61f14057c224d172195e094b1c182f7af8096`
- `vendor/solar-icons/aliases.json` lists the renamed icons. It comes from `deprecatedAliases` in the upstream metadata.
- See `vendor/solar-icons/LICENSE-THIRD-PARTY` for the upstream third-party
  license/attribution.

The generator (`scripts/build-icons.ts`) reads `vendor/solar-icons/<Category>/<Style>/<Name>.svg`.
