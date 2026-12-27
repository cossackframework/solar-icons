#!/usr/bin/env tsx
/*
 * Writes the icon files of the package from the vendored SVG files.
 *
 *   dist/<icon>.js, dist/<icon>.d.ts   one export per style, and the entry with all styles
 *   dist/<old name>.js, .d.ts          the same exports for a renamed icon
 *   dist/registry.js, .d.ts            name → entry
 *
 * Source: <SRC_DIR>/<Category>/<Style>/<Name>.svg, and <SRC_DIR>/aliases.json with { "<old name>": "<new name>" }.
 *
 *   SRC_DIR=/path/to/svgs pnpm build
 *   ICONS=eye,arrow-right pnpm build     only these icons
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "..");
const SRC_DIR = process.env.SRC_DIR
    ? path.resolve(process.env.SRC_DIR)
    : path.resolve(PKG_ROOT, "vendor", "solar-icons");
const OUT_DIR = path.resolve(PKG_ROOT, "dist");

/**
 * Optional allowlist of kebab-case icon names. When set (via the ICONS env
 * var, comma-separated), only those icons are emitted. When unset, every icon
 * in the tree is emitted.
 */
const ICONS_FILTER = process.env.ICONS
    ? new Set(
          process.env.ICONS.split(",")
              .map((s) => s.trim())
              .filter(Boolean),
      )
    : null;

/** Canonical style → Solar source folder name. Order matters: the entry of an icon keeps it. */
const STYLE_DIR_MAP = {
    line: "Linear",
    bold: "Bold",
    duotone: "BoldDuotone",
    broken: "Broken",
    outline: "Outline",
    "line-duotone": "LineDuotone",
} as const;

const STYLES = Object.keys(STYLE_DIR_MAP) as (keyof typeof STYLE_DIR_MAP)[];

function toKebab(raw: string): string {
    return String(raw)
        .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
        .replace(/[_\s]+/g, "-")
        .replace(/-+/g, "-")
        .toLowerCase()
        .replace(/^-|-$/g, "");
}

/**
 * Put each `<path id>` where a `<use>` points to it. `xlink:href` is not valid
 * XML without the namespace of the outer <svg>, which the package does not ship.
 */
function inlineUse(svg: string): string {
    if (!/<use\b/.test(svg)) return svg;
    const paths = new Map<string, string>();
    for (const [path, id] of svg.matchAll(/<path\b[^>]*\bid="([^"]+)"[^>]*\/>/g))
        paths.set(id, path.replace(/\s+id="[^"]*"/, ""));
    return svg
        .replace(/<use\b([^>]*?)\/>/g, (use, attributes: string) => {
            const id = /\bhref="#([^"]+)"/.exec(attributes)?.[1];
            const path = id && paths.get(id);
            if (!path) throw new Error(`Unsupported <use>: ${use}`);
            return `<g ${attributes.replace(/\s*(?:xlink:)?href="[^"]*"/, "").trim()}>${path}</g>`;
        })
        .replace(/<defs>[\s\S]*?<\/defs>/g, "");
}

/**
 * Extract the inner markup of an <svg> and normalize colors to currentColor.
 *
 * Solar's stroke/fill color is `black`; older sources use `#1C274C` (a dark
 * navy). Both are replaced with `currentColor` so the Icon
 * component can recolor via CSS. `fill="none"` / `stroke="none"` are preserved.
 * Duotone accent paths (those carrying an `opacity` attribute) keep their
 * opacity so the secondary layer remains visible.
 */
function extractInner(svg: string): string {
    const match = inlineUse(svg).match(/<svg[^>]*>([\s\S]*?)<\/svg>/i);
    if (!match) return "";
    return match[1]
        .replace(
            /\s*(stroke|fill)\s*=\s*"#1[cC]274[cC]"/gi,
            ' $1="currentColor"',
        )
        .replace(
            /\s*(stroke|fill)\s*=\s*"#?\s*(?:black|#000(?:000)?|rgb\(0\s*0\s*0\))?"/gi,
            ' $1="currentColor"',
        )
        .replace(/\s*stroke\s*=\s*"none"/gi, ' stroke="none"')
        .trim();
}

async function exists(p: string): Promise<boolean> {
    try {
        await fs.access(p);
        return true;
    } catch {
        return false;
    }
}

/**
 * Walk the Solar tree and collect, per canonical style, a map of
 * kebab-name → inner SVG markup. Icons may live under any category folder;
 * every style folder under every category is scanned. First-seen wins.
 */
async function readStyleDirs(): Promise<
    Record<(typeof STYLES)[number], Map<string, string>>
> {
    const result = {} as Record<(typeof STYLES)[number], Map<string, string>>;
    for (const style of STYLES) result[style] = new Map();

    if (!(await exists(SRC_DIR))) {
        console.error(`[build-icons] Source dir not found: ${SRC_DIR}`);
        console.error(
            "Set SRC_DIR or place Solar SVGs under <SRC_DIR>/<Category>/<Style>/<Name>.svg.",
        );
        process.exit(1);
    }

    const folderToStyle: Record<string, (typeof STYLES)[number]> = {};
    for (const s of STYLES) folderToStyle[STYLE_DIR_MAP[s]] = s;

    const categories = await fs.readdir(SRC_DIR, { withFileTypes: true });
    for (const cat of categories) {
        if (!cat.isDirectory()) continue;
        const catDir = path.join(SRC_DIR, cat.name);

        const styleDirs = await fs.readdir(catDir, { withFileTypes: true });
        for (const sd of styleDirs) {
            if (!sd.isDirectory()) continue;
            const style = folderToStyle[sd.name];
            if (!style) continue;

            const styleDir = path.join(catDir, sd.name);
            const files = await fs.readdir(styleDir);
            for (const file of files) {
                if (!file.toLowerCase().endsWith(".svg")) continue;
                const base = file.replace(/\.svg$/i, "");
                const svg = await fs.readFile(path.join(styleDir, file), "utf8");
                const inner = extractInner(svg);
                if (!inner) continue;
                const key = toKebab(base);
                if (!result[style].has(key)) result[style].set(key, inner);
            }
        }
    }
    return result;
}

/**
 * True when a kebab icon name needs to be quoted as an object key (i.e. it is
 * not a valid bare identifier) — e.g. names with hyphens or digits-first.
 */
function needsQuote(name: string): boolean {
    return !/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name);
}

/** Quote a key for use in an object literal / export name if needed. */
function objKey(name: string): string {
    return needsQuote(name) ? JSON.stringify(name) : name;
}

interface IconDef {
    /** kebab-case name (file name + registry key). */
    name: string;
    /** styles present in source, in canonical order. */
    styles: { style: (typeof STYLES)[number]; inner: string }[];
}

/**
 * The public export identifier for an icon: its PascalCase name + `Icon` suffix
 * (e.g. "alt-arrow-down" → "AltArrowDownIcon", "eye" → "EyeIcon").
 *
 * The `Icon` suffix is mandatory for every icon — names like `main`, `error`,
 * `copy`, `refresh`, `settings` would otherwise collide with common identifiers
 * once the framework re-exports them, and `*Icon` is unambiguous. This mirrors
 * the `@solar-icons/react` convention (`HeartIcon`).
 */
function iconExportName(kebab: string): string {
    return pascalFromKebab(kebab) + "Icon";
}

/** Convert a kebab-case icon name to PascalCase (e.g. "alt-arrow-down" → "AltArrowDown"). */
function pascalFromKebab(kebab: string): string {
    return kebab
        .split(/[-_\s.]+/)
        .filter(Boolean)
        .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
        .join("");
}

/** The export of one style: "line-duotone" of "eye" → "EyeIconLineDuotone". */
function styleExportName(kebab: string, style: string): string {
    return iconExportName(kebab) + pascalFromKebab(style);
}

async function emitIcon(def: IconDef): Promise<void> {
    const entry = iconExportName(def.name);
    const styles = def.styles.map(({ style, inner }) => ({ style, inner, name: styleExportName(def.name, style) }));
    await writeModule(
        def.name,
        `${styles.map(({ name, inner }) => `export const ${name} = ${JSON.stringify(inner)};\n`).join("")}export const ${entry} = {\n${styles.map(({ style, name }) => `    ${objKey(style)}: ${name},\n`).join("")}};\n`,
        `import type { IconEntry } from "./types.js";\n${styles.map(({ name }) => `export declare const ${name}: string;\n`).join("")}export declare const ${entry}: IconEntry;\n`,
    );
}

async function writeModule(name: string, code: string, types: string): Promise<void> {
    await Promise.all([
        fs.writeFile(path.join(OUT_DIR, `${name}.js`), code, "utf8"),
        fs.writeFile(path.join(OUT_DIR, `${name}.d.ts`), types, "utf8"),
    ]);
}

/** Read `aliases.json`, and keep the old names whose new icon is emitted. */
async function readAliases(names: Set<string>): Promise<[string, string][]> {
    const file = path.join(SRC_DIR, "aliases.json");
    if (!(await exists(file))) return [];
    const aliases = Object.entries(JSON.parse(await fs.readFile(file, "utf8")) as Record<string, string>);
    for (const [alias, name] of aliases) {
        if (names.has(alias)) throw new Error(`Alias "${alias}" is also the name of an icon.`);
        if (!ICONS_FILTER && !names.has(name)) throw new Error(`Alias "${alias}" points to "${name}", which is not an icon.`);
    }
    return aliases.filter(([, name]) => names.has(name)).sort(([a], [b]) => (a < b ? -1 : 1));
}

/** Emit a renamed icon under its old name. */
async function emitAlias(alias: string, def: IconDef): Promise<void> {
    const names = [
        ...def.styles.map(({ style }) => [styleExportName(alias, style), styleExportName(def.name, style)]),
        [iconExportName(alias), iconExportName(def.name)],
    ];
    const from = `./${def.name}.js`;
    await writeModule(
        alias,
        `export { ${names.map(([to, name]) => `${name} as ${to}`).join(", ")} } from "${from}";\n`,
        `import { ${names.map(([, name]) => name).join(", ")} } from "${from}";\n${names.map(([to, name]) => `/** @deprecated Renamed to \`${def.name}\`. */\nexport declare const ${to}: typeof ${name};\n`).join("")}`,
    );
}

async function main() {
    console.log(`[build-icons] Reading source: ${SRC_DIR}`);
    const byStyle = await readStyleDirs();

    // Union of all icon names across styles, optionally filtered to an allowlist.
    const names = new Set<string>();
    for (const style of STYLES) for (const n of byStyle[style].keys()) names.add(n);
    if (ICONS_FILTER) {
        for (const n of [...names]) if (!ICONS_FILTER.has(n)) names.delete(n);
        const missing = [...ICONS_FILTER].filter((n) => !names.has(n));
        if (missing.length > 0) {
            console.warn(
                `[build-icons] ${missing.length} requested icon(s) not found in source: ${missing.join(", ")}`,
            );
        }
    }
    if (names.size === 0) {
        console.warn("[build-icons] No SVGs found. Nothing to do.");
        return;
    }

    const sorted = [...names].sort();

    // Build the per-icon definitions in canonical style order.
    const defs: IconDef[] = [];
    for (const name of sorted) {
        const styles: IconDef["styles"] = [];
        for (const style of STYLES) {
            const inner = byStyle[style].get(name);
            if (inner) styles.push({ style, inner });
        }
        if (styles.length > 0) defs.push({ name, styles });
    }

    const aliases = await readAliases(new Set(defs.map((d) => d.name)));

    for (const reserved of ["index", "types", "registry"]) {
        if (defs.some((def) => def.name === reserved)) throw new Error(`"${reserved}" is an entry of the package, so it cannot be an icon.`);
    }
    await fs.mkdir(OUT_DIR, { recursive: true });
    await Promise.all(defs.map(emitIcon));
    const defByName = new Map(defs.map((d) => [d.name, d]));
    for (const [alias, name] of aliases) await emitAlias(alias, defByName.get(name)!);

    await writeModule(
        "registry",
        `${defs.map((def) => `import { ${iconExportName(def.name)} } from "./${def.name}.js";\n`).join("")}
export const iconRegistry = {
${defs.map((def) => `    ${objKey(def.name)}: ${iconExportName(def.name)},\n`).join("")}};
export const iconNames = Object.keys(iconRegistry);
export const iconAliases = {
${aliases.map(([alias, name]) => `    ${objKey(alias)}: ${JSON.stringify(name)},\n`).join("")}};
for (const alias in iconAliases) iconRegistry[alias] = iconRegistry[iconAliases[alias]];
`,
        `import type { IconRegistry } from "./types.js";
export declare const iconRegistry: IconRegistry;
/** All icon names, without the old names in \`iconAliases\`. */
export declare const iconNames: string[];
/** Old name → new name of each renamed icon. \`iconRegistry\` has both. */
export declare const iconAliases: Record<string, string>;
`,
    );
    console.log(`[build-icons] Wrote ${defs.length} icons and ${aliases.length} old names to ${path.relative(PKG_ROOT, OUT_DIR)}`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
