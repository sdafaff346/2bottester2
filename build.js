// Builds index.js (the one file SillyTavern loads) from src/*.js, joined in file-name order.
//   node build.js           write index.js
//   node build.js --check   only check that index.js matches src/ (exit 1 if not)
// Edit the files in src/, never index.js directly; then run `node build.js` and `node tests/run.js`.
'use strict';
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'index.js');
const lf = (s) => s.replace(/\r\n/g, '\n');

const files = fs.readdirSync(SRC).filter(f => /^\d+-.+\.js$/.test(f)).sort();
const built = files.map(f => {
    const s = lf(fs.readFileSync(path.join(SRC, f), 'utf8'));
    return s.endsWith('\n') ? s : `${s}\n`;
}).join('');

if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUT) ? lf(fs.readFileSync(OUT, 'utf8')) : '';
    if (current !== built) {
        console.error('index.js가 src/와 달라요. `node build.js`로 다시 만드세요. (index.js를 직접 고쳤다면 그 내용을 src/로 옮겨 주세요)');
        process.exit(1);
    }
    console.log(`index.js = src/ ${files.length}개 파일 (같음)`);
} else {
    fs.writeFileSync(OUT, built);
    console.log(`index.js 만들었어요: src/ ${files.length}개 파일, ${built.split('\n').length - 1}줄`);
}
