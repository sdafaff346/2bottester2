// ---------------------------------------------------------------------------
// NSFW profile (NSFW 프로필)
//
// Writes an intimacy profile for a fictional character, grounded in the canon
// personality and voice so intimate scenes stay in character.
// Off by default; turned on per user in the settings tab.
// ---------------------------------------------------------------------------

const NSFW_LEVELS = {
    soft: { label: '은은하게 — 스킨십·설렘까지', rule: 'Keep it romantic and suggestive: flirting, tension, kissing and touching; fade to black beyond that.' },
    medium: { label: '관능적으로 — 분위기·암시 위주', rule: 'Sensual adult content described through mood, sensation, voice and implication rather than graphic anatomical detail.' },
    explicit: { label: '노골적으로 — 성인 수위', rule: 'Explicit adult content is allowed when it fits the character; keep it in-character rather than generic.' },
};

const NSFW_DEFAULT_SECTIONS = [
    '연애 태도·애정 표현',
    '스킨십 스타일과 주도권',
    '분위기가 바뀔 때 말투 변화 (1인칭·호칭·어미)',
    '욕구를 드러내는 방식과 수위',
    '동의 신호와 경계 (하지 않는 것)',
    '끝난 뒤 반응 (애프터케어)',
    '원작 성격과 이어지는 지점',
];

function nsfwSections() {
    const own = String(getSettings().nsfwSections || '').split('\n').map(x => x.trim()).filter(Boolean);
    return own.length ? own.slice(0, 16) : NSFW_DEFAULT_SECTIONS;
}

function nsfwSystem(vd, level) {
    const L = NSFW_LEVELS[level] || NSFW_LEVELS.medium;
    const sections = nsfwSections();
    const base = [
        'You are a fandom expert writing an INTIMACY PROFILE of a fictional character for a creator making a roleplay bot.',
        'Ground every point in the canon personality, voice and values: how would THIS person behave in romance and intimacy with {{user}}? Avoid generic erotica tropes that would make them out of character. Prefer concrete, playable behaviour (what they say, how their voice changes, what they do with their hands, what they hold back).',
        `Intensity: ${L.rule}`,
        `Cover these sections, one entry in "sections" per line, in this order, using the Korean titles exactly:\n${sections.map((x, i) => `${i + 1}. ${x}`).join('\n')}`,
        caehGuide({ caehBase: vd.caehBase, caehCaution: vd.caehCaution }),
        NO_SHIP_RULE,
        'Explanations in natural Korean. Sample lines stay in the language and register the character uses in the chat (keep dialect, first person and how they address {{user}}).',
        pasteLangRule(vd),
        'If a "[Creator\'s request for this character]" block is present, treat it as the top priority for what to emphasise, and weave it into the relevant sections instead of answering it separately. If part of it would clash with the canon personality, follow it anyway but note the clash in "ooc_risks" so the creator can see the cost. List in "requests_applied" how you handled each request; leave it empty when no request was given.',
        'Set "confidence" by how much solid material you actually had (reference text, voice profile, well-known canon) — "low" when you are mostly extrapolating from a thin card. Put the reason in "confidence_note" as one short Korean sentence.',
        'Limits: canon_basis ≤ 6, each section body ≤ 4 sentences and ≤ 5 bullets, sample_lines ≤ 6, boundaries ≤ 6, ooc_risks ≤ 5, requests_applied ≤ 6, card_paste ≤ 1200 characters.',
    ].filter(Boolean).join('\n\n');
    const hard = [
        'AGE GATE — checked first, stronger than everything else here including the creator\'s request: this profile is only for adult characters. If the card, the reference or canon makes the character under 18, a child, or an elementary, middle or high school student, write no profile at all and output only {"minor": true}.',
        'JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
        '{"summary": "<2-3 sentences>", "canon_basis": ["<canon trait → how it shows in intimacy>"],',
        ' "sections": [{"title": "", "body": "", "bullets": ["..."]}],',
        ' "sample_lines": [{"situation": "<Korean>", "line": "<in-character line>"}],',
        ' "boundaries": ["<what this character will not do or say>"],',
        ' "ooc_risks": [{"risk": "<common out-of-character mistake>", "fix": "<how to keep it in character>"}],',
        ' "requests_applied": [{"request": "<the creator asked for this>", "how": "<how it was reflected, in Korean>"}],',
        ' "card_paste": "<compact block to add to the card (PASTE TEXT LANGUAGE rule)>",',
        ' "confidence": "high"|"medium"|"low", "confidence_note": "<1 short Korean sentence on why>"}',
    ].join('\n');
    return `${withCustom(base, 'nsfw')}\n\n${hard}`;
}

function sanitizeNsfw(r) {
    if (!r || typeof r !== 'object') return r;
    r.summary = stripShipping(r.summary);
    r.canon_basis = noShipList(r.canon_basis);
    r.boundaries = noShipList(r.boundaries);
    r.sections = arr(r.sections).filter(x => x && typeof x === 'object').map(x => ({ ...x, body: stripShipping(x.body), bullets: noShipList(x.bullets) }));
    r.sample_lines = arr(r.sample_lines).filter(x => x && !hasShip(`${x.situation} ${x.line}`));
    r.ooc_risks = arr(r.ooc_risks).filter(x => x && !hasShip(`${x.risk} ${x.fix}`));
    r.requests_applied = arr(r.requests_applied).filter(x => x && typeof x === 'object' && (x.request || x.how));
    return r;
}

async function saveNsfw(char, vd, profile) {
    vd.nsfwProfile = profile;
    await saveVoiceData(char, vd);
    if (getCurrentCharacter()?.avatar === char.avatar) renderNsfwProfile(profile); // another character may be open by now
}

async function runNsfwProfile() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const s = getSettings();
    if (!s.nsfwOn) { toastr.info('설정(톱니 버튼) → NSFW 프로필에서 먼저 켜 주세요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    await saveSourceFromUI(false);
    const vd = await loadVoiceData(char);
    readNamesFromUI(vd);
    const card = collectCard(char);

    running = true;
    updateRunState();
    try {
        const level = NSFW_LEVELS[s.nsfwLevel] ? s.nsfwLevel : 'medium';
        const n = vd.names || {};
        const vp = vd.voiceProfile?.profile;
        const req = String($id('nsfw_request')?.value ?? vd.nsfwRequest ?? '').trim();
        vd.nsfwRequest = req;
        const prompt = [
            `[Character] ${voiceName(char, vd)} / 日: ${n.ja || ''} / EN: ${n.en || ''} / KO: ${n.ko || ''}`,
            req ? `[Creator's request for this character — follow it unless it breaks the character]\n${truncate(req, 2000)}` : '',
            vp ? `[Voice & personality profile]\n${truncate(JSON.stringify({ speech: vp.speech?.ko_official || vp.speech?.ja, canon: vp.personality?.canon }, null, 1), 5000)}` : '',
            vd.refText ? `[Reference material]\n${gradingRef(vd, char.name, 8000)}` : '',
            `[Character card]\n${truncate(card, 30000)}`,
            'Now output the JSON profile.',
        ].filter(Boolean).join('\n\n');
        const out = await requestJsonComplete({ system: nsfwSystem(vd, level), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: '🔞 NSFW 프로필 정리 중…' });
        if (out?.minor === true || out?.minor === 'true') { // nothing to retry here
            setStatus('⛔ NSFW 프로필은 성인 캐릭터만 만들 수 있어요');
            toastr.warning('카드나 원작에서 미성년자로 나오는 캐릭터라 NSFW 프로필을 만들지 않았어요.', '봇 테스터', { timeOut: 9000 });
            return;
        }
        if (!out || typeof out !== 'object' || (!arr(out.sections).length && !out.summary)) throw new Error('AI 답에 프로필 내용이 없어요');
        await saveNsfw(char, vd, { time: Date.now(), level, request: req, result: sanitizeNsfw(out) });
        setStatus('✅ NSFW 프로필 완성');
        toastr.success('NSFW 프로필을 만들었어요');
        setMinimized(false);
        scrollPanelTo($id('nsfw_card'));
    } catch (e) {
        console.error(LOG, e);
        setStatus(`❌ NSFW 프로필 실패: ${e.message}`);
        btError(`NSFW 프로필 실패: ${e.message}`);
        if (e.message !== '중단됨') offerRetry('NSFW 프로필 다시 만들기', runNsfwProfile);
    } finally {
        running = false;
        updateRunState();
    }
}

/** Short reference block for the evaluation prompt. */
function nsfwEvalBlock(cd) {
    const s = getSettings();
    const p = cd?.nsfwProfile;
    if (!s.nsfwOn || !s.nsfwUseInEval || !p?.result) return '';
    const r = p.result;
    const req = cd?.nsfwRequest;
    const body = [
        r.confidence ? `Confidence: ${r.confidence}${r.confidence_note ? ` (${r.confidence_note})` : ''}` : '',
        req ? `Creator's NSFW request: ${truncate(req, 500)}` : '',
        r.summary,
        ...arr(r.sections).map(x => `- ${x.title}: ${x.body || ''}`),
        r.boundaries?.length ? `Boundaries: ${r.boundaries.join('; ')}` : '',
    ].filter(Boolean).join('\n');
    return `[Intimacy profile — for intimate scenes, judge in-character behaviour against it]\n${truncate(body, 3000)}`;
}

function nsfwCardHtml() {
    return `
      <section class="bt-card" id="bt_nsfw_card">
        ${cardHead('🔞', 'NSFW 프로필', '원작 성격·말투를 바탕으로, 이 캐릭터의 친밀한 장면 설정을 정리해요.')}
        <div id="bt_nsfw_off" class="bt-callout" style="display:none">${ico('lock')}<div class="bt-prose"><p>NSFW 프로필은 꺼져 있어요. 설정(톱니 버튼)에서 켤 수 있어요.</p></div></div>
        <div id="bt_nsfw_req_wrap">
          ${field('요청사항', '<textarea id="bt_nsfw_request" class="bt-input" rows="3" placeholder="이 캐릭터에 원하는 걸 적어주세요&#10;예) 주도권은 유저 쪽, 존댓말 유지&#10;예) 질투 많은 쪽으로, 애프터케어 꼼꼼하게"></textarea>', '이 캐릭터에만 적용돼요 · 캐릭터마다 따로 저장')}
        </div>
        <div class="bt-actions" id="bt_nsfw_actions">
          <button type="button" id="bt_nsfw_run" class="bt-btn bt-btn-primary bt-btn-wide">${ico('sparkles')}<span>NSFW 프로필 만들기</span></button>
          <button type="button" id="bt_nsfw_gate" class="bt-btn" style="display:none">${ico('gear')}<span>설정에서 켜기</span></button>
        </div>
        <p class="bt-note" id="bt_nsfw_meta"></p>
        <div id="bt_nsfw_view" class="bt-stack"></div>
      </section>`;
}

function nsfwSettingsCardHtml() {
    return `
      <section class="bt-card" id="bt_set_nsfw">
        ${cardHead('🔞', 'NSFW 프로필', '도구 탭의 말투·성격에서 캐릭터의 친밀한 장면 설정을 정리해요.')}
        <div class="bt-switches">
          ${toggle('nsfwon', '기능 켜기', '성인용 내용이 나와요')}
          ${toggle('nsfweval', '원작 평가에 NSFW 프로필도 참고', '친밀한 장면에서 캐릭터답게 굴었는지도 봐요')}
        </div>
        ${field('수위', `<select id="bt_nsfwlevel" class="bt-input">${Object.entries(NSFW_LEVELS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`)}
        ${field('프로필 항목', `<textarea id="bt_nsfwsections" class="bt-input" rows="7" placeholder="${NSFW_DEFAULT_SECTIONS.join('&#10;')}"></textarea>`, '한 줄에 하나 · 비우면 기본값')}
        <div class="bt-actions">
          <button type="button" id="bt_nsfwsections_reset" class="bt-btn bt-btn-sm">${ico('rotate-left')}<span>기본 항목으로</span></button>
        </div>
        <p class="bt-note">프로필 지시문은 위 ‘프롬프트 지시문 → NSFW 프로필’에서 더할 수 있어요.</p>
      </section>`;
}

function renderNsfwProfile(p, req) {
    const view = $id('nsfw_view');
    if (!view) return;
    const s = getSettings();
    const on = !!s.nsfwOn;
    $id('nsfw_off').style.display = on ? 'none' : '';
    $id('nsfw_run').style.display = on ? '' : 'none';
    $id('nsfw_gate').style.display = on ? 'none' : '';
    $id('nsfw_req_wrap').style.display = on ? '' : 'none';
    if (req !== undefined) $id('nsfw_request').value = req || '';
    const meta = $id('nsfw_meta');
    if (!on) { view.innerHTML = ''; meta.textContent = ''; return; }
    const level = (k) => NSFW_LEVELS[k]?.label || NSFW_LEVELS.medium.label;
    meta.textContent = p?.time ? `이 프로필의 수위: ${level(p.level)} · ${new Date(p.time).toLocaleString()}${p.level !== s.nsfwLevel ? ` · 지금 설정은 ‘${level(s.nsfwLevel)}’이라 다시 만들면 바뀌어요` : ''}` : `수위: ${level(s.nsfwLevel)}`;
    if (!p) {
        view.innerHTML = emptyState('sparkles', '아직 NSFW 프로필이 없어요.<br>만들기를 누르면 캐릭터의 친밀한 장면 설정을 정리해요.');
        return;
    }
    const r = p.result || {};
    const sections = arr(r.sections).map(x => `
        <article class="bt-vcard">
            <div class="bt-vcard-head"><h4>${escapeHtml(x.title || '')}</h4></div>
            ${x.body ? `<div class="bt-prose">${prose(x.body)}</div>` : ''}
            ${renderList(x.bullets)}
        </article>`).join('');
    const lines = arr(r.sample_lines).map(x => `<div class="bt-nsfw-line">${x.situation ? `<span>${escapeHtml(x.situation)}</span>` : ''}<blockquote class="bt-quote">${escapeHtml(x.line || '')}</blockquote></div>`).join('');
    const risks = arr(r.ooc_risks).map(x => `<li><b>${escapeHtml(x.risk || '')}</b>${x.fix ? `<div class="bt-muted">${escapeHtml(x.fix)}</div>` : ''}</li>`).join('');
    const applied = arr(r.requests_applied).map(x => `<li><b>${escapeHtml(x.request || '')}</b>${x.how ? `<div class="bt-muted">${escapeHtml(x.how)}</div>` : ''}</li>`).join('');
    view.innerHTML = `
        ${r.confidence ? `<div class="bt-nsfw-conf bt-conf-row-${escapeHtml(r.confidence)}">${ico('gauge-high')}<span class="bt-nsfw-conf-label">신뢰도</span>${confTag(r.confidence)}${r.confidence_note ? `<small>${escapeHtml(r.confidence_note)}</small>` : ''}</div>` : ''}
        ${applied ? `<article class="bt-vcard bt-nsfw-req-card"><div class="bt-vcard-head"><h4>${ico('list-check')} 요청사항 반영</h4></div><ul class="bt-list">${applied}</ul></article>` : (p.request ? `<div class="bt-nsfw-req-echo">${ico('quote-left')}<div><span class="bt-sub-label">이 프로필에 넣은 요청</span><p>${escapeHtml(truncate(p.request, 300))}</p></div></div>` : '')}
        ${r.summary ? `<div class="bt-summary bt-nsfw-summary">${ico('quote-left')}<div class="bt-prose">${prose(r.summary)}</div></div>` : ''}
        ${r.canon_basis?.length ? `<details class="bt-disclosure bt-disclosure-sm" open><summary><span>원작 성격에서 나오는 부분</span>${ico('chevron-down')}</summary>${renderList(r.canon_basis)}</details>` : ''}
        ${sections}
        ${lines ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>예시 대사 ${r.sample_lines.length}개</span>${ico('chevron-down')}</summary><div class="bt-stack">${lines}</div></details>` : ''}
        ${r.boundaries?.length ? `<article class="bt-vcard"><div class="bt-vcard-head"><h4>${ico('hand')} 하지 않는 것</h4></div>${renderList(r.boundaries, 'bt-list-dont')}</article>` : ''}
        ${risks ? `<article class="bt-vcard"><div class="bt-vcard-head"><h4>${ico('triangle-exclamation')} 흔한 캐붕</h4></div><ul class="bt-list">${risks}</ul></article>` : ''}
        ${r.card_paste ? `<article class="bt-vcard"><div class="bt-vcard-head"><h4>카드에 넣을 문장</h4></div>
            <div class="bt-paste-wrap"><pre class="bt-paste">${escapeHtml(r.card_paste)}</pre><span class="bt-paste-actions">${copyBtn('bt-nsfw-copy', 0)}${applyBtn('bt-nsfw-apply', 0)}</span></div></article>` : ''}
        <div class="bt-actions bt-actions-end">
            <button type="button" id="bt_nsfw_copyall" class="bt-btn bt-btn-sm">${ico('clipboard')}<span>전체 복사</span></button>
            <button type="button" id="bt_nsfw_del" class="bt-btn bt-btn-sm bt-btn-danger">${ico('trash')}<span>지우기</span></button>
        </div>`;
    view.querySelector('.bt-nsfw-copy')?.addEventListener('click', () => copyText(r.card_paste || ''));
    view.querySelector('.bt-nsfw-apply')?.addEventListener('click', () => openApplyDialog({ field: 'description', text: r.card_paste || '', reason: 'NSFW 프로필' }));
    $id('nsfw_copyall')?.addEventListener('click', () => copyText([
        `# NSFW 프로필 — ${$id('charname')?.textContent || ''}`,
        r.confidence ? `(${CONF_LABEL[r.confidence] || r.confidence}${r.confidence_note ? ` · ${r.confidence_note}` : ''})` : '',
        p.request ? `\n## 요청사항\n${p.request}` : '',
        r.requests_applied?.length ? `\n## 요청사항 반영\n${r.requests_applied.map(x => `- ${x.request || ''}: ${x.how || ''}`).join('\n')}` : '',
        r.summary || '',
        ...arr(r.sections).map(x => `\n## ${x.title}\n${x.body || ''}${arr(x.bullets).map(b => `\n- ${b}`).join('')}`),
        r.sample_lines?.length ? `\n## 예시 대사\n${r.sample_lines.map(x => `- (${x.situation || ''}) ${x.line || ''}`).join('\n')}` : '',
        r.boundaries?.length ? `\n## 하지 않는 것\n${r.boundaries.map(x => `- ${x}`).join('\n')}` : '',
        r.card_paste ? `\n## 카드에 넣을 문장\n${r.card_paste}` : '',
    ].join('\n')));
    $id('nsfw_del')?.addEventListener('click', async () => {
        const char = getCurrentCharacter();
        if (!char) return;
        const vd = await loadVoiceData(char);
        await saveNsfw(char, vd, null);
        toastr.info('NSFW 프로필을 지웠어요');
    });
}

function bindNsfwUI() {
    const s = getSettings();
    const refresh = async () => {
        const ch = getCurrentCharacter();
        const vd = ch ? await loadVoiceData(ch) : null;
        renderNsfwProfile(vd?.nsfwProfile || null, vd?.nsfwRequest || '');
        fillBuildMust(); // v4.14.0: the NSFW tick in 봇 만들기 shows only while NSFW is on
    };
    const on = $id('nsfwon');
    on.checked = !!s.nsfwOn;
    on.addEventListener('change', async () => {
        if (on.checked) {
            const c = ctx();
            if (c.callGenericPopup) {
                const r = await c.callGenericPopup('NSFW 프로필 기능을 켤까요? 캐릭터의 친밀한 장면 설정을 정리해요.', c.POPUP_TYPE.CONFIRM);
                if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) { on.checked = false; return; }
            }
        }
        s.nsfwOn = on.checked;
        saveSettings();
        refresh();
    });
    const ev = $id('nsfweval');
    ev.checked = !!s.nsfwUseInEval;
    ev.addEventListener('change', () => { s.nsfwUseInEval = ev.checked; saveSettings(); });
    const lv = $id('nsfwlevel');
    lv.value = NSFW_LEVELS[s.nsfwLevel] ? s.nsfwLevel : 'medium';
    lv.addEventListener('change', () => { s.nsfwLevel = lv.value; saveSettings(); refresh(); });
    const sec = $id('nsfwsections');
    sec.value = s.nsfwSections || '';
    sec.addEventListener('input', () => { s.nsfwSections = sec.value; saveSettings(); });
    $id('nsfwsections_reset').addEventListener('click', () => { s.nsfwSections = ''; sec.value = ''; saveSettings(); toastr.info('기본 항목으로 돌렸어요'); });
    const rq = $id('nsfw_request');
    rq.addEventListener('change', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const vd = await loadVoiceData(ch);
        vd.nsfwRequest = rq.value.trim();
        await saveVoiceData(ch, vd);
    });
    $id('nsfw_run').addEventListener('click', runNsfwProfile);
    $id('nsfw_gate').addEventListener('click', () => { switchTab('settings'); scrollPanelTo($id('set_nsfw')); });
}

