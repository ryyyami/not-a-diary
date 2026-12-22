// Binary assets are stored as base64 text so the repo stays text-only.
// Decodes *.b64 next to their target files before build/dev.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
for (const dir of ["src/assets", "public/icons"]) {
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".b64")) continue;
    const target = join(dir, name.slice(0, -4));
    writeFileSync(target, Buffer.from(readFileSync(join(dir, name), "utf8").trim(), "base64"));
    console.log("decoded", target);
  }
}
