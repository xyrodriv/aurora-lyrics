#!/usr/bin/env node
/**
 * Puts the Satoshi font in place for the extension.
 *
 * The ITF Free Font License permits embedding the unchanged font in an app, but
 * not distributing the file through a public repository. The font is therefore
 * gitignored and downloaded from Fontshare before packaging. A copy that already
 * matches the pinned hash is kept, so later builds need no download.
 *
 *   node scripts/fetch-satoshi.mjs
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SATOSHI_CSS_URL, SATOSHI_PATH, SATOSHI_SHA256, satoshiProblem } from "./satoshi-config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, SATOSHI_PATH);

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

try {
  if (!(await satoshiProblem(output))) {
    console.log("Satoshi is already in place");
  } else {
    const css = (await download(SATOSHI_CSS_URL)).toString("utf8");
    const link = css.match(/\/\/cdn\.fontshare\.com\/[\w/-]+\.woff2/);
    if (!link) throw new Error("the Fontshare stylesheet has no WOFF2 link");
    const font = await download(`https:${link[0]}`);
    const hash = createHash("sha256").update(font).digest("hex");
    if (hash !== SATOSHI_SHA256) {
      throw new Error(`the font changed: expected ${SATOSHI_SHA256}, got ${hash}. Review it before pinning it.`);
    }
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, font);
    console.log(`Downloaded ${SATOSHI_PATH} (${font.length} bytes)`);
  }
} catch (error) {
  console.error(`fetch-satoshi: ${error.message}`);
  process.exit(1);
}
