// Runs every tests/*.test.js. Usage: node tests/run.js
'use strict';
const fs = require('fs');
const path = require('path');

const tests = [];
global.test = (name, fn) => tests.push({ name, fn });

(async () => {
    for (const f of fs.readdirSync(__dirname).filter(x => x.endsWith('.test.js')).sort()) {
        const before = tests.length;
        require(path.join(__dirname, f));
        for (let i = before; i < tests.length; i++) tests[i].file = f;
    }
    let failed = 0;
    for (const t of tests) {
        try {
            await t.fn();
            console.log(`PASS  ${t.file} › ${t.name}`);
        } catch (e) {
            failed++;
            console.log(`FAIL  ${t.file} › ${t.name}\n      ${String(e?.stack || e).split('\n').slice(0, 4).join('\n      ')}`);
        }
    }
    console.log(`\n${tests.length - failed}/${tests.length} 통과${failed ? ` · ${failed}개 실패` : ''}`);
    process.exit(failed ? 1 : 0);
})();
