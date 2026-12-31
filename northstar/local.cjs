// Use the developer's NorthStar checkout without distributing its tooling in this fork.
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { resolve } = require('node:path');
const repo = resolve(__dirname, '..');
const root = process.env.NORTHSTAR_ROOT || resolve(repo, '../../NorthStar');
const cli = resolve(root, 'packages/tools/ns.mjs');
const shell = process.env.NORTHSTAR_TEST_SHELL || resolve(root, 'packages/test-shell');
if (!existsSync(cli)) throw new Error('Set NORTHSTAR_ROOT to the NorthStar checkout.');
const args = process.argv.slice(2);
if (args[0] !== 'build') {
	if (!existsSync(resolve(repo, 'dist/version/manifest.json'))) throw new Error('Run npm run build:northstar first.');
	args.push('--shell', shell);
}
const result = spawnSync(process.execPath, [cli, ...args], { cwd: repo, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
