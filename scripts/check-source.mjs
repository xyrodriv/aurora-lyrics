import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd, maxBuffer: 32 * 1024 * 1024 });
const paths = git("ls-files", "-z").toString().split("\0").filter(Boolean);
const prohibited = /(?:^|\/)(?:vendor|website|builds?|backups|mockups|node_modules|\.tmp|\.wrangler|\.freebuff)(?:\/|$)|(?:^|\/)(?:\.env(?:\..*)?|\.dev\.vars.*|secrets.*\.json|\.npmrc|sdk\.global\.js|Satoshi[^/]*\.(?:woff2?|ttf|otf))$|\.(?:pem|pfx|key|zip)$/i;
const patterns = [
  /[\w.+-]+@(?:gmail|outlook|icloud|yahoo)\.com/i,
  /sl_sk_[A-Za-z0-9_-]{10,}|github_pat_[\w]{15,}|gh[pousr]_[\w]{20,}|AKIA[A-Z0-9]{16}/,
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|discord(?:app)?\.com\/api\/webhooks\/\d+/,
  /\b(?:password|api[_-]?key|secret|access[_-]?token|authorization)\s*["']?\s*[:=]\s*["'][\w.-]{12,}["']/i,
  /[a-z]:[\\/]+Users[\\/]+[\w-]+/i,
];

for (const path of paths) {
  if (prohibited.test(path)) throw new Error("Local-only file in Git: " + path);
}
// Read indexed files so partially staged changes are checked as committed.
// Do not log any matched values.
const packed = execFileSync("git", ["cat-file", "--batch"], {
  cwd, input: paths.map(path => ":" + path + "\n").join(""), maxBuffer: 64 * 1024 * 1024,
});
let offset = 0;
for (const path of paths) {
  const end = packed.indexOf(10, offset);
  const header = packed.toString("ascii", offset, end).match(/ blob (\d+)$/);
  if (!header) throw new Error("Cannot inspect " + path);
  const file = packed.subarray(end + 1, end + 1 + Number(header[1]));
  offset = end + 2 + file.length;
  if (file.includes(0)) continue;
  const text = file.toString();
  if (patterns.some(re => re.test(text))) {
    throw new Error("Review possible credentials or personal paths in " + path);
  }
}

const json = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
if (json("manifest.json").version !== json("changelog.json").releases[0].version) {
  throw new Error("Manifest and latest changelog version differ");
}
console.log("Source checks passed for " + paths.length + " indexed files");
