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
            out = String(await c.generateRaw({ systemPrompt: system, prompt, responseLength: maxTokens, signal }) ?? '').trim();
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

