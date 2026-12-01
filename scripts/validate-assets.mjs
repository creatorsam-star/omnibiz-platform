import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const htmlFiles = fs.readdirSync(root).filter(name => name.endsWith(".html"));
const failures = [];
let checked = 0;

function checkReference(owner, raw, kind) {
  const value = raw.trim();
  if (!value || value.startsWith("#") || /^(https?:|mailto:|tel:|data:|blob:|javascript:)/i.test(value)) return;
  const clean = decodeURIComponent(value.split(/[?#]/, 1)[0]);
  if (!clean) return;
  const target = path.resolve(root, clean.startsWith("/") ? clean.slice(1) : clean);
  if (!target.startsWith(root + path.sep) && target !== root) {
    failures.push(`${owner}: ${kind} escapes the repository: ${value}`);
    return;
  }
  checked++;
  if (!fs.existsSync(target)) failures.push(`${owner}: missing ${kind} ${value}`);
}

for (const file of htmlFiles) {
  const html = fs.readFileSync(path.join(root, file), "utf8");
  for (const match of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
    checkReference(file, match[1], "script");
  }
  for (const match of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)) {
    if (/stylesheet|manifest|icon|apple-touch-icon/i.test(match[0])) checkReference(file, match[1], "linked asset");
  }
  for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"']+\.html(?:[?#][^"']*)?)["']/gi)) {
    checkReference(file, match[1], "page link");
  }
}

if (failures.length) {
  console.error(failures.join("\n"));
  console.error(`Asset validation failed: ${failures.length} issue(s) across ${checked} references.`);
  process.exit(1);
}
console.log(`Asset validation passed: ${checked} local references checked across ${htmlFiles.length} HTML pages.`);
