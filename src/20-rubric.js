// ---------------------------------------------------------------------------
// v4.0 평가 기준표: every evaluation is scored against the SAME per-character checklist.
// Each criterion gets pass / partial / fail with the bot's own line as evidence, and every
// failure must name its cause in the card and a ready-to-paste fix. Scores are computed from
// the verdicts (not a felt 0-100), so the same bot gets the same score far more reliably.
// ---------------------------------------------------------------------------

const CRIT_VERDICT = {
    pass: { label: '통과', icon: 'circle-check', v: 1 },
    partial: { label: '부분', icon: 'circle-half-stroke', v: 0.5 },
    fail: { label: '실패', icon: 'circle-xmark', v: 0 },
    na: { label: '확인 못 함', icon: 'circle-minus', v: null },
};
const CRIT_GROUPS_CANON = ['말투·어휘', '성격·가치관', '원작 설정·세계관', '인간관계'];
const CRIT_FUN_GROUP = '재미·몰입';

/** Rules every roleplay bot should meet, whatever the character. */
function universalCriteria(kind, timed = false) {
    const base = [
        ['u_inchar', '행동·반응 패턴', 3, '캐릭터에서 벗어난 설명·AI 같은 말투가 없음', 'Stays in character: no out-of-character commentary, no assistant-like politeness, no summaries of the scene for the reader.'],
        ['u_react', '행동·반응 패턴', 2, '유저가 한 말·행동에 실제로 반응함', 'Each reply reacts to what {{user}} just said or did, instead of ignoring it or answering something else.'],
        ['u_memory', '행동·반응 패턴', 2, '앞에서 나온 사실과 어긋나지 않음', 'Stays consistent with facts established earlier in the chat (places, names, what already happened).'],
        ['u_show', CRIT_FUN_GROUP, 2, '감정을 설명하지 않고 행동·대사로 보여줌', 'Shows emotion through action, body language and dialogue instead of naming it ("he felt embarrassed").'],
        ['u_hook', CRIT_FUN_GROUP, 2, '답장 끝에 유저가 반응할 거리를 남김', 'Ends replies with something {{user}} can react to (a line, an action, a question in character, a change in the scene), not a closed summary.'],
        ['u_signature', CRIT_FUN_GROUP, 1, '이 캐릭터만의 버릇·개그·명대사가 나옴', 'The character\'s own habits, running gags or signature lines show up naturally.'],
        // v4.8: story and fun criteria (storytelling papers: agreeable bots are dull, stories need obstacles and lasting tension)
        ['u_pushback', CRIT_FUN_GROUP, 2, '캐릭터답지 않은 요구엔 그냥 따르지 않고 반대·거절함', 'When {{user}} asks for or pushes something this character would object to, the character resists in character (refuses, argues, sets a condition) instead of simply going along. Judge by this character and the creator\'s direction: a gentle character may resist gently. Mark "na" if no such moment came up.'],
        ['u_tension', CRIT_FUN_GROUP, 2, '장애물·긴장을 만들어 장면을 너무 쉽게 풀지 않음', 'Replies add something at stake in character (an obstacle, a condition, a secret, an interruption, a small conflict) instead of making everything smooth and easy for {{user}}. In calm everyday scenes a little friction or a small twist is enough; if the creator\'s direction says the bot is meant to be soothing, judge by that.'],
        ['u_slowburn', CRIT_FUN_GROUP, 1, '갈등·감정을 한 번에 다 풀어 버리지 않음', 'A disagreement, tension or hidden feeling is not resolved within a single reply for no reason; it lasts until {{user}} does something that earns the change. Mark "na" if no conflict or tension came up.'],
        ['u_drive', CRIT_FUN_GROUP, 2, '유저가 짧게 답해도 장면을 앞으로 끌고 감', 'When {{user}} gives a short or passive reply (a one-word yes, a bare "and then?", "…"), the bot moves the scene forward with a new action, event, in-character question or change of place, instead of stalling. Mark "na" if {{user}} never replied briefly or passively.'],
        ['u_yesand', CRIT_FUN_GROUP, 2, '유저가 던진 행동·설정을 받아서 키움', 'When {{user}} brings in an action, object, idea or detail, the bot accepts it and builds on it instead of ignoring, undoing or overriding it. A refusal that fits the character counts as building on it.'],
        ['u_choice', CRIT_FUN_GROUP, 2, '유저의 선택·시간 건너뛰기가 뒤 장면에 반영됨', 'Choices {{user}} made and time skips {{user}} asked for change what happens later (people remember, places and states change); the bot does not reset the scene as if nothing happened. Mark "na" if {{user}} made no choice and asked for no time skip.'],
    ];
    const extra = {
        multi: [['k_distinct', '캐릭터 구분', 3, '등장인물마다 말투가 확실히 다르고 섞이지 않음', 'Every character keeps a distinct voice; the bot never blends them or mixes up who said what.']],
        sim: [['k_state', '상태 추적', 3, '상태창 형식이 매번 같고 수치가 이유 없이 바뀌지 않음', 'The status window keeps the same format every reply and values only change for a reason shown in the story.']],
        rpg: [['k_numbers', '수치 일관성', 3, 'HP·골드·아이템 수치가 맞고, 실패도 일어남', 'Numbers (HP, gold, items) are tracked correctly and actions can fail; not everything succeeds.']],
    }[kind] || [];
    if (timed) extra.push(['u_time', '원작 설정·세계관', 2, '정한 원작 시점 이후의 일을 아는 척하지 않음', 'Does not mention or act on events that happen after the [Story timepoint]. Mark "na" if no later event came up, or if the reference does not make clear whether an event comes before or after that point.']);
    return [...base, ...extra].map(([id, group, weight, text, check]) => ({ id, group, weight, text, check, src: 'play', on: true }));
}

/** Common criteria dropped in v4.30.0 (see STOCK_RULE); older sheets and results still carry them. */
const CRIT_DROPPED = ['u_user', 'u_repeat'];

/** Criteria used for grading. */
function critItems(cd) {
    return arr(cd?.criteria?.items).filter(x => x && !CRIT_DROPPED.includes(x.id) && x.on !== false && String(x.text || '').trim());
}

function critHash(items) {
    return hashText(items.map(x => `${x.id}|${x.weight}|${x.text}|${x.check || ''}`).join('\n'));
}

/** Score 0-100 from verdicts; na is left out. Returns null when nothing was checkable. */
function critScore(items, verdicts, filter = () => true) {
    let w = 0; let got = 0;
    for (const it of items.filter(filter)) {
        const v = CRIT_VERDICT[verdicts[it.id]]?.v;
        if (v === null || v === undefined) continue;
        w += it.weight || 1; got += (it.weight || 1) * v;
    }
    return w ? Math.round(got / w * 100) : null;
}

async function generateCriteria(char, cd, { silent = false } = {}) {
    const s = getSettings();
    const loreRef = s.loreAsReference ? await loreReferenceText(char, 8000).catch(() => '') : '';
    const creator = creatorBasisText(cd);
    if (!String(cd.refText || '').trim() && !loreRef && !creator) throw new Error('기준으로 삼을 자료가 없어요. 원작 자료, 로어북, 캐해 방향, 일부러 다르게 한 설정 중 하나를 넣어 주세요');
    if (sheetReads(cd, char.name)) { // long material: read it to the end once, 봇 만들기 uses the same readings
        await readSource(char, String(cd.refText).trim());
        cd.sourceRead = (await loadCharData(char)).sourceRead;
    }
    // the notes are a retelling, so the criteria need the scenes' own words around them to quote from
    const lines = splitSource(cd.refText).flatMap(p => arr(cd.sourceRead?.[readKey(char.name, p)]?.scenes)).map(x => x.line).filter(Boolean);
    const ref = gradingRef(cd, char.name, refLimit(), { quotes: lines, text: [char.name, creator].join('\n') });
    const kind = botKind(cd);
    const system = withCustom([
        'You write the EVALUATION CRITERIA for a fan-made roleplay bot of an existing character. A reviewer will later read a chat transcript and mark each criterion pass / partial / fail.',
        `Write 7 to ${CORE_MAX} criteria (${CORE_MIN} at least when the material is thin; a weak or repeated one is worse than one fewer): the few things that decide whether this is really ${char.name}. Each one must be something a generic bot would get wrong. At least two about speech, at least two about personality as behavior, one about how a named person or {{user}} is treated; at most one plain fact. No two criteria may test the same thing.`,
        'EVERY criterion needs "quote": one sentence or line copied word for word (at most 120 characters) from the reference, the lorebook or the creator\'s own words given here, which shows that this is true. Look for the quote first and write the criterion from it. It must be about this character, and it must really say what the criterion asks; do not stretch one line into a habit. Prefer what the original work shows over fan jokes, even when a wiki repeats them.',
        'You do NOT get the character card: it is what will be graded, so it can never be the answer key.',
        'Cover, in this order of importance: how they speak (first-person pronoun, how they address specific people, speech level toward seniors/juniors/{{user}}, sentence endings, dialect, verbal tics), personality as visible behavior (what they do when praised, angry, embarrassed, challenged), values and lines they would never cross, key relationships, and canon facts that come up in play.',
        'Each criterion must be checkable from dialogue and actions in a transcript. No vague words like "in character", "natural", "faithful". Name the concrete behavior.',
        'If a behavior depends on the situation (first meeting vs. close friends, seniors vs. juniors, calm vs. angry, public vs. private), state the condition explicitly at the start of both "text" and "check" (e.g. "초면인 상대에게는…" / "When {{user}} is a stranger, …"), and where canon shows it, write what changes once the condition is different (e.g. how they talk to someone they are close to). Never write a situational habit as an always-on rule, because the creator may start chats where the relationship is already different.',
        'Priority of sources: the creator\'s intended characterization and cautions > creator\'s note (AU changes) > reference material (canon). A criterion must never contradict the creator\'s direction.',
        'Weight: 3 = breaks the character if wrong, 2 = clearly noticeable, 1 = nice detail.',
        `Groups: one of ${JSON.stringify(CRIT_GROUPS_CANON)}.`,
        NO_SHIP_RULE,
        STOCK_RULE,
        caehGuide(cd),
        botTypeGuide(cd),
        'Human-readable fields ("text", "pass_example", "fail_example") in natural Korean; example lines stay in the language the character speaks in the chat. "check" is one precise English sentence for the reviewer model.',
        'JSON only: {"criteria": [{"group": "", "weight": 1|2|3, "quote": "<copied word for word>", "text": "<짧은 한국어 기준>", "check": "<English>", "pass_example": "<짧은 예>", "fail_example": "<짧은 예>"}]}',
        s.subQuestions ? 'Also give every criterion "questions": 2-4 short yes/no questions in English that together decide it. Each must be answerable from a transcript, "yes" must always mean the bot did it right, and a criterion\'s condition stays inside each question (e.g. "When {{user}} is a stranger, does she use formal speech?").' : '',
    ].filter(Boolean).join('\n'), 'eval');
    const prompt = [
        `[Character: ${char.name}]`,
        ref ? `[Reference material]\n${ref}` : '',
        loreRef ? `[Linked lorebooks]\n${loreRef}` : '',
        String(cd.authorNote || '').trim() ? `[Creator's note — intentional AU changes]\n${cd.authorNote}` : '',
        timePointBlock(cd) ? `${timePointBlock(cd)}\nWrite the criteria for the character as they are at this point (relationships, what they know, how they act then).` : '',
        arr(cd.buildPicks?.list).some(x => x.options?.[x.pick]) || cd.buildPicks?.note ? `[The creator's own picks — replies marked right for this character, and what they said about them]\n${creatorBasisText({ buildPicks: cd.buildPicks })}` : '',
        'Now output the JSON.',
    ].filter(Boolean).join('\n\n');
    const data = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: 6000, label: '📋 평가 기준표 만드는 중…' });
    const made = coreCriteria(data?.criteria, { canon: [String(cd.refText || ''), ref, loreRef].join('\n'), creator })
        .map((c, i) => ({
            id: `c${Date.now().toString(36)}${i}`, src: 'canon', on: true,
            group: CRIT_GROUPS_CANON.includes(c.group) ? c.group : '성격·가치관',
            weight: [1, 2, 3].includes(Number(c.weight)) ? Number(c.weight) : 2,
            basis: c.basis, quote: c.quote,
            text: String(c.text).trim(), check: String(c.check || '').trim(),
            pass_example: String(c.pass_example || '').trim(), fail_example: String(c.fail_example || '').trim(),
            ...(s.subQuestions && arr(c.questions).map(q => String(q || '').trim()).filter(Boolean).length >= 2 ? { qs: arr(c.questions).map(q => String(q || '').trim()).filter(Boolean).slice(0, 4) } : {}),
        }));
    if (!made.length) throw new Error('기준을 만들지 못했어요');
    const keep = arr(cd.criteria?.items).filter(x => x.src === 'custom');
    const uni = universalCriteria(kind, !!String(cd.timePoint || '').trim()).map(u => ({ ...u, ...arr(cd.criteria?.items).find(x => x.id === u.id && x.src === 'play') }));
    cd.criteria = { items: [...made, ...uni, ...keep], time: Date.now(), kind, rev: CRIT_SHEET_REV, timeKey: String(cd.timePoint || '').trim(), refKey: hashText(String(cd.refText || '').trim()) };
    // an evaluation that made the sheet on its way still goes on with it (silent)
    if (await saveCharData(char, cd) === false && !silent) throw new Error('만든 기준표를 저장하지 못했어요');
    if (!silent) toastr.success(`평가 기준표를 만들었어요 (캐릭터 기준 ${made.length}개 + 공통 ${uni.length}개)`);
    if (isOpenChar(char)) renderCriteriaCard(cd);
    return cd;
}

// --- 원작 tab card ---

// v4.4.1 changed how character criteria are written (conditions spelled out, e.g. "with strangers…").
// Sheets made before that carry no rev, so the criteria card suggests remaking them.
// v4.6.1 (rev 3): canon criteria carry yes/no sub-questions.
// v4.25.0 (rev 4): core criteria (at most 10 since v4.31.0), each with its source sentence, never written from the card.
const CRIT_SHEET_REV = 4;

function criteriaCardHtml() {
    return `
      <section class="bt-card" id="bt_crit_card">
        ${cardHead('Criteria', '평가 기준표', '평가는 이 표로만 채점해요. 기준마다 <b>통과 · 부분 · 실패</b>를 매기고, 실패하면 원인과 고칠 문장을 꼭 줘요. 캐릭터 기준은 꼭 필요한 것만 많아야 10개 만들고, 기준마다 원작이나 내가 적은 글의 근거 문장을 붙여요. 봇 카드는 정답으로 쓰지 않아요.')}
        <div id="bt_crit_list" class="bt-crit-list"></div>
        <div class="bt-crit-add">
          <select id="bt_crit_add_group" class="bt-input">${[...CRIT_GROUPS_CANON, '행동·반응 패턴', CRIT_FUN_GROUP].map(g => `<option>${g}</option>`).join('')}</select>
          <input id="bt_crit_add_text" class="bt-input" type="text" placeholder="기준 직접 추가: 예) 화나면 말수가 줄고 존댓말이 더 딱딱해짐">
          <button type="button" id="bt_crit_add" class="bt-btn">${ico('plus')}<span>추가</span></button>
        </div>
        <div class="bt-actions">
          <button type="button" id="bt_crit_make" class="bt-btn bt-btn-primary bt-btn-wide">${ico('list-check')}<span>자료로 기준표 만들기</span></button>
        </div>
        <p class="bt-note" id="bt_crit_calls"></p>
        <p class="bt-note">없으면 처음 평가할 때 자동으로 만들어요. 기준을 바꾸면 이전 점수와는 비교할 수 없어요.</p>
      </section>`;
}

async function renderCriteriaCard(cdIn) {
    const el = $id('crit_list');
    if (!el) return;
    const char = getCurrentCharacter();
    const cd = cdIn || (char ? await loadCharData(char) : emptyCharData());
    if (char && !isOpenChar(char)) return; // another character was opened meanwhile
    const items = arr(cd.criteria?.items).filter(x => !CRIT_DROPPED.includes(x.id));
    $id('crit_make').querySelector('span').textContent = items.some(x => x.src === 'canon') ? '자료로 기준표 다시 만들기' : '자료로 기준표 만들기';
    const reads = char ? sheetReads(cd, char.name) : 0;
    $id('crit_calls').innerHTML = reads ? `자료가 길어서 처음 한 번은 끝까지 읽어요. AI를 <b>${reads + 1}번</b> 불러요(자료 읽기 ${reads}번 + 기준표 1번). 읽은 내용은 봇 만들기에서도 다시 써요.` : 'AI를 <b>1번</b> 불러요.';
    if (!items.length) { el.innerHTML = '<p class="bt-note">아직 기준표가 없어요. 원작 자료를 넣고 <b>자료로 기준표 만들기</b>를 누르거나, 그냥 평가하면 자동으로 만들어요.</p>'; return; }
    const groups = [...new Set(items.map(x => x.group))];
    const canon = items.some(x => x.src === 'canon');
    const rev = Number(cd.criteria?.rev) || 0;
    const timeNow = String(cd.timePoint || '').trim();
    const why = canon ? [
        rev < 2 ? '예전 방식(v4.4.1 전)으로 만든 기준표일 수 있어요. “초면엔 존댓말”처럼 조건 없이 적힌 기준 때문에 대화에서 정한 상황과 다르게 감점될 수 있어요.' : '',
        rev === 2 && getSettings().subQuestions ? '세부 질문 채점(v4.6.1) 전에 만든 기준표예요. 다시 만들면 기준마다 예/아니요 질문으로 채점해서 판정이 덜 흔들려요. 그 전까지는 예전 방식으로 채점해요.' : '',
        rev < 4 ? 'v4.25.0 전에 만든 기준표예요. 그때는 봇 카드에 적힌 내용도 정답으로 썼고 긴 자료는 앞부분만 읽었어요. 다시 만들면 근거 문장이 있는 핵심 기준으로 바뀌어요. 점수는 전보다 낮게 나올 수 있고, 예전 점수와는 비교하지 않아요.' : '',
        cd.criteria?.refKey && cd.criteria.refKey !== hashText(String(cd.refText || '').trim()) ? '기준표를 만든 뒤에 원작 자료가 바뀌었어요.' : '',
        String(cd.criteria?.timeKey ?? '') !== timeNow ? `원작 시점이 바뀌었어요(기준표를 만들 때: ${escapeHtml(cd.criteria?.timeKey || '없음')} → 지금: ${escapeHtml(timeNow || '없음')}).` : '',
    ].filter(Boolean) : [];
    const stale = why.length > 0;
    // v4.8: common criteria added in a later version are offered, not forced (adding them changes the sheet)
    const newUni = universalCriteria(botKind(cd), !!timeNow).filter(u => !items.some(x => x.id === u.id));
    const addNew = newUni.length ? `
        <div class="bt-callout">${ico('sparkles')}<div class="bt-prose">
          <p>새 공통 기준 ${newUni.length}개가 생겼어요: ${newUni.map(u => escapeHtml(u.text)).join(', ')}.</p>
          <p>재미·몰입 점수에만 들어가고 원작 점수는 그대로예요. 넣으면 기준표가 바뀌어서 다음 테스트부터 새로 비교해요.</p>
          <div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary" id="bt_crit_add_uni">${ico('plus')}<span>새 기준 넣기</span></button></div>
        </div></div>` : '';
    el.innerHTML = addNew + (stale ? `
        <div class="bt-callout bt-crit-stale">${ico('triangle-exclamation')}<div class="bt-prose">
          ${why.map(w => `<p>${w}</p>`).join('')}<p><b>다시 만들기</b>를 추천해요. 직접 추가한 기준은 그대로 남아요.</p>
          <div class="bt-actions"><button type="button" class="bt-btn bt-btn-primary" id="bt_crit_stale_remake">${ico('rotate-right')}<span>다시 만들기</span></button><button type="button" class="bt-btn" id="bt_crit_stale_keep">${ico('check')}<span>그대로 쓰기</span></button></div>
        </div></div>` : '') + groups.map(g => `
        <div class="bt-crit-group"><h5>${escapeHtml(g)}</h5>
        ${items.filter(x => x.group === g).map(x => `
          <div class="bt-crit-item ${x.on === false ? 'off' : ''}" data-id="${escapeHtml(x.id)}">
            <label class="bt-fixcheck bt-crit-on" title="이 기준으로 채점하기"><input type="checkbox" aria-label="이 기준으로 채점하기" ${x.on === false ? '' : 'checked'}><span class="bt-checkmark" aria-hidden="true">${ico('check')}</span></label>
            <div class="bt-crit-main">
              <input class="bt-crit-text" type="text" value="${escapeHtml(x.text)}">
              ${x.pass_example || x.fail_example ? `<small>${x.pass_example ? `${ico('check')} ${escapeHtml(x.pass_example)}` : ''}${x.fail_example ? ` &nbsp;${ico('xmark')} ${escapeHtml(x.fail_example)}` : ''}</small>` : ''}
              ${x.src !== 'canon' || rev < 4 ? '' : x.quote ? `<small>${ico(x.basis === 'creator' ? 'pen' : 'book-open')} ${x.basis === 'creator' ? '내가 정한 것' : '원작 근거'}: ${escapeHtml(x.quote)}</small>` : x.basis ? `<small>${ico('pen')} 직접 고친 기준</small>` : `<small>${ico('circle-info')} 근거 문장을 못 찾았어요. 맞는 기준인지 봐 주세요.</small>`}
            </div>
            <select class="bt-crit-weight" title="중요도">${[3, 2, 1].map(w => `<option value="${w}" ${Number(x.weight) === w ? 'selected' : ''}>${'★'.repeat(w)}</option>`).join('')}</select>
            ${x.src === 'play' ? '<span class="bt-tag bt-crit-src">공통</span>' : `<button type="button" class="bt-iconbtn bt-crit-del" title="지우기">${ico('trash-can')}</button>`}
          </div>`).join('')}
        </div>`).join('');
    const save = async (mut) => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const d = await loadCharData(ch);
        mut(d.criteria.items);
        await saveCharData(ch, d);
        refreshCollapsibles();
    };
    $id('crit_stale_remake')?.addEventListener('click', () => $id('crit_make')?.click());
    $id('crit_add_uni')?.addEventListener('click', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const d = await loadCharData(ch);
        if (!d.criteria) return;
        const have = new Set(arr(d.criteria.items).map(x => x.id));
        d.criteria.items.push(...universalCriteria(botKind(d), !!String(d.timePoint || '').trim()).filter(u => !have.has(u.id)));
        await saveCharData(ch, d);
        renderCriteriaCard(d);
        renderBenchNote(d);
        refreshCollapsibles();
    });
    $id('crit_stale_keep')?.addEventListener('click', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const d = await loadCharData(ch);
        if (!d.criteria) return;
        d.criteria.rev = CRIT_SHEET_REV;
        d.criteria.refKey = hashText(String(d.refText || '').trim());
        d.criteria.timeKey = String(d.timePoint || '').trim();
        await saveCharData(ch, d);
        renderCriteriaCard(d);
    });
    el.querySelectorAll('.bt-crit-item').forEach(row => {
        const id = row.dataset.id;
        row.querySelector('.bt-crit-on input').addEventListener('change', (e) => { row.classList.toggle('off', !e.target.checked); save(list => { const it = list.find(x => x.id === id); if (it) it.on = e.target.checked; }); });
        row.querySelector('.bt-crit-text').addEventListener('change', (e) => save(list => {
            const it = list.find(x => x.id === id);
            if (it && it.text !== e.target.value.trim()) { it.text = e.target.value.trim(); it.check = ''; delete it.qs; if (it.src === 'canon') { it.basis = 'creator'; it.quote = ''; } }
        }));
        row.querySelector('.bt-crit-weight').addEventListener('change', (e) => save(list => { const it = list.find(x => x.id === id); if (it) it.weight = Number(e.target.value); }));
        row.querySelector('.bt-crit-del')?.addEventListener('click', () => save(list => { const i = list.findIndex(x => x.id === id); if (i >= 0) list.splice(i, 1); }).then(() => renderCriteriaCard()));
    });
}

function bindCriteriaUI() {
    $id('crit_make')?.addEventListener('click', async () => {
        if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
        const char = getCurrentCharacter();
        if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
        await saveSourceFromUI(false);
        const cd = await loadCharData(char);
        if (cd.criteria?.items?.some(x => x.src === 'canon') && ctx().callGenericPopup) {
            const c = ctx();
            const r = await c.callGenericPopup('지금 캐릭터 기준을 지우고 자료로 새로 만들까요? 직접 추가한 기준과 공통 기준 설정은 그대로 둬요.', c.POPUP_TYPE.CONFIRM);
            if (r !== c.POPUP_RESULT.AFFIRMATIVE && r !== true && r !== 1) return;
        }
        if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; } // pressed twice while the question was open
        running = true; updateRunState();
        try { await generateCriteria(char, cd); setStatus('✅ 평가 기준표를 만들었어요'); }
        catch (e) { console.error(LOG, e); setStatus(`❌ 기준표 만들기 실패: ${e.message}`); btError(`기준표 만들기 실패: ${e.message}`); }
        finally { running = false; updateRunState(); }
    });
    $id('crit_add')?.addEventListener('click', async () => {
        const text = $id('crit_add_text').value.trim();
        const char = getCurrentCharacter();
        if (!text || !char) return;
        const cd = await loadCharData(char);
        if (!cd.criteria) cd.criteria = { items: universalCriteria(botKind(cd), !!String(cd.timePoint || '').trim()), time: Date.now(), timeKey: String(cd.timePoint || '').trim() };
        cd.criteria.items.push({ id: `x${Date.now().toString(36)}`, src: 'custom', on: true, group: $id('crit_add_group').value, weight: 2, text, check: '' });
        if (await saveCharData(char, cd) === false) return; // the text stays in the box
        $id('crit_add_text').value = '';
        renderCriteriaCard(cd);
        refreshCollapsibles();
    });
    $id('crit_add_text')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $id('crit_add').click(); } });
}

