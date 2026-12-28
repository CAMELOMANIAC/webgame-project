import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const distDir = path.join(packageRoot, "dist");
const cjsDir = path.join(distDir, "cjs");
const esmDir = path.join(distDir, "esm");

const require = createRequire(import.meta.url);
const tscBin = require.resolve("typescript/bin/tsc");

fs.rmSync(distDir, { recursive: true, force: true });

execFileSync(process.execPath, [tscBin, "-p", "tsconfig.json"], {
  cwd: packageRoot,
  stdio: "inherit",
});
execFileSync(process.execPath, [tscBin, "-p", "tsconfig.esm.json"], {
  cwd: packageRoot,
  stdio: "inherit",
});

fs.writeFileSync(
  path.join(cjsDir, "package.json"),
  `${JSON.stringify({ type: "commonjs" }, null, 2)}\n`,
);
fs.writeFileSync(
  path.join(esmDir, "package.json"),
  `${JSON.stringify({ type: "module" }, null, 2)}\n`,
);

function collectJsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      results.push(fullPath);
    }
  }
  return results;
}

function resolveRelativeEsmSpecifier(fileDir, specifier) {
  if (/\.(?:mjs|cjs|js|json)$/.test(specifier)) {
    const exactPath = path.resolve(fileDir, specifier);
    if (!fs.existsSync(exactPath)) {
      throw new Error(
        `Missing ESM target "${specifier}" referenced from ${fileDir}`,
      );
    }
    return specifier;
  }

  const fileCandidate = path.resolve(fileDir, `${specifier}.js`);
  if (fs.existsSync(fileCandidate)) {
    return `${specifier}.js`;
  }

  const indexCandidate = path.resolve(fileDir, specifier, "index.js");
  if (fs.existsSync(indexCandidate)) {
    return `${specifier}/index.js`;
  }

  throw new Error(
    `Could not resolve relative ESM specifier "${specifier}" from ${fileDir}`,
  );
}

const FROM_SPECIFIER_RE = /(\bfrom\s+)(["'])(\.\.?\/[^"']+)\2/g;
const SIDE_EFFECT_IMPORT_RE = /(^|\n)(\s*import\s+)(["'])(\.\.?\/[^"']+)\3/g;

for (const jsFile of collectJsFiles(esmDir)) {
  const fileDir = path.dirname(jsFile);
  const original = fs.readFileSync(jsFile, "utf8");
  const rewritten = original
    .replace(FROM_SPECIFIER_RE, (_match, prefix, quote, specifier) => {
      const next = resolveRelativeEsmSpecifier(fileDir, specifier);
      return `${prefix}${quote}${next}${quote}`;
    })
    .replace(
      SIDE_EFFECT_IMPORT_RE,
      (_match, leading, prefix, quote, specifier) => {
        const next = resolveRelativeEsmSpecifier(fileDir, specifier);
        return `${leading}${prefix}${quote}${next}${quote}`;
      },
    );

  if (rewritten !== original) {
    fs.writeFileSync(jsFile, rewritten);
  }
}
