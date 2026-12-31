// ---------------------------------------------------------------------------
// Bot types (봇 종류): single character, multi-character card, simulation, RPG
// ---------------------------------------------------------------------------

const BOT_KINDS = {
    single: { label: '1인 캐릭터봇', short: '1인봇' },
    multi: { label: '다인봇 (한 카드에 여러 캐릭터)', short: '다인봇' },
    sim: { label: '시뮬레이션봇 (세계·NPC·상황 진행)', short: '시뮬봇' },
    rpg: { label: 'RPG봇 (스탯·전투·아이템·퀘스트)', short: 'RPG봇' },
};

/** The bot type is always chosen by the creator (no automatic guessing). */
function botKind(cd) {
    return BOT_KINDS[cd?.botKind] ? cd.botKind : 'single';
}

/** Roster lines: "이름 | 원어 이름 | 메모" */
function parseRoster(text) {
    return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const [name, orig = '', ...rest] = l.split('|').map(x => x.trim());
        return { name, orig, note: rest.join(' | ') };
    }).filter(x => x.name);
}

function rosterOf(cd) {
    return parseRoster(cd?.rosterText);
}

function botTypeGuide(cd) {
    const kind = botKind(cd);
    if (kind === 'single') return '';
    const roster = rosterOf(cd);
    const list = roster.length ? `\nCharacters / key NPCs in this card:\n${roster.slice(0, 20).map(r => `- ${r.name}${r.orig ? ` (${r.orig})` : ''}${r.note ? ` — ${r.note}` : ''}`).join('\n')}` : '';
    const body = {
        multi: 'BOT TYPE: multi-character card. One bot plays several characters. Judge and edit EACH character separately: distinct voices (no blending into one tone), consistent who-is-who, fair screen time, each one\'s relationship to {{user}} and to each other, characters reacting to each other, and the bot never merging them. Every fix must say which character it is for, and must keep per-character sections separate. "Faithful to the original" means each character is faithful to their own canon.',
        sim: 'BOT TYPE: simulation bot. The bot runs a world or situation as narrator/system: NPCs, time and place, events, often a status window or tracked values (affection, money, days). Judge: world-rule consistency, state tracking (time, place, relationships, values) without silent resets, the status-window format kept identical every reply, NPC variety and memorable NPC voices, meaningful consequences of {{user}}\'s choices, and event pacing. When editing, never break status templates, variable names, tags or formulas.',
        rpg: 'BOT TYPE: RPG / game-master bot. Judge: rule clarity and adherence, number consistency (HP/MP/gold/EXP/items change only with a cause and the math is right), checks or dice with real failure states (not everything succeeds), fair challenge and difficulty, inventory/quest/level tracking, the status-window format kept identical every reply, combat clarity and pacing, NPC and enemy personality, {{user}} agency, and how fun it is to PLAY (meaningful choices, rewards, tension). When editing, never break status templates, stat names, tags or formulas; keep numbers exact.',
    }[kind];
    return body + list;
}

// --- UI ---

function botKindCardHtml() {
    return `
      <section class="bt-card" id="bt_kind_card">
        ${cardHead('Bot type', '봇 종류', '기본은 1인 캐릭터봇이에요. 다인봇·시뮬레이션봇·RPG봇이면 직접 골라 주세요. 고르면 테스트 메시지, 평가 기준, 말투 검증, 진단이 그 봇에 맞게 바뀌어요.')}
        ${field('봇 종류', `<select id="bt_botkind" class="bt-input">${Object.entries(BOT_KINDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select>`, '직접 골라요')}
        <div id="bt_roster_box">
          ${field('등장인물 · 주요 NPC', '<textarea id="bt_roster" class="bt-input" rows="4" placeholder="한 줄에 한 명: 이름 | 원어 이름 | 메모&#10;무라사키바라 아츠시 | 紫原敦 | 요센 센터&#10;히무로 타츠야 | 氷室辰也 | 요센 가드"></textarea>', '한 줄에 한 명')}
          <div class="bt-actions">
            <button type="button" id="bt_roster_grab" class="bt-btn">${ico('users')}<span>카드에서 등장인물 찾기</span></button>
          </div>
          <p class="bt-note">다인봇은 캐릭터마다 따로 평가하고, 도구 탭의 말투·성격에서 캐릭터를 골라 한 명씩 검증할 수 있어요.</p>
        </div>
      </section>`;
}

function renderBotKindUI(cd) {
    const sel = $id('botkind');
    if (!sel) return;
    const kind = botKind(cd);
    sel.value = kind;
    const box = $id('roster_box');
    if (box) box.style.display = kind === 'single' ? 'none' : '';
    $id('roster').value = cd?.rosterText || '';
    renderVoiceMemberSelect(cd);
    const kc = $id('doc_kind_card');
    if (kc) {
        kc.style.display = kind === 'single' ? 'none' : '';
        const t = $id('doc_kind_title');
        if (t) t.textContent = `${BOT_KINDS[kind].short} 검사`;
        const st = $id('docbtn_status');
        if (st) st.style.display = kind === 'sim' || kind === 'rpg' ? '' : 'none';
    }
}

async function grabRoster() {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('캐릭터 채팅을 먼저 열어주세요'); return; }
    const s = getSettings();
    const cd = await loadCharData(char);
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        const system = [
            'List the characters this roleplay card plays or relies on (main characters and recurring named NPCs). Do not list {{user}}.',
            'name: the name in Korean (official Korean name if it exists). orig: the original-script name (Japanese for a Japanese work, English for an English-language work), or "". note: 3-8 Korean words about who they are (role, affiliation).',
            'At most 15 entries, most important first. Output ONE JSON object only: {"characters": [{"name": "", "orig": "", "note": ""}]}',
        ].join('\n');
        const prompt = [
            `[Card]\n${truncate(collectCard(char), 9000)}`,
            cd.refText ? `[Reference excerpt]\n${gradingRef(cd, getCurrentCharacter()?.name, 4000)}` : '',
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const r = await requestJson({ system, prompt, profileId: s.evalProfile, maxTokens: 4000, label: '👥 등장인물 찾는 중…' });
        const list = arr(r.characters).filter(x => x?.name).map(x => [x.name, x.orig || '', x.note || ''].join(' | ').replace(/\s\|\s*\|\s*$|\s\|\s*$/, ''));
        if (!list.length) throw new Error('등장인물을 찾지 못했어요');
        if (!isOpenChar(char)) { // another character was opened meanwhile
            const data = await loadCharData(char);
            data.rosterText = list.join('\n');
            await saveCharData(char, data, { hand: ['rosterText'] });
            setStatus(`✅ ${char.name}의 등장인물 ${list.length}명을 저장했어요. 그 캐릭터를 열면 보여요`);
            return;
        }
        $id('roster').value = list.join('\n');
        await saveSourceFromUI(false);
        renderBotKindUI(await loadCharData(char));
        setStatus(`✅ 등장인물 ${list.length}명을 찾았어요 — 맞는지 확인해 주세요`);
    } catch (e) {
        setStatus(`❌ 등장인물 찾기 실패: ${e.message}`);
        btError(`등장인물 찾기 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function bindBotKindUI() {
    $id('botkind').addEventListener('change', async () => {
        await saveSourceFromUI(false);
        const ch = getCurrentCharacter();
        if (ch) renderBotKindUI(await loadCharData(ch));
    });
    $id('roster').addEventListener('change', async () => {
        await saveSourceFromUI(false);
        const ch = getCurrentCharacter();
        if (ch) renderVoiceMemberSelect(await loadCharData(ch));
    });
    $id('roster_grab').addEventListener('click', grabRoster);
}

// --- per-character voice slots (multi-character cards) ---

function activeMember(cd) {
    if (botKind(cd) === 'single') return '';
    const names = rosterOf(cd).map(r => r.name);
    return names.includes(cd?.voiceMember) ? cd.voiceMember : '';
}

async function loadVoiceData(char) {
    const cd = await loadCharData(char);
    const who = activeMember(cd);
    if (!who) return cd;
    const slot = cd.memberVoice?.[who] || {};
    const r = rosterOf(cd).find(x => x.name === who);
    const names = slot.names || Object.assign(emptyNames(), { ko: who, ...(r?.orig ? (/[぀-ヿ一-鿿]/.test(r.orig) ? { ja: r.orig } : { en: r.orig }) : {}) });
    return { ...cd, names, voiceProfile: slot.voiceProfile || null, voiceResults: slot.voiceResults || {}, nsfwProfile: slot.nsfwProfile || null, nsfwRequest: slot.nsfwRequest || '', __member: who };
}

/** False when it could not be stored. */
async function saveVoiceData(char, vd) {
    if (!vd.__member) return saveCharData(char, vd);
    const cd = await loadCharData(char);
    cd.memberVoice = cd.memberVoice || {};
    cd.memberVoice[vd.__member] = { names: vd.names, voiceProfile: vd.voiceProfile, voiceResults: vd.voiceResults, nsfwProfile: vd.nsfwProfile || null, nsfwRequest: vd.nsfwRequest || '' };
    return saveCharData(char, cd);
}

function voiceName(char, vd) {
    return vd?.__member || char?.name || '';
}

function memberFocusLine(vd) {
    return vd?.__member ? `This card plays several characters. Check ONLY ${vd.__member}'s lines and behaviour (lines spoken by ${vd.__member}); ignore the other characters except where they show how ${vd.__member} treats them.` : '';
}

function renderVoiceMemberSelect(cd) {
    const wrap = $id('vmember_wrap');
    const sel = $id('vmember');
    if (!wrap || !sel) return;
    const roster = rosterOf(cd);
    const show = botKind(cd) !== 'single' && roster.length > 0;
    wrap.style.display = show ? '' : 'none';
    if (!show) return;
    sel.innerHTML = `<option value="">카드 전체 (대표 캐릭터)</option>${roster.map(r => `<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)}${r.orig ? ` · ${escapeHtml(r.orig)}` : ''}</option>`).join('')}`;
    sel.value = activeMember(cd);
}

function bindVoiceMember() {
    $id('vmember').addEventListener('change', async () => {
        const ch = getCurrentCharacter();
        if (!ch) return;
        const cd = await loadCharData(ch);
        cd.voiceMember = $id('vmember').value;
        await saveCharData(ch, cd);
        renderVoiceForChar(await loadVoiceData(ch));
        setStatus(cd.voiceMember ? `🗣 ${cd.voiceMember}의 말투·성격을 검증해요` : '');
    });
}

// --- status-window tracker (sim / RPG), no AI ---

const STAT_RE = /([A-Za-z가-힣ぁ-ヿ一-鿿][A-Za-z가-힣ぁ-ヿ一-鿿 ._]{0,14}?)\s*[:：=]\s*(-?\d[\d,]*(?:\.\d+)?)\s*(?:\/\s*(\d[\d,]*))?/g;

function extractStatus(mes) {
    const t = String(mes || '');
    const blocks = [];
    for (const m of t.matchAll(/```[\s\S]*?```|<(div|details|table|section|status)[\s\S]*?<\/\1>|\[[^\]\n]{0,300}\]|【[^】\n]{0,300}】/gi)) blocks.push([m[0], m.index]);
    // also lines with 3+ "key: number" pairs, e.g. "HP: 80/100 | MP: 20 | Gold: 50"
    for (const line of t.split('\n')) if ((line.match(/[:：=]\s*-?\d/g) || []).length >= 2) blocks.push([line, t.indexOf(line)]);
    const stats = {};
    let first = null;
    let end = 0;
    for (const [b, at] of blocks) {
        const plain = b.replace(/<[^>]+>/g, ' ');
        for (const m of plain.matchAll(STAT_RE)) {
            const key = m[1].trim().replace(/\s+/g, ' ');
            if (key.length < 1 || /^\d/.test(key)) continue;
            stats[key] = { v: Number(m[2].replace(/,/g, '')), max: m[3] ? Number(m[3].replace(/,/g, '')) : null };
            if (first === null || at < first) first = at;
            end = Math.max(end, at + b.length);
        }
    }
    // v4.8: where the status block sits (top / middle / bottom of the reply) and the order of its items
    const before = first === null ? '' : t.slice(0, first).trim();
    const after = first === null ? '' : t.slice(end).trim();
    const pos = first === null || (!before && !after) ? '' : !before ? 'top' : !after ? 'bottom' : 'middle';
    return { hasBlock: blocks.length > 0, stats, pos, order: Object.keys(stats) };
}

/** The card's own status-window example: first message and example dialogue. */
function statusTemplate(char) {
    return [...new Set([char?.first_mes, char?.mes_example, char?.data?.first_mes, char?.data?.mes_example].filter(Boolean))].join('\n');
}

function trackStatus(msgs, template = '') {
    const bots = msgs.filter(m => !m.is_user);
    const rows = bots.map((m, i) => ({ i: i + 1, ...extractStatus(m.mes) }));
    const withBlock = rows.filter(r => Object.keys(r.stats).length >= 2);
    const keyCount = {};
    for (const r of withBlock) for (const k of Object.keys(r.stats)) keyCount[k] = (keyCount[k] || 0) + 1;
    const keys = Object.entries(keyCount).filter(([, n]) => n >= Math.max(2, withBlock.length * 0.4)).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 8);
    const findings = [];
    const add = (severity, title, detail, examples = []) => findings.push({ severity, category: '상태창', title, detail, examples });
    if (!withBlock.length) {
        add('medium', '봇 답장에서 상태창·수치를 찾지 못했어요', '상태창을 매 답장 출력하는 봇이라면 형식이 지켜지지 않고 있어요. 카드에 상태창 템플릿을 한 번만 정확히 두고, 예시 대사에도 같은 형식을 넣으세요.');
        return { rows, keys, findings, withBlock: 0, total: bots.length };
    }
    const missing = rows.filter(r => Object.keys(r.stats).length < 2);
    if (missing.length && withBlock.length >= bots.length * 0.5) add('high', `상태창이 빠진 답장이 ${missing.length}개 있어요`, '상태창이 있다가 없다가 하면 수치를 추적할 수 없어요. 카드의 상태창 지시를 "every reply ends with" 처럼 분명하게 쓰고, 예시 대사에도 넣으세요.', missing.slice(0, 8).map(r => `${r.i}번째 답장`));
    const dropped = keys.filter(k => withBlock.some(r => !(k in r.stats)));
    if (dropped.length) add('medium', `가끔 사라지는 항목이 ${dropped.length}개 있어요`, '상태창 항목이 답장마다 달라지면 모델이 값을 잊어버려요. 항목 이름과 순서를 고정하세요.', dropped.map(k => `${k}: ${withBlock.filter(r => k in r.stats).length}/${withBlock.length}번 나옴`));
    const over = [];
    const jumps = [];
    for (const k of keys) {
        let prev = null;
        for (const r of withBlock) {
            const s = r.stats[k];
            if (!s) continue;
            if (s.max !== null && s.v > s.max) over.push(`${r.i}번째 답장 ${k}: ${s.v}/${s.max}`);
            if (prev && prev.v !== 0) {
                const base = s.max || Math.max(Math.abs(prev.v), 1);
                if (Math.abs(s.v - prev.v) / base >= 0.5 && Math.abs(s.v - prev.v) >= 5) jumps.push(`${k}: ${prev.v} → ${s.v} (${r.i}번째 답장)`);
            }
            prev = s;
        }
    }
    if (over.length) add('high', `최대치를 넘은 수치가 ${over.length}번 나왔어요`, '현재값이 최대값보다 크면 계산이 틀린 거예요. 카드에 상한(cap) 규칙을 적어두세요.', over.slice(0, 6));
    if (jumps.length) add('low', `크게 튄 수치가 ${jumps.length}번 있어요`, '전투·보상처럼 이유가 있으면 괜찮아요. 아무 일 없이 바뀌었다면 수치가 리셋되거나 지어낸 거예요.', jumps.slice(0, 6));
    // v4.8 format checks: item order, where the block sits, and the card's own status template
    const orderOf = (r) => r.order.filter(k => keys.includes(k)).join(' › ');
    const orders = new Map();
    for (const r of withBlock) { const o = orderOf(r); if (o.includes('›')) orders.set(o, (orders.get(o) || 0) + 1); }
    if (orders.size > 1) {
        const main = [...orders.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const off = withBlock.filter(r => orderOf(r).includes('›') && orderOf(r) !== main);
        add('low', `항목 순서가 바뀐 답장이 ${off.length}개 있어요`, `대부분은 ‘${main}’ 순서예요. 순서가 흔들리면 모델이 항목을 빠뜨리기 쉬워요. 카드의 상태창 템플릿 순서를 고정하세요.`, off.slice(0, 6).map(r => `${r.i}번째 답장: ${orderOf(r)}`));
    }
    const places = { top: '맨 위', middle: '중간', bottom: '맨 아래' };
    const posCount = {};
    for (const r of withBlock) if (r.pos) posCount[r.pos] = (posCount[r.pos] || 0) + 1;
    if (Object.keys(posCount).length > 1) {
        const mainPos = Object.entries(posCount).sort((a, b) => b[1] - a[1])[0][0];
        const off = withBlock.filter(r => r.pos && r.pos !== mainPos);
        add('low', `상태창 위치가 바뀐 답장이 ${off.length}개 있어요`, `대부분은 답장 ${places[mainPos]}에 있어요. 위치가 들쭉날쭉하면 읽기 어렵고 형식도 깨지기 쉬워요. 카드에 “every reply ends with” 처럼 위치를 적어 두세요.`, off.slice(0, 6).map(r => `${r.i}번째 답장: ${places[r.pos]}`));
    }
    const tmplKeys = Object.keys(extractStatus(template).stats);
    if (tmplKeys.length >= 2) {
        const seen = new Set(withBlock.flatMap(r => Object.keys(r.stats)));
        const never = tmplKeys.filter(k => !seen.has(k));
        const extra = keys.filter(k => !tmplKeys.includes(k));
        if (never.length) add('medium', `카드 상태창의 항목 ${never.length}개가 답장에 한 번도 안 나왔어요`, '첫 메시지·예시 대사의 상태창에 있는 항목이에요. 봇이 이 항목을 잊고 있어요. 항목 이름을 카드와 똑같이 쓰라고 적어 두세요.', never.slice(0, 8));
        if (extra.length) add('low', `카드 상태창에 없는 항목 ${extra.length}개가 생겼어요`, '이름이 조금 바뀐 항목일 수 있어요. 카드의 항목 이름과 같은지 확인하세요.', extra.slice(0, 8));
    }
    return { rows, keys, findings, withBlock: withBlock.length, total: bots.length, template: tmplKeys.length >= 2 };
}

function statusTableHtml(tr) {
    if (!tr.keys.length) return '';
    const rows = tr.rows.filter(r => Object.keys(r.stats).length >= 2).slice(-12);
    return `<div class="bt-stat-table-wrap"><table class="bt-stat-table">
        <thead><tr><th>답장</th>${tr.keys.map(k => `<th>${escapeHtml(k)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => `<tr><td>${r.i}</td>${tr.keys.map(k => { const s = r.stats[k]; return `<td class="${!s ? 'miss' : s.max !== null && s.v > s.max ? 'bad' : ''}">${s ? `${s.v}${s.max !== null ? `<small>/${s.max}</small>` : ''}` : '—'}</td>`; }).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
}

// --- type-specific AI checks ---

const KIND_CHECKS = {
    multi: ['캐릭터 구분', '말투 차별화', '분량 배분', '관계·상호작용'],
    sim: ['세계 규칙 일관성', '상태 추적', '상태창 형식', 'NPC 다양성', '선택의 결과', '진행 속도', '유저 주도권'],
    rpg: ['규칙 명확성', '수치 일관성', '판정·실패', '난이도', '인벤토리·퀘스트 추적', '상태창 형식', '전투 재미', '유저 주도권'],
};

let kindCache = null; // { char, status, card, chat }

function kindDoctorHtml() {
    return `
      <section class="bt-card" id="bt_doc_kind_card" style="display:none">
        ${cardHead('Bot type check', '<span id="bt_doc_kind_title">봇 종류 검사</span>', '봇 종류에 맞는 기준으로 카드와 채팅을 검사해요. 종류는 준비 탭의 봇 종류에서 바꿀 수 있어요.')}
        <div class="bt-vset-btns">
          <button type="button" class="bt-vset-btn" id="bt_docbtn_status"><span class="bt-doc-ico">${ico('table-list')}</span><span class="bt-vset-text"><b>상태창·수치 추적</b><small>AI 없이 바로. 봇 답장의 상태창에서 수치를 뽑아 빠진 답장, 사라진 항목, 최대치 초과, 이유 없이 튄 값을 찾아요.</small></span>${ico('chevron-right')}</button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_kcard"><span class="bt-doc-ico">${ico('id-card')}</span><span class="bt-vset-text"><b>카드 검사</b><small>캐릭터 구분, 규칙·수치 정의, 상태창 템플릿, 진행 구조를 봐요.</small></span>${ico('chevron-right')}</button>
          <button type="button" class="bt-vset-btn" id="bt_docbtn_kchat"><span class="bt-doc-ico">${ico('comments')}</span><span class="bt-vset-text"><b>채팅 검사</b><small>지금 채팅에서 캐릭터가 섞이는지, 규칙·수치·상태창을 지키는지, 플레이가 재밌는지 봐요.</small></span>${ico('chevron-right')}</button>
        </div>
      </section>
      <div id="bt_doc_kind" class="bt-result"></div>`;
}

function runStatusTrack() {
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string');
    if (msgs.filter(m => !m.is_user).length < 2) { toastr.warning('봇 답장이 있는 채팅을 열어주세요'); return; }
    if (kindCache?.char !== char.avatar) kindCache = { char: char.avatar };
    kindCache.status = { time: Date.now(), ...trackStatus(msgs, statusTemplate(char)) };
    renderKindResults();
    setStatus(`✅ 상태창 추적 완료 — 답장 ${kindCache.status.total}개 중 ${kindCache.status.withBlock}개에서 수치를 찾았어요`);
    scrollPanelTo($id('doc_kind'));
}

async function runKindCheck(mode) {
    if (running) { toastr.warning('다른 작업이 진행 중이에요'); return; }
    const char = getCurrentCharacter();
    if (!char) { btError('1:1 캐릭터 채팅을 열어주세요'); return; }
    const cd = await loadCharData(char);
    const kind = botKind(cd);
    if (kind === 'single') { toastr.info('1인 캐릭터봇은 다른 진단을 쓰면 돼요'); return; }
    const s = getSettings();
    const msgs = ctx().chat.filter(m => m && !m.is_system && typeof m.mes === 'string');
    if (mode === 'chat' && msgs.filter(m => !m.is_user).length < 2) { toastr.warning('봇 답장이 있는 채팅을 열어주세요'); return; }
    const status = (kind === 'sim' || kind === 'rpg') && mode === 'chat' ? trackStatus(msgs.slice(-40), statusTemplate(char)) : null;
    const checks = KIND_CHECKS[kind];
    const roster = rosterOf(cd);
    if (running) return; // pressed twice while the lines above were waiting
    running = true;
    updateRunState();
    try {
        const system = [
            `You are an expert designer and tester of ${{ multi: 'multi-character roleplay bots', sim: 'simulation roleplay bots', rpg: 'RPG / game-master roleplay bots' }[kind]} for SillyTavern.`,
            mode === 'card'
                ? 'Review the CARD (and its lorebook summary): is everything the model needs to run this kind of bot well clearly defined and playable?'
                : 'Review the CHAT: does the bot actually run this kind of bot well? Quote exact bot lines as evidence and trace each problem to the card when possible.',
            funGuard(cd),
            STOCK_RULE,
            pasteLangRule(cd),
            NO_SHIP_RULE,
            `Score each of these checks 0-100: ${checks.join(', ')}.`,
            kind === 'multi' && roster.length ? 'Also give per_character: how well each listed character comes through (distinct voice, presence, faithful to their own canon).' : 'per_character may be an empty list.',
            'Everything human-readable in natural Korean. "where" = card field (description|personality|scenario|first_mes|mes_example|system_prompt|post_history|char_note|lorebook). "quote" = exact text from the card (card review) or a bot line (chat review). "paste" = ready-to-paste fix.',
            'Limits: issues ≤ 12, per_character ≤ 10. JSON rules: straight double quotes, escape " inside strings, no trailing commas. Output ONE JSON object only:',
            `{"score": <0-100>, "summary": "<2-3 sentences>", "checks": [{"name": "", "score": 0, "comment": ""}], "per_character": [{"name": "", "score": 0, "comment": ""}],`,
            ` "issues": [{"severity": "high"|"medium"|"low", "check": "<one of the checks>", "character": "<the character this is about, or empty>", "problem": "", "quote": "", "where": "", "fix": "", "paste": "", ${FUN_IMPACT_DOC}}]}`,
        ].join('\n');
        const stats = await analyzeTokens(char);
        const lore = stats.lore.filter(e => e.enabled).slice(0, 30).map(e => `- ${e.constant ? '[constant]' : `[${e.keys.slice(0, 3).join(', ')}]`} ${e.name}: ${truncate(e.content.replace(/\s+/g, ' '), 300)}`).join('\n');
        const { userName, charName } = testerNames();
        const prompt = [
            `[Character card]\n${truncate(collectCard(char), 12000)}`,
            lore ? `[Lorebook summary]\n${lore}` : '',
            mode === 'chat' ? `[Chat — last ${Math.min(msgs.length, 30)} messages]\n${msgs.slice(-30).map(m => `${m.is_user ? userName : charName}: ${truncate(m.mes, 1500)}`).join('\n\n')}` : '',
            status ? `[Status-window auto tracking]\n${status.findings.map(f => `- ${f.title}${f.examples?.length ? `: ${f.examples.slice(0, 3).join('; ')}` : ''}`).join('\n') || '- no problems'}` : '',
            'Now output the JSON.',
        ].filter(Boolean).join('\n\n');
        const r = await requestJsonComplete({ system: withCustom(system, 'doctor'), prompt, profileId: s.evalProfile, maxTokens: evalTokens(), label: mode === 'card' ? `🧩 ${BOT_KINDS[kind].short} 카드 검사 중…` : `🧩 ${BOT_KINDS[kind].short} 채팅 검사 중…` });
        r.issues = arr(r.issues).filter(x => x && !hasShip(`${x.problem} ${x.fix} ${x.paste}`) && !isStockNote(x.check, x.problem));
        if (kindCache?.char !== char.avatar) kindCache = { char: char.avatar };
        kindCache[mode] = { time: Date.now(), kind, result: r };
        if (status) kindCache.status = { time: Date.now(), ...status };
        renderKindResults();
        setStatus(`✅ ${BOT_KINDS[kind].short} ${mode === 'card' ? '카드' : '채팅'} 검사 완료 — ${r.score ?? '?'}점`);
        setMinimized(false);
        scrollPanelTo($id(`kind_${mode}_view`));
    } catch (e) {
        console.error(LOG, e);
        if (e.raw) btError('결과 형식이 깨졌어요. 한 번 더 눌러주세요.');
        setStatus(`❌ 검사 실패: ${e.message}`);
    } finally {
        running = false;
        updateRunState();
    }
}

function kindResultHtml(mode, data) {
    if (!data?.result) return '';
    const r = data.result;
    const checks = arr(r.checks).map(c => meterHtml(escapeHtml(c.name || ''), c.score ?? null, { sub: c.comment })).join('');
    const per = arr(r.per_character).map(c => meterHtml(escapeHtml(c.name || ''), c.score ?? null, { sub: c.comment })).join('');
    const issues = arr(r.issues).map((x, i) => `
        <article class="bt-issue bt-sev-line-${SEV_ORDER[x.severity] !== undefined ? x.severity : 'low'}">
            <div class="bt-issue-head">${sevTag(x.severity)}<span class="bt-issue-cat">${escapeHtml(x.check || '')}</span>${x.character ? `<span class="bt-tag">${escapeHtml(x.character)}</span>` : ''}${x.where ? `<span class="bt-tag bt-tag-ghost">${escapeHtml(FIELD_LABEL[x.where] || x.where)}</span>` : ''}${funBadge(x.fun_impact, x.fun_note)}${contBadge(x.continuity)}</div>
            <div class="bt-fixwhat">${escapeHtml(x.problem || '')}</div>
            ${x.quote ? `<blockquote class="bt-quote">${escapeHtml(x.quote)}</blockquote>` : ''}
            ${x.fix ? `<div class="bt-prose bt-muted">${prose(x.fix)}</div>` : ''}
            ${x.paste ? `<pre class="bt-paste">${escapeHtml(x.paste)}</pre><div class="bt-actions bt-actions-end"><button type="button" class="bt-btn bt-btn-sm bt-k-copy" data-mode="${mode}" data-i="${i}">${ico('copy')}<span>복사</span></button><button type="button" class="bt-btn bt-btn-sm bt-btn-primary bt-k-apply" data-mode="${mode}" data-i="${i}">${ico('file-import')}<span>${mode === 'card' && x.quote ? '이 부분 바꾸기' : '카드에 넣기'}</span></button></div>` : ''}
        </article>`).join('');
    return `
        <section class="bt-card bt-hero">
            ${ringHtml(Math.max(0, Math.min(100, Number(r.score) || 0)))}
            <div class="bt-hero-meta"><span class="bt-eyebrow">${BOT_KINDS[data.kind]?.short || ''} · ${mode === 'card' ? '카드' : '대화'}</span><h3>${mode === 'card' ? '카드 검사' : '채팅 검사'}</h3><div class="bt-hero-sub"><span>${escapeHtml(whenText(data.time))}</span></div></div>
        </section>
        ${r.summary ? `<section class="bt-card bt-summary">${ico('puzzle-piece')}<div class="bt-prose">${prose(r.summary)}</div></section>` : ''}
        ${checks ? `<section class="bt-card">${cardHead('', '항목별 점수')}<div class="bt-meters">${checks}</div></section>` : ''}
        ${per ? `<section class="bt-card">${cardHead('', '캐릭터별')}<div class="bt-meters">${per}</div></section>` : ''}
        ${issues ? `<section class="bt-card">${cardHead('', '고칠 곳')}<div class="bt-stack">${issues}</div></section>` : ''}`;
}

function renderKindResults() {
    const el = $id('doc_kind');
    if (!el) return;
    const k = kindCache;
    if (!k || k.char !== getCurrentCharacter()?.avatar) { el.innerHTML = ''; return; }
    const st = k.status;
    const stFind = arr(st?.findings).map(f => `
        <article class="bt-issue bt-sev-line-${f.severity}">
            <div class="bt-issue-head">${sevTag(f.severity)}<span class="bt-issue-cat">${escapeHtml(f.category)}</span></div>
            <div class="bt-fixwhat">${escapeHtml(f.title)}</div>
            <div class="bt-prose bt-muted">${prose(f.detail)}</div>
            ${f.examples?.length ? `<ul class="bt-list bt-examples">${f.examples.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
        </article>`).join('');
    el.innerHTML = `
        ${st ? `<section class="bt-card">${cardHead('Status', '상태창·수치 추적', `봇 답장 ${st.total}개 중 ${st.withBlock}개에서 수치를 찾았어요.`)}
            ${statusTableHtml(st)}
            ${stFind ? `<div class="bt-stack" style="margin-top:12px">${stFind}</div>` : `<div class="bt-callout">${ico('circle-check')}<div class="bt-prose"><p>상태창 형식과 수치가 잘 이어지고 있어요.</p></div></div>`}
        </section>` : ''}
        <div id="bt_kind_card_view" class="bt-result">${kindResultHtml('card', k.card)}</div>
        <div id="bt_kind_chat_view" class="bt-result">${kindResultHtml('chat', k.chat)}</div>`;
    el.querySelectorAll('.bt-k-copy').forEach(b => b.addEventListener('click', () => copyText(k[b.dataset.mode]?.result?.issues?.[Number(b.dataset.i)]?.paste || '')));
    el.querySelectorAll('.bt-k-apply').forEach(b => b.addEventListener('click', async () => {
        const x = k[b.dataset.mode]?.result?.issues?.[Number(b.dataset.i)];
        if (!x) return;
        const ok = b.dataset.mode === 'card' && x.quote
            ? await applyQuoteReplace(x.where || 'description', x.quote, x.paste, x.problem)
            : await openApplyDialog({ field: x.where || 'description', text: x.paste, reason: x.problem });
        if (ok) { b.classList.add('disabled'); b.querySelector('span').textContent = '적용됨'; }
    }));
}

function bindKindDoctor() {
    $id('docbtn_status').addEventListener('click', () => { if (!running) runStatusTrack(); });
    $id('docbtn_kcard').addEventListener('click', () => runKindCheck('card'));
    $id('docbtn_kchat').addEventListener('click', () => runKindCheck('chat'));
}


