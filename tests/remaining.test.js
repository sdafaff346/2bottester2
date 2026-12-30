// v4.40.0 초안 여러 개, 파일 넣기, 중국 위키, 평가 기록
'use strict';
const assert = require('assert');
const zlib = require('zlib');
const { load } = require('./harness');

const STUBS = "const arr = (x) => (Array.isArray(x) ? x : []); const truncate = (s, n) => String(s).slice(0, n); const decodeTitle = decodeURIComponent; const isStrictMethod = (m) => m === 'strict';"
    + " const nodeToText = (n) => n.text; const bookHtmlText = (h) => h.replace(/<rt>.*?<\\/rt>/g, '').replace(/^[\\s\\S]*<body>/, '').replace(/<[^>]+>/g, '');";

/** A small zip, stored or deflated. */
function zip(files) {
    const parts = []; const dir = []; let at = 0;
    for (const [name, text, stored] of files) {
        const n = Buffer.from(name); const raw = Buffer.from(text); const data = stored ? raw : zlib.deflateRawSync(raw);
        const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(stored ? 0 : 8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
        const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(stored ? 0 : 8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
        parts.push(h, n, data); dir.push(c, n); at += 30 + n.length + data.length;
    }
    const d = Buffer.concat(dir); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
    const all = Buffer.concat([...parts, d, e]);
    return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}
const files = () => load(['entityChar', 'decodeEntities', 'COMMON_CHARS', 'decodeTextFile', 'readZip', 'zipPath', 'epubText', 'docxText', 'aroundNames'], STUBS);

test('파일: 옛날 방식으로 저장한 한국어·일본어·중국어 글을 알아봄', async () => {
    const f = await files();
    const b = (s) => new Uint8Array(Buffer.from(s, 'base64'));
    assert.ok(f.decodeTextFile(b('sde0wiC/7LvqwLsgwaKw7SC4u8fftNkuIL/AtMPAuiC68bChIL/AwfYgvsrAuyCwzcDMtNkuILOqtMIgsO2ws7imILL0tPbAzLDtILmuwLsgv62++rTZLg==')).startsWith('그는 우산을 접고 말했다.'));
    assert.ok(f.decodeTextFile(b('lN6CzY5QgvCCvYK9gvGCxYy+gsGCvYFCjaGT+oLNiUqCqo1+gueCyIKigr6C64KkgUKOhILNgqSCyIK4gqKCxINog0GC8IpKgq+CvYFC')).startsWith('彼は傘を'));
    assert.ok(f.decodeTextFile(b('y/vK1cbwwcvJocu1tcCjrL3xzOyyu7vhz8LT6rXEoaPO0rXjwcu14823o6y08r+qwcvV4snIw8WjrL+018XL+9ffs/bIpaGj')).startsWith('他收起了伞'));
    assert.ok(f.decodeTextFile(b('pUymrLBfpEazyruhuUShQaS1pNGko7d8pFWrQqq6oUOn2sJJpEbCScBZoUGltLZ9pEazb66wqvmhQazdtdulTKirpVilaKFD')).startsWith('他收起了傘'));
    assert.strictEqual(f.decodeTextFile(new TextEncoder().encode('보통 글')), '보통 글');
    assert.strictEqual(f.decodeTextFile(new Uint8Array([0xFF, 0xFE, 0x00, 0xAC])), '가');
});

test('파일: epub은 책 순서대로, docx는 문단대로 읽음', async () => {
    const f = await files();
    const page = (t) => '<html><head><title>x</title></head><body>' + t + '</body></html>';
    const book = [['mimetype', 'application/epub+zip', true], ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/c.opf"/></rootfiles></container>'],
        ['OEBPS/c.opf', '<package><manifest><item id="n" href="nav.xhtml" properties="nav"/><item id="b" href="t/2.xhtml"/><item id="a" href="t/1%20a.xhtml"/></manifest><spine><itemref idref="n"/><itemref idref="a"/><itemref idref="b"/></spine></package>'],
        ['OEBPS/nav.xhtml', page('MENU')], ['OEBPS/t/1 a.xhtml', page('<p><ruby>灯台<rt>とうだい</rt></ruby>에 갔다.</p>')], ['OEBPS/t/2.xhtml', page('<p>둘째 쪽.</p>')]];
    assert.strictEqual(await f.epubText(zip(book)), '灯台에 갔다.\n\n둘째 쪽.');
    await assert.rejects(f.epubText(zip([...book, ['META-INF/encryption.xml', '<x/>']])), /복사 방지/);
    assert.strictEqual(await f.docxText(zip([['word/document.xml', '<w:p><w:r><w:t>첫 줄 &amp; 끝</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">둘째 </w:t><w:delText>지운 말</w:delText><w:t>줄</w:t></w:r></w:p>']])), '첫 줄 & 끝\n둘째 줄');
    await assert.rejects(f.docxText(new ArrayBuffer(40)), /깨졌거나/);
    assert.strictEqual(f.zipPath('a/b/c.opf', '../d.html#x'), 'a/d.html');
});

test('파일: 긴 소설에서 이름이 나오는 문단과 앞뒤만 남김', async () => {
    const f = await files();
    const lines = Array.from({ length: 20 }, (_, i) => '문단 ' + i + (i === 10 ? ' Doyun이 웃었다.' : ''));
    assert.strictEqual(f.aroundNames(lines.join('\n\n'), ['doyun']), ['…', ...lines.slice(9, 13), '…'].join('\n'));
    assert.strictEqual(f.aroundNames(lines.join('\n'), ['없는 이름', ' ']), '');
    const one = '가나다라. '.repeat(2000) + '도윤이 왔다. ' + '마바사아. '.repeat(2000);
    const cut = f.aroundNames(one, ['도윤']);
    assert.ok(cut.includes('도윤이 왔다.') && cut.length < 4000);
});

test('중국 위키: 주소마다 읽는 길과 문서 이름을 고름', async () => {
    const f = await load(['ZH_WIKIS', 'zhWiki', 'zhTitle'], STUBS);
    const at = (s) => { const u = new URL(s); const w = f.zhWiki(u); return w && [w[1](u), f.zhTitle(u)]; };
    assert.deepStrictEqual(at('https://zh.moegirl.org.cn/林_月'), ['', '林 月']);
    assert.deepStrictEqual(at('https://baike.baidu.com/item/林月/123'), ['', '林月']);
    assert.deepStrictEqual(at('https://wiki.biligame.com/demo/林月'), ['/demo/index.php', '林月']);
    assert.deepStrictEqual(at('https://demo.huijiwiki.com/wiki/林月'), ['/index.php', '林月']);
    assert.deepStrictEqual(at('https://zh.wikipedia.org/zh-cn/林月'), ['/w/index.php', '林月']);
    assert.strictEqual(at('https://ja.wikipedia.org/wiki/x'), null);
    assert.strictEqual(at('https://notmoegirl.org/x'), null);
});

test('중국 위키: 프로필은 한 줄로, 각주·안내문·그림·바깥 링크는 뺌', async () => {
    const f = await load(['jinaBody', 'ZH_TAIL', 'ZH_JUNK', 'ZH_PROFILE', 'zhProfileLines', 'cleanZhArticle', 'zhVariant'], STUBS);
    const md = ['Title: 林月', 'Markdown Content:', '[![Image 1](https://x/a_(b).png)](https://x/File:a "a")', '**欢迎参与完善本条目**', '', '跳转到正文', '编辑导航页面', '', '基本资料', '', '本名', '', '林月', '(Lin Yue)', '', '发色', '', '身高', '', '158cm', '',
        '**林月**是[灯塔](https://x/y "灯塔")的看守人。[\\[2\\]](https://x/y#cite_note-2) 她很安静 \\[34\\]。', '', '播报', '', '编辑', '', '## 性格', '', '不爱说话。', '', '| 年 | 事 |', '| --- | --- |', '| 1 | 到来 |', '', '## 注释与外部链接', '', '1. 别的'].join('\n');
    const t = f.cleanZhArticle(md);
    assert.ok(t.includes('本名: 林月 (Lin Yue)') && t.includes('身高: 158cm') && !t.includes('发色'));
    assert.ok(t.includes('林月是灯塔的看守人。') && t.includes('## 性格') && t.includes('| 1 | 到来 |'));
    assert.ok(!/https?:|跳转|导航|\*\*|播报|完善|注释|别的|\[2|\[34|---/.test(t));
    assert.strictEqual(f.zhVariant('-{zh-hans:计算机;zh-hant:電腦}- -{原样}-'), '计算机 原样');
});

test('위키 상자: 한국어·일본어·중국어 칸 이름도 읽고, 게임 숫자만 있는 칸은 뺌', async () => {
    const f = await load(['isWikiNoiseTemplate', 'WIKI_SKIP_KEYS', 'WIKI_BARE_NUMBER', 'WIKI_NUMBER_KEYS', 'renderWikiTemplate'], "const WIKI_NOISE_NAMES = new Set(['ref']);");
    const t = f.renderWikiTemplate('角色|姓名=林月|年龄=19|攻击=276|身高=158|나이=20|声優=某人');
    assert.deepStrictEqual(t.trim().split('\n'), ['姓名: 林月', '年龄: 19', '身高: 158', '나이: 20', '声優: 某人']);
});

test('평가 기록: 최근 30개는 그대로, 나머지는 점수만, 300개까지', async () => {
    const f = await load(['HIST_FULL', 'HIST_ALL', 'slimHistory', 'trimHistory'], STUBS);
    const one = (i) => ({ time: i, mode: 'chat', scriptKey: 'k', big: 'x'.repeat(9000), result: { overall: 70, fun: 60, method: 'strict', summary: '요약', criteria: [{ verdict: 'pass', evidence: 'x'.repeat(9000) }, { verdict: 'fail' }] } });
    let list = [];
    for (let i = 1; i <= 320; i++) list = f.trimHistory([one(i), ...list]);
    assert.strictEqual(list.length, 300);
    assert.ok(list.slice(0, 30).every(h => !h.slim && h.big) && list.slice(30).every(h => h.slim && !h.big));
    assert.deepStrictEqual([list[299].result.overall, list[299].n, list[299].scriptKey, list[299].old], [70, { pass: 1, partial: 0, fail: 1 }, 'k', false]);
    assert.ok(JSON.stringify(list[299]).length < 400);
});

test('초안: 예전에 저장한 하나짜리도, 여러 개도 열리고, 다음 초안에 먼저 쓴 것을 알려 줌', async () => {
    const f = await load(['openDrafts', 'otherDraftsText'], STUBS);
    const d = (no, avatar = 'a') => ({ no, avatar, text: '글' + no, engine: ['움직임' + no] });
    assert.deepStrictEqual(f.openDrafts(null, 'a'), [[], null]);
    const old = d(1);
    assert.strictEqual(f.openDrafts(old, 'a')[1], old);
    const [list, cur] = f.openDrafts({ list: [d(1), d(2), d(3)], pick: 1 }, 'a');
    assert.deepStrictEqual([list.length, cur.no], [3, 2]);
    assert.deepStrictEqual(f.openDrafts({ list: [d(1)], pick: 0 }, 'b'), [[], null]);
    const t = f.otherDraftsText([d(1), d(2), d(3), d(4)]);
    assert.ok(!t.includes('글1') && t.includes('글2') && t.includes('움직임4'));
});

test('조사: 받침과 숫자에 맞는 조사를 붙임', async () => {
    const { josa } = await load(['josa']);
    const all = (l, p) => l.map(w => w + josa(w, p)).join(' ');
    assert.strictEqual(all(['초안 1', '초안 2', '초안 3', '초안 4', '초안 5', '초안 6', 10], '을/를'), '초안 1을 초안 2를 초안 3을 초안 4를 초안 5를 초안 6을 10을');
    assert.strictEqual(all(['Description', 'Personality', '로어북'], '과/와'), 'Description과 Personality와 로어북과');
    assert.strictEqual(all([1, 2, 3, 6, '서울', '집'], '으로/로'), '1로 2로 3으로 6으로 서울로 집으로');
    assert.strictEqual(all(['외로운 아이', '없음'], '이에요/예요'), '외로운 아이예요 없음이에요');
    assert.strictEqual(josa('灯', '은/는'), '은(는)');
});

test('파일: 몇 글자 깨진 UTF-8과 옛 서양 글을 엉뚱한 글자로 바꾸지 않음', async () => {
    const f = await files();
    const good = new TextEncoder().encode('비가 오는 날이었다. 그는 우산을 접고 문을 열었다. '.repeat(20));
    const bad = new Uint8Array([...good.slice(0, 300), 0xFF, ...good.slice(300)]);
    assert.ok(f.decodeTextFile(bad).includes('그는 우산을 접고 문을 열었다.'));
    const west = Buffer.concat([Buffer.from([0x93]), Buffer.from('Wait'), Buffer.from([0x94]), Buffer.from(' she said. It'), Buffer.from([0x92]), Buffer.from('s a caf'), Buffer.from([0xE9]), Buffer.from('.')]);
    assert.strictEqual(f.decodeTextFile(new Uint8Array(west)), '“Wait” she said. It’s a café.');
});

test('카드 전체 검사: 앞 캐릭터를 읽는 동안 다른 캐릭터를 열어도 결과가 섞이지 않음', async () => {
    const f = await load(['renderWholeForChar'], "let wholeState = null; let now = null; const waits = {}; const getCurrentCharacter = () => now; const gatherWholeParts = (c) => new Promise(r => { waits[c.avatar] = () => r([c.avatar]); }); const renderWholeCheck = () => {}; const renderWholeFixes = () => {}; globalThis.__whole = { open: (c) => { now = c; }, done: (a) => waits[a](), get: () => wholeState };");
    const w = globalThis.__whole;
    w.open({ avatar: 'a' }); const one = f.renderWholeForChar({ wholeCheck: 'A 결과' });
    w.open({ avatar: 'b' }); const two = f.renderWholeForChar({ wholeCheck: 'B 결과' });
    w.done('b'); await two; w.done('a'); await one;
    assert.deepStrictEqual([w.get().check, w.get().parts], ['B 결과', ['b']]);
    delete globalThis.__whole;
});
