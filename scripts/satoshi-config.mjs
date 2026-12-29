// Pinned Satoshi variable font. Update the hash only after reviewing a new
// upstream file; the fetch script and both packagers enforce it.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export const SATOSHI_CSS_URL = "https://api.fontshare.com/v2/css?f[]=satoshi@1&display=swap";
export const SATOSHI_PATH = "src/extensions/fonts/Satoshi-Variable.woff2";
export const SATOSHI_SHA256 = "e739aff9b4d02c264341d6d4872edcda28e79373aeda936f659566a1cd3eb47f";

// Returns a description of the problem, or null when the file is the pinned one.
export async function satoshiProblem(file) {
  let data;
  try {
    data = await readFile(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return `${SATOSHI_PATH} is missing; run node scripts/fetch-satoshi.mjs`;
  }
  const hash = createHash("sha256").update(data).digest("hex");
  return hash === SATOSHI_SHA256
    ? null
    : `${SATOSHI_PATH} hash ${hash} does not match the pinned ${SATOSHI_SHA256}`;
}
