// Installs the packed package in an empty folder and imports it with Node.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const folder = mkdtempSync(path.join(tmpdir(), "solar-icons-"));
// `npm publish --dry-run` passes its flag on, and `npm pack` would then write no file.
const env = { ...process.env, npm_config_dry_run: "false" };
const run = (command, args, cwd) => execFileSync(command, args, { cwd, env, stdio: ["ignore", "ignore", "inherit"] });

try {
    run("npm", ["pack", "--silent", "--ignore-scripts", "--pack-destination", folder], root);
    const tarball = readdirSync(folder).find((file) => file.endsWith(".tgz"));
    writeFileSync(path.join(folder, "package.json"), '{ "private": true }\n');
    run("npm", ["install", "--silent", "--offline", "--ignore-scripts", `./${tarball}`], folder);
    for (const entry of ["", "/types", "/registry", "/heart", "/file-remove"]) {
        run(process.execPath, ["--input-type=module", "-e", `await import("@cossackframework/solar-icons${entry}")`], folder);
    }
    console.log("[check-package] Node can import the packed package");
} catch {
    console.error("[check-package] Node cannot import the packed package. Run `pnpm build` before you publish.");
    process.exitCode = 1;
} finally {
    rmSync(folder, { recursive: true, force: true });
}
