// ---------------------------------------------------------------------------
// Test prompt (테스트 전용 프롬): switch preset / connection profile while the bot answers tests
// ---------------------------------------------------------------------------

async function presetManager() {
    try { const pm = ctx().getPresetManager?.(); if (pm) return pm; } catch { /* fall through */ }
    try { const m = await import('../../../preset-manager.js'); return m.getPresetManager?.() || null; } catch { return null; }
}

async function listPresets() {
    const pm = await presetManager();
    try { return (pm?.getAllPresets?.() || []).map(String).filter(Boolean); } catch { return []; }
}

async function selectPresetByName(name) {
    // /preset is the documented way to switch the current API's preset
    try {
        await ctx().executeSlashCommandsWithOptions(`/preset ${escapeSlashArg(name)}`);
        return;
    } catch (e) { console.warn(LOG, '/preset failed, trying the preset manager', e); }
    const pm = await presetManager();
    const v = pm?.findPreset?.(name);
    if (v === undefined || v === null || v === -1) throw new Error(`프리셋 “${name}”${josa(name, '을/를')} 찾지 못했어요`);
    pm.selectPreset(v);
}

function currentProfile() {
    const cm = ctx().extensionSettings?.connectionManager;
    return arr(cm?.profiles).find(p => p.id === cm?.selectedProfile) || null;
}

async function presetNow() {
    try { return (await presetManager())?.getSelectedPresetName?.() || ''; } catch { return ''; }
}

/** True once read() gives what was asked for: SillyTavern switches a moment after the command. unknown = the answer when it cannot be read. */
async function settled(read, want, unknown) {
    for (let i = 0; i < 10; i++) {
        const now = await read();
        if (now === want) return true;
        if (!now && unknown) return true;
        await sleep(200);
    }
    return false;
}

/**
 * v4.40.2: puts back the connection / preset noted in s.testRestore and forgets only what is really back,
 * so a switch that failed can be tried again. True when nothing is left to put back.
 */
async function putPromptBack() {
    const s = getSettings();
    const r = s.testRestore;
    if (!r) return true;
    // profile first (it loads its own preset), then the preset that was in use before the test
    if (r.profile) {
        const profileNow = async () => currentProfile()?.name || '';
        try {
            if (await profileNow() !== r.profile) { await ctx().executeSlashCommandsWithOptions(`/profile ${escapeSlashArg(r.profile)}`); await sleep(400); }
            if (await settled(profileNow, r.profile, false)) r.profile = '';
        } catch (e) { console.warn(LOG, 'connection not put back', e); }
    }
    if (r.preset && !r.profile) {
        try {
            if (await presetNow() !== r.preset) { await selectPresetByName(r.preset); await sleep(200); }
            if (await settled(presetNow, r.preset, true)) r.preset = '';
        } catch (e) { console.warn(LOG, 'preset not put back', e); }
    }
    const done = !r.profile && !r.preset;
    if (done) delete s.testRestore;
    saveSettings();
    return done;
}

/** Switches to the test preset/profile and returns a function that switches back (safe to call twice). */
async function applyTestPrompt() {
    const s = getSettings();
    if (s.testRestore) await putPromptBack(); // left over from an earlier test
    const left = s.testRestore || {}; // still not back: that is the one to go back to, not the test one that is on now
    // the preset in use BEFORE any switch (a profile switch changes the preset too)
    const before = left.preset || (s.testPreset || s.testProfile ? await presetNow() : '');
    // noted in settings before each switch, so an interrupted test (closed tab, crash) can be undone on the next start
    const remember = (what) => { s.testRestore = { profile: '', preset: '', at: Date.now(), ...(s.testRestore || {}), ...what }; saveSettings(); };
    if (s.testProfile) {
        const target = getProfiles().find(p => p.id === s.testProfile);
        const cur = currentProfile();
        if (!target) toastr.warning('테스트용 연결 프로필을 찾지 못해서 지금 연결로 테스트해요');
        else if (!cur) toastr.warning('지금 선택된 연결 프로필이 없어서, 끝나고 원래대로 되돌릴 수 없어요. 테스트용 연결 프로필 전환은 건너뛸게요.');
        else if (cur.id !== target.id) {
            remember({ profile: left.profile || cur.name, preset: before });
            try {
                await ctx().executeSlashCommandsWithOptions(`/profile ${escapeSlashArg(target.name)}`);
                await sleep(600);
            } catch (e) { await putPromptBack(); throw e; }
        }
    }
    if (s.testPreset) {
        try {
            const cur = await presetNow();
            if (cur !== s.testPreset) {
                if (before || cur) remember({ preset: before || cur });
                await selectPresetByName(s.testPreset);
                await sleep(300);
            }
        } catch (e) { toastr.warning(`테스트용 프리셋으로 바꾸지 못했어요: ${e.message}`); }
    }
    let done = false;
    return async () => {
        if (done) return;
        done = true;
        if (!await putPromptBack()) toastr.warning('테스트에 쓴 연결이나 프리셋을 원래대로 되돌리지 못했어요. 도구 → 캐붕 응급처치에서 “원래대로”를 눌러 주세요.', '봇 테스터', { timeOut: 12000 });
    };
}

/** A test that was cut off left the test preset/profile on — switch back to what was used before. manual = the creator pressed the button. */
async function restoreInterruptedTestPrompt({ silent = false, manual = false } = {}) {
    const s = getSettings();
    const r = { ...s.testRestore };
    if (!s.testRestore || running) return false;
    const names = [r.preset && `프리셋 “${r.preset}”`, r.profile && `연결 “${r.profile}”`].filter(Boolean).join(', ');
    if (await putPromptBack()) {
        if (!silent) toastr.info(`지난 테스트가 중간에 끊겨서 ${names}(으)로 되돌려 놨어요.`, '봇 테스터', { timeOut: 8000 });
        return true;
    }
    if (!manual) return false;
    const left = s.testRestore;
    const presets = await listPresets();
    // deleted or renamed since: it can never come back, so stop asking for it
    if (left.profile ? !getProfiles().some(p => p.name === left.profile) : presets.length > 0 && !presets.includes(left.preset)) {
        delete s.testRestore;
        saveSettings();
        toastr.warning(`원래 쓰던 ${names}${josa(left.preset || left.profile, '을/를')} 찾지 못했어요. SillyTavern에서 쓸 연결과 프리셋을 직접 골라 주세요.`, '봇 테스터', { timeOut: 12000 });
    } else toastr.warning(`${names}(으)로 되돌리지 못했어요. SillyTavern에서 직접 바꾸거나, 잠시 뒤 다시 눌러 주세요.`, '봇 테스터', { timeOut: 12000 });
    return false;
}

function testPromptLabel() {
    const s = getSettings();
    const parts = [];
    if (s.testPreset) parts.push(`프리셋 “${s.testPreset}”`);
    const prof = s.testProfile ? getProfiles().find(p => p.id === s.testProfile) : null;
    if (prof) parts.push(`연결 “${prof.name}”`);
    return parts.join(' · ');
}

function renderTestPromptNote() {
    const el = $id('testprompt_note');
    if (!el) return;
    const label = testPromptLabel();
    el.innerHTML = label ? `${ico('wand-magic-sparkles')} 테스트 전용 프롬: <b>${escapeHtml(label)}</b> — 테스트하는 동안만 바꾸고 끝나면 원래대로 돌려놔요.` : '';
}

async function fillPresetSelect(sel, value) {
    if (!sel) return;
    const names = await listPresets();
    const opts = ['<option value="">바꾸지 않음 (지금 프리셋)</option>', ...names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)];
    if (value && !names.includes(value)) opts.push(`<option value="${escapeHtml(value)}">${escapeHtml(value)} (지금 API에 없음)</option>`);
    sel.innerHTML = opts.join('');
    sel.value = value || '';
}

/**
 * Calls the LLM. Big output budgets prevent cut-off results, but some APIs reject budgets above
 * their model limit — in that case retry with the next smaller budget automatically.
 */
const EMPTY_ANSWER_MSG = 'AI가 빈 답을 보냈어요. 안전 필터에 걸렸거나 생각(Reasoning)에 토큰을 다 썼을 수 있어요. 설정(톱니 버튼)에서 평가용 연결을 다른 모델로 바꾸거나 최대 토큰을 늘린 뒤 다시 해 주세요.';

/** Errors a shorter answer cannot fix (v4.31.0): a wrong key, no credit left, a model that does not exist. '' = something else. */
function accessProblem(msg) {
    const t = String(msg || '');
    if (/\b429\b|max.?(?:output.?)?tokens|max_completion|context.?length/i.test(t)) return '';
    if (/\b402\b|payment required|insufficient.{0,3}(?:credit|balance|fund)|credit balance/i.test(t)) return '이 연결에 쓸 수 있는 크레딧이 없어요. 충전하거나, 설정(톱니 버튼)에서 다른 연결을 골라 주세요.';
    if (/\b40[13]\b|api.?key|unauthori[sz]ed|forbidden|permission.?denied|authenticat/i.test(t)) return 'API 키가 틀렸거나 이 모델을 쓸 권한이 없어요. SillyTavern의 API 연결에서 키를 확인해 주세요.';
    if (/\b404\b|model.{0,60}(?:not found|not exist|not available)|(?:invalid|unknown|unsupported).?model/i.test(t)) return '고른 모델을 찾을 수 없어요. SillyTavern의 API 연결에서 모델 이름을 확인해 주세요.';
    return '';
}

async function callLLM({ system, prompt, profileId = '', maxTokens = 600 }) {
    if (/\x02/.test(`${system}${prompt}`)) [system, prompt] = await englishInput([String(system ?? ''), String(prompt ?? '')]); // v4.27.0
    let budget = Math.min(maxTokens, tokenCeilings.get(profileId) ?? Infinity);
    let lastErr = null;
    let emptyRetried = false;
    let rateWaits = 0;
    for (let i = 0; i < 8; i++) {
        if (stopRequested) throw new Error('중단됨');
        try {
            const out = await callLLMOnce({ system, prompt, profileId, maxTokens: budget });
            const empty = !stripReasoning(String(out ?? '')).trim();
            if (empty && budget > 4096) throw new Error('empty response');
            if (empty) {
                // once more as-is (often a one-off), then stop instead of passing "" along
                if (!emptyRetried) { emptyRetried = true; console.warn(LOG, 'empty answer, asking once more'); continue; }
                throw new Error(EMPTY_ANSWER_MSG);
            }
            return out;
        } catch (e) {
            if (stopRequested || e?.message === '중단됨') throw new Error('중단됨');
            lastErr = e;
            const msg = `${e?.message || e} ${e?.status || ''}`;
            // SillyTavern itself reports an empty answer as "No message generated": ask once more, then explain it
            if (/no message generated/i.test(msg)) {
                if (!emptyRetried) { emptyRetried = true; console.warn(LOG, 'empty answer (SillyTavern), asking once more'); continue; }
                lastErr = new Error(EMPTY_ANSWER_MSG);
                break;
            }
            const access = accessProblem(msg);
            if (access) { console.warn(LOG, 'the connection refused the request', e); lastErr = new Error(`${access} (${truncate(String(e?.message || e), 160)})`); break; }
            // 429 / quota: wait a bit and send the same request again (10s → 20s → 40s)
            if (RATE_LIMIT_RE.test(msg)) {
                if (rateWaits >= 3) { lastErr = new Error(RATE_LIMIT_MSG); break; }
                const sec = [10, 20, 40][rateWaits++];
                console.warn(LOG, `rate limited (429), waiting ${sec}s`, e);
                await waitWithSkip(sec, `⏳ 요청이 몰려서(429) 잠깐 기다려요 (${rateWaits}/3) ·`);
                continue;
            }
            // only a budget problem is worth retrying smaller (network / auth errors fail fast)
            if (!/empty response|max.?(?:output.?)?tokens|max_completion|too (?:large|long|many)|exceed|limit|length|range|context|invalid|400|422/i.test(msg)) break;
            const next = TOKEN_STEPS.find(t => t < budget);
            if (!next || budget <= 4096) break;
            console.warn(LOG, `request with max ${budget} tokens failed, retrying with ${next}`, e);
            budget = next;
            tokenCeilings.set(profileId, Math.min(tokenCeilings.get(profileId) ?? Infinity, budget));
        }
    }
    throw lastErr || new Error('AI 요청 실패');
}

/** True when a JSON answer stopped before its final closing brace. */
function jsonCutOff(raw) {
    const t = stripReasoning(String(raw || '')).replace(/```[a-zA-Z]*\s*/g, '');
    const a = t.indexOf('{');
    if (a === -1) return false;
    // v4.11.2: a whole answer followed by a note with its own "{" is complete, not cut off
    const end = firstJsonEnd(t.slice(a));
    if (end > 0) { try { JSON.parse(t.slice(a, a + end + 1)); return false; } catch { /* check below */ } }
    const { depth, inStr } = jsonOpenDepth(t.slice(a));
    return depth > 0 || inStr;
}

/** Appends `more` to `raw`, dropping any text the model repeated from the end of `raw`. */
function joinContinuation(raw, more) {
    let m = String(more || '').replace(/^```[a-zA-Z]*\s*/, '');
    const tail = raw.slice(-400);
    for (let n = Math.min(tail.length, m.length, 400); n >= 12; n--) {
        if (tail.endsWith(m.slice(0, n))) { m = m.slice(n); break; }
    }
    return raw + m;
}

/** Asks the model to continue a cut-off answer (up to `times` rounds). */
async function continueIfCut(raw, { system, prompt, profileId, maxTokens, isCut, label }) {
    let out = raw;
    for (let i = 0; i < 2 && isCut(out); i++) {
        const more = await withTimer(`${label} (이어서 받는 중 ${i + 1})`, callLLM({
            system: `${system}\n\nYour previous answer was cut off by the length limit. Continue it EXACTLY from the next character. Output ONLY the missing continuation — no repetition, no preamble, no code fences.`,
            prompt: `${prompt}\n\n[Your previous answer so far — it ends mid-way]\n${out.slice(-8000)}\n\nContinue from the very next character.`,
            profileId,
            maxTokens,
        }));
        if (!more) break;
        out = joinContinuation(out, more);
    }
    return out;
}

function stripReasoning(text) {
    return String(text).replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
        .replace(/^[\s\S]*<\/think(?:ing)?>/i, '') // v4.35.2: some models send only the closing tag
        .trim();
}

