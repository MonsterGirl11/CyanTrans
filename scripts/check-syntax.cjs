'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const DIRECTORIES = ['src', 'tests', 'scripts'];
const EXTENSIONS = new Set(['.js', '.cjs']);
let checked = 0;
const failures = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (['node_modules', '.git'].includes(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (EXTENSIONS.has(path.extname(entry.name))) {
      let source = fs.readFileSync(full, 'utf8');
      if (source.startsWith('#!')) source = source.replace(/^#![^\n]*\n/u, '\n');
      try {
        new vm.Script(source, { filename: full });
        checked += 1;
      } catch (error) {
        failures.push({ file: path.relative(ROOT, full), message: error.message });
      }
    }
  }
}

for (const directory of DIRECTORIES) {
  walk(path.join(ROOT, directory));
}

if (failures.length) {
  console.error(`Syntax check failed for ${failures.length} file(s):`);
  for (const failure of failures) {
    console.error(`- ${failure.file}: ${failure.message}`);
  }
  process.exit(1);
}

console.log(`Syntax check passed: ${checked} JavaScript files.`);
