#!/usr/bin/env node
// The start file: checks Node before anything loads, since npx does not
// enforce `engines`, then hands over to the command line.
const [major] = process.versions.node.split('.').map(Number);
if (major < 22) {
  console.error(
    `drillme needs Node 22 or later; this is Node ${process.versions.node}.\n` +
      '    → Install Node 22 or later (for example with nvm: `nvm install 22`).',
  );
  process.exit(1);
}
const { main } = await import('../dist/server/cli.js');
process.exitCode = await main(process.argv.slice(2));
