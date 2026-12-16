'use strict';

const { spawn } = require('child_process');
const { EventEmitter } = require('events');

function parseString(text, start) {
    let value = '';
    let i = start + 1;
    while (i < text.length) {
        const c = text[i];
        if (c === '"') {
            return { value, pos: i + 1 };
        }
        if (c === '\\' && i + 1 < text.length) {
            const next = text[i + 1];
            i += 2;
            switch (next) {
                case 'n': value += '\n'; break;
                case 'r': value += '\r'; break;
                case 't': value += '\t'; break;
                case 'b': value += '\b'; break;
                case 'f': value += '\f'; break;
                case 'v': value += '\v'; break;
                case 'a': value += '\x07'; break;
                case '\\': value += '\\'; break;
                case '"': value += '"'; break;
                case "'": value += "'"; break;
                case 'x': {
                    const hex = text.slice(i, i + 2);
                    if (/^[0-9a-fA-F]{2}$/.test(hex)) {
                        value += String.fromCharCode(parseInt(hex, 16));
                        i += 2;
                    } else {
                        value += 'x';
                    }
                    break;
                }
                default:
                    if (/[0-7]/.test(next)) {
                        let octal = next;
                        while (octal.length < 3 && i < text.length && /[0-7]/.test(text[i])) {
                            octal += text[i];
                            i++;
                        }
                        value += String.fromCharCode(parseInt(octal, 8));
                    } else {
                        value += next;
                    }
                    break;
            }
            continue;
        }
        value += c;
        i++;
    }
    return { value, pos: i };
}

function parseValue(text, start) {
    let i = start;
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text[i] === '"') {
        return parseString(text, i);
    }
    if (text[i] === '{') {
        const object = {};
        i++;
        while (i < text.length) {
            while (i < text.length && /\s/.test(text[i])) i++;
            if (text[i] === '}') {
                return { value: object, pos: i + 1 };
            }
            const keyStart = i;
            while (i < text.length && text[i] !== '=' && text[i] !== ',' && text[i] !== '}') {
                i++;
            }
            const key = text.slice(keyStart, i).trim();
            i++;
            const parsed = parseValue(text, i);
            object[key] = parsed.value;
            i = parsed.pos;
            while (i < text.length && /\s/.test(text[i])) i++;
            if (text[i] === ',') i++;
        }
        return { value: object, pos: i };
    }
    if (text[i] === '[') {
        const array = [];
        i++;
        while (i < text.length) {
            while (i < text.length && /\s/.test(text[i])) i++;
            if (text[i] === ']') {
                return { value: array, pos: i + 1 };
            }
            // MI lists frequently contain result items such as
            // stack=[frame={...},frame={...}].  Unwrap the single key and
            // store its value so callers receive an array of frame objects.
            const resultItem = /^([A-Za-z_][A-Za-z0-9_-]*)=/.exec(text.slice(i));
            let parsed;
            if (resultItem) {
                parsed = parseValue(text, i + resultItem[0].length);
            } else {
                parsed = parseValue(text, i);
            }
            array.push(parsed.value);
            i = parsed.pos;
            while (i < text.length && /\s/.test(text[i])) i++;
            if (text[i] === ',') i++;
        }
        return { value: array, pos: i };
    }
    const startValue = i;
    while (i < text.length && text[i] !== ',' && text[i] !== '}' && text[i] !== ']') {
        i++;
    }
    const bare = text.slice(startValue, i).trim();
    if (bare === 'void') {
        return { value: null, pos: i };
    }
    return { value: bare, pos: i };
}

function parseResults(text) {
    const object = {};
    let i = 0;
    while (i < text.length) {
        while (i < text.length && /[\s,]/.test(text[i])) i++;
        if (i >= text.length) break;
        const keyStart = i;
        while (i < text.length && text[i] !== '=' && text[i] !== ',') i++;
        if (text[i] !== '=') break;
        const key = text.slice(keyStart, i).trim();
        const parsed = parseValue(text, i + 1);
        object[key] = parsed.value;
        i = parsed.pos;
    }
    return object;
}

function splitClassAndResults(text) {
    const match = /^([A-Za-z-]+)(?:,(.*))?$/s.exec(text);
    if (!match) {
        return { recordClass: text.trim(), results: {} };
    }
    return {
        recordClass: match[1],
        results: match[2] ? parseResults(match[2]) : {}
    };
}

class MiClient extends EventEmitter {
    constructor() {
        super();
        this.child = null;
        this.buffer = '';
        this.token = 0;
        this.pending = new Map();
        this.stderr = '';
    }

    start(gdbPath, args, options) {
        this.child = spawn(gdbPath, args, {
            cwd: options && options.cwd,
            env: options && options.env ? options.env : process.env,
            stdio: ['pipe', 'pipe', 'pipe']
        });
        this.child.stdout.setEncoding('utf8');
        this.child.stderr.setEncoding('utf8');
        this.child.stdout.on('data', chunk => this.onStdout(chunk));
        this.child.stderr.on('data', chunk => {
            this.stderr += chunk;
            this.emit('stderr', chunk);
        });
        this.child.on('error', error => this.emit('error', error));
        this.child.on('exit', (code, signal) => {
            for (const pending of this.pending.values()) {
                pending.reject(new Error(`GDB exited (code ${code}, signal ${signal})`));
            }
            this.pending.clear();
            this.emit('exit', code, signal);
        });
        return this;
    }

    onStdout(chunk) {
        this.buffer += chunk;
        for (;;) {
            const index = this.buffer.indexOf('\n');
            if (index < 0) break;
            const line = this.buffer.slice(0, index).replace(/\r$/, '');
            this.buffer = this.buffer.slice(index + 1);
            if (line.trim()) {
                this.handleLine(line);
            }
        }
    }

    handleLine(line) {
        if (/^\(gdb\)\s*$/.test(line)) {
            return;
        }
        let i = 0;
        let token = null;
        while (i < line.length && /[0-9]/.test(line[i])) i++;
        if (i > 0) {
            token = parseInt(line.slice(0, i), 10);
        }
        const prefix = line[i];
        const rest = line.slice(i + 1);
        if (!prefix) {
            this.emit('output', line);
            return;
        }
        if (prefix === '~') {
            this.emit('console', parseString(rest, 0).value);
            return;
        }
        if (prefix === '&') {
            this.emit('log', parseString(rest, 0).value);
            return;
        }
        if (prefix === '@') {
            this.emit('target', parseString(rest, 0).value);
            return;
        }
        if (prefix === '^') {
            const parsed = splitClassAndResults(rest);
            if (token !== null && this.pending.has(token)) {
                const pending = this.pending.get(token);
                this.pending.delete(token);
                if (parsed.recordClass === 'error') {
                    const message = parsed.results.msg || 'GDB command failed';
                    pending.reject(new Error(message));
                } else {
                    pending.resolve({
                        recordClass: parsed.recordClass,
                        results: parsed.results
                    });
                }
            } else {
                this.emit('result', parsed);
            }
            return;
        }
        if (prefix === '*' || prefix === '+' || prefix === '=') {
            const parsed = splitClassAndResults(rest);
            this.emit('async', {
                kind: prefix,
                recordClass: parsed.recordClass,
                results: parsed.results
            });
            return;
        }
        this.emit('output', line);
    }

    send(command) {
        if (!this.child || !this.child.stdin || this.child.stdin.destroyed) {
            return Promise.reject(new Error('GDB is not running'));
        }
        const token = ++this.token;
        return new Promise((resolve, reject) => {
            this.pending.set(token, { resolve, reject });
            this.child.stdin.write(`${token}${command}\n`, error => {
                if (error) {
                    this.pending.delete(token);
                    reject(error);
                }
            });
        });
    }

    async sendChecked(command) {
        const result = await this.send(command);
        if (result.recordClass === 'error') {
            throw new Error(result.results.msg || 'GDB command failed');
        }
        return result;
    }

    sendRaw(command) {
        if (!this.child || !this.child.stdin || this.child.stdin.destroyed) {
            return;
        }
        this.child.stdin.write(`${command}\n`);
    }

    kill() {
        if (this.child && !this.child.killed) {
            this.child.kill();
        }
    }
}

module.exports = {
    MiClient,
    parseResults,
    parseValue
};
