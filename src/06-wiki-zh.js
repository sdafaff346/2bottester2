// ---------------------------------------------------------------------------
// 중국 위키 읽기 (v4.40.0): 萌娘百科, 百度百科, BWIKI, 灰机wiki, PRTS and Chinese Wikipedia.
// Sites that give out the page source are read directly. The others refuse the SillyTavern server, so like pixiv
// they go through the reader r.jina.ai, called from the browser.
// ---------------------------------------------------------------------------

// host → where index.php lives on that site ('' = no page source, reader only)
const ZH_WIKIS = [
    [/(^|\.)moegirl\.org(\.cn)?$/, () => ''],
    [/^baike\.baidu\.com$/, () => ''],
    [/^wiki\.biligame\.com$/, (u) => `/${u.pathname.split('/')[1]}/index.php`],
    [/(^|\.)huijiwiki\.com$/, () => '/index.php'],
    [/(^|\.)prts\.wiki$/, () => '/index.php'],
    [/^zh(\.m)?\.wikipedia\.org$/, () => '/w/index.php'],
];
const zhWiki = (u) => ZH_WIKIS.find(([re]) => re.test(u.hostname)) || null;

/** Page name out of the address, decoded. */
function zhTitle(u) {
    const t = u.searchParams.get('title');
    if (t) return t.replace(/_/g, ' ');
    const p = u.pathname.split('/').filter(Boolean);
    if (u.hostname === 'baike.baidu.com') return decodeTitle(p[1] || '');
    if (u.hostname === 'wiki.biligame.com' || /^(wiki|w|zh(-[a-z]+)?|index\.php)$/i.test(p[0] || '')) p.shift();
    return decodeTitle(p.join('/')).replace(/_/g, ' ');
}

/** -{zh-hans:简;zh-hant:繁}- → the simplified one; -{text}- → text */
const zhVariant = (s) => String(s).replace(/-\{([^{}]*?)\}-/g, (_, inner) => {
    const body = inner.replace(/^[A-Z|]*\|/, '');
    const pick = body.match(/zh-(?:hans|cn)\s*:\s*([^;]*)/i) || body.match(/zh(?:-[a-z]+)?\s*:\s*([^;]*)/i);
    return pick ? pick[1].trim() : body;
});

async function fetchZhRaw(u, index, title, depth = 0) {
    const raw = await visit(`${u.origin}${index}?title=${encodeURIComponent(title)}&action=raw`, false);
    const to = raw.match(/^\s*#(?:REDIRECT|重定向)\s*:?\s*\[\[([^\]|#]+)/i);
    if (to && depth < 1) return fetchZhRaw(u, index, to[1].trim(), depth + 1);
    if (looksBlocked(raw) || /^\s*<(!doctype|html)/i.test(raw)) throw new Error('raw not available');
    const text = cleanWikitext(zhVariant(raw));
    if (text.length < 200) throw new Error('raw too short');
    return `# ${title}\n\n${text}`;
}

const ZH_TAIL = /^##?\s*(?:注释|註釋|注释与外部链接|注释及外部链接|注释和外部链接|注释与引用|参考资料|參考資料|参考文献|參考文獻|外部链接|外部連結|外部链接与注释|延伸阅读|延伸閱讀|脚注|腳註)[^\n]*$/m;
const ZH_JUNK = /^(?:播报|编辑|收藏|查看|讨论|上传视频|展开|折叠|.{0,20}图册|.{0,20}(?:概述图|词条图片)(?:（\d+张）)?|[|\s]*\||.*(?:欢迎您?参与完善本条目|协助编辑本条目|编辑前请阅读|萌娘百科祝您|请不要在人物历程等相关内容中悬挂此模板|存在需要长期更新的内容).*)$/;

/** Markdown of a Chinese wiki page from the reader → plain text without notes, links, pictures and site notices. */
function cleanZhArticle(md) {
    let s = jinaBody(md).replace(/\r/g, '');
    s = s
        .replace(/!\[[^\]]*\]\((?:[^()]|\([^)]*\))*\)/g, '')
        .replace(/\[\\\[[^\]]*\\\]\]\((?:[^()]|\([^)]*\))*\)/g, '')   // [\[2\]](…#cite_note)
        .replace(/\[([^\[\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
        .replace(/\[([^\[\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')         // a link inside a link
        .replace(/^(?![|\s])(.{1,60})\n(?:=+|-{3,})\s*$/gm, '## $1')
        .replace(/\\\[(?:\d+(?:[-,，]\d+)*|注\s*\d+)\\\]/g, '')
        .replace(/\*\*/g, '')
        .replace(/\\([\[\]*_#|~\\])/g, '$1');
    const box = s.search(/^基本资料\s*$/m); // menus and notices stand above the profile box, the article starts with it
    if (box > 0 && box < 6000) s = s.slice(box);
    const cut = s.search(ZH_TAIL);
    if (cut > 0) s = s.slice(0, cut);
    s = s.replace(/\|(?:\s*:?-{3,}:?\s*\|)+/g, '|');
    const lines = s.split('\n').map(l => l.replace(/[ \t\u00a0]+/g, ' ').trim()).filter(l => !ZH_JUNK.test(l));
    return zhProfileLines(lines)
        .filter((l, i, a) => l || (a[i - 1] ?? '') !== '')
        .join('\n').trim();
}

const ZH_PROFILE = new Set('本名 别号 別號 发色 髮色 瞳色 身高 体重 體重 年龄 年齡 生日 星座 血型 声优 聲優 配音 萌点 萌點 出身地区 出身地區 活动范围 活動範圍 画师 畫師 代表色 物种 生肖 所属团体 所屬團體 个人状态 相关人士 亲属或相关人 亲属 种族 三围 性别 职业 能力 武器 爱好 喜欢 讨厌 出生 国籍 阵营 称号 中文名 外文名 别名 登场作品 饰演'.split(' '));

/** The profile box comes as one word per line ("身高", blank, "158cm"): put each pair on one line, drop empty ones. */
function zhProfileLines(lines) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        if (!ZH_PROFILE.has(lines[i])) { out.push(lines[i]); continue; }
        const val = [];
        let k = i + 1;
        while (k < lines.length && !lines[k]) k++;
        while (k < lines.length && lines[k] && !ZH_PROFILE.has(lines[k]) && lines[k].length < 120 && !lines[k].startsWith('#')) val.push(lines[k++]);
        if (val.length) { out.push(`${lines[i]}: ${val.join(' ')}`); i = k - 1; }
    }
    return out;
}

async function fetchZhReader(u, title) {
    const text = cleanZhArticle(await jinaRead(u.href));
    if (text.length < 200) throw new Error('article too short');
    return text.startsWith('# ') ? text : `# ${title}\n\n${text}`;
}

async function fetchZhWiki(u) {
    const index = zhWiki(u)[1](u);
    const title = zhTitle(u);
    for (const [label, run] of [['raw', index && title ? () => fetchZhRaw(u, index, title) : null], ['reader', () => fetchZhReader(u, title)]]) {
        if (!run) continue;
        try { return await run(); } catch (e) { console.warn(LOG, `zh wiki ${label} failed`, e); }
    }
    return htmlToText(await visit(u.href), ['.mw-parser-output', '.J-lemma-content', '.main-content']);
}
