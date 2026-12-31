/*
 * Bot Tester (봇 테스터) — SillyTavern extension
 *
 * 1) Fetches reference pages (Pixiv 百科事典 / 나무위키 / Fandom wiki) about the original character
 * 2) Plays {{user}} automatically and sends test messages to the bot for N turns
 * 3) Asks an LLM to grade how faithful the bot's portrayal is to the source (percent + feedback)
 */

import { jsonrepair } from './lib/jsonrepair.mjs';

const MODULE = 'bot_tester';
const BT_VERSION = '4.40.2';
const LOG = '[BotTester]';
/** A score for status lines: "78%" or "—" when the AI gave none. */
/** A 0-100 score, written the same way everywhere (v4.36.0). */
const scoreText = (v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? `${Math.round(Number(v))}점` : '—');
/** Error toast — but a stop the creator asked for is not an error. */
function btError(msg, ...rest) {
    if (/중단됨/.test(String(msg))) return toastr.info('중단했어요', '', { timeOut: 2000 });
    return toastr.error(msg, ...rest);
}
/** An AI answer's list field: always an array, never null/undefined items. */
const arr = (v) => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const STORE_PREFIX = 'bot_tester::';

const ctx = () => SillyTavern.getContext();

