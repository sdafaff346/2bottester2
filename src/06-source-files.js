// ---------------------------------------------------------------------------
// 원작 자료 파일 넣기 (v4.40.0): txt, md, html, epub, docx and pdf, read inside the browser. Nothing is uploaded.
// ---------------------------------------------------------------------------

const SOURCE_FILE_TYPES = '.txt,.md,.markdown,.html,.htm,.xhtml,.epub,.docx,.pdf';
const SOURCE_FILE_MAX = 50 * 1024 * 1024;
// longer than this (characters), a file asks whether only the parts about the character should go in
const SOURCE_FILE_LONG = 60000;

// the most used characters of each language: the wrong decoding gives rare ones, not these
const COMMON_CHARS = {
    'euc-kr': '이다는을가에의고하지은를도한서로기나사그라어리만아자있었했것게들니면수보',
    shift_jis: 'のにはをたがでてとしれさるいなもかっらこりあうくんまだよそきすつどせおけ',
    gb18030: '的一是了我不在人有他这个上们来到时大地为子中你说生国年着就那和要她出也得',
    big5: '的一是了我不在人有他這個上們來到時大地為子中你說生國年著就那和要她出也得',
};

/** Text of a plain file. Old Korean, Japanese and Chinese files are not UTF-8, so the best reading is picked. */
function decodeTextFile(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* an older encoding */ }
    // a UTF-8 file with a few damaged bytes is still UTF-8
    const plain = new TextDecoder('utf-8').decode(b);
    const odd = [...plain].filter(c => c > '\u007f');
    if (odd.filter(c => c === '\uFFFD').length * 10 < odd.length) return plain;
    let best = { score: 0.08, name: 'windows-1252' }; // none of the four fits: an old Western file
    for (const [name, common] of Object.entries(COMMON_CHARS)) {
        const letters = [...new TextDecoder(name).decode(b.subarray(0, 60000))].filter(c => c > '\u007f');
        const set = new Set(common);
        const broken = letters.filter(c => c === '\uFFFD').length;
        const score = (letters.filter(c => set.has(c)).length - broken * 3) / (letters.length || 1);
        if (score > best.score) best = { score, name };
    }
    return new TextDecoder(best.name).decode(b);
}

/** The files inside a zip (epub and docx are zips): name → () => Promise<Uint8Array>. */
function readZip(buffer) {
    const v = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    let end = buffer.byteLength - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('파일이 깨졌거나 형식이 달라요');
    const out = new Map();
    let at = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0 && v.getUint32(at, true) === 0x02014b50; n--) {
        const method = v.getUint16(at + 10, true);
        const size = v.getUint32(at + 20, true);
        const nameLen = v.getUint16(at + 28, true);
        const local = v.getUint32(at + 42, true);
        const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
        out.set(name, async () => {
            const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
            const data = bytes.subarray(from, from + size);
            if (method === 0) return data;
            if (method !== 8) throw new Error('이 방식으로 압축한 파일은 읽을 수 없어요');
            return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        });
        at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
    return out;
}

/** "a/b/../c.html" → "a/c.html" */
function zipPath(base, href) {
    const out = [];
    for (const p of [...base.split('/').slice(0, -1), ...decodeTitle(href.split('#')[0]).split('/')]) {
        if (p === '..') out.pop();
        else if (p && p !== '.') out.push(p);
    }
    return out.join('/');
}

/** Whole page of a book: no menu rules, and no readings printed above kanji. */
function bookHtmlText(html) {
    // XHTML may close an empty tag in itself (<title/>); read as HTML, that would swallow the rest of the page
    const doc = new DOMParser().parseFromString(html.replace(/<(title|script|style|a|p|div|span|b|i|em|strong|textarea|iframe)\b([^<>]*)\/>/gi, '<$1$2></$1>'), 'text/html');
    doc.querySelectorAll('script, style, noscript, svg, rt, rp').forEach(e => e.remove());
    return nodeToText(doc.body || doc.documentElement);
}

async function epubText(buffer) {
    const zip = readZip(buffer);
    const read = async (name) => { const f = zip.get(name); return f ? new TextDecoder().decode(await f()) : ''; };
    const attr = (tag, name) => tag.match(new RegExp('\\s' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i'))?.[1] || '';
    const opfName = attr((await read('META-INF/container.xml')).match(/<(?:\w+:)?rootfile\b[^>]*>/i)?.[0] || '', 'full-path');
    const opf = await read(opfName);
    const items = new Map([...opf.matchAll(/<(?:\w+:)?item\s[^>]*>/gi)].map(m => [attr(m[0], 'id'), m[0]]));
    const pages = [...opf.matchAll(/<(?:\w+:)?itemref\b[^>]*>/gi)].map(m => items.get(attr(m[0], 'idref'))).filter(Boolean)
        .filter(x => !/\bnav\b/.test(attr(x, 'properties'))).map(x => zipPath(opfName, decodeEntities(attr(x, 'href'))));
    const out = [];
    for (const p of pages) out.push(bookHtmlText(await read(p)));
    const text = out.filter(Boolean).join('\n\n');
    if (text.length < 100 && zip.has('META-INF/encryption.xml')) throw new Error('복사 방지가 걸린 책이라 읽을 수 없어요');
    return text;
}

async function docxText(buffer) {
    const part = readZip(buffer).get('word/document.xml');
    if (!part) throw new Error('워드 문서가 아니에요');
    const xml = new TextDecoder().decode(await part());
    return xml.split(/<\/w:p>/).map(p => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(?:\s[^>]*)?\/>/g)]
        .map(m => (m[2] ? (m[2] === 'tab' ? ' ' : '\n') : decodeEntities(m[1]))).join('')).join('\n').trim();
}

/** SillyTavern carries a pdf reader. */
async function pdfText(file) {
    let utils = null;
    try { utils = await import('../../../utils.js'); } catch { /* told below */ }
    if (typeof utils?.extractTextFromPDF !== 'function') throw new Error('지금 쓰는 실리태번에서는 pdf를 읽을 수 없어요. 글을 복사해서 붙여넣어 주세요');
    return String(await utils.extractTextFromPDF(file) || '');
}

async function readSourceFile(file) {
    const ext = String(file.name).toLowerCase().split('.').pop();
    if (file.size > SOURCE_FILE_MAX) throw new Error('파일이 너무 커요 (50MB까지)');
    if (!SOURCE_FILE_TYPES.split(',').includes('.' + ext)) throw new Error('읽을 수 없는 형식이에요');
    let text;
    if (ext === 'pdf') text = await pdfText(file);
    else {
        const buf = await file.arrayBuffer();
        if (ext === 'epub') text = await epubText(buf);
        else if (ext === 'docx') text = await docxText(buf);
        else { text = decodeTextFile(buf); if (/^x?html?$/.test(ext)) text = bookHtmlText(text); }
    }
    text = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').replace(/[ \t\u3000]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) throw new Error(ext === 'pdf' ? '글자가 없어요. 그림으로 된 pdf는 읽을 수 없어요' : '읽은 글이 없어요');
    return text;
}

/** Only the paragraphs that name the character, each with one before and two after it. Cuts are marked with "…". */
function aroundNames(text, names, before = 1, after = 2) {
    const want = names.map(n => n.trim().toLowerCase()).filter(Boolean);
    const lines = text.split('\n').filter(l => l.trim()).flatMap(l => (l.length > 3000 ? l.match(/[\s\S]{1,800}(?:[.!?。！？…]["'”’」』)]*\s*|$)|[\s\S]{1,800}/g) : [l]));
    const keep = new Set();
    lines.forEach((l, i) => {
        const low = l.toLowerCase();
        if (want.some(n => low.includes(n))) for (let k = Math.max(0, i - before); k <= Math.min(lines.length - 1, i + after); k++) keep.add(k);
    });
    const out = [];
    let last = -1;
    for (const i of [...keep].sort((a, b) => a - b)) {
        if (i > last + 1) out.push('…');
        out.push(lines[i]);
        last = i;
    }
    if (out.length && last < lines.length - 1) out.push('…');
    return out.join('\n');
}

/** A whole novel is mostly about other people. Returns the text to use, or null when the creator cancels. */
async function pickFromLongFile(name, text, names) {
    const c = ctx();
    if (text.length <= SOURCE_FILE_LONG || !c.callGenericPopup) return text;
    let guess = names.join(', ');
    let warn = '';
    for (;;) {
        const typed = await c.callGenericPopup(`<h3 class="bt-long-name">${escapeHtml(name)}</h3><p>${text.length.toLocaleString()}자로 길어요. 아래 이름이 나오는 부분만 앞뒤 문단과 함께 넣을게요. 별명이나 성만 부르는 이름도 쉼표로 적어 주세요.</p><p>비워 두면 전부 넣어요. 길수록 AI가 자세한 장면을 놓치기 쉬워요.</p>${warn ? `<p><b>${escapeHtml(warn)}</b></p>` : ''}`, c.POPUP_TYPE.INPUT, guess, { okButton: '넣기', cancelButton: '취소' });
        if (typeof typed !== 'string') return null;
        const list = typed.split(/[,，、\n]/).map(x => x.trim()).filter(Boolean);
        if (!list.length) return text;
        const part = aroundNames(text, list);
        if (part) return part;
        guess = typed;
        warn = '이 이름은 파일에 안 나와요. 다르게 적거나 비워 주세요.';
    }
}

async function onSourceFiles(files) {
    if (!files.length) return;
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    running = true;
    updateRunState();
    const chunks = [];
    const failed = [];
    const notes = [];
    let saved = true;
    try {
        const cd = await loadCharData(char);
        const names = [...new Set([cd.names?.ko, cd.names?.ja, cd.names?.zh, cd.names?.en, char.name].map(x => String(x || '').trim()).filter(Boolean))];
        const have = String(isOpenChar(char) ? $id('reftext').value : cd.refText || '');
        for (const file of files) {
            setStatus(`📥 ${file.name} 읽는 중…`);
            try {
                const all = await readSourceFile(file);
                const text = await pickFromLongFile(file.name, all, names);
                if (text === null) { notes.push(`${file.name}: 넣지 않았어요`); continue; }
                const chunk = `===== 출처: ${file.name} =====\n${text}`;
                if (have.includes(chunk) || chunks.includes(chunk)) { notes.push(`${file.name}: 이미 들어 있어요`); continue; }
                chunks.push(chunk);
                notes.push(`${file.name}: ${text.length.toLocaleString()}자${text.length < all.length ? ` (전체 ${all.length.toLocaleString()}자 중 이름이 나오는 부분)` : ''}`);
            } catch (e) {
                console.warn(LOG, 'file failed', file.name, e);
                failed.push(`${file.name}: ${/[가-힣]/.test(e?.message) ? e.message : '파일이 깨졌거나 읽을 수 없는 형식이에요'}`);
            }
        }
        saved = await putReference(char, chunks, true);
    } finally {
        running = false;
        updateRunState();
    }
    if (!saved) return;
    setStatus([`${failed.length ? '⚠️' : '✅'} 파일 ${chunks.length}개를 원작 자료에 붙였어요`, ...notes, ...failed.map(x => `못 읽음 · ${x}`)].join('\n'));
    if (failed.length) toastr.warning(`${failed.length}개 파일을 읽지 못했어요. 아래 상태창을 확인해 주세요.`);
    else if (chunks.length) toastr.success('파일을 원작 자료에 넣었어요');
}
