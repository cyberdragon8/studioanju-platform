// Packages the Web Clipper browser extension (the extension/ folder) as a zip for the Settings page to offer.
// Run with: pnpm clipper:build
//
// The extension has no build step of its own. This checks it is complete, copies the logos from public/brand,
// and writes the zip. The same files always give the same zip, byte for byte, so a unit test can tell when
// the committed zip is out of date.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const extensionDir = join(root, "extension");
export const zipPath = join(root, "public", "downloads", "studio-anju-web-clipper.zip");
const FOLDER = "studio-anju-web-clipper";
// Kept out of the download: notes for developers and the file that tells Node these are modules.
const LEFT_OUT = new Set(["README.md", "package.json", ".DS_Store"]);
const LOGOS = ["studio-anju-logo.svg", "studio-anju-logo-white.svg"];
export const LISTING_PICTURE_SERVERS = ["https://*.reastatic.net/*", "https://*.domainstatic.com.au/*", "https://*.domain.com.au/*"];
// The one click import from The Property reads the realestate.com.au listing Studio Anju opened, once the designer
// allows it on the extension's Allow page. Asked for, never required.
export const LISTING_PAGES = ["https://www.realestate.com.au/*"];
// The only pages that may message the extension, for one click Connect: Studio Anju itself, and local work.
// Kept the same as CONNECT_MATCHES in lib/clipper/connect.ts (a unit test checks).
export const CONNECT_MATCHES = ["https://app.studioanju.com.au/*", "http://localhost:3000/*"];

function listFiles(dir) {
  return readdirSync(dir)
    .filter((name) => !LEFT_OUT.has(name))
    .sort()
    .flatMap((name) => {
      const full = join(dir, name);
      return statSync(full).isDirectory() ? listFiles(full) : [full];
    });
}

export function extensionFiles() {
  return listFiles(extensionDir).map((full) => ({ name: relative(extensionDir, full).split("\\").join("/"), data: readFileSync(full) }));
}

// A zip with every file stored as it is, in name order, with one fixed date.
export function zipOf(files) {
  const date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const locals = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(`${FOLDER}/${file.name}`, "utf8");
    const sum = crc32(file.data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, file.data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(0, 10);
    entry.writeUInt16LE(0, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(sum, 16);
    entry.writeUInt32LE(file.data.length, 20);
    entry.writeUInt32LE(file.data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += 30 + name.length + file.data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

// Everything the manifest points to must be in the folder.
export function checkManifest(files) {
  const names = new Set(files.map((f) => f.name));
  const manifest = JSON.parse(files.find((f) => f.name === "manifest.json")?.data.toString("utf8") ?? "null");
  const problems = [];
  if (!manifest) return ["manifest.json is missing"];
  if (manifest.manifest_version !== 3) problems.push("manifest_version must be 3");
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version ?? "")) problems.push("version must look like 1.2.3");
  const wanted = [manifest.action?.default_popup, manifest.background?.service_worker, ...Object.values(manifest.icons ?? {}), ...Object.values(manifest.action?.default_icon ?? {})];
  for (const name of wanted) if (!name || !names.has(name)) problems.push(`manifest names a file that is missing: ${name}`);
  if ((manifest.host_permissions ?? []).length) problems.push("the extension must not ask for host permissions");
  // Asked for only when the designer sends a listing or allows the one click import: the picture servers of
  // realestate.com.au and domain.com.au, and realestate.com.au's listing pages.
  const allowed = new Set([...LISTING_PICTURE_SERVERS, ...LISTING_PAGES]);
  for (const origin of manifest.optional_host_permissions ?? []) if (!allowed.has(origin)) problems.push(`optional host permission not allowed: ${origin}`);
  const connectable = manifest.externally_connectable;
  if (!connectable) problems.push("externally_connectable is missing, so one click Connect cannot reach the extension");
  else {
    if (connectable.ids?.length || connectable.accepts_tls_channel_id) problems.push("externally_connectable may only list Studio Anju's pages");
    const matches = [...(connectable.matches ?? [])].sort();
    if (JSON.stringify(matches) !== JSON.stringify([...CONNECT_MATCHES].sort())) problems.push(`externally_connectable must list exactly ${CONNECT_MATCHES.join(", ")}`);
  }
  return problems;
}

function main() {
  for (const logo of LOGOS) {
    mkdirSync(join(extensionDir, "brand"), { recursive: true });
    copyFileSync(join(root, "public", "brand", logo), join(extensionDir, "brand", logo));
  }
  const files = extensionFiles();
  const problems = checkManifest(files);
  for (const file of files.filter((f) => f.name.endsWith(".js"))) {
    try {
      execFileSync(process.execPath, ["--check", join(extensionDir, file.name)], { stdio: "pipe" });
    } catch (error) {
      problems.push(`${file.name} does not parse: ${String(error.stderr ?? error.message).trim().split("\n").slice(0, 4).join(" ")}`);
    }
  }
  if (problems.length) {
    console.error(`The Web Clipper was not packaged:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    process.exit(1);
  }
  const zip = zipOf(files);
  mkdirSync(dirname(zipPath), { recursive: true });
  const changed = !existsSync(zipPath) || !readFileSync(zipPath).equals(zip);
  if (changed) writeFileSync(zipPath, zip);
  console.log(`Web Clipper ${JSON.parse(files.find((f) => f.name === "manifest.json").data).version}: ${files.length} files, ${Math.round(zip.length / 1024)} KB, ${changed ? "written to" : "already up to date at"} ${relative(root, zipPath)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
