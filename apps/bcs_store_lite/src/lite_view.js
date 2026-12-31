'use strict';
/* What BCS Store Lite shows for a state of the updater: { status, code, install, check }. Pure. */
const ota = require('./bcs_ota.js');

const percent = (b) => (b && b.total ? Math.min(100, Math.floor(100 * (b.progress || 0) / b.total)) : null);

/* m: { connected, st, secret, feed: BCS-stats' source or null, told: BCS has answered this install, active, locked, code, storeId, url, restart } */
function view(m) {
    const out = { status: '', code: m.told ? m.code : '', install: '', check: false };
    const say = (s) => Object.assign(out, { status: s });
    const st = m.st;
    if (!m.connected || !st) { return say('Starting. Please wait a moment.'); }
    if (!m.secret) { return say('Restart the head unit to finish setup, then open BCS Store again.'); }
    if (st.busy) {
        const p = percent(st.busy);
        return say(st.busy.id === m.storeId ? `Installing the full BCS Store${p === null ? '...' : `: ${p}%`}` : 'Getting the head unit ready. Please wait.');
    }
    const row = (st.components || []).find((c) => c && c.id === m.storeId);
    if (row && row.queued) { return say('Installing the full BCS Store...'); }
    out.check = true;
    if (st.online === false) { return say('No internet. Connect the car to Wi-Fi or a phone hotspot, then press Check again.'); }
    if (!m.told) {
        const wrong = m.feed && m.feed.status !== 'ok' && m.feed.status !== 'checking';
        return say(wrong ? 'BCS could not be reached. Press Check again.' : 'Contacting BCS. Please wait a moment.');
    }
    if (!m.active) { return say('This car is not activated yet. Send the car code below to your installer or the BCS Team, then press Check again.'); }
    const src = ota.sourceOf(st, { url: m.url });
    if (row && row.status === 'update' && src && row.source === src.id) {
        out.install = `Install BCS Store ${row.version}`;
        return say(row.error ? `The install did not finish: ${String(row.error).slice(0, 120)}. Press Install to try again.` : 'This car is activated. The full BCS Store is ready to install.');
    }
    if (src && src.status !== 'ok' && src.status !== 'checking') { return say('This car is activated, but the BCS server could not be reached. Press Check again.'); }
    return say('This car is activated. Getting the full BCS Store ready.');
}

module.exports = { view };
