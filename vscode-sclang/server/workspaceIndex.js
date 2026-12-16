'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const model = require('./sclangModel');

const SOURCE_EXTENSIONS = new Set(['.c', '.h', '.cc', '.hh', '.cpp', '.hpp', '.scl', '.sclang']);
const SKIPPED_DIRECTORIES = new Set([
    '.git', '.vs', 'node_modules', 'build', 'out', 'dist', '.cache', 'stage'
]);
const MAX_FILES = 2500;
const MAX_FILE_SIZE = 2 * 1024 * 1024;

function canonicalKey(filePath) {
    const resolved = path.resolve(filePath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSourceFile(filePath) {
    return SOURCE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function collectSourceFiles(rootDirectory, recursive) {
    const result = [];
    const visit = directory => {
        if (result.length >= MAX_FILES) {
            return;
        }
        let entries;
        try {
            entries = fs.readdirSync(directory, { withFileTypes: true });
        } catch (error) {
            return;
        }
        for (const entry of entries) {
            if (result.length >= MAX_FILES) {
                return;
            }
            const absolute = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                if (recursive && !SKIPPED_DIRECTORIES.has(entry.name)) {
                    visit(absolute);
                }
            } else if (entry.isFile() && isSourceFile(entry.name)) {
                result.push(absolute);
            }
        }
    };
    visit(rootDirectory);
    return result;
}

class SourceIndex {
    constructor(rootDirectory, recursive) {
        this.rootDirectory = path.resolve(rootDirectory);
        this.recursive = recursive !== false;
        this.files = new Map();
        this._dirty = true;
        this.structs = [];
        this.structsByType = new Map();
        this.symbolsByName = new Map();
        this.methodDefinitions = [];
        this.methodsByStruct = new Map();
        this.functions = [];
        this.globals = [];
        this.macros = [];
    }

    scan() {
        const files = collectSourceFiles(this.rootDirectory, this.recursive);
        for (const filePath of files) {
            try {
                const stat = fs.statSync(filePath);
                if (stat.size > MAX_FILE_SIZE) {
                    continue;
                }
                const text = fs.readFileSync(filePath, 'utf8');
                this.setFile(filePath, text);
            } catch (error) {
                // Ignore unreadable files; the editor can still work with open docs.
            }
        }
        return files.length;
    }

    setFile(filePath, text) {
        const absolute = path.resolve(filePath);
        const parsed = model.parseSource(text);
        const uri = pathToFileURL(absolute).toString();
        const decorate = symbol => {
            symbol.filePath = absolute;
            symbol.uri = uri;
        };
        for (const struct of parsed.structs) {
            decorate(struct);
            if (!struct.aliases.includes(struct.name)) {
                struct.aliases.push(struct.name);
            }
            for (const field of struct.fields) decorate(field);
            for (const method of struct.methods) decorate(method);
        }
        for (const method of parsed.methods) decorate(method);
        for (const fn of parsed.functions) decorate(fn);
        for (const global of parsed.globals) decorate(global);
        for (const macro of parsed.macros) decorate(macro);
        this.files.set(canonicalKey(absolute), {
            path: absolute,
            uri,
            parsed,
            text
        });
        this._dirty = true;
    }

    removeFile(filePath) {
        this.files.delete(canonicalKey(filePath));
        this._dirty = true;
    }

    build() {
        if (!this._dirty) {
            return;
        }
        this.structs = [];
        this.structsByType = new Map();
        this.symbolsByName = new Map();
        this.methodDefinitions = [];
        this.methodsByStruct = new Map();
        this.functions = [];
        this.globals = [];
        this.macros = [];

        const addSymbol = symbol => {
            let list = this.symbolsByName.get(symbol.name);
            if (!list) {
                list = [];
                this.symbolsByName.set(symbol.name, list);
            }
            list.push(symbol);
        };
        const addType = (name, struct) => {
            let list = this.structsByType.get(name);
            if (!list) {
                list = [];
                this.structsByType.set(name, list);
            }
            list.push(struct);
        };

        for (const entry of this.files.values()) {
            const parsed = entry.parsed;
            for (const struct of parsed.structs) {
                this.structs.push(struct);
                addType(struct.name, struct);
                if (struct.tag) addType(struct.tag, struct);
                for (const alias of struct.aliases) addType(alias, struct);
                addSymbol(struct);
                for (const field of struct.fields) addSymbol(field);
                for (const method of struct.methods) {
                    addSymbol(method);
                    if (!this.methodsByStruct.has(struct)) {
                        this.methodsByStruct.set(struct, new Map());
                    }
                    this.methodsByStruct.get(struct).set(method.name, { declaration: method });
                }
            }
            for (const method of parsed.methods) {
                this.methodDefinitions.push(method);
                addSymbol(method);
            }
            for (const fn of parsed.functions) {
                this.functions.push(fn);
                addSymbol(fn);
            }
            for (const global of parsed.globals) {
                this.globals.push(global);
                addSymbol(global);
            }
            for (const macro of parsed.macros) {
                this.macros.push(macro);
                addSymbol(macro);
            }
        }

        // Maps are complete from this point, so resolveStruct() may be used
        // safely while linking out-of-line method definitions to structs.
        this._dirty = false;

        for (const definition of this.methodDefinitions) {
            const struct = this.resolveStruct(definition.container);
            if (!struct) {
                continue;
            }
            let methods = this.methodsByStruct.get(struct);
            if (!methods) {
                methods = new Map();
                this.methodsByStruct.set(struct, methods);
            }
            const existing = methods.get(definition.name) || {};
            existing.definition = definition;
            methods.set(definition.name, existing);
        }
    }

    resolveStruct(typeName, preferredFilePath) {
        this.build();
        const key = model.cleanTypeName(typeName);
        if (!key) {
            return undefined;
        }
        let candidates = this.structsByType.get(key);
        if (!candidates) {
            const lower = key.toLowerCase();
            for (const [name, list] of this.structsByType.entries()) {
                if (name.toLowerCase() === lower) {
                    candidates = list;
                    break;
                }
            }
        }
        if (!candidates || candidates.length === 0) {
            return undefined;
        }
        if (preferredFilePath) {
            const preferred = canonicalKey(preferredFilePath);
            const match = candidates.find(struct =>
                canonicalKey(struct.filePath || '') === preferred);
            if (match) {
                return match;
            }
        }
        return candidates[0];
    }

    getMethods(struct) {
        this.build();
        return this.methodsByStruct.get(struct) || new Map();
    }

    findField(struct, name) {
        if (!struct) return undefined;
        return struct.fields.find(field => field.name === name);
    }

    findMethod(struct, name) {
        if (!struct) return undefined;
        const entry = this.getMethods(struct).get(name);
        if (!entry) return undefined;
        return entry.definition || entry.declaration;
    }

    findMethodEntry(struct, name) {
        if (!struct) return undefined;
        return this.getMethods(struct).get(name);
    }

    findGlobal(name, preferredFilePath) {
        this.build();
        const list = this.globals.filter(global => global.name === name);
        if (preferredFilePath) {
            const preferred = canonicalKey(preferredFilePath);
            const match = list.find(global => canonicalKey(global.filePath || '') === preferred);
            if (match) return match;
        }
        return list[0];
    }

    findFunctions(name) {
        this.build();
        return this.functions.filter(fn => fn.name === name);
    }

    findMacro(name) {
        this.build();
        return this.macros.find(macro => macro.name === name);
    }

    symbols(name) {
        this.build();
        return this.symbolsByName.get(name) || [];
    }
}

module.exports = {
    SourceIndex,
    collectSourceFiles,
    canonicalKey,
    isSourceFile,
    SOURCE_EXTENSIONS,
    MAX_FILES
};
