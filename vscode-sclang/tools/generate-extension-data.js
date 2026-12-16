'use strict';

/*
 * Regenerates the derived extension files:
 *   src/mcus.js
 *   syntaxes/sclang.tmLanguage.json
 *   syntaxes/sclang.injection.tmLanguage.json
 *
 * Usage:
 *   node tools/generate-extension-data.js <vscode-c-grammar> <avr-mcus.def>
 */

const fs = require('fs');
const path = require('path');

const [cGrammarPath, avrMcusDefPath] = process.argv.slice(2);
if (!cGrammarPath || !avrMcusDefPath) {
    console.error('Usage: node tools/generate-extension-data.js <vscode-c-grammar> <avr-mcus.def>');
    process.exit(2);
}

const extensionRoot = path.resolve(__dirname, '..');
const syntaxesDir = path.join(extensionRoot, 'syntaxes');
const srcDir = path.join(extensionRoot, 'src');
fs.mkdirSync(syntaxesDir, { recursive: true });

// ---------------------------------------------------------------------------
// MCU list
// ---------------------------------------------------------------------------

const mcusText = fs.readFileSync(avrMcusDefPath, 'utf8');
const mcuPattern =
    /^AVR_MCU\s*\(\s*"([^"]+)"\s*,\s*[^,]+,\s*[^,]+,\s*(NULL|"[^"]*")/gm;
const mcus = new Set();
let match;
while ((match = mcuPattern.exec(mcusText)) !== null) {
    if (match[2] !== 'NULL') {
        mcus.add(match[1]);
    }
}
const mcuList = Array.from(mcus).sort((a, b) => a.localeCompare(b));
if (!mcuList.includes('atmega328pb')) {
    throw new Error('atmega328pb was not found in avr-mcus.def');
}

fs.writeFileSync(
    path.join(srcDir, 'mcus.js'),
    `'use strict';\n\n// Generated from gcc/config/avr/avr-mcus.def.\n// Do not edit by hand; run tools/generate-extension-data.js.\nmodule.exports = ${JSON.stringify(mcuList, null, 4)};\n`,
    'utf8'
);

// ---------------------------------------------------------------------------
// Grammars
// ---------------------------------------------------------------------------

const cGrammar = JSON.parse(fs.readFileSync(cGrammarPath, 'utf8'));

const sclangRules = {
    'sclang-critical': {
        name: 'keyword.control.critical.sclang',
        match: '@critical\\b'
    },
    'sclang-atomic-store': {
        name: 'keyword.operator.assignment.atomic.sclang',
        match: ':='
    },
    'sclang-atomic-assign': {
        name: 'keyword.operator.assignment.atomic.sclang',
        match: '@(?:\\+=|-=|\\*=|/=|%=|&=|\\|=|\\^=|<<=|>>=|=(?!=))'
    },
    'sclang-atomic-load': {
        name: 'keyword.operator.atomic.load.sclang',
        match: '@'
    },
    'sclang-self': {
        name: 'variable.language.self.sclang',
        match: '\\bself\\b'
    },
    'sclang-qualified-method': {
        name: 'meta.method.sclang',
        match:
            '\\b([A-Za-z_][A-Za-z0-9_]*)\\s*(::)\\s*([A-Za-z_][A-Za-z0-9_]*)\\s*(?=\\()',
        captures: {
            1: { name: 'entity.name.type.sclang' },
            2: { name: 'punctuation.separator.scope-resolution.sclang' },
            3: { name: 'entity.name.function.sclang' }
        }
    }
};

const sclangGrammar = {
    ...cGrammar,
    name: 'StainlessC',
    scopeName: 'source.sclang',
    patterns: [
        { include: '#sclang-critical' },
        { include: '#sclang-atomic-store' },
        { include: '#sclang-atomic-assign' },
        { include: '#sclang-atomic-load' },
        { include: '#sclang-self' },
        { include: '#sclang-qualified-method' },
        ...(cGrammar.patterns || [])
    ],
    repository: {
        ...(cGrammar.repository || {}),
        ...sclangRules
    }
};

// In ordinary C/C++ files "self" is a common identifier.  Only highlight
// it as the StainlessC receiver when it is used for member access, so that a
// plain "self" variable in surrounding C code is left alone.
const injectionRules = {
    ...sclangRules,
    'sclang-self': {
        name: 'variable.language.self.sclang',
        match: '\\bself\\b(?=\\s*->)'
    }
};

const injectionGrammar = {
    name: 'StainlessC C/C++ injection',
    scopeName: 'source.sclang.injection',
    injectionSelector:
        'L:source.sclang - string - comment, L:source.c - string - comment, L:source.cpp - string - comment',
    patterns: [
        { include: '#sclang-critical' },
        { include: '#sclang-atomic-store' },
        { include: '#sclang-atomic-assign' },
        { include: '#sclang-atomic-load' },
        { include: '#sclang-self' },
        { include: '#sclang-qualified-method' }
    ],
    repository: injectionRules
};

fs.writeFileSync(
    path.join(syntaxesDir, 'sclang.tmLanguage.json'),
    `${JSON.stringify(sclangGrammar)}\n`,
    'utf8'
);
fs.writeFileSync(
    path.join(syntaxesDir, 'sclang.injection.tmLanguage.json'),
    `${JSON.stringify(injectionGrammar, null, 2)}\n`,
    'utf8'
);

console.log(`Generated ${mcuList.length} MCUs.`);
console.log('Generated syntaxes/sclang.tmLanguage.json');
console.log('Generated syntaxes/sclang.injection.tmLanguage.json');
