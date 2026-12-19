// ---------------------------------------------------------------------------
// 봇 만들기 (v3.5, v4.14.0): write the Description from the collected material, in a FORMAT the creator
// picks — a built-in format, one they saved, or a bot from their list. Content never comes from the format.
// v4.14.0: the material is first turned into a fact sheet (reused while it stays the same).
// ---------------------------------------------------------------------------

const BUILD_LANGS = { ref: '틀과 같은 언어 (기본 틀은 한국어)', ko: '한국어', en: '영어 (토큰 절약)' };
const BUILD_LENS = { ref: '틀과 비슷하게 (기본 틀은 보통)', short: '더 짧게 (약 0.6배)', long: '더 길게 (약 1.5배)' };
const BUILD_SOURCES = [
    ['ref', '원작 자료'], ['memo', '제작자 메모'], ['caeh', '캐해 방향'], ['voice', '말투 프로필'], ['cur', '지금 Description 살리기'],
];
let buildResult = null;

/** Full character object (SillyTavern may only hold a shallow copy until the character is opened). */
async function fullCharacter(avatar) {
    const local = (ctx().characters || []).find(x => x?.avatar === avatar);
    if (local && !local.shallow && (local.description ?? local.data?.description) !== undefined) return local;
    try {
        const res = await fetch('/api/characters/get', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar_url: avatar }) });
        if (res.ok) return await res.json();
    } catch (e) { console.warn(LOG, 'reference character fetch failed', e); }
    return local || null;
}

function describeFormat(text) {
    const t = String(text || '');
    const lines = t.split('\n').filter(l => l.trim());
    const tags = [];
    if (/^\s*#{1,4}\s/m.test(t)) tags.push('# 제목');
    if (/^\s*\[[^\]\n]{2,40}\]\s*$/m.test(t) || /^\s*\[[^\]\n]{2,40}:/m.test(t)) tags.push('[대괄호] 구역');
    if (/\+\s*"[^"]+"/.test(t) || /\w+\("[^"]+"/.test(t)) tags.push('W++ 표기');
    if (/^\s*<[a-z_]+>/mi.test(t)) tags.push('<태그>');
    if (/^\s*[-*•]\s/m.test(t)) tags.push('목록');
    if (/^\s*[\w가-힣 ]{1,20}:\s/m.test(t)) tags.push('항목: 값');
    const longParas = lines.filter(l => l.length > 140).length;
    if (longParas >= 2) tags.push('문단');
    const lang = hangulRatio(t) > 0.5 ? '한국어' : /[ぁ-ゟ゠-ヿ]/.test(t) ? '일본어' : '영어';
    return { tags, lang, lines: lines.length };
}

function buildCardHtml() {
    const must = Object.entries(BUILD_MUST).map(([k, m]) => `<label class="bt-fixcheck"><input type="checkbox" value="${k}"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${m.label}</span></label>`).join('');
    return `
      <section class="bt-card" id="bt_build_card">
        ${cardHead('Build', '봇 만들기 · Description 쓰기', '모아 둔 자료로 Description을 써 줘요. 먼저 자료를 <b>사실표</b>로 정리하고(원작/추측/빈칸), 고른 <b>틀</b>에 맞춰 써요. 틀은 형식만 따라 하고, 내용은 전부 이 캐릭터 자료에서 가져와요.')}
        ${field('틀', `<input id="bt_build_filter" class="bt-input bt-build-filter" type="search" placeholder="내 봇 이름으로 찾기">
            <select id="bt_build_ref" class="bt-input"></select>`, '형식만 따라 해요')}
        <div id="bt_build_refinfo" class="bt-build-refinfo"></div>
        <details class="bt-disclosure bt-disclosure-sm" id="bt_build_mywrap"><summary><span>내 틀 저장하기</span>${ico('chevron-down')}</summary>
          <div class="bt-stack">
            <input id="bt_build_myname" class="bt-input" type="text" maxlength="40" placeholder="틀 이름 (예: 내 규칙형)">
            <textarea id="bt_build_mytext" class="bt-input" rows="5" placeholder="마음에 드는 Description을 통째로 붙여넣어요. 형식(제목·순서·표기법·문장 길이)만 따라 하고 내용은 쓰지 않아요."></textarea>
            <div class="bt-actions bt-actions-end"><button type="button" id="bt_build_mysave" class="bt-btn bt-btn-sm">${ico('floppy-disk')}<span>틀 저장</span></button></div>
            <p class="bt-note">이 브라우저의 설정에만 저장돼요. 카드나 저장소로는 안 가요.</p>
          </div>
        </details>
        <div class="bt-field"><span class="bt-field-label">넣을 자료</span>
          <div class="bt-build-sources" id="bt_build_sources">${BUILD_SOURCES.map(([k, l]) => `<label class="bt-fixcheck"><input type="checkbox" value="${k}"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>${l} <small class="bt-build-src-n" data-k="${k}"></small></span></label>`).join('')}</div>
        </div>
        <div class="bt-field"><span class="bt-field-label">꼭 넣을 구역</span>
          <div class="bt-build-sources" id="bt_build_must">${must}<label class="bt-fixcheck" id="bt_build_nsfwwrap"><input type="checkbox" id="bt_build_nsfw"><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span><span>NSFW 구역 <small id="bt_build_nsfwnote"></small></span></label></div>
        </div>
        <div class="bt-grid2">
          ${field('언어', `<select id="bt_build_lang" class="bt-input">${Object.entries(BUILD_LANGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`)}
          ${field('길이', `<select id="bt_build_len" class="bt-input">${Object.entries(BUILD_LENS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`)}
        </div>
        ${field('추가 요청', '<textarea id="bt_build_req" class="bt-input" rows="2" placeholder="예) 말투 부분을 자세히 / 현대 AU 기준으로 / 외모는 짧게"></textarea>', '선택')}
        <div class="bt-actions">
          <button type="button" id="bt_build_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('pen-nib')}<span>Description 만들기</span></button>
        </div>
        <p class="bt-note">AI는 2번 써요(사실표 1번 + 쓰기 1번). 자료가 그대로면 다시 만들 때는 저장된 사실표를 써서 1번만 불러요. 만든 결과는 바로 넣지 않고 먼저 보여줘요. 넣을 때 원래 Description은 백업돼서 <b>도구 → 적용 기록</b>에서 되돌릴 수 있어요.</p>
      </section>
      <div id="bt_build_result" class="bt-result"></div>`;
}

async function renderBuildRef() {
    const sel = $id('build_ref');
    const info = $id('build_refinfo');
    if (!sel || !info) return;
    const v = sel.value;
    const k = buildRefKind(v);
    if (k.kind === 'tpl') {
        const t = BUILD_TEMPLATES[k.id];
        info.innerHTML = `<p class="bt-note">${escapeHtml(t.hint)}</p>`;
        return;
    }
    if (k.kind === 'my') {
        const t = myTemplates().find(x => x.id === k.id);
        if (!t) { info.innerHTML = `<p class="bt-apply-warn">${ico('triangle-exclamation')} 저장한 틀을 찾을 수 없어요. 다른 틀을 골라 주세요.</p>`; return; }
        const f = describeFormat(t.text);
        info.innerHTML = `
            <div class="bt-build-reftags"><span class="bt-tag">${t.text.length.toLocaleString()}자</span><span class="bt-tag">${f.lang}</span>${f.tags.map(x => `<span class="bt-tag">${escapeHtml(x)}</span>`).join('')}</div>
            <details class="bt-disclosure bt-disclosure-sm"><summary><span>틀 내용 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(truncate(t.text, 4000))}</pre></details>
            <div class="bt-actions bt-actions-end"><button type="button" id="bt_build_mydel" class="bt-btn bt-btn-sm bt-btn-danger">${ico('trash')}<span>이 틀 지우기</span></button></div>`;
        $id('build_mydel')?.addEventListener('click', () => deleteMyTemplate(k.id));
        return;
    }
    info.innerHTML = `<p class="bt-note">${ico('spinner')} 불러오는 중…</p>`;
    const ref = await fullCharacter(v);
    if (sel.value !== v) return;
    const desc = String(ref?.description ?? ref?.data?.description ?? '');
    if (!desc.trim()) { info.innerHTML = `<p class="bt-apply-warn">${ico('triangle-exclamation')} 이 봇은 Description이 비어 있어요. 다른 틀을 골라 주세요.</p>`; return; }
    const tok = await countTokens(desc).catch(() => 0);
    if (sel.value !== v) return;
    const f = describeFormat(desc);
    info.innerHTML = `
        <div class="bt-build-reftags"><span class="bt-tag">${tok ? `${tok.toLocaleString()} 토큰` : `${desc.length.toLocaleString()}자`}</span><span class="bt-tag">${f.lang}</span>${f.tags.map(x => `<span class="bt-tag">${escapeHtml(x)}</span>`).join('')}</div>
        <details class="bt-disclosure bt-disclosure-sm"><summary><span>참고 봇 Description 보기</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(truncate(desc, 4000))}</pre></details>`;
}

function fillBuildRefOptions() {
    const sel = $id('build_ref');
    if (!sel) return;
    const s = getSettings();
    const char = getCurrentCharacter();
    const q = ($id('build_filter')?.value || '').trim().toLowerCase();
    const bots = (ctx().characters || []).filter(x => x && x.avatar && x.avatar !== char?.avatar)
        .filter(x => !q || String(x.name || '').toLowerCase().includes(q))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    const mine = myTemplates();
    const keep = sel.value || s.buildRef || 'tpl:profile';
    sel.innerHTML = `<optgroup label="기본 틀">${Object.entries(BUILD_TEMPLATES).map(([k, t]) => `<option value="tpl:${k}">${escapeHtml(t.label)}</option>`).join('')}</optgroup>
        ${mine.length ? `<optgroup label="내 틀">${mine.map(t => `<option value="my:${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('')}</optgroup>` : ''}
        ${bots.length ? `<optgroup label="내 봇의 Description">${bots.map(x => `<option value="${escapeHtml(x.avatar)}">${escapeHtml(x.name)}</option>`).join('')}</optgroup>` : ''}`;
    const values = [...sel.options].map(o => o.value);
    const want = keep === '' ? 'tpl:profile' : keep;
    if (q && bots.length && !values.includes(want)) sel.value = bots[0].avatar;
    else sel.value = values.includes(want) ? want : 'tpl:profile';
}

async function saveMyTemplate() {
    const name = ($id('build_myname')?.value || '').trim();
    const text = ($id('build_mytext')?.value || '').trim();
    if (!text) { toastr.warning('틀로 쓸 Description을 붙여넣어 주세요'); return; }
    if (text.length < 80) { toastr.warning('틀이 너무 짧아요. Description을 통째로 붙여넣어 주세요'); return; }
    const s = getSettings();
    const list = arr(s.buildTemplates);
    if (list.length >= 20) { toastr.warning('내 틀은 20개까지 저장할 수 있어요. 안 쓰는 틀을 지워 주세요'); return; }
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    list.push({ id, name: name || `내 틀 ${list.length + 1}`, text: truncate(text, 20000) });
    s.buildTemplates = list;
    s.buildRef = `my:${id}`;
    saveSettings();
    $id('build_myname').value = '';
    $id('build_mytext').value = '';
    $id('build_mywrap').open = false;
    fillBuildRefOptions();
    $id('build_ref').value = `my:${id}`; // the list keeps the old pick otherwise
    renderBuildRef();
    toastr.success('틀을 저장했어요');
}

async function deleteMyTemplate(id) {
    const t = myTemplates().find(x => x.id === id);
    if (!t) return;
    const c = ctx();
    if (c.callGenericPopup) {
        const r = await c.callGenericPopup(`"${escapeHtml(t.name)}" 틀을 지울까요? 되돌릴 수 없어요.`, c.POPUP_TYPE.CONFIRM);
        if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
    }
    const s = getSettings();
    s.buildTemplates = arr(s.buildTemplates).filter(x => x?.id !== id);
    if (s.buildRef === `my:${id}`) s.buildRef = 'tpl:profile';
    saveSettings();
    fillBuildRefOptions();
    renderBuildRef();
    toastr.info('틀을 지웠어요');
}

function fillBuildMust() {
    const s = getSettings();
    const must = pickedMust();
    document.querySelectorAll('#bt_build_must input[type=checkbox][value]').forEach(cb => { cb.checked = must.includes(cb.value); });
    const wrap = $id('build_nsfwwrap');
    const cb = $id('build_nsfw');
    if (!wrap || !cb) return;
    wrap.style.display = s.nsfwOn ? '' : 'none';
    cb.checked = buildNsfwOn();
}

async function fillBuildUI() {
    if (!$id('build_ref')) return;
    const s = getSettings();
    const char = getCurrentCharacter();
    fillBuildRefOptions();
    fillBuildMust();
    $id('build_lang').value = BUILD_LANGS[s.buildLang] ? s.buildLang : 'ref';
    $id('build_len').value = BUILD_LENS[s.buildLen] ? s.buildLen : 'ref';
    await refreshBuildSources({ reset: true });
    renderBuildRef();
    if (buildResult && buildResult.avatar !== char?.avatar) { buildResult = null; }
    renderBuildResult();
}

/**
 * Which material exists for this character. reset: tick everything that exists (character just loaded).
 * Otherwise (material typed or fetched meanwhile, v4.14.0) only newly available sources get ticked;
 * the creator's own ticks stay as they are.
 */
async function refreshBuildSources({ reset = false } = {}) {
    if (!$id('build_sources')) return;
    const char = getCurrentCharacter();
    const cd = char ? await loadCharData(char) : emptyCharData();
    if (char && getCurrentCharacter()?.avatar !== char.avatar) return;
    const cur = char ? (cardFieldsNow(char)?.description || '') : '';
    const has = {
        ref: String(cd.refText || '').trim().length,
        memo: String(cd.authorNote || '').trim().length,
        caeh: [cd.caehBase, cd.caehCaution, cd.anchorText].map(x => String(x || '').trim()).join('').length,
        voice: buildVoiceProfiles(cd).length,
        cur: cur.trim().length,
    };
    document.querySelectorAll('#bt_build_sources input').forEach(cb => {
        const n = has[cb.value] || 0;
        if (reset || (cb.disabled && n)) cb.checked = !!n;
        if (!n) cb.checked = false;
        cb.disabled = !n;
        cb.closest('label').classList.toggle('disabled', !n);
        const small = document.querySelector(`#bt_build_sources .bt-build-src-n[data-k="${cb.value}"]`);
        if (small) small.textContent = !n ? '· 없음' : cb.value === 'voice' ? (n > 1 ? `· ${n}명` : '') : `· ${n.toLocaleString()}자`;
    });
    const note = $id('build_nsfwnote');
    if (note) note.textContent = buildNsfwProfiles(cd).length ? '· NSFW 프로필 사용' : '· 프로필 없이 자료로';
}

function renderBuildResult() {
    const el = $id('build_result');
    if (!el) return;
    const r = buildResult;
    if (!r) { el.innerHTML = ''; return; }
    const checks = arr(r.checks);
    const bad = checks.filter(c => !c.ok).length;
    el.innerHTML = `
      <section class="bt-card bt-build-out">
        <div class="bt-diet-head"><h4>${ico('pen-nib')} 새 Description</h4><span class="bt-diet-tok">${r.before ? `${r.before.toLocaleString()} → ` : ''}<b>${r.after.toLocaleString()}</b> 토큰${r.refTok ? ` <small>(틀 ${r.refTok.toLocaleString()})</small>` : ''}</span></div>
        <p class="bt-note"><b>${escapeHtml(r.refName)}</b> 형식으로 썼어요.${r.factsReused ? ' 저장된 사실표를 다시 썼어요.' : ''}</p>
        ${checks.length ? `<div class="bt-build-checks${bad ? ' warn' : ''}"><b>${ico(bad ? 'circle-exclamation' : 'circle-check')} 자동 점검 ${bad ? `· 확인할 것 ${bad}개` : '· 모두 통과'}</b><ul>${checks.map(c => `<li class="${c.ok ? 'ok' : 'no'}">${ico(c.ok ? 'check' : 'triangle-exclamation')}<span>${escapeHtml(c.label)}${c.note ? ` <small>${escapeHtml(c.note)}</small>` : ''}</span></li>`).join('')}</ul></div>` : ''}
        ${r.format.length ? `<div class="bt-restyle-changes"><span>따라 한 형식</span>${renderList(r.format)}</div>` : ''}
        ${r.guessed.length ? `<div class="bt-build-flag warn"><b>${ico('circle-exclamation')} 자료에 없어서 AI가 아는 대로 채운 것</b>${renderList(r.guessed)}<small>원작과 맞는지 꼭 확인해 주세요.</small></div>` : ''}
        ${r.missing.length ? `<div class="bt-build-flag"><b>${ico('circle-info')} 자료가 부족해서 비워 둔 것</b>${renderList(r.missing)}</div>` : ''}
        ${r.facts ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>사실표 보기 ([자료] 원작 자료 · [지식] AI가 아는 것)</span>${ico('chevron-down')}</summary><pre class="bt-paste">${escapeHtml(r.facts)}</pre>${r.gaps.length ? `<div class="bt-build-flag"><b>자료에 없던 것</b>${renderList(r.gaps)}</div>` : ''}</details>` : ''}
        <pre class="bt-paste bt-diet-out">${escapeHtml(r.text)}</pre>
        <div class="bt-actions bt-actions-end">
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_copy">${ico('copy')}<span>복사</span></button>
          <button type="button" class="bt-btn bt-btn-sm" id="bt_build_again">${ico('rotate-right')}<span>다시 만들기</span></button>
          <button type="button" class="bt-btn bt-btn-sm bt-btn-primary" id="bt_build_apply">${ico('file-import')}<span>Description에 넣기</span></button>
        </div>
        <p class="bt-note">넣은 뒤 <b>테스트</b>를 한 번 돌려서 말투·성격이 원하는 대로 나오는지 확인해 보세요.</p>
      </section>`;
    $id('build_copy').addEventListener('click', () => copyText(r.text));
    $id('build_again').addEventListener('click', runBuild);
    $id('build_apply').addEventListener('click', async () => {
        if (r.lostNsfw) {
            const c = ctx();
            if (c.callGenericPopup) {
                const ans = await c.callGenericPopup('지금 Description에 넣어 둔 NSFW 프로필 문장이 새 Description에는 없어요. 그래도 넣을까요? (원래 Description은 백업돼요)', c.POPUP_TYPE.CONFIRM);
                if (ans !== c.POPUP_RESULT.AFFIRMATIVE && ans !== true && ans !== 1) return;
            }
        }
        const ok = await applyReplace({ kind: 'field', field: 'description', label: 'Description' }, r.text, { tag: '새로 쓴', noun: '새 Description', note: `틀: ${r.refName} (형식만)` });
        if (ok) {
            const b = $id('build_apply');
            if (b) { b.classList.add('disabled'); b.querySelector('span').textContent = '넣었어요'; }
            fillBuildUI();
            runDoctorLocal(true);
        }
    });
}

/** Step 1: the fact sheet. Reused while the material is the same. */
async function buildFactSheet(char, blocks) {
    const key = buildFactsKey(blocks);
    const cd = await loadCharData(char);
    if (cd.buildFacts?.key === key && cd.buildFacts.text) return { ...cd.buildFacts, reused: true };
    const raw = await requestTagged({
        system: factSheetSystem(char.name),
        prompt: [`[Character: ${char.name}]`, ...blocks, 'Now write the fact sheet.'].join('\n\n'),
        maxTokens: 6000, lastTag: 'gaps', label: '📋 자료를 사실표로 정리하는 중…',
    });
    const text = pickTag(raw, 'facts');
    if (!text) throw new Error('사실표 결과가 비어 있어요');
    const facts = { key, text, gaps: tagLines(raw, 'gaps'), time: Date.now() };
    const cd2 = await loadCharData(char); // reload: keep anything the creator edited meanwhile
    cd2.buildFacts = facts;
    await saveCharData(char, cd2);
    return facts;
}

async function runBuild() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    await saveSourceFromUI(false);
    await refreshBuildSources(); // material pasted or fetched after the character was loaded
    const s = getSettings();
    const cd = await loadCharData(char);
    const picked = [...document.querySelectorAll('#bt_build_sources input:checked')].map(x => x.value);
    // material for the fact sheet (the current Description goes straight to the writer)
    const blocks = [];
    if (picked.includes('ref') && String(cd.refText || '').trim()) blocks.push(`[Reference material about ${char.name} — main content source]\n${truncate(cd.refText, Number(s.refMaxChars) || 15000)}`);
    if (picked.includes('memo') && String(cd.authorNote || '').trim()) blocks.push(`[Creator's note — deliberate AU / setting changes; these override canon]\n${cd.authorNote}`);
    if (timePointBlock(cd)) blocks.push(timePointBlock(cd));
    if (picked.includes('voice')) {
        for (const { who, p } of buildVoiceProfiles(cd)) blocks.push(`[Speech & personality profile made earlier${who ? ` — ${who}` : ''}]\n${truncate(JSON.stringify(p), 5000)}`);
    }
    const caeh = picked.includes('caeh') ? caehGuide(cd) : '';
    const cur = cardFieldsNow(char)?.description || '';
    const useCur = picked.includes('cur') && cur.trim();
    const hasMaterial = blocks.some(b => !b.startsWith('[Story timepoint'));
    if (!hasMaterial && !useCur && !caeh) { toastr.warning('넣을 자료가 없어요. 준비 탭에서 위키 링크를 불러오거나 원작 자료를 붙여넣어 주세요.'); return; }
    const refV = $id('build_ref').value;
    const kind = buildRefKind(refV);
    const lang = $id('build_lang').value;
    const len = $id('build_len').value;
    const req = $id('build_req').value.trim();
    const must = [...document.querySelectorAll('#bt_build_must input[type=checkbox][value]:checked')].map(x => x.value).filter(k => BUILD_MUST[k]);
    const nsfw = !!(s.nsfwOn && $id('build_nsfw')?.checked);
    s.buildRef = refV; s.buildLang = lang; s.buildLen = len; s.buildMust = must;
    if (s.nsfwOn) s.buildNsfw = nsfw;
    saveSettings();

    running = true;
    stopRequested = false;
    updateRunState();
    try {
        // the format to follow
        let fmtText = ''; let refName = ''; let refTok = 0; let skeleton = [];
        if (kind.kind === 'tpl') {
            const t = BUILD_TEMPLATES[kind.id];
            refName = `기본 틀: ${t.label.split(' — ')[0]}`;
            skeleton = t.skeleton;
        } else if (kind.kind === 'my') {
            const t = myTemplates().find(x => x.id === kind.id);
            if (!t) throw new Error('저장한 틀을 찾을 수 없어요');
            fmtText = t.text; refName = `내 틀: ${t.name}`;
        } else {
            const ref = await fullCharacter(kind.id);
            fmtText = String(ref?.description ?? ref?.data?.description ?? '');
            refName = String(ref?.name || '참고 봇');
            if (!fmtText.trim()) throw new Error('참고 봇의 Description이 비어 있어요');
        }
        if (fmtText) refTok = await countTokens(fmtText).catch(() => 0);
        if (stopRequested) throw new Error('중단됨');

        // step 1: fact sheet (only when there is material to organize)
        let facts = null;
        if (hasMaterial) facts = await buildFactSheet(char, blocks);
        if (stopRequested) throw new Error('중단됨');

        const fmt = fmtText ? describeFormat(fmtText) : null;
        const refLang = fmt ? { 한국어: 'Korean', 일본어: 'Japanese', 영어: 'English' }[fmt.lang] : 'Korean';
        const outLang = lang === 'ko' ? 'Korean' : lang === 'en' ? 'English' : refLang;
        const origin = sourceOrigin(cd);
        const nounRule = {
            ja: 'Proper nouns (people, places, schools, teams, techniques) are written in Korean; at the FIRST mention add the Japanese original in parentheses, e.g. 무라사키바라 아츠시(紫原敦).',
            en: 'Proper nouns are written in Korean; at the FIRST mention add the English original in parentheses, e.g. 해리 포터(Harry Potter).',
            ko: 'Proper nouns in Korean.',
        }[origin] || 'Proper nouns in Korean; for a Japanese or English-language work add the original in parentheses at the first mention.';
        const targetTok = refTok
            ? Math.round(refTok * ({ ref: 1, short: 0.6, long: 1.5 }[len] || 1))
            : ({ ref: 1000, short: 600, long: 1600 }[len] || 1000) + (must.length + (nsfw ? 1 : 0)) * 120;
        const lenRule = `Aim for about ${targetTok} tokens.`;
        const lostNsfw = !nsfw && useCur && hasNsfwPaste(cur, cd);
        const nsfwProfiles = nsfw ? buildNsfwProfiles(cd) : [];
        const system = withCustom([
            'You write the Description field of a SillyTavern character card for a fan-made roleplay bot (2차 창작) about an existing character.',
            fmtText
                ? 'FORMAT: copy the FORMAT of the reference description exactly — section order and headings, markup style (brackets, W++, markdown, tags, bullets vs prose), how traits, speech, relationships and behavior are written, sentence length and density, and how {{char}}/{{user}} are used. NEVER copy its content: no names, traits, lines, settings or relationships from the reference character. If a section does not apply to this character, drop it; if the material has something important the format has no place for, put it in the closest section in the same style.'
                : `FORMAT: follow this skeleton in order. Drop a section the material cannot support instead of padding it.\n${skeleton.map(x => `- ${x}`).join('\n')}`,
            must.length ? `REQUIRED SECTIONS — add each one in the same style as the rest of the format (as its own section, or inside the closest one if the format is very compact):\n${must.map(k => `- ${BUILD_MUST[k].rule}`).join('\n')}` : '',
            nsfw ? buildNsfwRule() : BUILD_NO_NSFW_RULE,
            facts
                ? 'CONTENT: from the [Fact sheet]. Lines marked [자료] come from the material; lines marked [지식] are canon knowledge — use them, and list each one you used in <guessed>. Priority: the creator\'s intended characterization > creator\'s note (AU) > fact sheet > current description. Do not add anything that is in neither; list what is missing in <missing>.'
                : 'CONTENT: only from the material provided. Priority: the creator\'s intended characterization > creator\'s note (AU) > current description > your own knowledge of the canon. Use your own knowledge only when you are confident, and list everything you added that way in <guessed>.',
            'If a story timepoint is given, the character knows only events up to it: leave later events out.',
            'Write things the model can PLAY: how each trait shows up in a scene (a gesture, a line, a trigger), how the character talks with a few short example phrases, how they treat {{user}} by default. Prefer specific behavior over adjectives. Never decide {{user}}\'s actions, words or feelings.',
            FUN_PRINCIPLES,
            caeh,
            botTypeGuide(cd),
            NO_SHIP_RULE,
            `LANGUAGE: write the description in ${outLang}. ${nounRule}${s.pasteKeepLines !== false ? ' Example phrases inside quotes stay in the language the character speaks in the chat, so the voice and dialect survive.' : ''} ${macroNameRule()}`,
            `LENGTH: ${lenRule}`,
            'Output format (no markdown fences, Korean in the notes):',
            '<format>', '- 3-6 lines: which format elements you followed (in Korean)', '</format>',
            '<guessed>', '- one line per fact you added from canon knowledge, not from the material (in Korean); leave empty if none', '</guessed>',
            '<missing>', '- one line per section of the format you could not fill because the material lacked it (in Korean); leave empty if none', '</missing>',
            '<description>', 'the full Description text', '</description>',
        ].filter(Boolean).join('\n'), 'diet');
        const prompt = [
            fmtText ? `[Reference description — FORMAT ONLY, do not use its content]\n${truncate(fmtText, 9000)}` : '',
            `[Character to write: ${char.name}]`,
            timePointBlock(cd),
            facts ? `[Fact sheet]\n${facts.text}` : '',
            facts && picked.includes('ref') && String(cd.refText || '').trim() ? `[Reference material excerpt — for exact quotes and names]\n${truncate(cd.refText, 4000)}` : '',
            !facts ? blocks.filter(b => !b.startsWith('[Story timepoint')).join('\n\n') : '',
            facts && picked.includes('memo') && String(cd.authorNote || '').trim() ? `[Creator's note — deliberate AU / setting changes; these override canon]\n${cd.authorNote}` : '',
            useCur ? `[Current Description of this card — keep any good, specific details from it${nsfw ? '' : ' (but not sexual content)'}]\n${truncate(cur, 6000)}` : '',
            ...nsfwProfiles.map(({ who, p }) => `[Intimacy profile${who ? ` — ${who}` : ''} (made earlier with the NSFW profile tool)]\n${truncate(nsfwProfileText(p), 4000)}`),
            req ? `[Creator's extra request — follow it]\n${req}` : '',
            'Now write the output.',
        ].filter(Boolean).join('\n\n');
        const maxTokens = Math.max(6000, Math.round(targetTok * 2.5) + 2500);
        const raw = await requestTagged({ system, prompt, maxTokens, lastTag: 'description', label: '✍️ Description 쓰는 중…' });
        const text = pickTag(raw, 'description');
        if (!text) throw new Error('Description 결과가 비어 있어요');
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        const after = await countTokens(text).catch(() => 0);
        buildResult = {
            avatar: char.avatar, text, refName, refTok, lostNsfw,
            format: tagLines(raw, 'format'), guessed: tagLines(raw, 'guessed'), missing: tagLines(raw, 'missing'),
            facts: facts?.text || '', gaps: arr(facts?.gaps), factsReused: !!facts?.reused,
            before: cur.trim() ? await countTokens(cur).catch(() => 0) : 0, after,
            checks: buildChecks(text, { must, nsfw, userName: ctx().name1, targetTok, tok: after, lostNsfw }),
        };
        renderBuildResult();
        setStatus('✅ Description을 만들었어요 — 확인 후 넣어 주세요');
        toastr.success('Description을 만들었어요. 확인한 뒤 넣어 주세요.');
        setMinimized(false);
        scrollPanelTo($id('build_result'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ 봇 만들기 ${e.message === '중단됨' ? '중단' : '실패'}: ${e.message}`);
        if (e.message !== '중단됨') { offerRetry('Description 다시 만들기', runBuild); btError(`봇 만들기 실패: ${e.message}`); }
    } finally {
        running = false;
        updateRunState();
    }
}

function bindBuildUI() {
    $id('build_run')?.addEventListener('click', runBuild);
    $id('build_ref')?.addEventListener('change', () => { getSettings().buildRef = $id('build_ref').value; saveSettings(); renderBuildRef(); });
    $id('build_filter')?.addEventListener('input', () => { const before = $id('build_ref').value; fillBuildRefOptions(); if ($id('build_ref').value !== before) renderBuildRef(); });
    for (const id of ['build_lang', 'build_len']) $id(id)?.addEventListener('change', () => { const s = getSettings(); s.buildLang = $id('build_lang').value; s.buildLen = $id('build_len').value; saveSettings(); });
    $id('build_mysave')?.addEventListener('click', saveMyTemplate);
    // material typed on the same page: refresh the ticks once the creator leaves the box (it is saved then)
    for (const id of ['reftext', 'authornote', 'caehbase', 'caehcaution', 'anchor']) $id(id)?.addEventListener('change', () => setTimeout(() => refreshBuildSources(), 300));
    document.querySelectorAll('#bt_build_must input[type=checkbox][value]').forEach(cb => cb.addEventListener('change', () => {
        const s = getSettings();
        s.buildMust = [...document.querySelectorAll('#bt_build_must input[type=checkbox][value]:checked')].map(x => x.value);
        saveSettings();
    }));
    $id('build_nsfw')?.addEventListener('change', () => { const s = getSettings(); if (s.nsfwOn) { s.buildNsfw = $id('build_nsfw').checked; saveSettings(); } });
}
