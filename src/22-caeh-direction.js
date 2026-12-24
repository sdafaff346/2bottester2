// ---------------------------------------------------------------------------
// 캐해 방향 (v4.17.0): before writing, the AI reads the checked facts three different ways and the creator picks one.
// Models drift to the safest, most average reading; asking for several and letting a person choose avoids that.
// A direction is an angle on the same facts, never a new fact and never the only side of the character.
// ---------------------------------------------------------------------------

/** How well the AI says it knows the character: high | medium | low | '' (not answered). */
function familiarity(raw) {
    const m = pickTag(raw, 'familiar').toLowerCase().match(/high|medium|low/);
    return m ? m[0] : '';
}

/** A warning when the AI itself says it does not know the character well; which version it followed. */
function familiarNote(x) {
    const ver = x?.version ? `<p class="bt-note">${ico('book-open')} AI가 따른 작품·판본: <b>${escapeHtml(x.version)}</b>. 다르면 위의 <b>작품·판본</b> 칸에 적고 다시 만들어 주세요.</p>` : '';
    if (x?.familiar === 'low') return `<p class="bt-apply-warn">${ico('triangle-exclamation')} AI가 이 캐릭터를 <b>잘 모른다</b>고 했어요. <b>AI 지식</b> 내용은 틀릴 수 있으니 원작 자료를 넣고 다시 만드는 게 좋아요.</p>${ver}`;
    if (x?.familiar === 'medium') return `<p class="bt-note">${ico('circle-info')} AI가 이 캐릭터를 <b>조금</b> 안다고 했어요. <b>AI 지식</b> 내용은 원작과 맞는지 확인해 주세요.</p>${ver}`;
    return ver;
}

const DIR_FIELDS = [['core', '핵심', 'what drives them'], ['tension', '긴장', 'tension with {{user}}'], ['scenes', '이런 장면', 'ordinary scenes'], ['balance', '반대쪽 면', 'the side that keeps it human']];

// v4.27.0: the creator reads and edits Korean; prompts get English. en holds the English, enFrom the Korean it was made from
const DIR_KEYS = ['title', ...DIR_FIELDS.map(([k]) => k)];

/** Adds the English of the <en_xx> blocks. Text that is still Korean does not count. */
function takeDirEnglish(d, raw) {
    for (const k of DIR_KEYS) {
        const t = k === 'scenes' ? tagLines(raw, `en_${k}`).join('\n') : pickTag(raw, `en_${k}`).replace(/\s+/g, ' ');
        if (!d[k] || !t || koreanLines(t).length) continue;
        d.en = { ...d.en, [k]: t };
        d.enFrom = { ...d.enFrom, [k]: d[k] };
    }
    return d;
}

const dirIsEnglish = (d, k) => !!d.en?.[k] && d.enFrom?.[k] === d[k];
const dirText = (d, k) => (dirIsEnglish(d, k) ? d.en[k] : d[k]);

function parseDirections(raw) {
    return [...String(raw || '').matchAll(/<dir>([\s\S]*?)<\/dir>/gi)].map(m => takeDirEnglish({
        title: truncate(pickTag(m[1], 'title').replace(/\s+/g, ' '), 60),
        ...Object.fromEntries(DIR_FIELDS.map(([k]) => [k, k === 'scenes' ? tagLines(m[1], k).join('\n') : pickTag(m[1], k)])),
        basis: tagLines(m[1], 'basis').join('\n'),
    }, m[1])).filter(d => d.title && d.core).slice(0, 3);
}

/** The direction the creator picked, as a prompt block ('' when none is picked). */
function chosenDirectionBlock(cd) {
    const d = arr(cd?.caehDir?.list)[cd?.caehDir?.pick ?? -1];
    if (!d) return '';
    return `CHOSEN CHARACTER READING (the creator picked it — let it decide what to emphasize, which scenes to show and where the friction is). It is an angle, not a new fact and not the only side: the balance line must stay visible too.\n- ${toInput(dirText(d, 'title'))}\n${DIR_FIELDS.filter(([k]) => d[k]).map(([k, , en]) => `- ${en}: ${toInput(truncate(dirText(d, k), 1200).replace(/\n/g, ' / '))}`).join('\n')}`;
}

/** Before a job uses the picked direction: one call puts what was edited (or made before v4.27.0) into English. Changes cd too. */
async function englishDirection(char, cd) {
    const d = arr(cd?.caehDir?.list)[cd?.caehDir?.pick ?? -1];
    const need = d ? DIR_KEYS.filter(k => d[k] && !dirIsEnglish(d, k)) : [];
    if (!need.length) return;
    const plain = need.filter(k => !/[가-힣]/.test(d[k])); // already typed in English
    for (const k of plain) { d.en = { ...d.en, [k]: d[k] }; d.enFrom = { ...d.enFrom, [k]: d[k] }; }
    const ask = need.filter(k => !plain.includes(k));
    if (ask.length) {
        const raw = await requestTagged({
            system: ['Translate these notes about a roleplay character into English. Keep the meaning, strength and every detail; add nothing.', englishTextRule(cd, 'every block'),
                `Output only these blocks, "- " lines stay lines: ${ask.map(k => `<en_${k}></en_${k}>`).join(' ')}`].join('\n'),
            prompt: ask.map(k => `<${k}>\n${k === 'scenes' ? d[k].split('\n').map(x => `- ${x}`).join('\n') : d[k]}\n</${k}>`).join('\n'),
            maxTokens: 4000, lastTag: `en_${ask.at(-1)}`, label: '🎭 봇 만들기 · 고른 캐해 방향을 영어로 바꾸는 중…',
        });
        if (stopRequested) throw new Error('중단됨');
        takeDirEnglish(d, raw);
    }
    const saved = await loadCharData(char); // only the English is added: the creator may have edited something meanwhile
    const same = arr(saved.caehDir?.list)[saved.caehDir?.pick ?? -1];
    for (const x of [same, dirView?.avatar === char.avatar ? arr(dirView.dir.list)[cd.caehDir.pick] : null]) if (x && x.title === d.title) { x.en = d.en; x.enFrom = d.enFrom; }
    if (same) await saveCharData(char, saved, { hand: ['caehDir'] });
    renderDirection();
}

let dirView = null; // { avatar, dir: { list, pick, time } }

async function fillDirection(char) {
    if (dirView?.avatar !== char?.avatar) {
        const cd = char ? await loadCharData(char) : null;
        if (getCurrentCharacter()?.avatar !== char?.avatar) return;
        dirView = arr(cd?.caehDir?.list).length ? { avatar: char.avatar, dir: cd.caehDir } : null;
    }
    renderDirection();
}

async function saveDirection() {
    const v = dirView; // the one being saved, even if another character opens while this waits
    if (!v) return;
    const char = { avatar: v.avatar };
    const cd = await loadCharData(char);
    cd.caehDir = v.dir;
    await saveCharData(char, cd, { hand: ['caehDir'] });
}

/** What really goes into the prompt, for a look. */
function dirEnglishHtml(d) {
    const old = DIR_KEYS.filter(k => d[k] && !dirIsEnglish(d, k));
    const rows = DIR_KEYS.filter(k => dirIsEnglish(d, k)).map(k => (k === 'scenes' ? d.en[k].split('\n').map(x => `- ${x}`).join('\n') : d.en[k]));
    return `<details class="bt-disclosure bt-disclosure-sm"><summary><span>AI에 들어가는 영어</span>${ico('chevron-down')}</summary>${rows.length ? `<pre class="bt-paste">${escapeHtml(rows.join('\n'))}</pre>` : ''}${old.length ? '<p class="bt-note">고쳤거나 전에 만든 부분은 다음에 쓸 때 영어로 바꿔요(AI 1번).</p>' : ''}</details>`;
}

function renderDirection() {
    const el = $id('build_dir');
    if (!el || buildProgress?.where === 'build_dir') return;
    const d = dirView?.avatar === getCurrentCharacter()?.avatar ? dirView?.dir : null;
    if (!d) { el.innerHTML = ''; return; }
    const none = !(d.pick >= 0);
    const v = buildFactsView?.avatar === dirView.avatar ? buildFactsView : null;
    const stale = !!(d.key && v && d.key !== hashText(factsForWriter(v.facts.rows)));
    el.innerHTML = `
      <section class="bt-card bt-dirs">
        <div class="bt-diet-head"><h4>${ico('masks-theater')} 캐해 방향</h4><span class="bt-diet-tok">${none ? '안 고름' : '<b>고름</b>'}</span></div>
        <p class="bt-note">같은 사실을 세 가지로 읽은 거예요. 마음에 드는 걸 고르면 Description 쓰기·고치기가 그 방향으로 가요. 글은 직접 고쳐도 되고, 안 골라도 돼요. AI에는 <b>영어</b>로 바꾼 글이 들어가요(이름·고유명사 제외).</p>
        ${stale ? `<p class="bt-apply-warn">${ico('triangle-exclamation')} 이 방향을 만든 뒤 사실표가 바뀌었어요. 어긋난 내용이 없는지 보고, 있으면 고치거나 <b>다른 방향 3개</b>를 눌러 주세요.</p>` : ''}
        <div class="bt-stack" role="radiogroup" aria-label="캐해 방향">
          ${d.list.map((x, i) => `<article class="bt-dir${d.pick === i ? ' on' : ''}">
            <label class="bt-dir-pick"><input type="radio" name="bt_dir" value="${i}"${d.pick === i ? ' checked' : ''}><b>${escapeHtml(x.title)}</b></label>
            ${DIR_FIELDS.map(([k, label]) => `<label class="bt-dir-f"><span>${label}</span><textarea class="bt-input" rows="${k === 'scenes' ? 4 : 2}" data-i="${i}" data-k="${k}">${escapeHtml(x[k])}</textarea></label>`).join('')}
            <div class="bt-dir-en">${dirEnglishHtml(x)}</div>
            ${x.basis ? `<details class="bt-disclosure bt-disclosure-sm"><summary><span>근거로 쓴 사실</span>${ico('chevron-down')}</summary>${renderList(x.basis.split('\n'))}</details>` : ''}
          </article>`).join('')}
          <label class="bt-dir-pick"><input type="radio" name="bt_dir" value="-1"${none ? ' checked' : ''}><span>방향 없이 쓰기</span></label>
        </div>
        <div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm" id="bt_dir_again">${ico('rotate-right')}<span>다른 방향 3개</span></button></div>
      </section>`;
    el.querySelectorAll('input[name="bt_dir"]').forEach(r => r.addEventListener('change', () => { d.pick = Number(r.value); renderDirection(); saveDirection(); }));
    el.querySelectorAll('textarea[data-k]').forEach(t => t.addEventListener('change', () => {
        const x = d.list[Number(t.dataset.i)];
        x[t.dataset.k] = t.value.trim();
        const box = t.closest('.bt-dir').querySelector('.bt-dir-en');
        if (box) box.innerHTML = dirEnglishHtml(x);
        saveDirection();
    }));
    $id('dir_again').addEventListener('click', () => runDirections());
}

async function runDirections() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    const v = buildFactsView;
    if (!char || !v || v.avatar !== char.avatar) { toastr.warning('먼저 “Description 만들기 시작”을 눌러 주세요'); return; }
    if (factSaveTimer) await saveFactsNow();
    const facts = factsForWriter(v.facts.rows);
    if (!facts.trim()) { toastr.warning('사실표에서 넣을 줄을 체크해 주세요'); return; }
    const old = dirView?.avatar === char.avatar ? arr(dirView.dir.list) : [];
    if (running) return; // a second tap got here first while this one was preparing
    running = true;
    stopRequested = false;
    updateRunState();
    startBuildProgress('캐해 방향 찾는 중', ['사실표를 세 가지로 읽기'], 'build_dirmake', 'build_dir');
    setBuildStep(0);
    try {
        const cd = await loadCharData(char);
        const system = withCustom([
            'You help the creator of a fan-made roleplay bot find an interesting and TRUE reading of an existing character.',
            'Propose exactly 3 readings of the SAME facts. They must disagree about what matters most in this person: different want, different friction with {{user}}, different everyday scenes. Three wordings of one idea is a failure, and so is the first reading everybody would write.',
            'Every reading must rest on lines of the fact sheet: name them in <basis>, in Korean. Do not add events, relationships, trauma or habits the sheet lacks. No fan memes unless the sheet has them.',
            'core: what the character wants, and what they do instead of admitting it. tension: what about {{user}} gets under their skin, what {{user}} has to earn, what stays unresolved. scenes: 3 ORDINARY moments (a meal, a late reply, a small favor), each "when X → does Y, not the expected Z". balance: the side that contradicts this reading and keeps the person whole: what brings it out and how it looks when it does.',
            'Specific and playable, no adjective lists, no summary of growth. Never decide {{user}}\'s feelings, words or actions. Keep faults at canon strength: do not make the character nicer. When a fault is scheming, selfish or evasive, show the method, not just anger.',
            BUILD_DEPTH_RULE, funStyleBlock(), caehGuide(cd), botTypeGuide(cd),
            'Write each reading in natural, plain Korean for the creator, then the same reading in English in the <en_...> blocks: same meaning, same details, same number of scenes.',
            englishTextRule(cd, 'every <en_...> block'),
            'Output format (no markdown fences), three times:',
            '<dir>', '<title>short name of the reading</title>', '<core>1-2 sentences</core>', '<tension>1-2 sentences</tension>', '<scenes>', '- one line each', '</scenes>', '<balance>1 sentence</balance>', '<basis>', '- the fact lines it rests on, 2-4 (in Korean)', '</basis>', ...DIR_KEYS.map(k => `<en_${k}>${k === 'scenes' ? '\n- one line each\n' : ''}</en_${k}>`), '</dir>',
        ].filter(Boolean).join('\n'), 'diet');
        const prompt = [`[Character: ${char.name}]`, timePointBlock(cd), `[Fact sheet — checked by the creator]\n${facts}`,
            old.length ? `[Readings already shown — propose different ones]\n${old.map(x => `- ${x.title}: ${x.core}`).join('\n')}` : '', 'Now write the 3 readings.'].filter(Boolean).join('\n\n');
        const raw = await requestTagged({ system, prompt, maxTokens: 7000, isCut: (x) => parseDirections(stripReasoning(String(x || ''))).length < 3, label: '🎭 봇 만들기 · 캐해 방향 찾는 중…' });
        if (stopRequested) throw new Error('중단됨');
        const list = parseDirections(raw);
        if (!list.length) throw new Error('캐해 방향 결과가 비어 있어요');
        if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('캐릭터가 바뀌어서 결과를 버렸어요');
        dirView = { avatar: char.avatar, dir: { list, pick: -1, time: Date.now(), key: hashText(facts) } };
        await saveDirection();
        endBuildProgress();
        renderDirection();
        setStatus(`✅ 캐해 방향 ${list.length}개를 찾았어요 — 하나 고르고 “이대로 Description 쓰기”를 눌러요`);
        scrollPanelTo($id('build_dir'));
    } catch (e) {
        buildFail(e, '캐해 방향 찾기 실패', runDirections, 'build_dir', renderDirection);
    } finally {
        endBuildProgress();
        running = false;
        updateRunState();
    }
}
