// ---------------------------------------------------------------------------
// LLM helpers
// ---------------------------------------------------------------------------

function getProfiles() {
    return ctx().extensionSettings?.connectionManager?.profiles ?? [];
}

/** Output budget for evaluation JSON (reasoning models spend tokens thinking too). */
function evalTokens() {
    return Math.max(Number(getSettings().evalMaxTokens) || 0, 16000);
}

/**
 * Remembers the largest output budget each connection accepted, so later calls skip failing sizes.
 * v4.11.2: kept per connection profile ('' = current connection) and cleared when a job ends,
 * so one failed request no longer shortens every answer until the page is reloaded.
 */
const tokenCeilings = new Map();
const TOKEN_STEPS = [64000, 32000, 16000, 8192, 4096];

/**
 * v4.32.0: SillyTavern keeps the answer length of a raw request in the user's own setting until the request leaves. Two
 * that start together would mix those lengths up, so the next one starts only after the one before it has left.
 */
let rawGate = Promise.resolve();
function sendRaw(send, signal) {
    const before = rawGate;
    let left;
    rawGate = new Promise(r => { left = r; });
    return before.then(() => {
        if (signal?.aborted) { left(); throw new Error('중단됨'); } // stopped or asked again while waiting: do not spend a request on it
        const { eventSource, event_types } = ctx();
        const names = [event_types?.CHAT_COMPLETION_SETTINGS_READY, event_types?.GENERATE_AFTER_DATA].filter(Boolean);
        const gone = () => setTimeout(left, 200); // SillyTavern puts the length back in the same event
        for (const n of names) eventSource.on(n, gone);
        setTimeout(left, 5000); // no such event in this SillyTavern: do not hold the next one back until the answer
        const work = Promise.resolve().then(send);
        const end = () => { for (const n of names) eventSource.removeListener?.(n, gone); left(); };
        work.then(end, end);
        return work;
    });
}

async function callLLMRaw({ system, prompt, profileId = '', maxTokens = 600 }, signal) {
    const c = ctx();
    const rec = logAiRequest({ system, prompt, profileId, maxTokens });
    try {
        let out;
        if (profileId) {
            const res = await c.ConnectionManagerRequestService.sendRequest(
                profileId,
                [{ role: 'system', content: system }, { role: 'user', content: prompt }],
                maxTokens,
                { stream: false, extractData: true, includePreset: true, includeInstruct: true, signal },
            );
            out = String(res?.content ?? '').trim();
        } else {
            out = String(await sendRaw(() => c.generateRaw({ systemPrompt: system, prompt, responseLength: maxTokens, signal }), signal) ?? '').trim();
        }
        rec.answer = out;
        rec.ms = Date.now() - rec.time;
        return out;
    } catch (e) {
        rec.error = String(e?.message || e);
        rec.ms = Date.now() - rec.time;
        throw e;
    }
}

