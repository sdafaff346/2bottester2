// Test harness: pulls single top-level declarations out of index.js by name and runs them in one scope
// with stubs for SillyTavern. SillyTavern never loads this folder; it is for development only.
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
// BT_INDEX=<path> runs the tests on another copy (e.g. an older version, to see a new test fail there first)
const INDEX = process.env.BT_INDEX ? path.resolve(process.env.BT_INDEX) : path.join(ROOT, 'index.js');

let jsonrepairFn = null;
async function jsonrepair() {
    if (!jsonrepairFn) jsonrepairFn = (await import(pathToFileURL(path.join(ROOT, 'lib', 'jsonrepair.mjs')).href)).jsonrepair;
    return jsonrepairFn;
}

/** Source text of one top-level `function name(` / `async function name(` / `const name =` / `let name =`. */
function grab(lines, name) {
    const re = new RegExp(`^(?:async )?function ${name}\\(|^(?:const|let) ${name}\\s*=`);
    const i = lines.findIndex(l => re.test(l));
    if (i < 0) throw new Error(`index.js에 ${name}이(가) 없어요`);
    if (/^(?:const|let) /.test(lines[i]) && /;\s*$/.test(lines[i])) return lines[i];
    for (let j = i + 1; j < lines.length; j++) {
        if (/^(?:\}|\]|\)|\}\)|\]\.join\(.*\));?\s*$/.test(lines[j])) return lines.slice(i, j + 1).join('\n');
    }
    throw new Error(`${name}의 끝을 찾지 못했어요`);
}

/**
 * load(['parseJsonLoose', ...], 'const ctx = () => ...;') → { parseJsonLoose, ... }
 * A name ending in "?" is optional: skipped when that version of index.js does not have it.
 * `file` defaults to index.js (pass another path to compare an older copy).
 */
async function load(names, stubs = '', file = INDEX) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const parts = [];
    const found = [];
    for (const raw of names) {
        const name = raw.replace(/\?$/, '');
        try { parts.push(grab(lines, name)); found.push(name); } catch (e) { if (!raw.endsWith('?')) throw e; }
    }
    const code = `${stubs}\n${parts.join('\n')}\nreturn { ${found.join(', ')} };`;
    return new Function('jsonrepair', code)(await jsonrepair());
}

module.exports = { load, ROOT, INDEX };
