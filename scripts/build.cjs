const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const esbuild = require("esbuild");

const root = path.resolve(__dirname, "..");
const renderer = path.join(root, "build/renderer");
const catalog = path.join(root, "build/catalog");
const release = path.join(root, "release");
for (const dir of [renderer, catalog, release])
  fs.mkdirSync(dir, { recursive: true });
esbuild.buildSync({
  entryPoints: [path.join(root, "src/renderer/app.tsx")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "chrome140",
  outfile: path.join(renderer, "app.js"),
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
fs.copyFileSync(
  path.join(root, "src/renderer/index.html"),
  path.join(renderer, "index.html"),
);
const cli = path.join(root, "sdk/cli.cjs");
const manifests = ["sql-templates", "requirements-board", "code-intake"].map(
  (id) => {
    const source = path.join(root, "extensions", id);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(source, "extension.json"), "utf8"),
    );
    const archive = path.join(catalog, id + ".zip");
    execFileSync(process.execPath, [cli, "pack", source, archive], {
      stdio: "inherit",
    });
    fs.copyFileSync(
      archive,
      path.join(release, id + "-" + manifest.version + ".zip"),
    );
    return manifest;
  },
);
fs.writeFileSync(path.join(catalog, "catalog.json"), JSON.stringify(manifests));
execFileSync(
  process.execPath,
  [cli, "bundle", path.join(release, "dev-workbench-sdk-v1.zip")],
  { stdio: "inherit" },
);
