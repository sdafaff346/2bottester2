// ---------------------------------------------------------------------------
// Restyle (기준 스타일로 고치기): rewrite this card in the creator's proven fun style
// ---------------------------------------------------------------------------

const RESTYLE_FIELDS = [
    ['description', 'Description'],
    ['personality', 'Personality'],
    ['scenario', 'Scenario'],
    ['first_mes', '첫 메시지'],
    ['mes_example', '예시 대사'],
    ['char_note', 'Character Note'],
];

const RESTYLE_LEVELS = {
    light: { label: '살짝 — 연출·장치만 더하기', rule: 'Keep the existing structure and nearly all sentences. ADD the missing techniques from the style (directorial cues, visible state beats, replacement behaviors for prohibitions, running bits, a hook) and tighten wording. Length may grow by up to 25%.' },
    normal: { label: '보통 — 스타일대로 다시 정리', rule: 'Reorganize the text so it follows the style\'s structure and techniques. Rewrite weak parts, keep strong parts. Length should stay within ±30% of the original.' },
    bold: { label: '과감하게 — 새로 쓰기', rule: 'Rewrite from scratch in the style, using every fact of the original. Structure, order and phrasing may all change. Length within ±40%.' },
};

let restyleResults = {};
let restyleAvatar = ''; // the character the results belong to

/** v4.18.0: results of another character must not stay on screen: 적용 would write them into the open card. */
function syncRestyle(char) {
    if (!restyleAvatar || restyleAvatar === char?.avatar) return;
    restyleResults = {};
    restyleAvatar = '';
    renderRestyleResults();
}

// v4.9.0: the shape of a card field, measured locally (no AI, 0 tokens).
const SHAPE_BULLET_RE = /^(?:[-*•·◦▪]|\d{1,2}[.)])\s/;
const SHAPE_HEAD_RE = /^(?:#{1,6}\s|\[[^\]\n]{1,40}\]$|【[^】\n]{1,30}】$|<(?!START>)[A-Za-z_][\w-]*>$|={2,}|-{3,}$)/;
const SHAPE_QUOTE_RE = /"[^"\n]{1,400}"|“[^”\n]{1,400}”|「[^」\n]{1,400}」|『[^』\n]{1,400}』/g;
const SHAPE_ENDING = { question: ['질문', 'a question'], dialogue: ['대사', 'a spoken line'], narration: ['서술·행동', 'narration/action'] };

function measureShape(text, key, tokens) {
    const t = String(text || '').trim();
    if (!t) return null;
    const lines = t.split('\n').map(x => x.trim()).filter(Boolean);
    const count = (re) => (t.match(re) || []).length;
    const quoted = (t.match(SHAPE_QUOTE_RE) || []).reduce((a, q) => a + q.length, 0);
    const sents = splitSentences(t);
    const m = {
        tokens: Number(tokens) || 0,
        lines: lines.length,
        bulletPct: Math.round(lines.filter(l => SHAPE_BULLET_RE.test(l)).length / lines.length * 100),
        headings: lines.filter(l => SHAPE_HEAD_RE.test(l)).length,
        brackets: count(/\[[^\]\n]{1,80}\]/g),
        wpp: count(/[\p{L}\p{N}_]+\s*\(\s*"/gu) >= 3,
        tags: count(/<\/?[A-Za-z_][\w-]*>/g) - count(/<START>/gi),
        bold: count(/\*\*[^*\n]+\*\*/g),
        actions: count(/(?<!\*)\*[^*\n]{2,}\*(?!\*)/g),
        dialoguePct: Math.round(quoted / t.length * 100),
        avgSentence: sents.length ? Math.round(sents.reduce((a, x) => a + x.length, 0) / sents.length) : 0,
        short: (Number(tokens) || 0) < 30,
    };
    if (key === 'first_mes') {
        const last = lines[lines.length - 1];
        m.ending = /[?？][\s"”」』*)]*$/.test(last) ? 'question' : /["”」』][\s*)]*$/.test(last) ? 'dialogue' : 'narration';
    }
    if (key === 'mes_example') m.starts = count(/<START>/gi);
    return m;
}

/** One line about a measured shape: Korean for the screen, English for prompts. */
function shapeText(m, en = false) {
    if (!m) return '';
    const w = en
        ? [`${m.tokens} tokens`, `${m.lines} lines`, `list lines ${m.bulletPct}%`, `headings ${m.headings}`, `quoted dialogue ${m.dialoguePct}% of characters`, `average sentence ${m.avgSentence} characters`]
        : [`${m.tokens.toLocaleString()}토큰`, `${m.lines}줄`, `목록 ${m.bulletPct}%`, `제목 ${m.headings}개`, `대사 ${m.dialoguePct}%`, `문장 평균 ${m.avgSentence}자`];
    if (m.wpp) w.push(en ? 'W++ style' : 'W++ 형식');
    if (m.brackets) w.push(en ? `[brackets] ${m.brackets}` : `[대괄호] ${m.brackets}개`);
    if (m.tags > 0) w.push(en ? `<tags> ${m.tags}` : `<태그> ${m.tags}개`);
    if (m.bold) w.push(en ? `**bold** ${m.bold}` : `**굵게** ${m.bold}개`);
    if (m.actions) w.push(en ? `*action* ${m.actions}` : `*행동* ${m.actions}개`);
    if (m.starts !== undefined) w.push(en ? `<START> blocks ${m.starts}` : `<START> ${m.starts}개`);
    if (m.greetings > 1) w.push(en ? `${m.greetings} greetings` : `인사말 ${m.greetings}개`);
    if (m.ending) w.push(en ? `ends with ${SHAPE_ENDING[m.ending][1]}` : `끝맺음 ${SHAPE_ENDING[m.ending][0]}`);
    if (m.short && !en) w.push('아주 짧아서 목표 수치로는 안 써요');
    return w.join(en ? ', ' : ' · ');
}

/** Shapes of the fields restyle can work on (empty fields are left out). */
async function measureCardShape(char) {
    const out = {};
    for (const [k] of RESTYLE_FIELDS) {
        const text = rawCardValue(char, k);
        if (!text.trim()) continue;
        out[k] = measureShape(text, k, await countTokens(text));
        if (k === 'first_mes') out[k].greetings = 1 + arr(char?.data?.alternate_greetings).filter(g => String(g).trim()).length;
    }
    return out;
}

/** Style rules must carry no character content: names become {{char}} / {{user}}. */
function scrubStyleText(text, char) {
    const u = userNameToMacro(text, char);
    let out = u.text;
    let n = u.n;
    const name = String(char?.name || '').trim(); // full name only: a part such as "하루" is also an ordinary word
    if (name.length >= 2 && !/\{\{/.test(name)) {
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'gu');
        out = out.replace(re, () => { n++; return '{{char}}'; });
    }
    return { text: out, n };
}

/** v4.21.1: true when the style notes are still mostly Korean/Japanese (a few kept names do not count). */
function styleNeedsEnglish(text) {
    const count = (re) => (String(text || '').match(re) || []).length;
    const cjk = count(/[가-힣ぁ-ゟ゠-ヿ]/g);
    return cjk > 0 && cjk >= (cjk + count(/[A-Za-z]/g) / 4) * 0.3; // ~4 letters per English word vs 1 syllable
}

const STYLE_HEAD_RE = /^\(.*기준\)\n/;

/** The saved style as a flat list of texts to translate. Real replies stay out: their wording is the point. */
function styleTexts(ref, style) {
    const out = [{ id: 'general', text: String(ref || '').replace(STYLE_HEAD_RE, '').trim() }];
    arr(style?.devices).forEach((t, i) => out.push({ id: `d${i}`, text: String(t) }));
    for (const [k, f] of Object.entries(style?.fields || {})) {
        arr(f?.rules).forEach((t, i) => out.push({ id: `${k}.r${i}`, text: String(t) }));
        if (f?.skeleton) out.push({ id: `${k}.skel`, text: String(f.skeleton) });
    }
    return out.filter(x => x.text.trim());
}

/** Puts translated texts back. A missing answer or a lost {{macro}} keeps the original text of that item. */
function mergeStyleEnglish(ref, style, items) {
    const macros = (t) => [...new Set(String(t).match(/\{\{[^{}]+\}\}|<START>/g) || [])].sort().join('|');
    const got = new Map(arr(items).filter(x => x && typeof x === 'object').map(x => [String(x.id), String(x.text ?? '').trim()]));
    let kept = 0;
    const pick = (id, old) => {
        const t = got.get(id);
        if (t && !styleNeedsEnglish(t) && macros(t) === macros(old)) return t;
        if (styleNeedsEnglish(old)) kept++;
        return old;
    };
    const head = (String(ref).match(STYLE_HEAD_RE) || [''])[0];
    const one = (t) => t.replace(/\s*\n\s*/g, ' ');
    const next = { ref: head + pick('general', String(ref).replace(STYLE_HEAD_RE, '').trim()), style: null };
    if (style) {
        const fields = {};
        for (const [k, f] of Object.entries(style.fields || {})) {
            fields[k] = { ...f, rules: arr(f?.rules).map((t, i) => one(pick(`${k}.r${i}`, String(t)))), skeleton: f?.skeleton ? pick(`${k}.skel`, String(f.skeleton)) : '' };
        }
        next.style = { ...style, fields, devices: arr(style.devices).map((t, i) => one(pick(`d${i}`, String(t)))) };
    }
    return { ...next, kept };
}

// the style before 영어로 바꾸기, for one undo in this session
let styleBeforeEnglish = null;

async function runStyleEnglish() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const s = getSettings();
    const ref = s.funReference;
    const style = s.funReferenceStyle || null;
    const list = styleTexts(ref, style).filter(x => styleNeedsEnglish(x.text));
    if (!list.length) { toastr.info('이미 영어로 되어 있어요'); return; }
    running = true;
    stopRequested = false;
    updateRunState();
    try {
        const system = [
            'Translate style notes for a roleplay-bot editor into natural, concise English. They are instructions about format and technique.',
            '- Keep proper nouns and names (people, places, works, brands) exactly as written, in their original script. Never translate or romanize them.',
            '- Keep every macro ({{char}}, {{user}}, <START>), heading marker, bracket, arrow, "|" and line break. Translate the words inside [placeholders]. A line quoted from a card or chat stays in its original language.',
            '- Same meaning, same number of items, nothing added or dropped.',
            'Output ONE JSON object only: {"items": [{"id": "<same id>", "text": "<English>"}]}',
        ].join('\n');
        const out = await requestJsonComplete({ system, prompt: JSON.stringify({ items: list }), profileId: s.evalProfile, maxTokens: evalTokens(), expect: ['items'], label: '🌐 기준 스타일을 영어로 바꾸는 중…' });
        if (stopRequested) { setStatus('⏹ 기준 스타일을 바꾸지 않았어요'); return; }
        if (s.funReference !== ref || (s.funReferenceStyle || null) !== style) { setStatus('그사이 기준 스타일이 바뀌어서 결과를 버렸어요'); return; }
        const r = mergeStyleEnglish(ref, style, out.items);
        if (r.kept >= list.length) throw new Error('AI가 영어로 바꾼 글을 보내지 않았어요. 다시 눌러 주세요.');
        styleBeforeEnglish = { ref, style, after: r.ref };
        s.funReference = r.ref;
        s.funReferenceStyle = r.style;
        saveSettings();
        setStatus('✅ 기준 스타일을 영어로 바꿨어요');
        if (r.kept) toastr.warning(`${r.kept}곳은 제대로 바뀌지 않아서 원래 글로 뒀어요. 한 번 더 누르면 남은 곳만 바꿔요.`);
        else toastr.success('기준 스타일을 영어로 바꿨어요. 이름과 실제 답장은 그대로예요.');
    } catch (e) {
        if (e.message === '중단됨') { setStatus('⏹ 기준 스타일을 바꾸지 않았어요'); return; }
        console.error(LOG, e);
        setStatus(`❌ 영어로 바꾸기 실패: ${e.message}`);
        btError(`영어로 바꾸기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
        renderRestyleSource();
    }
}

function undoStyleEnglish() {
    const s = getSettings();
    if (running || !styleBeforeEnglish || s.funReference !== styleBeforeEnglish.after) return;
    s.funReference = styleBeforeEnglish.ref;
    s.funReferenceStyle = styleBeforeEnglish.style;
    styleBeforeEnglish = null;
    saveSettings();
    renderRestyleSource();
}

function restyleSource() {
    const s = getSettings();
    if (s.funReference) return { kind: 'saved', text: s.funReference, samples: s.funReferenceSamples || '', style: s.funReferenceStyle || null };
    return null;
}

/** What is known about this character beyond the card: the creator-checked fact sheet, else the raw material (v4.17.0). */
function characterMaterial(cd) {
    const rows = cd?.buildFacts?.v === FACTS_VERSION ? factsForWriter(cd.buildFacts.rows) : '';
    if (rows.trim()) return `[Facts about this character — checked by the creator]\n${truncate(rows, 7000)}`;
    const ref = String(cd?.refText || '').trim();
    return ref ? `[Facts about this character — reference material]\n${truncate(ref, 7000)}` : '';
}

function restyleCardHtml() {
    return `
      <section class="bt-card" id="bt_restyle_card">
        ${cardHead('Restyle', '기준 스타일로 고치기', '재밌던 봇의 <b>재미를 만드는 방법</b>을 이 봇에 옮겨요. 원작 설정·말투·호칭은 이 캐릭터 그대로예요.')}
        <ol class="bt-howto"><li>고칠 칸과 고치는 정도를 고르고 <b>기준 스타일로 고치기</b>를 눌러요. 칸마다 AI를 1번 써요.</li><li>아래에 고친 글이 나와요. 이때는 카드가 아직 안 바뀌어요.</li><li>읽어 보고 마음에 들면 <b>적용</b>을 눌러요. 원래 글은 적용 기록에 남아요.</li></ol>
        <div id="bt_restyle_src" class="bt-restyle-src"></div>
        <div class="bt-restyle-fields" id="bt_restyle_fields">
          ${RESTYLE_FIELDS.map(([k, label]) => `<label class="bt-fixcheck bt-restyle-pick"><input type="checkbox" value="${k}" ${k === 'description' || k === 'first_mes' ? 'checked' : ''}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${label}</span></label>`).join('')}
        </div>
        ${field('고치는 정도', `<select id="bt_restyle_level" class="bt-input">${Object.entries(RESTYLE_LEVELS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
        <div class="bt-actions">
          <button type="button" id="bt_restyle_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('wand-magic-sparkles')}<span>기준 스타일로 고치기</span></button>
        </div>
      </section>
      <div id="bt_restyle_results" class="bt-result"></div>`;
}

function renderRestyleSource() {
    const el = $id('restyle_src');
    if (!el) return;
    const src = restyleSource();
    const btn = $id('restyle_run');
    if (!src) {
        el.innerHTML = `<p class="bt-note">${ico('circle-info')} 아직 기준 스타일이 없어요. 재밌게 잘 되는 봇을 열고 <b>재미 분석</b> → <b>기준 스타일로 저장</b>을 먼저 눌러주세요.</p>`;
        if (btn) btn.classList.add('disabled');
        return;
    }
    if (btn) btn.classList.remove('disabled');
    const first = src.text.split('\n')[0];
    const fields = src.style?.fields || {};
    const perField = RESTYLE_FIELDS.filter(([k]) => fields[k]?.rules?.length || fields[k]?.shape).map(([k, label]) => `<div class="bt-restyle-fieldrules"><b>${escapeHtml(label)}</b>${fields[k].shape ? `<span class="bt-muted">${escapeHtml(shapeText(fields[k].shape))}</span>` : ''}${renderList(arr(fields[k].rules))}</div>`).join('');
    const devices = arr(src.style?.devices);
    const old = src.style && !devices.length;
    const needsEn = styleTexts(src.text, src.style).some(x => styleNeedsEnglish(x.text));
    const canUndo = styleBeforeEnglish && styleBeforeEnglish.after === src.text;
    el.innerHTML = `${old || !src.style ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 예전 방식으로 저장한 기준 스타일이라 <b>재미 장치</b>와 <b>실제 답장 예시</b>가 없어요. 재밌게 되는 봇의 채팅을 열고 재미 분석을 다시 한 뒤 저장해 주세요.</p>` : ''}<details class="bt-disclosure bt-disclosure-sm"><summary><span>${ico('star')} 기준 스타일 ${escapeHtml(first.startsWith('(') ? first : '')}</span>${ico('chevron-down')}</summary>${devices.length ? `<div class="bt-restyle-fieldrules"><b>재미 장치</b>${renderList(devices)}</div>` : ''}<div class="bt-prose">${prose(src.text.replace(/^\(.*\)\n/, ''), 99)}</div>${perField}${arr(src.style?.replies).length ? `<p class="bt-note">실제 답장 예시 ${arr(src.style.replies).length}개도 같이 써요.</p>` : ''}</details>${needsEn ? `<p class="bt-note">한국어로 저장된 스타일이에요. 영어로 바꾸면 이름과 실제 답장은 그대로 두고 규칙만 영어로 써요(AI 1번).</p><div class="bt-actions"><button type="button" id="bt_style_en" class="bt-btn bt-btn-sm">${ico('language')}<span>영어로 바꾸기</span></button></div>` : ''}${canUndo ? `<div class="bt-actions"><button type="button" id="bt_style_enback" class="bt-btn bt-btn-sm">${ico('rotate-left')}<span>바꾸기 전으로</span></button></div>` : ''}`;
    $id('style_en')?.addEventListener('click', runStyleEnglish);
    $id('style_enback')?.addEventListener('click', undoStyleEnglish);
}

async function restyleText({ key, label, text, level, src, charData, context, material = '' }) {
    const L = RESTYLE_LEVELS[level] || RESTYLE_LEVELS.light;
    const inTok = await countTokens(text);
    const fs = src.style?.fields?.[key] || null; // v4.9.0: this field's own rules, skeleton and shape
    const ref = fs?.shape && !fs.shape.short ? fs.shape : null;
    const fieldRule = {
        first_mes: 'This is the greeting: start in the middle of a small concrete situation with sensory detail, show the character\'s voice and a signature behavior, and end on something {{user}} can react to. Never speak or act for {{user}}.',
        mes_example: 'These are example dialogues: keep the <START> blocks and {{user}}/{{char}} labels. Each example should show a DIFFERENT side of the character (normal mode, state change, gag, soft moment).',
        scenario: 'This is the scenario: keep it short and situational.',
        personality: 'This is the personality summary: behaviours and tells over adjectives.',
    }[key] || '';
    const system = [
        'You are a roleplay-bot editor. Rewrite ONE field of a SillyTavern character card in the creator\'s proven FUN STYLE below.',
        funStyleBlock({ samples: true }),
        arr(fs?.rules).length ? `[RULES FOR THIS FIELD (${label}) in the reference bot — follow these first]\n${arr(fs.rules).map(x => `- ${x}`).join('\n')}` : '',
        fs?.skeleton ? `[LAYOUT SKELETON of this field in the reference bot — copy the layout only. Fill every [placeholder] with THIS character's own facts; if the card has no fact for one, leave that part out. Never output a placeholder.]\n${truncate(fs.skeleton, 1200)}` : '',
        ref ? `[SHAPE, measured by counting]\nReference bot: ${shapeText(ref, true)}\nThis field now: ${shapeText(measureShape(text, key, inTok), true)}\nMove this field's shape toward the reference (list vs prose share, headings, markers, dialogue share, sentence length${key === 'first_mes' ? ', how it ends' : ''}) wherever that keeps vivid prose vivid. The LENGTH still follows "How much to change", not the reference length.` : '',
        src.samples && !fs?.skeleton ? `[What those rules look like in the reference bot — FORMAT examples only, never copy their content]\n${truncate(src.samples, 1500)}` : '',
        `How much to change: ${L.rule}`,
        fieldRule,
        key === 'description' ? (userAsked(charData) ? BUILD_ALIVE_RULE : withoutUser(BUILD_ALIVE_RULE)) : '',
        USER_EDIT_RULE,
        'HARD RULES:',
        '- This character stays THIS character: keep every canon fact, name, relationship, first-person pronoun, dialect, catchphrase, speech level and way of addressing others exactly as in the original. Borrow only FORMAT and TECHNIQUE from the style — never the reference character\'s personality, lines, habits or setting.',
        '- Do not invent new canon facts. You may add HOW-TO-SHOW cues, beats, triggers and hooks built from facts in the card or in [Facts about this character].',
        '- First plan in <map>: for each fun device, what plays that role for THIS character (name the fact it comes from), or "안 맞음". Then write so that those reactions are really on the page. Copying only the layout is a failure: a tidy but interchangeable text is worse than the original.',
        '- Keep the SAME language as the original. Keep every macro exactly ({{char}}, {{user}}, <START>).',
        '- Keep existing fun elements; never flatten vivid prose into dry lists.',
        funGuard(charData, { style: false }),
        NO_SHIP_RULE,
        'Output format (no markdown fences):',
        '<map>',
        '- 장치 → 이 캐릭터에서는 이렇게 (근거) — in Korean, at most 8 lines',
        '</map>',
        '<rewritten>',
        'the full new text of this field',
        '</rewritten>',
        '<changes>',
        '- one line per change and which style rule it follows (in Korean)',
        '</changes>',
    ].filter(Boolean).join('\n');
    const prompt = [
        context ? `[Rest of this card — context only, do NOT output]\n${truncate(context, 6000)}` : '',
        material,
        `[${label} — rewrite this]\n${text}`,
    ].filter(Boolean).join('\n\n');
    const raw = await requestTagged({ system: withCustom(system, 'diet'), prompt, maxTokens: Math.round(inTok * 3) + 4500, lastTag: 'rewritten', isCut: (x) => !/<\/rewritten>/i.test(stripReasoning(String(x || ''))), label: `🪄 ${label}` });
    const rewritten = pickTag(raw, 'rewritten');
    if (!rewritten) throw new Error('고친 결과가 비어 있어요');
    return { rewritten, map: tagLines(raw, 'map'), changes: tagLines(raw, 'changes'), before: inTok, after: await countTokens(rewritten) };
}

function renderRestyleResults() {
    const el = $id('restyle_results');
    if (!el) return;
    const keys = Object.keys(restyleResults);
    if (!keys.length) { el.innerHTML = ''; return; }
    el.innerHTML = keys.map(k => {
        const r = restyleResults[k];
        if (r.error) return `<section class="bt-card bt-card-warn">${cardHead('', escapeHtml(r.label), `실패: ${escapeHtml(r.error)}`)}</section>`;
        const d = r.after - r.before;
        return `<section class="bt-card">
            <div class="bt-diet-head"><h4>${ico('wand-magic-sparkles')} ${escapeHtml(r.label)}</h4><span class="bt-diet-tok">${r.before.toLocaleString()} → <b>${r.after.toLocaleString()}</b> 토큰 <span class="bt-delta ${d <= 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</span></span></div>
            ${r.map?.length ? `<div class="bt-restyle-changes"><span>재미 장치를 이 캐릭터로 옮긴 것</span>${renderList(r.map)}</div>` : ''}
            ${r.changes?.length ? `<div class="bt-restyle-changes"><span>바뀐 점</span>${renderList(r.changes)}</div>` : ''}
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>원래 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(r.original)}</pre></details>
            ${k === 'description' ? trialHtml(r.trial) : ''}
            <h5 class="bt-restyle-outhead">${r.trial?.useFixed ? '장면 시험으로 한 번 더 고친 글' : '고친 글'}</h5>
            <pre class="bt-paste bt-diet-out">${escapeHtml(r.rewritten)}</pre>
            <div class="bt-actions bt-actions-end">
                <button type="button" class="bt-btn bt-btn-sm bt-restyle-copy" data-key="${k}">${ico('copy')}<span>복사</span></button>
                <button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-restyle-apply" data-key="${k}">${ico('file-import')}<span>적용</span></button>
            </div>
            ${k === 'description' ? trialIntroHtml('restyle', !!r.trial) : ''}
        </section>`;
    }).join('') + '<p class="bt-note">적용한 뒤 <b>수정 전·후 비교</b>로 실제 롤플이 더 재밌어졌는지 확인해 보세요.</p>';
    bindTrialIntro(el, 'restyle');
    el.querySelector('[data-act="replay"]')?.addEventListener('click', () => runTrial('restyle', { replay: true }));
    el.querySelector('[data-act="trialback"]')?.addEventListener('click', () => { const r = restyleResults.description; [r.rewritten, r.trial.other] = [r.trial.other, r.rewritten]; [r.after, r.trial.otherTok] = [r.trial.otherTok, r.after]; r.trial.useFixed = !r.trial.useFixed; renderRestyleResults(); });
    el.querySelectorAll('.bt-restyle-copy').forEach(b => b.addEventListener('click', () => copyText(restyleResults[b.dataset.key]?.rewritten || '')));
    el.querySelectorAll('.bt-restyle-apply').forEach(b => b.addEventListener('click', async () => {
        const r = restyleResults[b.dataset.key];
        if (!r) return;
        if (getCurrentCharacter()?.avatar !== restyleAvatar) { toastr.warning('다른 캐릭터의 결과라서 넣지 않았어요'); return; }
        const ok = await applyReplace({ kind: 'field', field: b.dataset.key, label: r.label }, r.rewritten, { tag: '스타일 수정' });
        if (ok) { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; runDoctorLocal(true); refreshDietList(); }
    }));
}

async function runRestyle() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const src = restyleSource();
    if (!src) { toastr.warning('먼저 재미 분석에서 기준 스타일을 저장해 주세요'); return; }
    const keys = [...document.querySelectorAll('#bt_restyle_fields input:checked')].map(x => x.value);
    if (!keys.length) { toastr.warning('고칠 칸을 골라주세요'); return; }
    const level = $id('restyle_level').value;
    const charData = await loadCharData(char);
    const all = RESTYLE_FIELDS.map(([k, label]) => ({ k, label, text: rawCardValue(char, k) }));
    const material = characterMaterial(charData);
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    restyleResults = {};
    restyleAvatar = char.avatar;
    try {
        const picked = all.filter(f => keys.includes(f.k));
        for (const [i, f] of picked.entries()) {
            if (stopRequested || restyleAvatar !== char.avatar) break;
            if (!f.text.trim()) { restyleResults[f.k] = { label: f.label, error: '비어 있는 칸이에요' }; renderRestyleResults(); continue; }
            const context = all.filter(x => x.k !== f.k && x.text.trim()).map(x => `### ${x.label}\n${truncate(x.text, 1500)}`).join('\n\n');
            try {
                const r = await withTimer(`🪄 (${i + 1}/${picked.length}) ${f.label} 기준 스타일로 고치는 중…`, restyleText({ key: f.k, label: f.label, text: f.text, level, src, charData, context, material }));
                if (restyleAvatar !== char.avatar) break;
                restyleResults[f.k] = { ...r, label: f.label, original: f.text };
            } catch (e) {
                if (restyleAvatar !== char.avatar) break;
                if (e.message === '중단됨') break;
                restyleResults[f.k] = { label: f.label, error: e.message };
            }
            renderRestyleResults();
        }
        if (restyleAvatar !== char.avatar) { setStatus('캐릭터가 바뀌어서 고치기 결과를 버렸어요'); return; }
        const done = Object.values(restyleResults).filter(r => !r.error).length;
        if (stopRequested) { setStatus(`⏹ 기준 스타일로 고치기를 중단했어요${done ? ` (${done}칸은 끝났어요)` : ''}`); return; }
        if (!done) { setStatus('❌ 기준 스타일로 고치기 실패 — 아래 이유를 확인해 주세요'); scrollPanelTo($id('restyle_results')); return; }
        setStatus('✅ 기준 스타일로 고치기 완료 — 확인 후 적용하세요');
        toastr.success('기준 스타일로 고친 결과가 나왔어요. 확인 후 적용하세요.');
        setMinimized(false);
        scrollPanelTo($id('restyle_results'));
    } finally {
        running = false;
        updateRunState();
    }
}

function bindRestyleUI() {
    $id('restyle_run')?.addEventListener('click', runRestyle);
    $id('restyle_level').value = 'normal'; // v4.17.0: 'light' only adds cues, so a flat card stayed flat
    renderRestyleSource();
}


