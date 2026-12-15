'use strict';

/**
 * The DSH sandbox denies the child-process spawns used by Node's test runner
 * when it loads test files in parallel. Running the files in this process gives
 * the same node:test assertions without requiring process isolation.
 */
const fs = require('node:fs');
const path = require('node:path');

const directory = path.join(__dirname, 'unit');
const files = fs
  .readdirSync(directory)
  .filter((name) => name.endsWith('.test.cjs'))
  .sort();

for (const file of files) {
  require(path.join(directory, file));
}
