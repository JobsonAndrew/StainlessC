'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vsctm = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');
const compiler = require('../src/compiler');
const MCUS = require('../src/mcus');

const extensionRoot = path.resolve(__dirname, '..');

function testCompilerHelpers() {
    const sample = [
        String.raw`C:\work\main.c:12:5: error: expected ';' before '}' token`,
        String.raw`C:\work\main.c:20:4: warning: unused variable 'x' [-Wunused-variable]`,
        String.raw`C:\work\main.c:3:2: note: declared here`,
        'In file included from main.c:1:',
        String.raw`main.c:5:2: fatal error: avr/io.h: No such file or directory`
    ].join('\n');

    const diagnostics = compiler.parseDiagnostics(sample, 'C:\\work');
    assert.strictEqual(diagnostics.length, 4);
    assert.strictEqual(diagnostics[0].severity, 'error');
    assert.strictEqual(diagnostics[0].line, 12);
    assert.strictEqual(diagnostics[0].column, 5);
    assert.strictEqual(diagnostics[1].severity, 'warning');
    assert.strictEqual(diagnostics[2].severity, 'note');
    assert.strictEqual(diagnostics[3].severity, 'error');
    assert.strictEqual(diagnostics[3].line, 5);
    assert.ok(path.isAbsolute(diagnostics[0].file));
    assert.ok(diagnostics[0].file.endsWith(path.join('work', 'main.c')));

    assert.strictEqual(
        compiler.resolveOutputDirectory('build', 'C:\\work', 'C:\\project'),
        path.join('C:\\work', 'build')
    );
    assert.strictEqual(
        compiler.resolveOutputDirectory('${workspaceFolder}/out', 'C:\\work', 'C:\\project'),
        path.join('C:\\project', 'out')
    );
    assert.strictEqual(
        compiler.resolveOutputDirectory('${fileDirname}/out', 'C:\\work', 'C:\\project'),
        path.join('C:\\work', 'out')
    );

    const outputs = compiler.getOutputPaths(
        'C:\\work\\main.scl',
        '${workspaceFolder}/build',
        'C:\\project'
    );
    assert.strictEqual(outputs.elfPath, path.join('C:\\project', 'build', 'main.elf'));
    assert.strictEqual(outputs.hexPath, path.join('C:\\project', 'build', 'main.hex'));

    const args = compiler.buildCompilerArguments({
        mcu: 'atmega328pb',
        optimization: '-Os',
        extraFlags: ['-DF_CPU=16000000UL'],
        outputPath: 'main.elf',
        sourcePath: 'main.scl'
    });
    assert.ok(args.includes('-x'));
    assert.ok(args.includes('c'));
    assert.ok(args.includes('-mmcu=atmega328pb'));
    assert.ok(args.includes('-Os'));
    assert.ok(args.includes('-fsclang'));
    assert.ok(args.includes('-DF_CPU=16000000UL'));
    assert.strictEqual(args[args.length - 1], 'main.scl');
    assert.ok(MCUS.length > 300);
    assert.ok(MCUS.includes('atmega328pb'));
}

async function loadGrammar() {
    const wasmPath = require.resolve('vscode-oniguruma/release/onig.wasm');
    const wasm = fs.readFileSync(wasmPath).buffer;
    await oniguruma.loadWASM(wasm);
    const onigLib = Promise.resolve({
        createOnigScanner(patterns) {
            return new oniguruma.OnigScanner(patterns);
        },
        createOnigString(text) {
            return new oniguruma.OnigString(text);
        }
    });
    const grammarPath = path.join(extensionRoot, 'syntaxes', 'sclang.tmLanguage.json');
    const injectionPath = path.join(
        extensionRoot,
        'syntaxes',
        'sclang.injection.tmLanguage.json'
    );
    const registry = new vsctm.Registry({
        onigLib,
        loadGrammar: async scopeName => {
            if (scopeName === 'source.sclang') {
                return vsctm.parseRawGrammar(fs.readFileSync(grammarPath, 'utf8'), grammarPath);
            }
            if (scopeName === 'source.sclang.injection') {
                return vsctm.parseRawGrammar(
                    fs.readFileSync(injectionPath, 'utf8'),
                    injectionPath
                );
            }
            return null;
        },
        getInjections: scopeName =>
            scopeName === 'source.sclang' ? ['source.sclang.injection'] : undefined
    });
    return registry.loadGrammar('source.sclang');
}

function assertTokenHasScope(tokens, text, scopeSuffix, message) {
    assert.ok(
        tokens.some(token =>
            token.text === text &&
            token.scopes.some(scope => scope.endsWith(scopeSuffix))
        ),
        message
    );
}

async function testAtomicHighlighting() {
    const grammar = await loadGrammar();

    assertTokenHasScope(
        tokenTexts(grammar, '  x := y;'),
        ':=',
        'keyword.operator.assignment.atomic.sclang',
        ':= should be highlighted as an atomic assignment operator'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  v @= x;'),
        '@=',
        'keyword.operator.assignment.atomic.sclang',
        '@= should be highlighted as an atomic assignment operator'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  x @+= y;'),
        '@+=',
        'keyword.operator.assignment.atomic.sclang',
        '@+= should be highlighted as an atomic read-modify-write operator'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  return @source;'),
        '@',
        'keyword.operator.atomic.load.sclang',
        'prefix @ should be highlighted as an atomic load operator'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  @critical {'),
        '@critical',
        'keyword.control.critical.sclang',
        '@critical should be highlighted as a critical section keyword'
    );
}

async function testNestedThisHighlighting() {
    const grammar = await loadGrammar();
    const lines = [
        'int Point::sum(void)',
        '{',
        '    return this->x + this->y;',
        '}'
    ];
    let state = vsctm.INITIAL;
    let foundThis = false;
    for (const line of lines) {
        const result = grammar.tokenizeLine(line, state);
        state = result.ruleStack;
        for (const token of result.tokens) {
            if (line.slice(token.startIndex, token.endIndex) === 'this') {
                foundThis = true;
                assert.ok(
                    token.scopes.some(scope => scope.endsWith('variable.language.this.sclang')),
                    'this inside a function body must be highlighted'
                );
            }
        }
    }
    assert.ok(foundThis, 'the nested test must contain this');
}

function tokenTexts(grammar, line) {
    const result = grammar.tokenizeLine(line, vsctm.INITIAL);
    return result.tokens.map(token => ({
        text: line.slice(token.startIndex, token.endIndex),
        scopes: token.scopes
    }));
}

async function testGrammar() {
    const grammar = await loadGrammar();
    assert.ok(grammar, 'SClang grammar must load');

    const thisLine = '    return this->x + this->y;';
    const thisTokens = tokenTexts(grammar, thisLine);
    assert.ok(
        thisTokens.some(token =>
            token.text === 'this' &&
            token.scopes.some(scope => scope.endsWith('variable.language.this.sclang'))
        ),
        'this should be highlighted as variable.language.this.sclang'
    );

    const methodLine = 'int Point::sum(void)';
    const methodTokens = tokenTexts(grammar, methodLine);
    assert.ok(
        methodTokens.some(token =>
            token.text === 'Point' &&
            token.scopes.some(scope => scope.endsWith('entity.name.type.sclang'))
        ),
        'Point in Point::sum should be highlighted as a type'
    );
    assert.ok(
        methodTokens.some(token =>
            token.text === 'sum' &&
            token.scopes.some(scope => scope.endsWith('entity.name.function.sclang'))
        ),
        'sum in Point::sum should be highlighted as a function'
    );
    assert.ok(
        methodTokens.some(token =>
            token.text === '::' &&
            token.scopes.some(scope =>
                scope.endsWith('punctuation.separator.scope-resolution.sclang')
            )
        ),
        ':: should be highlighted as scope resolution'
    );

    const injectionPath = path.join(
        extensionRoot,
        'syntaxes',
        'sclang.injection.tmLanguage.json'
    );
    const injection = JSON.parse(fs.readFileSync(injectionPath, 'utf8'));
    assert.strictEqual(injection.scopeName, 'source.sclang.injection');
    assert.ok(injection.injectionSelector.includes('source.sclang'));
    assert.ok(injection.injectionSelector.includes('source.c'));
    assert.ok(injection.injectionSelector.includes('source.cpp'));
}

(async () => {
    testCompilerHelpers();
    await testGrammar();
    await testAtomicHighlighting();
    await testNestedThisHighlighting();
    console.log('All SClang VS Code extension tests passed.');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
