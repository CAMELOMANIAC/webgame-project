import path from "node:path";

const rootDir = process.cwd();

const quote = (filePath) => JSON.stringify(filePath);

const toWorkspaceRelative = (workspaceDir, files) =>
  files.map((file) => {
    const absPath = path.isAbsolute(file) ? file : path.resolve(rootDir, file);
    return path.relative(path.resolve(rootDir, workspaceDir), absPath);
  });

const WORKSPACE_ESLINT_TARGETS = [
  {
    filter: "game",
    dir: "apps/game",
    matchPrefix: "apps/game/",
  },
  {
    filter: "server",
    dir: "apps/server",
    matchPrefix: "apps/server/src/",
  },
  {
    filter: "@webgame/types",
    dir: "packages/types",
    matchPrefix: "packages/types/src/",
  },
  {
    filter: "@repo/ui",
    dir: "packages/ui",
    matchPrefix: "packages/ui/",
  },
];

export default {
  "*.{ts,tsx,md}": (files) => {
    const commands = [
      `pnpm exec prettier --write ${files.map(quote).join(" ")}`,
    ];

    const tsFiles = files
      .map((file) => {
        const absPath = path.isAbsolute(file)
          ? file
          : path.resolve(rootDir, file);
        return path.relative(rootDir, absPath).split(path.sep).join("/");
      })
      .filter((relPath) => /\.(ts|tsx)$/.test(relPath));

    for (const target of WORKSPACE_ESLINT_TARGETS) {
      const matched = tsFiles.filter((relPath) =>
        relPath.startsWith(target.matchPrefix),
      );
      if (matched.length > 0) {
        const relativeFiles = toWorkspaceRelative(target.dir, matched);
        commands.push(
          `pnpm --filter ${target.filter} exec eslint --max-warnings 0 ${relativeFiles.map(quote).join(" ")}`,
        );
      }
    }

    return commands;
  },
  "apps/game/**/*.css": (files) => {
    const relativeFiles = toWorkspaceRelative("apps/game", files);
    return `pnpm --filter game exec stylelint --max-warnings 0 ${relativeFiles.map(quote).join(" ")}`;
  },
};
