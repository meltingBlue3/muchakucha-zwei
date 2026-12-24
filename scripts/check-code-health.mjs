#!/usr/bin/env node
/**
 * Zero-dependency code-health ratchet check for production source files.
 *
 * Usage:
 *   node scripts/check-code-health.mjs                  # check against baseline (exit 1 on regression)
 *   node scripts/check-code-health.mjs --report         # print detailed metrics report
 *   node scripts/check-code-health.mjs --update-baseline # write current metrics as new baseline
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { EOL } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const BASELINE_PATH = resolve(import.meta.dirname, 'code-health-baseline.json');

const PRODUCTION_ROOTS = [
  'apps/client/app',
  'apps/client/src',
  'apps/api/src',
  'packages/lunar/src',
  'packages/wareki/src',
];

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.expo',
  'android',
  'ios',
  'coverage',
  'test-results',
  'generated',
  '__tests__',
  '__mocks__',
]);

const SOURCE_EXT_RE = /\.[cm]?[jt]sx?$/;
const TEST_OR_DECL_RE = /(?:\.test|-test|\.spec)\.[cm]?[jt]sx?$|\.d\.ts$/;

const MAX_LINE_LENGTH = 180;
const MAX_FILE_LINES = 500;

const DOUBLE_CAST_RE = /\bas\s+unknown\s+as\b/g;
const REACT_CREATE_ELEMENT_RE = /\bReact\.createElement\b/g;
const ESLINT_DISABLE_RE = /\beslint-disable(?:-next-line|-line)?\b/g;
const BIOME_IGNORE_RE = /\bbiome-ignore(?:-all|-start)?\b/g;
const CJK_RE = /[\u4e00-\u9fff]/;

function toPosixPath(filePath) {
  return relative(REPO_ROOT, filePath).split('\\').join('/');
}

function walkProductionFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkProductionFiles(join(dir, entry.name), out);
    } else if (entry.isFile()) {
      if (!SOURCE_EXT_RE.test(entry.name) || TEST_OR_DECL_RE.test(entry.name)) continue;
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function splitLines(content) {
  const raw = content.split(/\r?\n/);
  if (raw.length > 0 && raw[raw.length - 1] === '') raw.pop();
  return raw;
}

/**
 * Classifies each line as comment-only vs containing code.
 * Handles single-line `//` and multi-line `/* ... *\/` blocks.
 */
function classifyCommentLines(lines) {
  const isCommentOnly = new Array(lines.length).fill(false);
  let inBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (inBlock) {
      isCommentOnly[i] = true;
      const closeIdx = trimmed.indexOf('*/');
      if (closeIdx !== -1) {
        inBlock = false;
        const after = trimmed.slice(closeIdx + 2).trim();
        if (after !== '' && !after.startsWith('//')) {
          isCommentOnly[i] = false;
        }
      }
      continue;
    }
    if (trimmed === '' || trimmed.startsWith('//')) {
      isCommentOnly[i] = true;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      const closeIdx = trimmed.indexOf('*/', 2);
      if (closeIdx === -1) {
        inBlock = true;
        isCommentOnly[i] = true;
      } else {
        const after = trimmed.slice(closeIdx + 2).trim();
        isCommentOnly[i] = after === '' || after.startsWith('//');
      }
    }
  }
  return isCommentOnly;
}

function countMatches(line, regex) {
  regex.lastIndex = 0;
  let count = 0;
  while (regex.exec(line) !== null) count++;
  return count;
}

function collectMetrics() {
  const files = PRODUCTION_ROOTS.flatMap((root) =>
    walkProductionFiles(resolve(REPO_ROOT, root)),
  ).sort((a, b) => toPosixPath(a).localeCompare(toPosixPath(b)));

  const longLines = [];
  const oversizedFiles = [];
  const doubleCasts = [];
  const clientCreateElements = [];
  const clientEslintDisables = [];
  const biomeIgnores = [];
  const apiChineseLines = [];

  for (const absPath of files) {
    const relPath = toPosixPath(absPath);
    const content = readFileSync(absPath, 'utf8');
    const lines = splitLines(content);
    const commentOnly = classifyCommentLines(lines);

    if (lines.length > MAX_FILE_LINES) {
      oversizedFiles.push({ file: relPath, lines: lines.length });
    }

    const isClient =
      relPath.startsWith('apps/client/app/') || relPath.startsWith('apps/client/src/');
    const isClientPlatform = relPath.startsWith('apps/client/src/platform/');
    const isApi = relPath.startsWith('apps/api/src/');
    const isAssistantDictionary = isApi && basename(relPath).startsWith('assistant-');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNo = i + 1;

      if (line.length > MAX_LINE_LENGTH) {
        longLines.push({ file: relPath, line: lineNo, length: line.length });
      }

      if (!isClientPlatform && !commentOnly[i]) {
        const count = countMatches(line, DOUBLE_CAST_RE);
        for (let k = 0; k < count; k++) {
          doubleCasts.push({ file: relPath, line: lineNo, text: line.trim().slice(0, 120) });
        }
      }

      if (isClient) {
        if (!commentOnly[i]) {
          const createCount = countMatches(line, REACT_CREATE_ELEMENT_RE);
          for (let k = 0; k < createCount; k++) {
            clientCreateElements.push({
              file: relPath,
              line: lineNo,
              text: line.trim().slice(0, 120),
            });
          }
        }
        const disableCount = countMatches(line, ESLINT_DISABLE_RE);
        for (let k = 0; k < disableCount; k++) {
          clientEslintDisables.push({
            file: relPath,
            line: lineNo,
            text: line.trim().slice(0, 120),
          });
        }
      }

      const biomeIgnoreCount = countMatches(line, BIOME_IGNORE_RE);
      for (let k = 0; k < biomeIgnoreCount; k++) {
        biomeIgnores.push({ file: relPath, line: lineNo, text: line.trim().slice(0, 120) });
      }

      if (isApi && !isAssistantDictionary && !commentOnly[i] && CJK_RE.test(line)) {
        apiChineseLines.push({ file: relPath, line: lineNo, text: line.trim().slice(0, 120) });
      }
    }
  }

  return {
    scannedFiles: files.length,
    summary: {
      longLinesOver180: longLines.length,
      oversizedFilesOver500: oversizedFiles.map((entry) => entry.file),
      doubleCastsOutsidePlatform: doubleCasts.length,
      clientCreateElement: clientCreateElements.length,
      clientEslintDisable: clientEslintDisables.length,
      biomeIgnoreCount: biomeIgnores.length,
      apiHardcodedChineseLines: apiChineseLines.length,
    },
    details: {
      longLines,
      oversizedFiles,
      doubleCasts,
      clientCreateElements,
      clientEslintDisables,
      biomeIgnores,
      apiChineseLines,
    },
  };
}

function groupByFile(entries) {
  const map = new Map();
  for (const entry of entries) {
    map.set(entry.file, (map.get(entry.file) ?? 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function formatBaselineJson(summary) {
  return `${JSON.stringify(
    {
      schemaVersion: 1,
      thresholds: {
        maxLineLength: MAX_LINE_LENGTH,
        maxFileLines: MAX_FILE_LINES,
      },
      metrics: summary,
    },
    null,
    2,
  )}\n`.replace(/\n/g, EOL);
}

function readBaseline() {
  if (!existsSync(BASELINE_PATH)) {
    throw new Error(
      `Missing baseline file at '${toPosixPath(BASELINE_PATH)}'. Run with --update-baseline first.`,
    );
  }
  return JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
}

function printReport(result, baseline) {
  const { summary, details } = result;
  const baseMetrics = baseline?.metrics ?? null;

  console.log(`Code health report (${result.scannedFiles} production files scanned)\n`);

  const rows = [
    ['longLinesOver180', summary.longLinesOver180, baseMetrics?.longLinesOver180],
    [
      'oversizedFilesOver500',
      summary.oversizedFilesOver500.length,
      baseMetrics?.oversizedFilesOver500?.length,
    ],
    [
      'doubleCastsOutsidePlatform',
      summary.doubleCastsOutsidePlatform,
      baseMetrics?.doubleCastsOutsidePlatform,
    ],
    ['clientCreateElement', summary.clientCreateElement, baseMetrics?.clientCreateElement],
    ['clientEslintDisable', summary.clientEslintDisable, baseMetrics?.clientEslintDisable],
    ['biomeIgnoreCount', summary.biomeIgnoreCount, baseMetrics?.biomeIgnoreCount],
    [
      'apiHardcodedChineseLines',
      summary.apiHardcodedChineseLines,
      baseMetrics?.apiHardcodedChineseLines,
    ],
  ];

  for (const [name, current, base] of rows) {
    const suffix = base === undefined ? '' : ` (baseline: ${base}, delta: ${current - base})`;
    console.log(`  ${name.padEnd(28)} ${String(current).padStart(4)}${suffix}`);
  }

  console.log(
    `\nOversized production files (> ${MAX_FILE_LINES} lines): ${details.oversizedFiles.length}`,
  );
  for (const entry of [...details.oversizedFiles].sort((a, b) => b.lines - a.lines)) {
    console.log(`  ${String(entry.lines).padStart(5)}  ${entry.file}`);
  }

  if (details.longLines.length > 0) {
    console.log(
      `\nTop files with lines > ${MAX_LINE_LENGTH} chars (${details.longLines.length} lines total):`,
    );
    for (const [file, count] of groupByFile(details.longLines).slice(0, 15)) {
      console.log(`  ${String(count).padStart(4)}  ${file}`);
    }
  }

  if (details.doubleCasts.length > 0) {
    console.log(
      `\nas unknown as outside apps/client/src/platform/ (${details.doubleCasts.length}):`,
    );
    for (const item of details.doubleCasts) {
      console.log(`  ${item.file}:${item.line}  ${item.text}`);
    }
  }

  if (details.clientCreateElements.length > 0) {
    console.log(
      `\nReact.createElement in client production code (${details.clientCreateElements.length}):`,
    );
    for (const item of details.clientCreateElements) {
      console.log(`  ${item.file}:${item.line}  ${item.text}`);
    }
  }

  if (details.clientEslintDisables.length > 0) {
    console.log(
      `\neslint-disable in client production code (${details.clientEslintDisables.length}):`,
    );
    for (const item of details.clientEslintDisables) {
      console.log(`  ${item.file}:${item.line}  ${item.text}`);
    }
  }

  if (details.biomeIgnores.length > 0) {
    console.log(`\nbiome-ignore in production code (${details.biomeIgnores.length}):`);
    for (const item of details.biomeIgnores) {
      console.log(`  ${item.file}:${item.line}  ${item.text}`);
    }
  }

  if (details.apiChineseLines.length > 0) {
    console.log(`\nHardcoded Chinese lines in apps/api/src/ (${details.apiChineseLines.length}):`);
    for (const [file, count] of groupByFile(details.apiChineseLines)) {
      console.log(`  ${String(count).padStart(4)}  ${file}`);
    }
  }
}

function runCheck(result, baseline) {
  const { summary, details } = result;
  const base = baseline.metrics;
  const failures = [];
  const improvements = [];

  const numericChecks = [
    ['longLinesOver180', 'Lines exceeding 180 chars'],
    ['doubleCastsOutsidePlatform', 'as unknown as outside apps/client/src/platform/'],
    ['clientCreateElement', 'React.createElement in client production code'],
    ['clientEslintDisable', 'eslint-disable in client production code'],
    ['biomeIgnoreCount', 'biome-ignore directives in production code'],
    [
      'apiHardcodedChineseLines',
      'Hardcoded Chinese lines in apps/api/src/ (excluding assistant-*)',
    ],
  ];

  for (const [key, label] of numericChecks) {
    const current = summary[key];
    const allowed = base[key];
    if (current > allowed) {
      failures.push(`${label}: ${current} exceeds baseline ${allowed} (+${current - allowed})`);
    } else if (current < allowed) {
      improvements.push(`${label}: ${allowed} -> ${current} (-${allowed - current})`);
    }
  }

  const allowedOversized = new Set(base.oversizedFilesOver500);
  const newOversized = summary.oversizedFilesOver500.filter((file) => !allowedOversized.has(file));
  const resolvedOversized = base.oversizedFilesOver500.filter(
    (file) => !summary.oversizedFilesOver500.includes(file),
  );

  if (newOversized.length > 0) {
    const lineCounts = new Map(details.oversizedFiles.map((entry) => [entry.file, entry.lines]));
    failures.push(
      `New production files exceeding ${MAX_FILE_LINES} lines:\n${newOversized
        .map((file) => `    - ${file} (${lineCounts.get(file)} lines)`)
        .join('\n')}`,
    );
  }
  if (resolvedOversized.length > 0) {
    improvements.push(
      `Files brought under ${MAX_FILE_LINES} lines: ${resolvedOversized.join(', ')}`,
    );
  }

  if (failures.length > 0) {
    console.error('FAIL: code-health ratchet detected regressions:\n');
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    console.error('\nRun `pnpm health:report` for per-file details.');
    process.exit(1);
  }

  console.log(
    `PASS: code-health ratchet satisfied across ${result.scannedFiles} production files.`,
  );
  if (improvements.length > 0) {
    console.log('\nImprovements below baseline (run --update-baseline to lock them in):');
    for (const item of improvements) {
      console.log(`  - ${item}`);
    }
  }
}

const args = new Set(process.argv.slice(2));
const result = collectMetrics();

if (args.has('--update-baseline')) {
  writeFileSync(BASELINE_PATH, formatBaselineJson(result.summary), 'utf8');
  console.log(
    `Updated ${toPosixPath(BASELINE_PATH)} from ${result.scannedFiles} production files.`,
  );
  printReport(result, null);
} else if (args.has('--report')) {
  const baseline = existsSync(BASELINE_PATH) ? readBaseline() : null;
  printReport(result, baseline);
} else {
  const baseline = readBaseline();
  runCheck(result, baseline);
}
