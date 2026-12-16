'use strict';

const path = require('path');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');

const targets = [
    {
        entry: path.join(root, 'src', 'extension.js'),
        outfile: path.join(root, 'out', 'extension.js'),
        external: ['vscode']
    },
    {
        entry: path.join(root, 'server', 'server.js'),
        outfile: path.join(root, 'out', 'server.js'),
        external: []
    },
    {
        entry: path.join(root, 'src', 'debugAdapter.js'),
        outfile: path.join(root, 'out', 'debugAdapter.js'),
        external: []
    }
];

async function build() {
    for (const target of targets) {
        await esbuild.build({
            entryPoints: [target.entry],
            outfile: target.outfile,
            bundle: true,
            platform: 'node',
            format: 'cjs',
            target: 'node18',
            external: target.external,
            logLevel: 'info'
        });
    }
}

build().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
