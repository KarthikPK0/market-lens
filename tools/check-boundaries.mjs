#!/usr/bin/env node
/**
 * Market Lens architecture guard.
 *
 * Verifies:
 * - the six expected workspace package names exist;
 * - there are no circular workspace dependencies;
 * - prohibited charting/framework dependencies are absent;
 * - chart-core imports only relative modules and @market-lens/shared;
 * - chart-core source contains no browser or Node.js globals.
 *
 * Run with: npm run check:boundaries
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const expectedWorkspaceNames = new Set([
  "@market-lens/web",
  "@market-lens/server",
  "@market-lens/shared",
  "@market-lens/market-data",
  "@market-lens/chart-core",
  "@market-lens/chart-renderer",
]);

const prohibitedDependencyPrefixes = [
  "chart.js",
  "chartjs",
  "lightweight-charts",
  "uplot",
  "highcharts",
  "amcharts",
  "@amcharts/",
  "echarts",
  "d3",
  "react",
  "react-dom",
  "vue",
  "@angular/",
  "svelte",
];

const chartCoreForbiddenTokens = [
  "document",
  "window",
  "HTMLCanvasElement",
  "CanvasRenderingContext2D",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "devicePixelRatio",
  "localStorage",
  "sessionStorage",
  "navigator",
  "HTMLElement",
  "Element",
  "process",
  "Buffer",
];

const failures = [];

function fail(message) {
  failures.push(message);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function listWorkspaceDirs() {
  const dirs = [];
  for (const group of ["apps", "packages"]) {
    const groupPath = join(root, group);
    let entries;
    try {
      entries = readdirSync(groupPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const directory = join(groupPath, entry.name);
      try {
        const manifest = readJson(join(directory, "package.json"));
        dirs.push({ directory, manifest });
      } catch {
        // Workspace without a manifest is ignored.
      }
    }
  }
  return dirs;
}

function walkTypeScriptFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkTypeScriptFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(fullPath);
    }
  }
  return files;
}

const workspaces = listWorkspaceDirs();
const nameToWorkspace = new Map();

for (const workspace of workspaces) {
  const name = workspace.manifest.name;
  if (typeof name !== "string") {
    fail(`${relative(root, workspace.directory)} has no package name`);
    continue;
  }
  nameToWorkspace.set(name, workspace);
}

for (const expected of expectedWorkspaceNames) {
  if (!nameToWorkspace.has(expected)) {
    fail(`missing expected workspace ${expected}`);
  }
}
for (const name of nameToWorkspace.keys()) {
  if (!expectedWorkspaceNames.has(name)) {
    fail(`unexpected workspace ${name}; update the architecture guard deliberately`);
  }
}

for (const { directory, manifest } of workspaces) {
  for (const group of ["dependencies", "devDependencies", "peerDependencies"]) {
    const dependencies = manifest[group] ?? {};
    for (const dependency of Object.keys(dependencies)) {
      for (const prefix of prohibitedDependencyPrefixes) {
        if (dependency === prefix || dependency.startsWith(prefix)) {
          fail(`${manifest.name} declares prohibited dependency ${dependency}`);
        }
      }
    }
  }
}

const graph = new Map();
for (const { directory, manifest } of workspaces) {
  const dependencies = {
    ...(manifest.dependencies ?? {}),
    ...(manifest.peerDependencies ?? {}),
  };
  graph.set(
    manifest.name,
    Object.keys(dependencies).filter((name) => nameToWorkspace.has(name)),
  );
}

const visiting = new Set();
const visited = new Set();

function visit(name, trail) {
  if (visiting.has(name)) {
    fail(`circular workspace dependency: ${[...trail, name].join(" -> ")}`);
    return;
  }
  if (visited.has(name)) return;

  visiting.add(name);
  for (const dependency of graph.get(name) ?? []) {
    visit(dependency, [...trail, name]);
  }
  visiting.delete(name);
  visited.add(name);
}

for (const name of graph.keys()) {
  visit(name, []);
}

const chartCore = nameToWorkspace.get("@market-lens/chart-core");
if (chartCore !== undefined) {
  const chartCoreDirectory = chartCore.directory;
  const allowedWorkspaceImports = new Set(["@market-lens/shared"]);
  const dependencyNames = Object.keys(chartCore.manifest.dependencies ?? {});

  for (const dependency of dependencyNames) {
    if (!allowedWorkspaceImports.has(dependency)) {
      fail(`@market-lens/chart-core must not depend on ${dependency}`);
    }
  }

  const importPattern =
    /(?:from\s*|import\s*\(\s*)["']([^"'\r\n]+)["']|import\s+["']([^"'\r\n]+)["']/g;

  for (const file of walkTypeScriptFiles(join(chartCoreDirectory, "src"))) {
    if (file.endsWith(".test.ts")) {
      continue;
    }
    const source = readFileSync(file, "utf8");
    const fileLabel = relative(root, file);

    for (const match of source.matchAll(importPattern)) {
      const specifier = match[1] ?? match[2];
      if (specifier === undefined) continue;

      if (specifier.startsWith("./")) continue;
      if (specifier.startsWith("..")) {
        fail(`${fileLabel} imports outside chart-core via relative path ${specifier}`);
        continue;
      }
      if (allowedWorkspaceImports.has(specifier)) continue;
      if (specifier.startsWith("@market-lens/")) {
        fail(`${fileLabel} imports forbidden workspace package ${specifier}`);
        continue;
      }
      fail(`${fileLabel} imports external/Node module ${specifier}`);
    }

    for (const token of chartCoreForbiddenTokens) {
      const tokenPattern = new RegExp(`\\b${token}\\b`);
      if (tokenPattern.test(source)) {
        fail(`${fileLabel} references forbidden platform token "${token}"`);
      }
    }
  }
}

if (failures.length > 0) {
  console.error("Architecture boundary check failed:");
  for (const failure of failures) {
    console.error(`  - ${failure}`);
  }
  process.exit(1);
}

console.log(
  `Architecture boundaries OK: ${workspaces.length} workspaces, no cycles, chart-core is platform-free.`,
);
