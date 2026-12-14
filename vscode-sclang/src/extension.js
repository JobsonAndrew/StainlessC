'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const compiler = require('./compiler');
const MCUS = require('./mcus');

const PREFERRED_MCUS = [
    'atmega328pb',
    'atmega328p',
    'atmega168pb',
    'atmega32u4',
    'atmega2560',
    'atmega1284p',
    'attiny85',
    'attiny1614',
    'attiny3217'
];

let outputChannel;
let diagnosticsCollection;
let mcuStatusBar;
let buildStatusBar;
let isBuilding = false;

function getConfiguration(uri) {
    return vscode.workspace.getConfiguration('sclang', uri);
}

function resolveSourceUri(argument) {
    if (argument instanceof vscode.Uri) {
        return argument;
    }
    if (argument && argument.fsPath) {
        return vscode.Uri.file(argument.fsPath);
    }
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.uri.scheme === 'file') {
        return editor.document.uri;
    }
    return undefined;
}

function isBuildable(uri) {
    return uri && uri.scheme === 'file' &&
        compiler.SOURCE_EXTENSIONS.includes(path.extname(uri.fsPath).toLowerCase());
}

function formatCommand(command, args) {
    return [command, ...args]
        .map(part => /\s/.test(part) ? `"${part}"` : part)
        .join(' ');
}

function logProcessOutput(result) {
    if (result.stdout && result.stdout.trim()) {
        outputChannel.appendLine(result.stdout.trimEnd());
    }
    if (result.stderr && result.stderr.trim()) {
        outputChannel.appendLine(result.stderr.trimEnd());
    }
}

function applyDiagnostics(result, sourceDir) {
    diagnosticsCollection.clear();
    const text = [result.stderr, result.stdout].filter(Boolean).join('\n');
    const parsed = compiler.parseDiagnostics(text, sourceDir);
    const byFile = new Map();

    for (const item of parsed) {
        const severity =
            item.severity === 'warning' ? vscode.DiagnosticSeverity.Warning :
            item.severity === 'note' ? vscode.DiagnosticSeverity.Information :
            vscode.DiagnosticSeverity.Error;
        const line = item.line - 1;
        const column = item.column - 1;
        const diagnostic = new vscode.Diagnostic(
            new vscode.Range(line, column, line, column + 1),
            item.message,
            severity
        );
        diagnostic.source = 'SClang';
        const existing = byFile.get(item.file) || [];
        existing.push(diagnostic);
        byFile.set(item.file, existing);
    }

    for (const [file, diagnostics] of byFile.entries()) {
        diagnosticsCollection.set(vscode.Uri.file(file), diagnostics);
    }
    return parsed;
}

function updateStatusBars() {
    if (!mcuStatusBar || !buildStatusBar) {
        return;
    }

    const editor = vscode.window.activeTextEditor;
    const activeUri = editor && editor.document.uri.scheme === 'file'
        ? editor.document.uri
        : undefined;
    const config = getConfiguration(activeUri);
    const mcu = config.get('mcu') || 'atmega328pb';

    mcuStatusBar.text = `$(circuit-board) ${mcu}`;
    mcuStatusBar.tooltip = `SClang: MCU ${mcu} (click to change)`;
    mcuStatusBar.command = 'sclang.selectMcu';
    mcuStatusBar.show();

    if (activeUri && isBuildable(activeUri)) {
        buildStatusBar.text = '$(play) Build';
        buildStatusBar.tooltip = 'SClang: build active file (Ctrl+Alt+B)';
        buildStatusBar.command = 'sclang.buildActive';
        buildStatusBar.show();
    } else {
        buildStatusBar.hide();
    }
}

function showSettingsAction() {
    return 'Open Settings';
}

async function reportMissingTool(toolPath, setting) {
    const action = await vscode.window.showErrorMessage(
        `SClang: tool not found: ${toolPath}. Check the "${setting}" setting.`,
        showSettingsAction()
    );
    if (action === showSettingsAction()) {
        await vscode.commands.executeCommand('workbench.action.openSettings', setting);
    }
}

async function buildActive(argument) {
    if (isBuilding) {
        vscode.window.showInformationMessage('SClang: a build is already running.');
        return;
    }

    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'SClang: open a .c, .scl or .sclang source file first.'
        );
        return;
    }

    const sourcePath = sourceUri.fsPath;
    const sourceDir = path.dirname(sourcePath);
    const config = getConfiguration(sourceUri);
    const toolchainPath = String(config.get('toolchainPath') || '').trim();
    const msys2BinPath = String(config.get('msys2BinPath') || '').trim();
    const mcu = config.get('mcu') || 'atmega328pb';
    const optimization = config.get('optimization') || '-Os';
    const extraFlags = config.get('extraCompilerFlags') || [];
    const generateHex = config.get('generateHex') !== false;
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(sourceUri);
    const workspaceRoot = workspaceFolder ? workspaceFolder.uri.fsPath : undefined;

    if (!toolchainPath) {
        await reportMissingTool('(toolchain path is empty)', 'sclang.toolchainPath');
        return;
    }

    const compilerPath = compiler.findTool(toolchainPath, 'avr-gcc');
    const objcopyPath = compiler.findTool(toolchainPath, 'avr-objcopy');
    if (!fs.existsSync(compilerPath)) {
        await reportMissingTool(compilerPath, 'sclang.toolchainPath');
        return;
    }
    if (generateHex && !fs.existsSync(objcopyPath)) {
        await reportMissingTool(objcopyPath, 'sclang.toolchainPath');
        return;
    }

    const outputs = compiler.getOutputPaths(
        sourcePath,
        config.get('outputDirectory'),
        workspaceRoot
    );
    try {
        fs.mkdirSync(outputs.outDir, { recursive: true });
    } catch (error) {
        vscode.window.showErrorMessage(
            `SClang: cannot create output directory ${outputs.outDir}: ${error.message}`
        );
        return;
    }

    outputChannel.clear();
    outputChannel.appendLine(
        `[SClang] ${path.basename(sourcePath)} -> ${mcu} (${optimization})`
    );

    diagnosticsCollection.clear();
    isBuilding = true;
    try {
        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `SClang: ${path.basename(sourcePath)} (${mcu})`,
                cancellable: false
            },
            async progress => {
                progress.report({ message: 'Compiling...' });
                const environment = compiler.buildEnvironment(toolchainPath, msys2BinPath);
                const compileArgs = compiler.buildCompilerArguments({
                    mcu,
                    optimization,
                    extraFlags,
                    outputPath: outputs.elfPath,
                    sourcePath
                });

                outputChannel.appendLine(
                    formatCommand(compilerPath, compileArgs)
                );

                const compileResult = await compiler.runProcess(
                    compilerPath,
                    compileArgs,
                    { cwd: sourceDir, env: environment }
                );
                logProcessOutput(compileResult);
                applyDiagnostics(compileResult, sourceDir);

                if (compileResult.spawnError) {
                    const action = await vscode.window.showErrorMessage(
                        `SClang: cannot start ${compilerPath}: ${compileResult.spawnError.message}`,
                        showSettingsAction()
                    );
                    if (action === showSettingsAction()) {
                        await vscode.commands.executeCommand(
                            'workbench.action.openSettings',
                            'sclang.toolchainPath'
                        );
                    }
                    return;
                }
                if (compileResult.code !== 0) {
                    outputChannel.show(true);
                    vscode.window.showErrorMessage(
                        'SClang: build failed. See Problems and the SClang output channel.'
                    );
                    return;
                }

                if (generateHex) {
                    progress.report({ message: 'Generating HEX...' });
                    const objcopyArgs = [
                        '-O', 'ihex',
                        outputs.elfPath,
                        outputs.hexPath
                    ];
                    outputChannel.appendLine(
                        formatCommand(objcopyPath, objcopyArgs)
                    );
                    const objcopyResult = await compiler.runProcess(
                        objcopyPath,
                        objcopyArgs,
                        { cwd: sourceDir, env: environment }
                    );
                    logProcessOutput(objcopyResult);
                    if (objcopyResult.spawnError) {
                        const action = await vscode.window.showErrorMessage(
                            `SClang: cannot start ${objcopyPath}: ${objcopyResult.spawnError.message}`,
                            showSettingsAction()
                        );
                        if (action === showSettingsAction()) {
                            await vscode.commands.executeCommand(
                                'workbench.action.openSettings',
                                'sclang.toolchainPath'
                            );
                        }
                        return;
                    }
                    if (objcopyResult.code !== 0) {
                        outputChannel.show(true);
                        vscode.window.showErrorMessage(
                            'SClang: avr-objcopy failed. See the SClang output channel.'
                        );
                        return;
                    }
                }

                outputChannel.appendLine(`[SClang] ELF: ${outputs.elfPath}`);
                if (generateHex) {
                    outputChannel.appendLine(`[SClang] HEX: ${outputs.hexPath}`);
                }
                outputChannel.appendLine('[SClang] Build finished.');

                const actions = generateHex ? ['Open HEX'] : [];
                vscode.window
                    .showInformationMessage(
                        `SClang: build finished — ${path.basename(sourcePath)} (${mcu})`,
                        ...actions
                    )
                    .then(async action => {
                        if (action === 'Open HEX') {
                            try {
                                const document = await vscode.workspace.openTextDocument(
                                    vscode.Uri.file(outputs.hexPath)
                                );
                                await vscode.window.showTextDocument(document, {
                                    preview: true
                                });
                            } catch (error) {
                                vscode.window.showErrorMessage(
                                    `SClang: cannot open ${outputs.hexPath}: ${error.message}`
                                );
                            }
                        }
                    });
            }
        );
    } finally {
        isBuilding = false;
    }
}

async function selectMcu(argument) {
    const sourceUri = resolveSourceUri(argument);
    const config = getConfiguration(sourceUri);
    const current = config.get('mcu') || 'atmega328pb';

    const ordered = [];
    for (const name of PREFERRED_MCUS) {
        if (MCUS.includes(name)) {
            ordered.push(name);
        }
    }
    for (const name of MCUS) {
        if (!ordered.includes(name)) {
            ordered.push(name);
        }
    }
    if (!ordered.includes(current)) {
        ordered.unshift(current);
    }

    const picks = ordered.map(name => ({
        label: name,
        description: name === current ? 'current' : ''
    }));
    const selection = await vscode.window.showQuickPick(picks, {
        placeHolder: `Select AVR8 MCU (current: ${current})`,
        matchOnDescription: true
    });
    if (!selection) {
        return;
    }

    const target = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
    await config.update('mcu', selection.label, target);
    updateStatusBars();
}

async function cleanOutput(argument) {
    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'SClang: open a .c, .scl or .sclang source file first.'
        );
        return;
    }

    const config = getConfiguration(sourceUri);
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(sourceUri);
    const outputs = compiler.getOutputPaths(
        sourceUri.fsPath,
        config.get('outputDirectory'),
        workspaceFolder ? workspaceFolder.uri.fsPath : undefined
    );

    let removed = 0;
    for (const file of [outputs.elfPath, outputs.hexPath]) {
        if (fs.existsSync(file)) {
            try {
                fs.rmSync(file, { force: true });
                removed++;
            } catch (error) {
                vscode.window.showErrorMessage(
                    `SClang: cannot remove ${file}: ${error.message}`
                );
                return;
            }
        }
    }
    if (removed > 0) {
        vscode.window.showInformationMessage(
            `SClang: removed ${removed} build output file(s).`
        );
    } else {
        vscode.window.showInformationMessage('SClang: nothing to clean.');
    }
}

function activate(context) {
    outputChannel = vscode.window.createOutputChannel('SClang');
    diagnosticsCollection = vscode.languages.createDiagnosticCollection('sclang');

    mcuStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        100
    );
    buildStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        101
    );

    context.subscriptions.push(
        outputChannel,
        diagnosticsCollection,
        mcuStatusBar,
        buildStatusBar,
        vscode.commands.registerCommand('sclang.buildActive', buildActive),
        vscode.commands.registerCommand('sclang.selectMcu', selectMcu),
        vscode.commands.registerCommand('sclang.clean', cleanOutput),
        vscode.window.onDidChangeActiveTextEditor(updateStatusBars),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('sclang')) {
                updateStatusBars();
            }
        })
    );

    updateStatusBars();
}

function deactivate() {
    // Resources are disposed through context.subscriptions.
}

module.exports = { activate, deactivate };
