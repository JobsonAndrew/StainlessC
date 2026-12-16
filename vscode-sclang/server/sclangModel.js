'use strict';

/*
 * Lightweight lexical model for StainlessC/C sources.
 *
 * This is intentionally not a full C parser. It extracts the parts needed for
 * editor features: structs with their fields and method declarations,
 * out-of-line method definitions, functions, global variables and macros.
 */

const CONTROL_WORDS = new Set([
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'return',
    'goto', 'sizeof', 'isr', 'ISR', 'ifdef', 'ifndef', 'elif', 'endif', 'define',
    'include', '__attribute__', '__asm__', 'asm', 'typeof', '_Static_assert',
    'static_assert', 'alignof', '_Alignof'
]);

const TYPE_QUALIFIERS = /\b(?:volatile|const|static|extern|register|inline|__inline__|restrict|_Atomic)\b/g;

function createLineStarts(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 10) {
            starts.push(i + 1);
        }
    }
    return starts;
}

function positionAt(lineStarts, offset) {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        if (lineStarts[middle] <= offset) {
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }
    const line = Math.max(0, high);
    return { line, character: offset - lineStarts[line] };
}

function stripCommentsAndStrings(text) {
    const out = text.split('');
    const length = text.length;
    let i = 0;

    while (i < length) {
        const c = text[i];
        const next = text[i + 1];

        if (c === '/' && next === '/') {
            while (i < length && text[i] !== '\n') {
                out[i] = ' ';
                i++;
            }
            continue;
        }

        if (c === '/' && next === '*') {
            out[i] = ' ';
            out[i + 1] = ' ';
            i += 2;
            while (i < length) {
                if (text[i] === '*' && text[i + 1] === '/') {
                    out[i] = ' ';
                    out[i + 1] = ' ';
                    i += 2;
                    break;
                }
                if (text[i] !== '\n') {
                    out[i] = ' ';
                }
                i++;
            }
            continue;
        }

        if (c === '"' || c === "'") {
            const quote = c;
            out[i] = ' ';
            i++;
            while (i < length) {
                if (text[i] === '\\') {
                    out[i] = ' ';
                    if (i + 1 < length && text[i + 1] !== '\n') {
                        out[i + 1] = ' ';
                        i += 2;
                        continue;
                    }
                    i++;
                    continue;
                }
                if (text[i] === quote) {
                    out[i] = ' ';
                    i++;
                    break;
                }
                if (text[i] !== '\n') {
                    out[i] = ' ';
                }
                i++;
            }
            continue;
        }

        i++;
    }

    return out.join('');
}

function computeBraceDepth(code) {
    const depth = new Int32Array(code.length + 1);
    let current = 0;
    for (let i = 0; i < code.length; i++) {
        depth[i] = current;
        if (code[i] === '{') {
            current++;
        } else if (code[i] === '}') {
            current = Math.max(0, current - 1);
        }
    }
    depth[code.length] = current;
    return depth;
}

function findMatching(code, openIndex, openChar, closeChar) {
    let depth = 0;
    for (let i = openIndex; i < code.length; i++) {
        if (code[i] === openChar) {
            depth++;
        } else if (code[i] === closeChar) {
            depth--;
            if (depth === 0) {
                return i;
            }
        }
    }
    return -1;
}

function skipWhitespace(text, offset) {
    while (offset < text.length && /\s/.test(text[offset])) {
        offset++;
    }
    return offset;
}

function splitTopLevel(text, delimiter) {
    const result = [];
    let start = 0;
    let paren = 0;
    let bracket = 0;
    let brace = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '(') paren++;
        else if (c === ')') paren = Math.max(0, paren - 1);
        else if (c === '[') bracket++;
        else if (c === ']') bracket = Math.max(0, bracket - 1);
        else if (c === '{') brace++;
        else if (c === '}') brace = Math.max(0, brace - 1);
        else if (c === delimiter && paren === 0 && bracket === 0 && brace === 0) {
            result.push(text.slice(start, i));
            start = i + 1;
        }
    }
    result.push(text.slice(start));
    return result;
}

function cleanTypeName(type) {
    let value = String(type || '');
    value = value.replace(TYPE_QUALIFIERS, ' ');
    value = value.replace(/\b(?:struct|union|enum)\b/g, ' ');
    value = value.replace(/[*&]/g, ' ');
    value = value.replace(/\[[^\]]*\]/g, ' ');
    value = value.replace(/\s+/g, ' ').trim();
    return value;
}

function locateIdentifier(text, name, fromIndex, preferLast) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'g');
    regex.lastIndex = fromIndex || 0;
    let match;
    let found = -1;
    while ((match = regex.exec(text)) !== null) {
        found = match.index;
        if (!preferLast) {
            break;
        }
    }
    return found;
}

function parseParameters(text) {
    const result = [];
    for (const item of splitTopLevel(String(text || ''), ',')) {
        let part = item.trim();
        if (!part || part === 'void' || part === '...') {
            continue;
        }
        if (part.includes('(*')) {
            continue;
        }
        const match = part.match(/^(.*?)([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*$/);
        if (!match) {
            continue;
        }
        const type = match[1].trim();
        const name = match[2];
        if (!type) {
            continue;
        }
        result.push({
            name,
            type: type + (match[3] || ''),
            baseType: cleanTypeName(type)
        });
    }
    return result;
}

function parseStructBody(body, bodyOffset, container, lineStarts) {
    const fields = [];
    const methods = [];
    let chunkStart = 0;
    let paren = 0;
    let bracket = 0;
    let brace = 0;

    const handleChunk = (start, end) => {
        let chunk = body.slice(start, end);
        const leading = chunk.search(/\S/);
        if (leading < 0) {
            return;
        }
        const trimStart = start + leading;
        chunk = chunk.trim();
        if (!chunk || chunk.startsWith('#')) {
            return;
        }

        if (!chunk.includes('(*')) {
            const methodMatch = chunk.match(/^([\s\S]*?)\b([A-Za-z_]\w*)\s*\(([\s\S]*)\)\s*$/);
            if (methodMatch && methodMatch[1].trim()) {
                const name = methodMatch[2];
                const paramsText = methodMatch[3].trim();
                const nameOffset = bodyOffset + trimStart + locateIdentifier(chunk, name, methodMatch[1].length, false);
                const namePos = positionAt(lineStarts, nameOffset);
                const returnType = methodMatch[1].trim();
                methods.push({
                    kind: 'method',
                    name,
                    container,
                    returnType,
                    params: parseParameters(paramsText),
                    signature: `${returnType} ${name}(${paramsText})`,
                    isDefinition: false,
                    nameLine: namePos.line,
                    nameChar: namePos.character,
                    nameOffset,
                    startOffset: bodyOffset + trimStart,
                    startLine: positionAt(lineStarts, bodyOffset + trimStart).line,
                    startChar: positionAt(lineStarts, bodyOffset + trimStart).character
                });
                return;
            }
        }

        const baseType = (() => {
            const first = splitTopLevel(chunk, ',')[0].trim();
            const match = first.match(/^(.*?)([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*$/);
            return match && match[1].trim() ? match[1].trim() : '';
        })();

        for (const part of splitTopLevel(chunk, ',')) {
            let declaration = part.trim();
            if (!declaration || declaration.includes('(*')) {
                continue;
            }
            if (!baseType) {
                continue;
            }
            // Remove a common initializer if one appears in a header extension.
            declaration = declaration.split('=')[0].trim();
            const match = declaration.match(/^(.*?)([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*$/);
            if (!match) {
                continue;
            }
            const name = match[2];
            let type = match[1].trim();
            const suffix = match[3] || '';
            if (!type) {
                type = baseType;
            }
            const localName = locateIdentifier(chunk, name, 0, true);
            const nameOffset = localName >= 0
                ? bodyOffset + trimStart + localName
                : bodyOffset + trimStart;
            const namePos = positionAt(lineStarts, nameOffset);
            fields.push({
                kind: 'field',
                name,
                container,
                type: (type ? `${type}` : baseType) + suffix,
                baseType: cleanTypeName(type || baseType),
                nameLine: namePos.line,
                nameChar: namePos.character,
                nameOffset,
                startOffset: nameOffset
            });
        }
    };

    for (let i = 0; i <= body.length; i++) {
        const c = i < body.length ? body[i] : ';';
        if (c === '(') paren++;
        else if (c === ')') paren = Math.max(0, paren - 1);
        else if (c === '[') bracket++;
        else if (c === ']') bracket = Math.max(0, bracket - 1);
        else if (c === '{') brace++;
        else if (c === '}') brace = Math.max(0, brace - 1);

        if (c === ';' && paren === 0 && bracket === 0 && brace === 0) {
            handleChunk(chunkStart, i);
            chunkStart = i + 1;
        }
    }

    return { fields, methods };
}

function parseSource(text) {
    const lineStarts = createLineStarts(text);
    const code = stripCommentsAndStrings(text);
    const depth = computeBraceDepth(code);
    const structs = [];
    const methods = [];
    const functions = [];
    const globals = [];
    const macros = [];

    // Structs (including typedef struct {...} Alias; and struct Tag {...};).
    const structRegex = /\b(?:typedef\s+)?struct\s+([A-Za-z_]\w*)?\s*\{/g;
    let structMatch;
    while ((structMatch = structRegex.exec(code)) !== null) {
        const openBrace = structMatch.index + structMatch[0].lastIndexOf('{');
        const closeBrace = findMatching(code, openBrace, '{', '}');
        if (closeBrace < 0) {
            continue;
        }
        const tag = structMatch[1] || '';
        let alias = '';
        let endOffset = closeBrace + 1;
        const after = code.slice(closeBrace + 1);
        const aliasMatch = after.match(/^\s*([A-Za-z_]\w*)\s*;/);
        if (aliasMatch && structMatch[0].startsWith('typedef')) {
            alias = aliasMatch[1];
            endOffset = closeBrace + 1 + aliasMatch[0].length;
        }
        const name = alias || tag;
        if (!name) {
            continue;
        }
        const bodyOffset = openBrace + 1;
        const body = code.slice(bodyOffset, closeBrace);
        const members = parseStructBody(body, bodyOffset, name, lineStarts);
        const nameOffset = alias
            ? closeBrace + 1 + after.indexOf(aliasMatch[1])
            : structMatch.index + structMatch[0].indexOf(tag);
        const namePos = positionAt(lineStarts, nameOffset);
        const startPos = positionAt(lineStarts, structMatch.index);
        const endPos = positionAt(lineStarts, endOffset);
        structs.push({
            kind: 'struct',
            name,
            tag,
            aliases: Array.from(new Set([tag, alias].filter(Boolean))),
            fields: members.fields,
            methods: members.methods,
            nameLine: namePos.line,
            nameChar: namePos.character,
            nameOffset,
            startOffset: structMatch.index,
            endOffset,
            startLine: startPos.line,
            startChar: startPos.character,
            endLine: endPos.line,
            endChar: endPos.character
        });
        structRegex.lastIndex = closeBrace + 1;
    }

    // Out-of-line method definitions: ReturnType Struct::method(params) { ... }
    const methodRegex = /\b([A-Za-z_]\w*)\s*::\s*([A-Za-z_]\w*)\s*\(/g;
    const methodNameOffsets = new Set();
    let methodMatch;
    while ((methodMatch = methodRegex.exec(code)) !== null) {
        if (depth[methodMatch.index] !== 0) {
            continue;
        }
        const colonIndex = code.indexOf('::', methodMatch.index);
        const nameOffset = skipWhitespace(code, colonIndex + 2);
        const openParen = code.indexOf('(', nameOffset);
        if (openParen < 0) {
            continue;
        }
        const closeParen = findMatching(code, openParen, '(', ')');
        if (closeParen < 0) {
            continue;
        }
        const afterParen = skipWhitespace(code, closeParen + 1);
        if (code[afterParen] !== '{') {
            continue;
        }
        const closeBrace = findMatching(code, afterParen, '{', '}');
        if (closeBrace < 0) {
            continue;
        }
        const lineStart = code.lastIndexOf('\n', methodMatch.index - 1) + 1;
        const returnType = code.slice(lineStart, methodMatch.index).trim();
        if (!returnType) {
            continue;
        }
        const paramsText = code.slice(openParen + 1, closeParen).trim();
        const namePos = positionAt(lineStarts, nameOffset);
        const startPos = positionAt(lineStarts, lineStart + (code.slice(lineStart).search(/\S/) < 0 ? 0 : code.slice(lineStart).search(/\S/)));
        const endPos = positionAt(lineStarts, closeBrace + 1);
        methods.push({
            kind: 'method',
            name: methodMatch[2],
            container: methodMatch[1],
            returnType,
            params: parseParameters(paramsText),
            signature: `${returnType} ${methodMatch[1]}::${methodMatch[2]}(${paramsText})`,
            isDefinition: true,
            nameLine: namePos.line,
            nameChar: namePos.character,
            nameOffset,
            startOffset: lineStart,
            bodyStartOffset: afterParen,
            bodyEndOffset: closeBrace + 1,
            endOffset: closeBrace + 1,
            startLine: startPos.line,
            startChar: startPos.character,
            endLine: endPos.line,
            endChar: endPos.character
        });
        methodNameOffsets.add(nameOffset);
        methodRegex.lastIndex = closeParen + 1;
    }

    // Top-level function definitions.
    const functionRegex = /\b([A-Za-z_]\w*)\s*\(([^;{}]*)\)\s*\{/g;
    let functionMatch;
    while ((functionMatch = functionRegex.exec(code)) !== null) {
        const name = functionMatch[1];
        const nameOffset = functionMatch.index;
        if (CONTROL_WORDS.has(name) || methodNameOffsets.has(nameOffset)) {
            continue;
        }
        if (depth[nameOffset] !== 0) {
            continue;
        }
        if (code.slice(Math.max(0, nameOffset - 2), nameOffset) === '::') {
            continue;
        }
        const lineStart = code.lastIndexOf('\n', nameOffset - 1) + 1;
        if (/^\s*#/.test(code.slice(lineStart, nameOffset))) {
            continue;
        }
        const returnType = code.slice(lineStart, nameOffset).trim();
        if (!returnType) {
            continue;
        }
        const openBrace = functionMatch.index + functionMatch[0].lastIndexOf('{');
        const closeBrace = findMatching(code, openBrace, '{', '}');
        if (closeBrace < 0) {
            continue;
        }
        const paramsText = functionMatch[2].trim();
        const namePos = positionAt(lineStarts, nameOffset);
        const startPos = positionAt(lineStarts, lineStart);
        const endPos = positionAt(lineStarts, closeBrace + 1);
        functions.push({
            kind: 'function',
            name,
            returnType,
            params: parseParameters(paramsText),
            signature: `${returnType} ${name}(${paramsText})`,
            isDefinition: true,
            nameLine: namePos.line,
            nameChar: namePos.character,
            nameOffset,
            startOffset: lineStart,
            bodyStartOffset: openBrace,
            bodyEndOffset: closeBrace + 1,
            endOffset: closeBrace + 1,
            startLine: startPos.line,
            startChar: startPos.character,
            endLine: endPos.line,
            endChar: endPos.character
        });
        functionRegex.lastIndex = openBrace + 1;
    }

    // Top-level globals: lines like "Type name;" or "Type name = ...;".
    const globalRegex = /^\s*(?:(?:extern|static)\s+)?([A-Za-z_]\w*(?:\s+[A-Za-z_]\w*)*\s*\*?)\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*(?:=|;)/;
    let offset = 0;
    for (const line of code.split('\n')) {
        const lineOffset = offset;
        offset += line.length + 1;
        if (!line.trim() || /^\s*#/.test(line) || /^\s*(?:typedef|struct|union|enum|return|if|for|while|switch|case|default|do|else|goto|sizeof)\b/.test(line)) {
            continue;
        }
        if (depth[lineOffset] !== 0) {
            continue;
        }
        const globalMatch = line.match(globalRegex);
        if (!globalMatch) {
            continue;
        }
        const typeText = globalMatch[1].trim();
        if (!typeText || /\b(?:typedef|struct|union|enum)\b/.test(typeText)) {
            continue;
        }
        const name = globalMatch[2];
        const nameOffset = lineOffset + line.indexOf(name);
        const namePos = positionAt(lineStarts, nameOffset);
        globals.push({
            kind: 'global',
            name,
            type: typeText,
            baseType: cleanTypeName(typeText),
            nameLine: namePos.line,
            nameChar: namePos.character,
            nameOffset,
            startOffset: lineOffset,
            startLine: namePos.line
        });
    }

    // Macros.
    const macroRegex = /^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)(?:\(([^)]*)\))?(.*)$/gm;
    let macroMatch;
    while ((macroMatch = macroRegex.exec(code)) !== null) {
        const name = macroMatch[1];
        const nameOffset = macroMatch.index + macroMatch[0].indexOf(name);
        const namePos = positionAt(lineStarts, nameOffset);
        macros.push({
            kind: 'macro',
            name,
            params: macroMatch[2] ? macroMatch[2].split(',').map(item => item.trim()).filter(Boolean) : undefined,
            value: (macroMatch[3] || '').trim(),
            nameLine: namePos.line,
            nameChar: namePos.character,
            nameOffset
        });
    }

    return { lineStarts, code, structs, methods, functions, globals, macros };
}

module.exports = {
    createLineStarts,
    positionAt,
    stripCommentsAndStrings,
    cleanTypeName,
    parseParameters,
    parseSource
};
