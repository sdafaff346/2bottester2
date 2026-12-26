// Whole-file checks: syntax, duplicate names, version numbers, manifest rules.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT, INDEX } = require('./harness');

test('index.js 문법', () => {
    execFileSync(process.execPath, ['--check', INDEX], { stdio: 'pipe' });
});

test('같은 이름의 최상위 함수·변수가 두 번 없음 (뒤의 것이 앞을 덮는 사고 방지)', () => {
    const src = fs.readFileSync(INDEX, 'utf8');
    const seen = {};
    for (const m of src.matchAll(/^(?:async )?function ([A-Za-z0-9_$]+)\(|^(?:const|let|var) ([A-Za-z0-9_$]+)\s*=/gm)) {
        const n = m[1] || m[2];
        seen[n] = (seen[n] || 0) + 1;
    }
    assert.deepStrictEqual(Object.entries(seen).filter(([, v]) => v > 1), []);
});

test('버전: manifest = BT_VERSION = README 맨 위 업데이트 기록', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    const bt = fs.readFileSync(INDEX, 'utf8').match(/const BT_VERSION = '([\d.]+)';/)[1];
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    const top = readme.slice(readme.indexOf('# 📜 업데이트 기록')).match(/^## .*\(v([\d.]+)\)\s*$/m)[1];
    assert.strictEqual(manifest.version, bt);
    assert.strictEqual(top, bt);
});

test('manifest에 작성자 칸이 없음', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    assert.ok(!('author' in manifest));
});

test('index.js가 src/ 파일들을 합친 것과 같음 (index.js를 직접 고치지 않았는지)', () => {
    execFileSync(process.execPath, [path.join(ROOT, 'build.js'), '--check'], { stdio: 'pipe' });
});
