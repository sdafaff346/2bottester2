// ---------------------------------------------------------------------------
// Fun analysis (재미 분석): why a card plays well, what must be protected
// ---------------------------------------------------------------------------

const ENGINE_STRENGTH = { strong: '강함', ok: '있음', weak: '약함', missing: '없음' };

async function runFunAnalysis() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const s = getSettings();
    running = true;
    updateRunState();
    try {
        const stats = await analyzeTokens(char);
        const greetings = [char.first_mes || char.data?.first_mes || '', ...arr(char.data?.alternate_greetings)].filter(Boolean);
        const lore = stats.lore.filter(e => e.enabled).slice(0, 30)
            .map(e => `- ${e.constant ? '[constant]' : `[keys: ${e.keys.slice(0, 4).join(', ')}]`} ${e.name}: ${truncate(e.content.replace(/\s+/g, ' '), e.constant ? 900 : 300)}`).join('\n');
        const cdDir = await loadCharData(char);
        const shapes = await measureCardShape(char).catch(() => ({})); // counting only; never blocks the analysis
        const system = [
            'You are a veteran roleplay-bot designer. The creator says this bot is genuinely FUN to roleplay with. Analyze WHY, at the level of format and technique, so the fun can be protected and reused.',
            caehGuide(cdDir),
            changeDiscipline(cdDir),
            FUN_PRINCIPLES,
            pasteLangRule(cdDir),
            'Find the concrete fun engines in THIS card (quote them), rate each, list what must never be cut, and suggest a few additions that would make it even more fun without flattening anything.',
            'style_summary: write the creator\'s "fun formula" as 6-10 short, reusable rules (in Korean) that could guide edits to OTHER bots by the same creator.',
            'style_fields: for each field that has text, 2-5 short Korean rules about how THAT field is built (layout and order, list vs prose, length of each part, how lines and actions are written, how it ends), plus "skeleton": that field\'s layout with every piece of content replaced by a Korean placeholder in brackets (e.g. [외모 2줄], [말버릇이 드러나는 대사], [{{user}}가 반응할 거리]), at most 600 characters, keeping headings, markers, macros and line structure. A field with no text gets {"rules": [], "skeleton": ""}. Field keys: description, personality, scenario, first_mes (the first greeting), mes_example (example dialogues), char_note (Character\'s Note).',
            'CONTENT-FREE: style_summary and style_fields must describe FORMAT and TECHNIQUE only, so they can guide a DIFFERENT character. Never write this character\'s name, personality traits (e.g. tsundere, cold, shy), relationships, catchphrases, lines, setting, world terms or plot; write "캐릭터"/{{char}} and {{user}} instead. Bad: "츤데레라서 말과 행동이 반대다". Good: "말과 행동이 어긋나는 갭을 행동 묘사로 보여 준다".',
            'Everything human-readable in natural Korean; quotes of the card stay exactly as written; paste follows PASTE TEXT LANGUAGE.',
            NO_SHIP_RULE,
            'Limits: engines ≤ 10, protect ≤ 12, improve ≤ 5. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            '{"fun": <0-100>, "summary": "<3-4 sentences: why this bot is fun>",',
            ' "engines": [{"name": "<연출 지시|모드 전환 비트|단계별 에스컬레이션|언어별 말투 설계|대체 행동이 붙은 금지문|관계·호칭 시스템|반복 개그|시그니처 대사|서브텍스트·갭|장면 훅(첫 메시지)|희소성|기타>", "strength": "strong"|"ok"|"weak"|"missing", "evidence": "<카드 인용>", "why": "<왜 재밌게 만드는지>"}],',
            ' "protect": [{"what": "<element to protect>", "where": "<field / lorebook entry>", "quote": "<short quote>"}],',
            ` "improve": [{"idea": "", "why": "", "where": "description|first_mes|mes_example|lorebook|personality|scenario", "paste": "<ready-to-paste text (PASTE TEXT LANGUAGE rule)>", ${FUN_IMPACT_DOC}}],`,
            ' "style_summary": "<fun formula, 6-10 lines, content-free>",',
            ' "style_fields": {"description": {"rules": ["<rule>"], "skeleton": "<layout with [placeholders]>"}, "personality": {…}, "scenario": {…}, "first_mes": {…}, "mes_example": {…}, "char_note": {…}}}',
        ].join('\n');
        const prompt = [
            `[Character card]\n${truncate(stats.rows.filter(r => r.key !== 'firstMessage').map(r => `### ${r.label}\n${r.text}`).join('\n\n'), 12000)}`,
            `[Greetings: ${greetings.length}]\n${greetings.slice(0, 4).map((g, i) => `--- ${i + 1}\n${truncate(g, 1400)}`).join('\n')}`,
            lore ? `[Lorebook]\n${lore}` : '',
            Object.keys(shapes).length ? `[Measured shape of each field (counted locally)]\n${Object.entries(shapes).map(([k, m]) => `- ${k}: ${shapeText(m, true)}`).join('\n')}` : '',
            'Now output the JSON analysis.',
        ].filter(Boolean).join('\n\n');
        const result = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🎭 이 봇이 왜 재밌는지 분석 중…' });
        const cd = await loadCharData(char);
        cd.funProfile = { time: Date.now(), result, protect: arr(result.protect).filter(p => p && p.what) };
        await saveCharData(char, cd);
        renderFunAnalysis(cd);
        setStatus(`✅ 재미 분석 완료 — 재미 ${pctText(result.fun)} · 보호 항목 ${cd.funProfile.protect.length}개 저장`);
        toastr.success('재미 분석 완료. 보호 항목은 이제 모든 제안·토큰 다이어트에서 지켜져요.');
        setMinimized(false);
        scrollPanelTo($id('doc_fun'));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) { $id('doc_fun').innerHTML = `<section class="bt-card bt-card-warn">${cardHead('Format error', '결과를 표로 만들지 못했어요', '한 번 더 눌러보세요.')}<pre class="bt-paste">${escapeHtml(e.raw)}</pre></section>`; }
        else { setStatus(`❌ 재미 분석 실패: ${e.message}`); btError(`재미 분석 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

/** v4.9.0: show the reference style before saving so the creator can fix or remove rules. */
async function openStyleSaveDialog(r, fp) {
    const char = getCurrentCharacter();
    const c = ctx();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return false; }
    if (!c.callGenericPopup) { btError('이 SillyTavern 버전에서는 확인 창을 열 수 없어요'); return false; }
    const shapes = await measureCardShape(char).catch(() => ({}));
    let scrubbed = 0;
    const clean = (t) => { const o = scrubStyleText(String(t ?? '').trim(), char); scrubbed += o.n; return o.text; };
    const general = clean(r.style_summary);
    const sf = r.style_fields && typeof r.style_fields === 'object' ? r.style_fields : null;
    const rows = RESTYLE_FIELDS.map(([k, label]) => {
        const f = sf?.[k] && typeof sf[k] === 'object' ? sf[k] : {};
        return { k, label, rules: arr(f.rules).map(clean).filter(Boolean), skeleton: clean(f.skeleton), shape: shapes[k] || null };
    }).filter(x => x.rules.length || x.skeleton || x.shape);
    const wrap = document.createElement('div');
    wrap.className = 'bt-apply-dialog bt-style-dialog';
    wrap.innerHTML = `
        <h3>기준 스타일 저장 전에 확인해요</h3>
        <p class="bt-apply-note">다른 봇을 고칠 때 이 규칙을 따라요. 캐릭터 이름·성격·설정 같은 내용이 섞여 있으면 지우고 형식과 기법만 남겨 주세요. 규칙은 한 줄에 하나씩 써요.${scrubbed ? ` 캐릭터·유저 이름 ${scrubbed}곳은 {{char}}·{{user}}로 바꿔 뒀어요.` : ''}</p>
        ${sf ? '' : '<p class="bt-apply-note">이 분석은 예전 방식이라 칸별 규칙이 없어요. 재미 분석을 다시 하면 칸별 규칙과 형식 뼈대가 생겨요.</p>'}
        <label>공통 재미 규칙<textarea class="bt-style-general" rows="7">${escapeHtml(general)}</textarea></label>
        ${rows.map(x => `
        <fieldset class="bt-style-field" data-key="${x.k}">
            <legend>${escapeHtml(x.label)}</legend>
            <p class="bt-style-shape">${x.shape ? escapeHtml(shapeText(x.shape)) : '이 봇에서는 비어 있는 칸이에요.'}</p>
            <label>규칙 <small>한 줄에 하나</small><textarea class="bt-style-rules" rows="3">${escapeHtml(x.rules.join('\n'))}</textarea></label>
            <label>형식 뼈대 <small>내용 없이 배치만</small><textarea class="bt-style-skel" rows="4">${escapeHtml(x.skeleton)}</textarea></label>
        </fieldset>`).join('')}`;
    const res = await c.callGenericPopup(wrap, c.POPUP_TYPE.CONFIRM, '', { okButton: '저장', cancelButton: '취소', wide: true, allowVerticalScrolling: true });
    if (res !== c.POPUP_RESULT.AFFIRMATIVE && res !== true && res !== 1) return false;
    const gen = wrap.querySelector('.bt-style-general').value.trim();
    if (!gen) { toastr.warning('공통 재미 규칙이 비어 있어서 저장하지 않았어요'); return false; }
    const fields = {};
    wrap.querySelectorAll('.bt-style-field').forEach(fs => {
        const k = fs.dataset.key;
        const rules = fs.querySelector('.bt-style-rules').value.split('\n').map(x => x.replace(/^\s*[-*•·]\s*/, '').trim()).filter(Boolean).slice(0, 8);
        const skeleton = truncate(fs.querySelector('.bt-style-skel').value.trim(), 1500);
        const shape = rows.find(x => x.k === k)?.shape || null;
        if (rules.length || skeleton || shape) fields[k] = { rules, skeleton, shape };
    });
    const s = getSettings();
    const name = char.name || '';
    s.funReference = `(${name} 기준)\n${gen}`;
    s.funReferenceStyle = { name, time: Date.now(), fields };
    // old analyses have no skeletons: keep the quoted samples as format examples, as before
    s.funReferenceSamples = Object.values(fields).some(f => f.skeleton) ? '' : arr(fp?.protect).filter(p => p.quote).slice(0, 10).map(p => `- ${p.what}: ${p.quote}`).join('\n');
    saveSettings();
    return true;
}

function renderFunAnalysis(data) {
    const el = $id('doc_fun');
    if (!el) return;
    const fp = data?.funProfile;
    const r = fp?.result;
    const refSaved = !!getSettings().funReference;
    if (!r) { el.innerHTML = refSaved ? `<p class="bt-note bt-fun-ref">${ico('star')} 기준 재미 스타일이 저장돼 있어요. 모든 제안이 그 스타일을 따라요.</p>` : ''; return; }
    const fun = Math.max(0, Math.min(100, Number(r.fun) || 0));
    const order = { strong: 0, ok: 1, weak: 2, missing: 3 };
    const engines = [...arr(r.engines)].sort((a, b) => (order[a.strength] ?? 4) - (order[b.strength] ?? 4)).map(e => `
        <article class="bt-engine bt-engine-${escapeHtml(e.strength || 'ok')}">
            <div class="bt-issue-head"><span class="bt-tag bt-eng-${escapeHtml(e.strength || 'ok')}">${ENGINE_STRENGTH[e.strength] || e.strength || ''}</span><span class="bt-issue-cat">${escapeHtml(e.name || '')}</span></div>
            ${e.evidence ? `<blockquote class="bt-quote">${escapeHtml(e.evidence)}</blockquote>` : ''}
            ${e.why ? `<div class="bt-prose bt-muted">${prose(e.why)}</div>` : ''}
        </article>`).join('');
    const protect = arr(fp.protect).map(p => `<li><b>${escapeHtml(p.what)}</b>${p.where ? ` <span class="bt-muted">· ${escapeHtml(p.where)}</span>` : ''}${p.quote ? `<div class="bt-quote">${escapeHtml(p.quote)}</div>` : ''}</li>`).join('');
    const improve = arr(r.improve).map((x, i) => `
        <article class="bt-sugg">
            <div class="bt-sugg-head"><span class="bt-tag">${escapeHtml(FIELD_LABEL[x.where] || x.where || '')}</span>${funBadge(x.fun_impact || '+', x.fun_note)}${contBadge(x.continuity)}
                <span class="bt-sugg-btns">${copyBtn('bt-funcopy', i)}${applyBtn('bt-funapply', i)}</span></div>
            <div class="bt-fixwhat" style="margin-top:6px">${escapeHtml(x.idea || '')}</div>
            ${x.why ? `<div class="bt-prose bt-muted">${prose(x.why)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre>` : ''}
        </article>`).join('');
    el.innerHTML = `
        <section class="bt-card bt-hero">
            ${ringHtml(fun)}
            <div class="bt-hero-meta">
                <span class="bt-eyebrow">재미 분석</span>
                <h3>재미 분석</h3>
                <div class="bt-hero-sub"><span>${escapeHtml(new Date(fp.time).toLocaleString())}</span></div>
            </div>
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('masks-theater')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${engines ? `<section class="bt-card">${cardHead('Fun engines', '재미를 만드는 장치', '이 카드에서 롤플을 재밌게 만드는 형식이에요.')}<div class="bt-stack">${engines}</div></section>` : ''}
        ${protect ? `<section class="bt-card bt-card-accent">${cardHead('Protected', '지켜야 할 부분', '이 항목들은 이제 수정 제안·토큰 다이어트에서 지우거나 줄이지 않아요.')}<ul class="bt-list bt-protect">${protect}</ul></section>` : ''}
        ${improve ? `<section class="bt-card">${cardHead('Level up', '더 재밌게 만들기')}<div class="bt-stack">${improve}</div></section>` : ''}
        ${r.style_summary ? `<section class="bt-card">${cardHead('Formula', '이 봇의 재미 공식', '저장하면 다른 봇을 평가·수정할 때도 이 스타일을 기준으로 제안해요.')}
            <div class="bt-prose">${prose(r.style_summary, 99)}</div>
            <div class="bt-actions">
                <button type="button" id="bt_fun_saveref" class="bt-btn bt-btn-primary">${ico('star')}<span>${refSaved ? '기준 스타일 덮어쓰기' : '기준 스타일로 저장'}</span></button>
                ${refSaved ? `<button type="button" id="bt_fun_clearref" class="bt-btn">${ico('xmark')}<span>기준 스타일 지우기</span></button>` : ''}
            </div>
        </section>` : ''}`;
    el.querySelectorAll('.bt-funcopy').forEach(b => b.addEventListener('click', () => copyText(r.improve?.[Number(b.dataset.idx)]?.paste || '')));
    el.querySelectorAll('.bt-funapply').forEach(b => b.addEventListener('click', () => {
        const x = r.improve?.[Number(b.dataset.idx)];
        if (x) openApplyDialog({ field: x.where, text: x.paste || '', reason: x.idea || '' });
    }));
    $id('fun_saveref')?.addEventListener('click', async () => {
        if (!await openStyleSaveDialog(r, fp)) return;
        renderRestyleSource();
        toastr.success('기준 재미 스타일로 저장했어요. 이제 모든 봇의 제안이 이 스타일을 따라요.');
        renderFunAnalysis(data);
    });
    $id('fun_clearref')?.addEventListener('click', () => {
        getSettings().funReference = '';
        getSettings().funReferenceSamples = '';
        getSettings().funReferenceStyle = null;
        saveSettings();
        renderRestyleSource();
        toastr.info('기준 재미 스타일을 지웠어요');
        renderFunAnalysis(data);
    });
}


