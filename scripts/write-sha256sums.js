// Writes dist/SHA256SUMS beside the installers so downloaders can check them
// with sha256sum -c, grep or PowerShell. The release workflow runs it before
// upload, which then includes the file like any other artifact.
const { createHash } = require("node:crypto");
const { readFileSync, readdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const folder = join(__dirname, "..", "dist");
const lines = readdirSync(folder, { withFileTypes: true })
  .filter(
    (entry) =>
      entry.isFile() &&
      entry.name !== "builder-debug.yml" &&
      entry.name !== "SHA256SUMS",
  )
  .map((entry) => entry.name)
  .sort()
  .map((name) => {
    const hash = createHash("sha256")
      .update(readFileSync(join(folder, name)))
      .digest("hex");
    return `${hash}  ${name}`;
  });
writeFileSync(join(folder, "SHA256SUMS"), lines.join("\n") + "\n");
