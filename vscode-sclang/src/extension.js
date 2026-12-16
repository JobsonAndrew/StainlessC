'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const compiler = require('./compiler');
const project = require('./project');
const MCUS = require('./mcus');
const { LanguageClient, TransportKind } = require('vscode-languageclient/node');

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
let projectStatusBar;
let isBuilding = false;
let languageClient;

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

function pathIsDirectory(value) {
    try {
        return fs.statSync(value).isDirectory();
    } catch (error) {
        return false;
    }
}

function projectFileNameFor(uri) {
    const configured = getConfiguration(uri).get('projectFile');
    return String(configured || project.PROJECT_FILE_NAME).trim() || project.PROJECT_FILE_NAME;
}

function findProjectForUri(uri) {
    if (!uri || uri.scheme !== 'file') {
        return undefined;
    }
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
    const startDirectory = pathIsDirectory(uri.fsPath)
        ? uri.fsPath
        : path.dirname(uri.fsPath);
    return project.findProjectFile(
        startDirectory,
        projectFileNameFor(uri),
        workspaceFolder ? workspaceFolder.uri.fsPath : undefined
    );
}

function findWorkspaceProjectFile() {
    const folders = vscode.workspace.workspaceFolders || [];
    for (const folder of folders) {
        const found = project.findProjectFile(
            folder.uri.fsPath,
            projectFileNameFor(folder.uri),
            folder.uri.fsPath
        );
        if (found) {
            return found;
        }
    }
    return undefined;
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

    const projectFile = activeUri
        ? findProjectForUri(activeUri)
        : findWorkspaceProjectFile();
    if (projectStatusBar) {
        if (projectFile) {
            projectStatusBar.show();
        } else {
            projectStatusBar.hide();
        }
    }
    vscode.commands.executeCommand('setContext', 'sclang.projectAvailable', Boolean(projectFile));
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

async function buildActive(argument, options) {
    const debug = Boolean(options && options.debug);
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
    const optimization = debug ? '-O0' : (config.get('optimization') || '-Os');
    const extraFlags = [
        ...(config.get('extraCompilerFlags') || []),
        ...(debug ? ['-g', '-gdwarf-4'] : [])
    ];
    const generateHex = debug ? false : config.get('generateHex') !== false;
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

    let outputs = compiler.getOutputPaths(
        sourcePath,
        config.get('outputDirectory'),
        workspaceRoot
    );
    if (debug) {
        outputs = {
            ...outputs,
            elfPath: outputs.elfPath.replace(/\.elf$/i, '-debug.elf'),
            hexPath: outputs.hexPath.replace(/\.hex$/i, '-debug.hex')
        };
    }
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

async function buildDebug(argument) {
    const sourceUri = resolveSourceUri(argument);
    if (!sourceUri || !isBuildable(sourceUri)) {
        vscode.window.showErrorMessage(
            'SClang: open a .c, .scl or .sclang source file first.'
        );
        return;
    }
    const manifestPath = findProjectForUri(sourceUri);
    if (manifestPath) {
        await buildProject(sourceUri, { debug: true });
    } else {
        await buildActive(sourceUri, { debug: true });
    }
}

async function buildProject(argument, options) {
    const debug = Boolean(options && options.debug);
    if (isBuilding) {
        vscode.window.showInformationMessage('SClang: a build is already running.');
        return;
    }

    const argumentUri = argument instanceof vscode.Uri ? argument : undefined;
    const activeUri = argumentUri || (vscode.window.activeTextEditor &&
        vscode.window.activeTextEditor.document.uri.scheme === 'file'
        ? vscode.window.activeTextEditor.document.uri
        : undefined);

    let startDirectory;
    if (activeUri) {
        startDirectory = pathIsDirectory(activeUri.fsPath)
            ? activeUri.fsPath
            : path.dirname(activeUri.fsPath);
    } else if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
        startDirectory = vscode.workspace.workspaceFolders[0].uri.fsPath;
    }
    if (!startDirectory) {
        vscode.window.showErrorMessage(
            'SClang: open a project folder or a source file first.'
        );
        return;
    }

    const baseUri = activeUri || vscode.Uri.file(startDirectory);
    const config = getConfiguration(baseUri);
    const projectFileName = projectFileNameFor(baseUri);
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(baseUri);
    const manifestPath = project.findProjectFile(
        startDirectory,
        projectFileName,
        workspaceFolder ? workspaceFolder.uri.fsPath : undefined
    );
    if (!manifestPath) {
        vscode.window.showErrorMessage(
            `SClang: ${projectFileName} not found for ${startDirectory}.`
        );
        return;
    }

    let manifest;
    try {
        manifest = project.loadManifest(manifestPath);
    } catch (error) {
        vscode.window.showErrorMessage(`SClang: ${error.message}`);
        return;
    }

    const manifestUri = vscode.Uri.file(manifestPath);
    const projectConfig = getConfiguration(manifestUri);
    const projectWorkspace = vscode.workspace.getWorkspaceFolder(manifestUri);
    const workspaceRoot = projectWorkspace ? projectWorkspace.uri.fsPath : undefined;
    const projectDirectory = manifest.directory;
    const toolchainPath = String(projectConfig.get('toolchainPath') || '').trim();
    const msys2BinPath = String(projectConfig.get('msys2BinPath') || '').trim();
    const mcu = manifest.mcu || projectConfig.get('mcu') || 'atmega328pb';
    const optimization = debug
        ? '-O0'
        : (manifest.optimization || projectConfig.get('optimization') || '-Os');
    const extraFlags = [
        ...(projectConfig.get('extraCompilerFlags') || []),
        ...manifest.compilerFlags,
        ...(debug ? ['-g', '-gdwarf-4'] : [])
    ];
    const generateHex = debug
        ? false
        : (manifest.generateHex !== undefined
            ? manifest.generateHex
            : projectConfig.get('generateHex') !== false);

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

    let sources;
    try {
        sources = project.expandSources(projectDirectory, manifest.sources);
    } catch (error) {
        vscode.window.showErrorMessage(`SClang: ${error.message}`);
        return;
    }

    const outDir = compiler.resolveOutputDirectory(
        manifest.outputDirectory !== undefined
            ? manifest.outputDirectory
            : projectConfig.get('outputDirectory'),
        projectDirectory,
        workspaceRoot
    );
    const objDir = path.join(outDir, 'obj');
    const outputBase = `${manifest.outputName}${debug ? '-debug' : ''}`;
    const elfPath = path.join(outDir, `${outputBase}.elf`);
    const hexPath = path.join(outDir, `${outputBase}.hex`);
    const includeDirectories = manifest.includeDirectories
        .map(directory => path.resolve(projectDirectory, directory));

    try {
        fs.mkdirSync(outDir, { recursive: true });
    } catch (error) {
        vscode.window.showErrorMessage(
            `SClang: cannot create output directory ${outDir}: ${error.message}`
        );
        return;
    }

    outputChannel.clear();
    outputChannel.appendLine(
        `[SClang] project ${manifest.name}: ${sources.length} source(s) -> ${mcu} (${optimization})`
    );
    outputChannel.appendLine(`[SClang] project file: ${manifestPath}`);

    diagnosticsCollection.clear();
    isBuilding = true;
    try {
        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `SClang: ${manifest.name} (${mcu})`,
                cancellable: false
            },
            async progress => {
                const environment = compiler.buildEnvironment(toolchainPath, msys2BinPath);
                const objectPaths = [];
                const compileOutput = { stdout: '', stderr: '' };
                let failure = false;
                let spawnError;

                for (let index = 0; index < sources.length; index++) {
                    const sourcePath = sources[index];
                    const objectPath = path.join(
                        objDir,
                        project.getObjectRelativePath(projectDirectory, sourcePath)
                    );
                    objectPaths.push(objectPath);

                    try {
                        fs.mkdirSync(path.dirname(objectPath), { recursive: true });
                    } catch (error) {
                        failure = true;
                        outputChannel.appendLine(
                            `[SClang] cannot create ${objectPath}: ${error.message}`
                        );
                        break;
                    }

                    progress.report({
                        message: `Compiling ${index + 1}/${sources.length}: ${path.basename(sourcePath)}`
                    });
                    const compileArgs = compiler.buildProjectCompileArguments({
                        mcu,
                        optimization,
                        extraFlags,
                        includeDirectories,
                        outputPath: objectPath,
                        sourcePath
                    });
                    outputChannel.appendLine(formatCommand(compilerPath, compileArgs));
                    const compileResult = await compiler.runProcess(
                        compilerPath,
                        compileArgs,
                        { cwd: projectDirectory, env: environment }
                    );
                    logProcessOutput(compileResult);
                    compileOutput.stdout += compileResult.stdout || '';
                    compileOutput.stderr += compileResult.stderr || '';
                    if (compileResult.spawnError) {
                        spawnError = compileResult.spawnError;
                        failure = true;
                        break;
                    }
                    if (compileResult.code !== 0) {
                        failure = true;
                    }
                }

                applyDiagnostics(compileOutput, projectDirectory);
                if (spawnError) {
                    await vscode.window.showErrorMessage(
                        `SClang: cannot start ${compilerPath}: ${spawnError.message}`,
                        showSettingsAction()
                    );
                    return;
                }
                if (failure) {
                    outputChannel.show(true);
                    vscode.window.showErrorMessage(
                        'SClang: project build failed. See Problems and the SClang output channel.'
                    );
                    return;
                }

                progress.report({ message: 'Linking...' });
                const linkArgs = compiler.buildProjectLinkArguments({
                    mcu,
                    optimization,
                    extraFlags: manifest.linkerFlags,
                    objectPaths,
                    outputPath: elfPath
                });
                outputChannel.appendLine(formatCommand(compilerPath, linkArgs));
                const linkResult = await compiler.runProcess(
                    compilerPath,
                    linkArgs,
                    { cwd: projectDirectory, env: environment }
                );
                logProcessOutput(linkResult);
                if (linkResult.spawnError) {
                    await vscode.window.showErrorMessage(
                        `SClang: cannot start ${compilerPath}: ${linkResult.spawnError.message}`,
                        showSettingsAction()
                    );
                    return;
                }
                if (linkResult.code !== 0) {
                    applyDiagnostics(linkResult, projectDirectory);
                    outputChannel.show(true);
                    vscode.window.showErrorMessage(
                        'SClang: project link failed. See the SClang output channel.'
                    );
                    return;
                }

                if (generateHex) {
                    progress.report({ message: 'Generating HEX...' });
                    const objcopyArgs = [
                        '-O', 'ihex',
                        elfPath,
                        hexPath
                    ];
                    outputChannel.appendLine(formatCommand(objcopyPath, objcopyArgs));
                    const objcopyResult = await compiler.runProcess(
                        objcopyPath,
                        objcopyArgs,
                        { cwd: projectDirectory, env: environment }
                    );
                    logProcessOutput(objcopyResult);
                    if (objcopyResult.spawnError) {
                        await vscode.window.showErrorMessage(
                            `SClang: cannot start ${objcopyPath}: ${objcopyResult.spawnError.message}`,
                            showSettingsAction()
                        );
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

                outputChannel.appendLine(`[SClang] ELF: ${elfPath}`);
                if (generateHex) {
                    outputChannel.appendLine(`[SClang] HEX: ${hexPath}`);
                }
                outputChannel.appendLine('[SClang] Project build finished.');

                const actions = generateHex ? ['Open HEX'] : [];
                vscode.window
                    .showInformationMessage(
                        `SClang: project build finished — ${manifest.name} (${mcu})`,
                        ...actions
                    )
                    .then(async action => {
                        if (action === 'Open HEX') {
                            try {
                                const document = await vscode.workspace.openTextDocument(
                                    vscode.Uri.file(hexPath)
                                );
                                await vscode.window.showTextDocument(document, {
                                    preview: true
                                });
                            } catch (error) {
                                vscode.window.showErrorMessage(
                                    `SClang: cannot open ${hexPath}: ${error.message}`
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

function startLanguageServer(context) {
    const serverModule = context.asAbsolutePath(path.join('out', 'server.js'));
    const serverOptions = {
        run: {
            module: serverModule,
            transport: TransportKind.ipc
        },
        debug: {
            module: serverModule,
            transport: TransportKind.ipc,
            options: {
                execArgv: ['--nolazy', '--inspect=6009']
            }
        }
    };
    const clientOptions = {
        documentSelector: [
            { scheme: 'file', language: 'sclang' }
        ],
        synchronize: {
            configurationSection: 'sclang'
        },
        outputChannel
    };
    languageClient = new LanguageClient(
        'sclang',
        'SClang Language Server',
        serverOptions,
        clientOptions
    );
    context.subscriptions.push(languageClient);
    languageClient.start().catch(error => {
        outputChannel.appendLine(`[SClang LSP] ${error && error.stack ? error.stack : error}`);
    });
}

function debugProgramForUri(uri) {
    if (!uri || uri.scheme !== 'file') {
        return undefined;
    }
    const filePath = uri.fsPath;
    const config = getConfiguration(uri);
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
    const workspaceRoot = workspaceFolder ? workspaceFolder.uri.fsPath : undefined;
    const manifestPath = findProjectForUri(uri);
    if (manifestPath) {
        try {
            const manifest = project.loadManifest(manifestPath);
            const outDir = compiler.resolveOutputDirectory(
                manifest.outputDirectory !== undefined
                    ? manifest.outputDirectory
                    : config.get('outputDirectory'),
                manifest.directory,
                workspaceRoot
            );
            return path.join(outDir, `${manifest.outputName}-debug.elf`);
        } catch (error) {
            // Fall through to single-file path.
        }
    }
    const outputs = compiler.getOutputPaths(
        filePath,
        config.get('outputDirectory'),
        workspaceRoot
    );
    return outputs.elfPath.replace(/\.elf$/i, '-debug.elf');
}

class SclangDebugConfigurationProvider {
    provideDebugConfigurations(folder, token) {
        return [
            {
                type: 'sclang',
                request: 'launch',
                name: 'SClang: AVR-GDB Simulator',
                target: 'simulator',
                stopAtEntry: true
            },
            {
                type: 'sclang',
                request: 'launch',
                name: 'SClang: AVR-GDB Remote',
                target: 'remote',
                remote: 'localhost:1234',
                stopAtEntry: true
            }
        ];
    }

    resolveDebugConfiguration(folder, config, token) {
        const editor = vscode.window.activeTextEditor;
        const activeUri = editor && editor.document.uri.scheme === 'file'
            ? editor.document.uri
            : undefined;
        if (!config.type && !config.request && !config.name) {
            config.type = 'sclang';
            config.request = 'launch';
            config.name = 'SClang: Debug Active File';
            config.target = 'simulator';
            config.stopAtEntry = true;
        }
        if (!config.program) {
            config.program = debugProgramForUri(activeUri);
        }
        if (config.program && activeUri) {
            const settings = getConfiguration(activeUri);
            if (!config.gdbPath) {
                const configuredGdb = String(settings.get('gdbPath') || '').trim();
                if (configuredGdb) {
                    config.gdbPath = configuredGdb;
                }
            }
            if (!config.cwd && activeUri) {
                config.cwd = path.dirname(activeUri.fsPath);
            }
        }
        return config;
    }
}

class SclangDebugAdapterFactory {
    constructor(context) {
        this.context = context;
    }

    createDebugAdapterDescriptor(session, executable) {
        const adapterPath = this.context.asAbsolutePath(
            path.join('out', 'debugAdapter.js')
        );
        return new vscode.DebugAdapterExecutable(
            process.execPath,
            [adapterPath],
            {
                env: {
                    ...process.env,
                    ELECTRON_RUN_AS_NODE: '1'
                }
            }
        );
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
    projectStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        102
    );
    projectStatusBar.text = '$(rocket) Project';
    projectStatusBar.tooltip = 'SClang: build project (sclang.project.json)';
    projectStatusBar.command = 'sclang.buildProject';

    context.subscriptions.push(
        outputChannel,
        diagnosticsCollection,
        mcuStatusBar,
        buildStatusBar,
        projectStatusBar,
        vscode.commands.registerCommand('sclang.buildActive', buildActive),
        vscode.commands.registerCommand('sclang.buildDebug', buildDebug),
        vscode.commands.registerCommand('sclang.buildProject', buildProject),
        vscode.debug.registerDebugConfigurationProvider(
            'sclang',
            new SclangDebugConfigurationProvider()
        ),
        vscode.debug.registerDebugAdapterDescriptorFactory(
            'sclang',
            new SclangDebugAdapterFactory(context)
        ),
        vscode.commands.registerCommand('sclang.selectMcu', selectMcu),
        vscode.commands.registerCommand('sclang.clean', cleanOutput),
        vscode.window.onDidChangeActiveTextEditor(updateStatusBars),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('sclang')) {
                updateStatusBars();
            }
        })
    );

    startLanguageServer(context);

    updateStatusBars();
}

function deactivate() {
    // Resources are disposed through context.subscriptions.
}

module.exports = { activate, deactivate };
