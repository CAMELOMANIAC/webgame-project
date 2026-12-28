import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultGameDir = path.resolve(__dirname, "..");
const defaultSrcDir = path.join(defaultGameDir, "src");

const SOURCE_FILE_PATTERN = /\.(ts|tsx|mts|cts)$/;
const CSS_TS_SUFFIX = ".css.ts";

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      walkSourceFiles(fullPath, out);
    } else if (SOURCE_FILE_PATTERN.test(entry.name)) {
      out.push(path.normalize(fullPath));
    }
  }
  return out;
}

function resolveModulePath(fromFile, specifier, srcDir, pathAliases) {
  let candidateBase = null;

  for (const [prefix, targetDir] of pathAliases) {
    if (specifier.startsWith(prefix)) {
      candidateBase = path.join(targetDir, specifier.slice(prefix.length));
      break;
    }
  }

  if (candidateBase === null) {
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      candidateBase = path.resolve(path.dirname(fromFile), specifier);
    } else {
      return null;
    }
  }

  const candidates = [
    candidateBase,
    `${candidateBase}.ts`,
    `${candidateBase}.tsx`,
    `${candidateBase}.mts`,
    `${candidateBase}.cts`,
    path.join(candidateBase, "index.ts"),
    path.join(candidateBase, "index.tsx"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return path.normalize(candidate);
    }
  }

  return null;
}

function collectBindingIdentifiers(nameNode, out = []) {
  if (ts.isIdentifier(nameNode)) {
    out.push(nameNode);
  } else if (
    ts.isObjectBindingPattern(nameNode) ||
    ts.isArrayBindingPattern(nameNode)
  ) {
    for (const el of nameNode.elements) {
      if (ts.isBindingElement(el)) {
        collectBindingIdentifiers(el.name, out);
      }
    }
  }
  return out;
}

function isExportedStatement(stmt) {
  return Boolean(
    stmt.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword),
  );
}

function isDefaultExportStatement(stmt) {
  return Boolean(
    stmt.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.DefaultKeyword),
  );
}

function collectCssFileExports(sf) {
  // Map<exportedName, { exportedName, localName, declNode, line, usedExternal, usedInternal }>
  const exportsMap = new Map();

  const addExport = (exportedName, localName, declNode) => {
    const { line } = sf.getLineAndCharacterOfPosition(declNode.getStart(sf));
    exportsMap.set(exportedName, {
      exportedName,
      localName,
      declNode,
      line: line + 1,
      usedExternal: false,
      usedInternal: false,
    });
  };

  for (const stmt of sf.statements) {
    if (ts.isExportAssignment(stmt)) {
      addExport("default", null, stmt);
      continue;
    }

    if (isExportedStatement(stmt)) {
      if (isDefaultExportStatement(stmt)) {
        const localName =
          "name" in stmt && stmt.name && ts.isIdentifier(stmt.name)
            ? stmt.name.text
            : null;
        addExport("default", localName, stmt.name ?? stmt);
        continue;
      }

      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          for (const id of collectBindingIdentifiers(decl.name)) {
            addExport(id.text, id.text, id);
          }
        }
      } else if (
        (ts.isFunctionDeclaration(stmt) ||
          ts.isClassDeclaration(stmt) ||
          ts.isInterfaceDeclaration(stmt) ||
          ts.isTypeAliasDeclaration(stmt) ||
          ts.isEnumDeclaration(stmt)) &&
        stmt.name
      ) {
        addExport(stmt.name.text, stmt.name.text, stmt.name);
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    ) {
      const hasModuleSpecifier = Boolean(stmt.moduleSpecifier);
      for (const el of stmt.exportClause.elements) {
        const exportedName = el.name.text;
        const localName = hasModuleSpecifier
          ? null
          : (el.propertyName?.text ?? el.name.text);
        addExport(exportedName, localName, el.name);
      }
    }
  }

  // Detect internal references within the same *.css.ts file.
  // Build a lookup from localName -> list of export records.
  const byLocalName = new Map();
  for (const record of exportsMap.values()) {
    if (!record.localName) continue;
    const list = byLocalName.get(record.localName) ?? [];
    list.push(record);
    byLocalName.set(record.localName, list);
  }

  function isNonReferenceIdentifier(node) {
    const parent = node.parent;
    if (!parent) return false;

    if (ts.isImportSpecifier(parent) || ts.isImportClause(parent)) return true;
    if (ts.isNamespaceImport(parent)) return true;
    if (ts.isExportSpecifier(parent)) return true;
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
      return true;
    }
    if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
    if (ts.isMethodDeclaration(parent) && parent.name === node) return true;
    if (ts.isPropertySignature(parent) && parent.name === node) return true;
    if (ts.isPropertyDeclaration(parent) && parent.name === node) return true;
    if (ts.isGetAccessorDeclaration(parent) && parent.name === node) {
      return true;
    }
    if (ts.isSetAccessorDeclaration(parent) && parent.name === node) {
      return true;
    }
    if (ts.isParameter(parent) && parent.name === node) return true;
    if (ts.isTypeParameterDeclaration(parent) && parent.name === node) {
      return true;
    }
    if (ts.isBindingElement(parent) && parent.propertyName === node) {
      return true;
    }
    if (ts.isVariableDeclaration(parent) && parent.name === node) {
      return true;
    }
    if (
      (ts.isFunctionDeclaration(parent) ||
        ts.isClassDeclaration(parent) ||
        ts.isInterfaceDeclaration(parent) ||
        ts.isTypeAliasDeclaration(parent) ||
        ts.isEnumDeclaration(parent)) &&
      parent.name === node
    ) {
      return true;
    }

    return false;
  }

  function visitInternal(node) {
    if (ts.isIdentifier(node)) {
      const records = byLocalName.get(node.text);
      if (records && !isNonReferenceIdentifier(node)) {
        for (const record of records) {
          if (node !== record.declNode) {
            record.usedInternal = true;
          }
        }
      }
    }
    ts.forEachChild(node, visitInternal);
  }

  if (byLocalName.size > 0) {
    visitInternal(sf);
  }

  return exportsMap;
}

function markAllExternal(exportsMap) {
  for (const record of exportsMap.values()) {
    record.usedExternal = true;
  }
}

function markExternal(exportsMap, name) {
  const record = exportsMap.get(name);
  if (record) {
    record.usedExternal = true;
  }
}

function analyzeConsumerFile(filePath, sf, cssExportsByFile, srcDir, pathAliases) {
  const namespaceBindings = new Map(); // localId -> targetCssFile

  for (const stmt of sf.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const target = resolveModulePath(
        filePath,
        stmt.moduleSpecifier.text,
        srcDir,
        pathAliases,
      );
      if (!target || !cssExportsByFile.has(target)) continue;

      const targetExports = cssExportsByFile.get(target);
      const clause = stmt.importClause;
      if (!clause) continue;

      if (clause.name) {
        markExternal(targetExports, "default");
      }

      if (clause.namedBindings) {
        if (ts.isNamedImports(clause.namedBindings)) {
          for (const el of clause.namedBindings.elements) {
            const importedName = el.propertyName
              ? el.propertyName.text
              : el.name.text;
            markExternal(targetExports, importedName);
          }
        } else if (ts.isNamespaceImport(clause.namedBindings)) {
          namespaceBindings.set(clause.namedBindings.name.text, target);
        }
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const target = resolveModulePath(
        filePath,
        stmt.moduleSpecifier.text,
        srcDir,
        pathAliases,
      );
      if (!target || !cssExportsByFile.has(target)) continue;

      const targetExports = cssExportsByFile.get(target);
      if (!stmt.exportClause || ts.isNamespaceExport(stmt.exportClause)) {
        markAllExternal(targetExports);
      } else if (ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          const importedName = el.propertyName
            ? el.propertyName.text
            : el.name.text;
          markExternal(targetExports, importedName);
        }
      }
    }
  }

  function visitConsumer(node) {
    // Handle dynamic import("./Foo.css")
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const target = resolveModulePath(
        filePath,
        node.arguments[0].text,
        srcDir,
        pathAliases,
      );
      if (target && cssExportsByFile.has(target)) {
        markAllExternal(cssExportsByFile.get(target));
      }
    }

    if (namespaceBindings.size > 0 && ts.isIdentifier(node)) {
      const target = namespaceBindings.get(node.text);
      if (target) {
        const parent = node.parent;
        const targetExports = cssExportsByFile.get(target);

        if (
          ts.isNamespaceImport(parent) ||
          (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
          (ts.isPropertyAssignment(parent) && parent.name === node) ||
          (ts.isPropertySignature(parent) && parent.name === node) ||
          (ts.isParameter(parent) && parent.name === node) ||
          (ts.isVariableDeclaration(parent) && parent.name === node)
        ) {
          // Declaration or non-reference property name; ignore.
        } else if (
          ts.isPropertyAccessExpression(parent) &&
          parent.expression === node
        ) {
          markExternal(targetExports, parent.name.text);
        } else if (
          ts.isElementAccessExpression(parent) &&
          parent.expression === node
        ) {
          const arg = parent.argumentExpression;
          if (
            ts.isStringLiteral(arg) ||
            ts.isNoSubstitutionTemplateLiteral(arg)
          ) {
            markExternal(targetExports, arg.text);
          } else {
            // Dynamic bracket indexing (e.g. styles[key])
            markAllExternal(targetExports);
          }
        } else if (
          ts.isVariableDeclaration(parent) &&
          parent.initializer === node &&
          ts.isObjectBindingPattern(parent.name)
        ) {
          for (const el of parent.name.elements) {
            if (el.dotDotDotToken) {
              markAllExternal(targetExports);
              break;
            }
            if (el.propertyName) {
              if (
                ts.isIdentifier(el.propertyName) ||
                ts.isStringLiteral(el.propertyName)
              ) {
                markExternal(targetExports, el.propertyName.text);
              } else {
                markAllExternal(targetExports);
                break;
              }
            } else if (ts.isIdentifier(el.name)) {
              markExternal(targetExports, el.name.text);
            }
          }
        } else {
          // Namespace passed as a value, spread, Object.keys(styles), etc.
          markAllExternal(targetExports);
        }
      }
    }

    ts.forEachChild(node, visitConsumer);
  }

  visitConsumer(sf);
}

/**
 * Finds unused exports in all `*.css.ts` files under `srcDir`.
 *
 * @param {object} [options]
 * @param {string} [options.srcDir]
 * @param {Array<[string, string]>} [options.pathAliases]
 * @returns {{ checkedFileCount: number, unusedExports: Array<{ filePath: string, relativePath: string, name: string, line: number }> }}
 */
export function findUnusedCssExports(options = {}) {
  const srcDir = path.resolve(options.srcDir ?? defaultSrcDir);
  const pathAliases = options.pathAliases ?? [
    ["@/", srcDir],
    ["src/", srcDir],
  ];

  const allFiles = walkSourceFiles(srcDir);
  const cssFiles = allFiles.filter((filePath) =>
    filePath.endsWith(CSS_TS_SUFFIX),
  );

  const parsedFiles = new Map();
  const cssExportsByFile = new Map();

  for (const filePath of allFiles) {
    const code = fs.readFileSync(filePath, "utf8");
    const sf = ts.createSourceFile(filePath, code, ts.ScriptTarget.Latest, true);
    parsedFiles.set(filePath, sf);

    if (filePath.endsWith(CSS_TS_SUFFIX)) {
      cssExportsByFile.set(filePath, collectCssFileExports(sf));
    }
  }

  for (const [filePath, sf] of parsedFiles.entries()) {
    analyzeConsumerFile(filePath, sf, cssExportsByFile, srcDir, pathAliases);
  }

  const unusedExports = [];
  for (const [filePath, exportsMap] of cssExportsByFile.entries()) {
    const relativePath = path.relative(srcDir, filePath).split(path.sep).join("/");
    for (const record of exportsMap.values()) {
      if (!record.usedExternal && !record.usedInternal) {
        unusedExports.push({
          filePath,
          relativePath,
          name: record.exportedName,
          line: record.line,
        });
      }
    }
  }

  unusedExports.sort((a, b) => {
    if (a.relativePath !== b.relativePath) {
      return a.relativePath.localeCompare(b.relativePath);
    }
    if (a.line !== b.line) return a.line - b.line;
    return a.name.localeCompare(b.name);
  });

  return {
    checkedFileCount: cssFiles.length,
    unusedExports,
  };
}

function runCli() {
  const { checkedFileCount, unusedExports } = findUnusedCssExports();

  if (unusedExports.length === 0) {
    console.log(
      `[check-unused-css-exports] Checked ${checkedFileCount} *.css.ts files: 0 unused exports.`,
    );
    return;
  }

  console.error(
    `[check-unused-css-exports] Found ${unusedExports.length} unused export(s) in *.css.ts files:`,
  );
  for (const item of unusedExports) {
    console.error(`  - src/${item.relativePath}:${item.line} (${item.name})`);
  }
  process.exitCode = 1;
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runCli();
}
