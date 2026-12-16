'use strict';

const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const packageJson = require(path.join(root, 'package.json'));
const vsce = path.join(root, 'node_modules', '@vscode', 'vsce', 'vsce');
const output = path.join(root, `StainlessC-${packageJson.version}.vsix`);

const env = { ...process.env };
const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
env[pathKey] = path.dirname(process.execPath) + path.delimiter + (env[pathKey] || '');

const result = spawnSync(
    process.execPath,
    [vsce, 'package', '--out', output],
    { cwd: root, stdio: 'inherit', env }
);

if (result.error) {
    console.error(result.error.message);
    process.exit(1);
}
process.exit(result.status === null ? 1 : result.status);
