// ---------------------------------------------------------------------------
// 수정 검증 (v4.20.0): the same messages on the card before / after a change, side by side.
// Bot Tester only recommends. The creator presses 확정 / 되돌리기 / 한 번 더 테스트.
// ---------------------------------------------------------------------------

/** Most tests per side. */
const VERIFY_MAX = 4;

const verifyCount = () => Math.max(2, Math.min(VERIFY_MAX, Number(getSettings().verifyRuns) || 2));

/** A verification that a reload cut off still says "pending": treat it as stopped. */
function verifyStateOf(item) {
    const st = item?.verify?.state || '';
    return st === 'pending' && verifying?.itemId !== item.id ? 'aborted' : st;
}

const sameText = (a, b) => String(a ?? '').replace(/\r\n?/g, '\n') === String(b ?? '').replace(/\r\n?/g, '\n');

/** Which text is in the card right now: 'before' | 'after' | 'other' (edited by hand) | '' (cannot tell). */
async function cardSideNow(item) {
    if (item.kind === 'field') {
        const cur = readField(item.field);
        if (cur === null) return '';
        return sameText(cur, item.after) ? 'after' : sameText(cur, item.before) ? 'before' : 'other';
    }
    if (item.kind === 'lore-back') return loreRowsSide(item.world, item.rows);
    const e = (await loadWorld(item.world))?.entries?.[item.uid];
    if (!e) return 'other';
    if (item.kind === 'lore-keys') { const cur = arr(e.key).map(String).join('\n'); return cur === arr(item.after).join('\n') ? 'after' : cur === arr(item.before).join('\n') ? 'before' : 'other'; }
    if (item.kind === 'lore-place') { const cur = placeNow(e); return samePlace(cur, item.after) ? 'after' : samePlace(cur, item.before) ? 'before' : 'other'; }
    if (item.kind === 'lore-edit') return sameText(e.content, item.after) ? 'after' : sameText(e.content, item.before) ? 'before' : 'other';
    return e.disable ? 'before' : sameText(e.content, item.after) ? 'after' : 'other';
}

/** Every log entry put in together with this one and still in the card (v4.31.0). Alone = just this one. */
const groupOf = (cd, item) => (item.group ? arr(cd?.applyLog).filter(x => x.group === item.group && !x.undone) : [item]);

/** Puts the changes in their before / after state. Checks all of them first: never writes over something the creator typed meanwhile. */
async function setCardSide(items, side) {
    const char = getCurrentCharacter();
    const todo = [];
    for (const item of items) {
        const now = await cardSideNow(item);
        if (now === '') throw new Error(editorProblem());
        if (now === 'other') throw new Error('적용한 뒤에 이 내용이 또 바뀌었어요. 직접 고친 글을 지우지 않으려고 멈췄어요');
        if (now !== side) todo.push(item);
    }
    const fields = todo.filter(x => x.kind === 'field');
    for (const item of fields) writeField(item.field, (side === 'before' ? item.before : item.after) ?? '', char);
    if (fields.length && !await flushCardSaves(char)) throw new Error('카드 저장이 확인되지 않았어요');
    for (const item of todo.filter(x => x.kind !== 'field')) {
        if (item.kind === 'lore-back') { await writeLoreRows(item.world, item.rows, side); continue; }
        const data = await loadWorld(item.world);
        const e = data.entries[item.uid];
        if (item.kind === 'lore-keys') e.key = [...arr(side === 'before' ? item.before : item.after)];
        else if (item.kind === 'lore-place') placeWrite(e, side === 'before' ? item.before : item.after);
        else if (item.kind === 'lore-edit') e.content = (side === 'before' ? item.before : item.after) ?? '';
        else e.disable = side === 'before'; // a new lorebook entry: "before" = switched off
        await saveWorld(item.world, data);
        try { ctx().reloadWorldInfoEditor?.(item.world, true); } catch { /* optional */ }
    }
}

/** The card as it is before a change: what a comparison needs to find the tests of the old card. */
const changeBase = async (char) => ({ epochBefore: (await loadCharData(char)).cardEpoch || 0, beforeHash: cardHashNow(char) });

/** Ties entries logged with the same `group` into one change: compared, confirmed and undone together (v4.31.0). */
async function tieGroup(char, group, base, { verify = false, goal = '' } = {}) {
    const cd = await loadCharData(char);
    const list = arr(cd.applyLog).filter(x => x.group === group);
    if (!list.length) return;
    const label = list.length > 1 ? `${list.at(-1).label} 외 ${list.length - 1}곳` : list[0].label;
    Object.assign(list[0], base, { verify: { state: verify ? 'pending' : 'unverified', label, ...(goal ? { goal } : {}) } });
    await saveApplyLog(char, cd);
    renderApplyLog(cd);
    renderActiveStrip();
    if (verify) verifyApply(list[0].id); // in the background; the strip shows progress
}

/** A comparison cut off halfway leaves old text in the card: puts the new text back. Parts edited by hand stay.
 * Returns { put: how many went back, unknown: the parts that could not be read (nothing is known about them yet) }. */
async function restoreAfterSide(items) {
    const back = []; const unknown = [];
    for (const x of items) {
        const now = await cardSideNow(x);
        if (now === 'before') back.push(x); else if (now === '') unknown.push(x);
    }
    if (back.length) await setCardSide(back, 'after');
    return { put: back.length, unknown };
}

/** The criteria a change was made for. Records made before v4.31.0 have one `target`. */
const verifyTargets = (v) => (arr(v?.targets).length ? arr(v.targets) : v?.target ? [v.target] : []);

/** What is kept of one evaluated run. */
function verifySide(run) {
    const e = run.eval;
    return { id: run.id, script: run.script, replies: run.replies, overall: e.overall, fun: e.fun ?? null, crit: e.crit || null, ev: e.ev || {}, sheet: e.sheet || '', method: e.method || '' };
}

/**
 * One test run for verification (new chat, always evaluated). Graded like any other test (v4.31.0): the test of the old card is
 * reused from before the fix, and grading only the new ones twice made every fix look worse than it was. Returns the run or null.
 */
async function runVerifyTest(label, script, before) {
    return runTest(script ? script.length : null, { script, label, before, forceEval: true, forceNewChat: true, verify: true, noBaseline: true });
}

/** Tests a change: `more` = one more test per side, otherwise up to the number set in the settings. */
async function verifyApply(itemId, { more = false } = {}) {
    const char = getCurrentCharacter();
    if (!char) return;
    if (verifying || running) { toastr.warning('이미 테스트·검증이 진행 중이에요'); return; }
    const c = ctx();
    let cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item || item.undone) return;
    const origChat = c.getCurrentChatId?.() || '';
    const v = item.verify || {};
    const group = groupOf(cd, item);
    const hadResult = !!v.result;
    verifying = { itemId, step: '준비' };
    stopRequested = false;
    const step = (t) => { verifying.step = t; renderActiveStrip(); };
    const still = () => { if (getCurrentCharacter()?.avatar !== char.avatar) throw new Error('그사이 다른 캐릭터로 바뀌었어요'); };
    let a = []; let b = [];
    try {
        if (!await setVerifyState(char, itemId, { state: 'pending', error: '' })) throw new Error('비교 기록을 저장하지 못했어요');
        const start = [];
        for (const x of group) start.push(await cardSideNow(x));
        if (start.includes('')) throw new Error(editorProblem());
        if (start.includes('other')) throw new Error('적용한 뒤에 이 내용이 또 바뀌어서, 이 수정만 따로 비교할 수 없어요');
        if (start.includes('before')) await setCardSide(group, 'after'); // an earlier comparison was cut off halfway

        const classic = getSettings().evalMode === 'classic';
        const sheet = classic ? '' : critHash(critItems(cd));
        const want = verifyTargets(v);
        const targets = critItems(cd).filter(x => want.some(t => t.id === x.id && t.text === x.text));
        const ids = targets.map(x => x.id);
        // earlier tests of this same change count as long as the grading is the same
        const usable = (x) => classic ? !x.crit : (!sheet || x.sheet === sheet);
        const now = `${cardHashNow(char)}:${cd.cardEpoch || 0}`; // the rest of the card must be the same too
        const old = Object.fromEntries(group.filter(x => x.kind === 'field').map(x => [x.field, x.before]));
        const onlyThis = (cd.cardEpoch || 0) === (item.epochBefore ?? -2) + (item.group ? arr(cd.applyLog).filter(x => x.group === item.group).length : 1)
            && (!Object.keys(old).length || !item.beforeHash || fieldsHash({ ...cardFieldsNow(char), ...old }) === item.beforeHash);
        const kept = v.cardHash === now ? { a: arr(v.a).filter(usable), b: arr(v.b).filter(usable) } : { a: [], b: [] };
        a = kept.a.length ? kept.a : onlyThis ? baselineRunsFor(cd, item).map(verifySide) : [];
        // no test of the old card: start from the messages that showed the problem, if there are any
        let script = a[0]?.script || arr(cd.runs).find(r => !r.lang && ids.some(id => ['fail', 'partial'].includes(r.eval?.crit?.[id])))?.script || null;
        const same = (x) => JSON.stringify(x.script) === JSON.stringify(script);
        a = a.filter(same); b = kept.b.filter(same);
        const n = Math.min(VERIFY_MAX, more ? Math.max(a.length, b.length) + 1 : verifyCount());
        if (!kept.a.length) a = a.slice(0, n);
        let sceneAdded = !!v.sceneAdded;
        const save = () => setVerifyState(char, itemId, { a, b, sceneAdded, cardHash: now });

        const test = async (side) => {
            const list = side === 'before' ? a : b;
            const label = `${side === 'before' ? '수정 전' : '수정 후'} ${list.length + 1}/${n}`;
            if (stopRequested) throw new Error('중단했어요'); // pressed between two tests: the next one would clear it
            step(label);
            const run = await runVerifyTest(label, script, side === 'before');
            if (!run?.eval) throw new Error(stopRequested ? '중단했어요' : '테스트가 중간에 멈췄어요');
            still();
            if (!script) script = run.script;
            list.push(verifySide(run));
            await save();
        };
        const unseen = () => targets.filter(t => a.every(x => !x.crit?.[t.id] || x.crit[t.id] === 'na'));
        // several problems at once: a new scene (and testing the old card again) only when most of them never came up
        const missing = () => !sceneAdded && a.length > 0 && unseen().length * 2 > targets.length;
        const addScene = async () => {
            // the messages never lead to the situation the fix is about: add one turn that does
            step('확인할 장면 쓰기');
            cd = await loadCharData(char);
            const todo = unseen();
            const extra = await withTimer('📝 고치려던 문제가 드러날 장면 쓰는 중…', generateTestBatch(Math.min(2, todo.length), cd, { criteria: todo, after: script }));
            still();
            script = [...script, ...extra];
            sceneAdded = true; a = []; b = [];
        };
        if (missing()) await addScene();
        if (a.length < n) {
            await setCardSide(group, 'before');
            try {
                await test('before');
                if (missing()) await addScene();
                while (a.length < n) await test('before');
            } finally { still(); await setCardSide(group, 'after'); }
        } else await setCardSide(group, 'after');
        while (b.length < n) await test('after');

        if (new Set([...a, ...b].map(x => x.method)).size > 1) {
            // e.g. the pass re-check failed in one run: those scores are more lenient and cannot be compared
            const best = [...a, ...b].map(x => x.method).sort((x, y) => y.length - x.length)[0];
            a = a.filter(x => x.method === best); b = b.filter(x => x.method === best);
            await save();
        }
        cd = await loadCharData(char);
        const result = judgeFix({ targets: ids, goal: v.goal || '', items: classic ? [] : critItems(cd), a, b });
        const t = pickCompareTurn(a, b, [...result.targets.filter(x => x.move).map(x => x.id), ...ids, ...result.down.map(x => x.id), ...result.up.map(x => x.id)].filter(Boolean));
        const pick = t ? { msg: t.a.script[t.i], a: t.a.replies[t.i], b: t.b.replies[t.i], turn: t.i + 1 } : null;
        cd.abLast = null; // the card below replaces an older manual comparison
        await saveCharData(char, cd);
        await setVerifyState(char, itemId, { state: 'review', a, b, result, pick, sceneAdded, cardHash: now });
        setStatus(`✅ 비교 끝 — ${FIX_REC_LABEL[result.rec]}`);
        verifying = null;
        await reopenChat(origChat);
        try { notifyFinish('ok', '수정 검증 끝'); } catch { /* optional */ }
        toastr.info(`수정 전·후 비교가 끝났어요. 결과 탭에서 보고 확정해 주세요. (${FIX_REC_LABEL[result.rec]})`, '봇 테스터', { timeOut: 9000 });
        openFixReview(itemId);
    } catch (e) {
        console.error(LOG, e);
        verifying = null;
        await setVerifyState(char, itemId, { state: hadResult ? 'review' : 'aborted', error: e.message });
        toastr.warning(`비교를 끝내지 못했어요: ${e.message}. 끝난 테스트는 남아 있어요. 적용 기록에서 이어서 하거나 되돌릴 수 있어요.`, '봇 테스터', { timeOut: 9000 });
        if (getCurrentCharacter()?.avatar === char.avatar) await reopenChat(origChat);
    } finally {
        verifying = null;
        renderActiveStrip();
        updateRunState();
        const ch = getCurrentCharacter();
        if (ch) { const d = await loadCharData(ch); renderApplyLog(d); renderFixReview(d); }
    }
}

async function reopenChat(id) {
    const c = ctx();
    if (!id || !c.openCharacterChat || c.getCurrentChatId?.() === id) return;
    try { await c.openCharacterChat(id); } catch (e) { console.warn(LOG, 'reopen chat failed', e); }
}

/** The creator's own decision. keep = 수정 후로 확정, otherwise 수정 전으로 되돌리기. */
async function decideFix(itemId, keep) {
    const char = getCurrentCharacter();
    if (!char) return;
    if (verifying || running) { toastr.warning('테스트가 끝난 뒤에 눌러 주세요'); return; }
    let cd = await loadCharData(char);
    const item = arr(cd.applyLog).find(x => x.id === itemId);
    if (!item || item.undone) return;
    try {
        if (keep) {
            if ((await restoreAfterSide(groupOf(cd, item))).unknown.length) throw new Error(editorProblem());
        } else {
            // the entry with the comparison goes last: if one cannot be taken out, the decision stays open
            const list = [...groupOf(cd, item).filter(x => x.id !== itemId), item];
            for (const x of list) if (!await undoApply(x.id)) return;
        }
        cd = await loadCharData(char);
        const it = arr(cd.applyLog).find(x => x.id === itemId);
        const last = arr(it.verify?.b).at(-1)?.id;
        if (keep && arr(cd.runs).some(r => r.id === last)) { cd.abBaselineId = last; await saveCharData(char, cd); }
        // the picked replies stay for the log; the full test replies are no longer needed
        await setVerifyState(char, itemId, { state: !keep ? 'undone' : it.verify?.result ? 'confirmed' : 'accepted', a: undefined, b: undefined });
        if (keep) toastr.success('수정 후 내용으로 확정했어요');
        fixReviewId = null;
        cd = await loadCharData(char);
        renderFixReview(cd);
        renderAbPanel(cd);
    } catch (e) {
        console.error(LOG, e);
        btError(`${keep ? '확정' : '되돌리기'} 실패: ${e.message}`);
    }
}

let fixReviewId = null; // the change whose comparison is open in the result tab

function openFixReview(itemId) {
    fixReviewId = itemId;
    const ch = getCurrentCharacter();
    if (!ch) return;
    loadCharData(ch).then(cd => { if (!isOpenChar(ch)) return; renderFixReview(cd); switchTab('result'); setMinimized(false); scrollPanelTo($id('fix_review')); });
}

/** "2번 중 1번 지킴 · 부분 1번" */
function sideCountText(x) {
    return x?.n ? `${x.n}번 중 ${x.pass}번 지킴${x.partial ? ` · ${x.partial}번은 반만` : ''}` : '확인 못 함';
}

function verifySummaryText(v) {
    if (v?.result) {
        const { target: t, targets: ts, score: s } = v.result;
        if (arr(ts).length > 1) return `고치려던 ${ts.length}개 중 ${ts.filter(x => x.move > 0).length}개 나아짐`;
        return t ? `수정 전 ${sideCountText(t.a)} → 수정 후 ${sideCountText(t.b)}` : s ? `수정 전 ${scoreText(s.a)} → 수정 후 ${scoreText(s.b)}` : '';
    }
    if (!v || typeof v.a !== 'number') return '';
    // records made before v4.20.0
    const f = v.funDelta === null || v.funDelta === undefined ? '' : ` · 재미 ${v.funDelta >= 0 ? '+' : ''}${v.funDelta}`;
    return `수정 전 ${v.a}점 → 수정 후 ${arr(v.b).join('·')}점 (${v.delta >= 0 ? '+' : ''}${v.delta}점${f})`;
}

/** What happened to each problem, when several were fixed at once. */
function targetMoveHtml(list) {
    const kind = (x) => (x.move > 0 ? ['up', 'arrow-up', '나아짐'] : x.move < 0 ? ['down', 'arrow-down', '나빠짐'] : !x.a.n && !x.b.n ? ['', 'question', '확인할 장면이 안 나옴'] : x.a.mean === 1 && x.b.mean === 1 ? ['', 'check', '수정 전에도 지킴'] : ['', 'minus', '그대로']);
    return [...list].sort((x, y) => y.move - x.move).map(x => { const [cls, icon, word] = kind(x); return `<p class="${cls}">${ico(icon)} ${escapeHtml(x.text)} <small>${word}${x.a.n || x.b.n ? ` · 수정 전 ${sideCountText(x.a)} → 수정 후 ${sideCountText(x.b)}` : ''}</small></p>`; }).join('');
}

/** group = every entry put in together with this one. */
function fixReviewHtml(item, group = [item]) {
    const v = item.verify; const r = v.result;
    const open = !item.undone && verifyStateOf(item) === 'review';
    const n = Math.max(arr(v.a).length, arr(v.b).length);
    const many = arr(r.targets).length > 1;
    const lines = (list) => list.length ? list.slice(0, 6).map(x => `<p>${escapeHtml(truncate(x, 400))}</p>`).join('') + (list.length > 6 ? `<p class="bt-note">그 밖에 ${list.length - 6}문장</p>` : '') : '<p class="bt-note">없음</p>';
    const row = (name, a, b) => `<tr><th scope="row">${name}</th><td>${escapeHtml(a)}</td><td>${escapeHtml(b)}</td></tr>`;
    const pct = (x, k) => scoreText(x?.[k]);
    const crit = (list, cls, icon) => list.map(x => `<p class="${cls}">${ico(icon)} ${escapeHtml(x.text)}${x.weight >= 3 ? ' <small>★★★</small>' : ''}</p>`).join('');
    const reply = (label, cls, text) => `<div><span class="bt-ab-badge ${cls}">${label}</span><div class="bt-ab-reply">${escapeHtml(text || '(답장 없음)')}</div></div>`;
    const btn = (cls, icon, label, main) => `<button type="button" class="bt-btn ${main ? 'bt-btn-primary' : ''} ${cls}" data-id="${item.id}">${ico(icon)}<span>${label}</span></button>`;
    const turns = arr(v.a).length && arr(v.b).length ? arr(v.a[0].script).map((msg, i) => `
        <details class="bt-disclosure bt-ab-turn">
          <summary><span>${i + 1}턴</span><small>${escapeHtml(truncate(msg, 60).replace(/\n/g, ' '))}</small>${ico('chevron-down')}</summary>
          <blockquote class="bt-quote">${escapeHtml(msg)}</blockquote>
          <div class="bt-ab-pair">
            <div>${v.a.map((x, k) => reply(`수정 전 ${k + 1}`, '', x.replies[i])).join('')}</div>
            <div>${v.b.map((x, k) => reply(`수정 후 ${k + 1}`, 'bt-ab-badge-b', x.replies[i])).join('')}</div>
          </div>
        </details>`).join('') : '';
    return `
      <section class="bt-card bt-card-accent bt-fix-review">
        ${cardHead('', open ? '이 수정을 확정할까요?' : '수정 전·후 비교', escapeHtml(v.label || item.label || ''))}
        <div class="bt-fix-rec ${r.rec}">${ico({ keep: 'circle-check', revert: 'rotate-left', more: 'flask', look: 'eye' }[r.rec])}<div><b>${open ? FIX_REC_LABEL[r.rec] : escapeHtml(VERIFY_LABEL[v.state] || '')}</b><p>${FIX_REC_TEXT[r.code]}</p></div></div>
        ${many ? `<h5>고치려던 것 ${r.targets.length}개</h5><div class="bt-crit-changes">${targetMoveHtml(r.targets)}</div>` : verifyTargets(v)[0]?.text ? `<h5>고치려던 것</h5><p class="bt-fix-goal">${escapeHtml(verifyTargets(v)[0].text)}</p>` : ''}
        <h5>카드에서 바뀐 문장</h5>
        ${group.map(x => {
            const flat = (t) => (Array.isArray(t) ? t.join(', ') : t);
            const { del, add } = changedSentences(x.kind === 'lore' ? '' : flat(x.before), flat(x.after));
            return `${group.length > 1 ? `<p class="bt-fix-goal"><b>${escapeHtml(x.label || '')}</b></p>` : ''}<div class="bt-fix-changes"><div><span class="bt-ab-badge">수정 전</span>${lines(del)}</div><div><span class="bt-ab-badge bt-ab-badge-b">수정 후</span>${lines(add)}</div></div>`;
        }).join('')}
        <table class="bt-fix-table"><thead><tr><td></td><th scope="col">수정 전</th><th scope="col">수정 후</th></tr></thead><tbody>
          ${r.target ? row('고치려던 문제', sideCountText(r.target.a), sideCountText(r.target.b)) : ''}
          ${row('전체 점수', pct(r.score, 'a'), pct(r.score, 'b'))}
          ${r.fun ? row('재미', pct(r.fun, 'a'), pct(r.fun, 'b')) : ''}
        </tbody></table>
        <div class="bt-crit-changes">${r.down.length ? `<h5>수정 후 나빠진 기준</h5>${crit(r.down, 'down', 'arrow-down')}` : '<p class="bt-note">뚜렷하게 나빠진 다른 기준은 없어요.</p>'}${arr(r.shaky).length ? `<h5>흔들린 기준</h5>${crit(r.shaky, '', 'question')}` : ''}${r.up.length ? `<h5>같이 좋아진 기준</h5>${crit(r.up, 'up', 'arrow-up')}` : ''}</div>
        ${v.pick ? `<h5>같은 말에 한 답장 <small>${v.pick.turn}턴</small></h5><blockquote class="bt-quote">${escapeHtml(v.pick.msg)}</blockquote>
        <div class="bt-ab-pair">${reply('수정 전', '', v.pick.a)}${reply('수정 후', 'bt-ab-badge-b', v.pick.b)}</div>` : ''}
        ${turns ? `<details class="bt-disclosure bt-fix-all"><summary><span>답장 전부 보기</span>${ico('chevron-down')}</summary>${turns}</details>` : ''}
        ${v.sceneAdded ? '<p class="bt-note">원래 대화에는 이 문제가 드러날 장면이 없어서, 확인할 장면을 마지막에 더 넣었어요.</p>' : ''}
        ${open ? `<div class="bt-actions bt-fix-decide">
          ${btn('bt-fix-keep', 'check', '수정 후로 확정', r.rec === 'keep')}
          ${btn('bt-fix-undo', 'rotate-left', '수정 전으로 되돌리기', r.rec === 'revert')}
          ${n < VERIFY_MAX ? btn('bt-fix-more', 'flask', '한 번 더 테스트', r.rec === 'more') : ''}
        </div>
        <p class="bt-note">지금 카드에는 수정 후 내용이 들어 있어요. 확정하기 전까지 언제든 되돌릴 수 있어요.${n < VERIFY_MAX ? ` 한 번 더 테스트하면 수정 전과 후를 ${n + 1}번씩 비교해요.` : ''}</p>`
            : `<div class="bt-actions bt-actions-end">${btn('bt-fix-close', 'xmark', '닫기', false)}</div>`}
      </section>`;
}

/** Shows the comparison asked for, else the newest one that waits for a decision. */
function renderFixReview(data) {
    const el = $id('fix_review');
    if (!el) return;
    const log = arr(data?.applyLog).filter(x => x.verify?.result);
    const item = log.find(x => x.id === fixReviewId) || log.find(x => !x.undone && verifyStateOf(x) === 'review');
    const group = item?.group ? arr(data?.applyLog).filter(x => x.group === item.group) : undefined;
    el.innerHTML = item ? fixReviewHtml(item, group) : '';
    if (!item) return;
    const busy = running || !!verifying;
    const on = (cls, fn) => el.querySelectorAll(cls).forEach(b => { b.classList.toggle('disabled', busy); b.addEventListener('click', fn); });
    on('.bt-fix-keep', () => decideFix(item.id, true));
    on('.bt-fix-undo', () => decideFix(item.id, false));
    on('.bt-fix-more', () => verifyApply(item.id, { more: true }));
    on('.bt-fix-close', () => { fixReviewId = null; renderFixReview(data); });
}
