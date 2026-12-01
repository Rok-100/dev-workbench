const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const files = fs
  .readdirSync(path.join(root, "tests"))
  .filter((file) => file.endsWith(".cjs"))
  .map((file) => path.join("tests", file));
for (const extension of fs.readdirSync(path.join(root, "extensions"))) {
  const dir = path.join("extensions", extension, "test");
  if (fs.existsSync(path.join(root, dir))) {
    files.push(
      ...fs
        .readdirSync(path.join(root, dir))
        .filter((file) => file.endsWith(".test.cjs"))
        .map((file) => path.join(dir, file)),
    );
  }
}
const result = spawnSync(process.execPath, ["--test", ...files], {
  cwd: root,
  stdio: "inherit",
});
process.exitCode = result.status ?? 1;
