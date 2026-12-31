'use strict';
/* BCS Store Lite against a stand-in oap-sdk, its generated screen and an updater's socket (the real client talks to it), from a new car to the
 * install of the full Store. STORE_HMI=ID8 for iDrive 8.   node tools/test_lite.js */
const assert = require('assert');
const EventEmitter = require('events');
const fs = require('fs');
const Module = require('module');
const net = require('net');
const os = require('os');
const path = require('path');
const HERE = path.join(__dirname, '..');
const HMI = process.env.STORE_HMI === 'ID8' ? 'ID8' : 'ID7';
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'lite-'));
process.env.BCS_LINK_SHM = path.join(T, 'shm');
process.env.BCS_OFFLINE = '1';
const SRC = path.join(T, 'app', 'src'), DATA = path.join(T, 'data');
[path.join(T, 'app'), SRC, DATA, path.join(T, 'shm'), path.join(T, 'shm', 'mgu-updater')].forEach((d) => fs.mkdirSync(d));
const mods = JSON.parse(fs.readFileSync(path.join(HERE, 'mgu-app.json'), 'utf8')).modules;
mods.forEach((m) => fs.copyFileSync(path.join(HERE, m), path.join(SRC, path.basename(m))));
let checks = 0;
const ok = (c, why) => { checks += 1; assert.ok(c, why); };
const is = (a, b, why) => { checks += 1; assert.deepStrictEqual(a, b, why); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the screen, by its own description
const desc = JSON.parse(fs.readFileSync(path.join(HERE, 'package/rhmiData/uiDescriptions', HMI, 'uiDescription.json'), 'utf8'));
const comps = {};
class Comp extends EventEmitter {
    constructor(d) { super(); this.d = d; this.cells = Object.assign({}, d.rows[0]); this.visible = d.properties.Visible.value; }
    setValue(r, cell, v) { assert.ok(cell in this.cells, `${this.d.name} has no cell ${cell}`); this.cells[cell] = v; return Promise.resolve(); }
    setProperty(n, v) { this.visible = v; return Promise.resolve(); }
}
const box = desc.containers[1];
Object.keys(box.components).forEach((k) => { comps[box.components[k].name] = new Comp(box.components[k]); });
const text = (n) => { const c = comps[n].cells; const v = n === 'liteCode' ? (HMI === 'ID8' ? c.FrequencyText : c.Text2ndCol) : (c.Text !== undefined ? c.Text : c.PrimaryText); return typeof v === 'string' ? v : ''; };
const shown = (n) => comps[n].visible === 1;
let app;
class OnlineApp extends EventEmitter {
    constructor() {
        super();
        app = this;
        this.packageJson = JSON.parse(fs.readFileSync(path.join(HERE, 'package/package.json'), 'utf8'));
        this.appDescription = { application: { entryPoints: [{ uuid: 'u1' }] } };
        this.startReason = 'ENTRY_POINT';
        this.rhmiApplication = { getByName: (n) => (n === box.name ? {} : comps[n]), mapEntryState: () => Promise.resolve(), openEntryState: () => Promise.resolve() };
        this._appStatusService = {};
    }
    start() { setImmediate(() => this.emit('initialized')); return Promise.resolve(); }
    getEntryPoints() { return [{ getDescription: () => ({ uuid: 'u1' }), init: () => Promise.resolve(), setAvailability: () => Promise.resolve() }]; }
    initialized() { return Promise.resolve(); }
    registerActive() {} registerHmiVisible() {} unregisterHmiVisible() {} registerInactive() {}
    destroyBundles() { return Promise.resolve(); }
}
const logs = [];
const log = (m) => logs.push(String(m));
const load = Module._load;
Module._load = function (name, ...a) {
    if (name === 'oap-sdk/src/core/OnlineApp.js') { return OnlineApp; }
    if (name === 'oap-sdk/src/logging/logging') { return { getSDKLogger: () => ({ info: log, warn: log, error: log }) }; }
    if (name === 'oap-sdk/src/utils/getVin') { return () => Promise.resolve('PM1JR38060WE74953'); }
    return load.call(this, name, ...a);
};

// the updater's socket
const got = [];
let peer = null;
let st = { type: 'state', updater: { version: '10.0.2' }, online: true, unit: { hmi: HMI }, busy: null, sources: [{ id: 'gh', type: 'github', label: 'bcs-asia/app-store', status: 'ok' }],
    components: [{ id: 'bcs_store', kind: 'app', title: 'BCS STORE', version: '3.6.10', installed: '3.6.10', status: 'installed', source: 'gh' }] };
const say = (o) => { st = Object.assign({}, st, o); if (peer) { peer.write(`${JSON.stringify(st)}\n`); } return sleep(60); };
const server = net.createServer((s) => {
    peer = s;
    let buf = '';
    s.on('data', (d) => { buf += d; for (let n; (n = buf.indexOf('\n')) >= 0; buf = buf.slice(n + 1)) { got.push(JSON.parse(buf.slice(0, n))); } });
    s.on('error', () => {});
    s.write(`${JSON.stringify(st)}\n`);
});
const last = (op) => got.filter((m) => m.op === op).slice(-1)[0];
const count = (op) => got.filter((m) => m.op === op).length;

const FEED = 'https://bcs-stats.bcs-asia.workers.dev/v1/feed.json', OTA = 'https://bcs-ota.bcs-asia.workers.dev/catalog.json';
const GH = st.sources[0], base = st.components;
server.listen(path.join(T, 'shm', 'mgu-updater', 'updater.sock'), () => {
    require(path.join(SRC, 'lite.js'));
    let id = '', feed, srv;
    sleep(300).then(() => {
        ok(count('hello') === 1 && count('source-add') === 0, 'nothing is asked without the updater\'s key');
        ok(/^Restart the head unit/.test(text('liteStatus')), text('liteStatus'));
        ok(!shown('liteCode') && !shown('liteInstall'));
        fs.writeFileSync(path.join(DATA, 'updater-secret'), 'k3y');
        return say({});
    }).then(() => {
        id = fs.readFileSync(path.join(DATA, 'install-id'), 'utf8').trim();
        const a = last('source-add');
        is([a.type, a.url, a.secret], ['https', `${FEED}?id=${id}&v=3.6.10&hmi=${HMI}&vin=PM1JR38060WE74953`, 'k3y'], 'the check-in is the full Store\'s own');
        ok(/^Contacting BCS/.test(text('liteStatus')) && !shown('liteCode'), 'no car code before BCS has heard of the car');
        return say({}).then(() => is(count('source-add'), 1, 'asked once'));
    }).then(() => {
        feed = { id: 'feed', type: 'https', label: last('source-add').url, status: 'ok', codes: [] };
        return say({ sources: [GH, feed], components: base.concat([{ id: 'bcs-remote-lock', source: 'feed' }]) });
    }).then(() => {
        ok(/not activated yet/.test(text('liteStatus')) && shown('liteCode') && text('liteCode') === id.slice(0, 8).toUpperCase(), 'the car code');
        ok(!shown('liteInstall') && shown('liteCheck'));
        is([count('source-add'), count('code-add'), count('source-remove')], [1, 0, 0], 'no server before the car is activated');
        const n = count('check');
        comps.liteCheck.emit('action', {}); comps.liteCheck.emit('action', {});
        return sleep(60).then(() => ok(count('check') - n <= 1, 'Check again twice is one check'));
    }).then(() => say({ components: base.concat([{ id: 'bcs-activated', source: 'feed' }]) })).then(() => {
        is(last('source-add').url, OTA, 'activated: BCS\'s server');
        ok(/activated\. Getting/.test(text('liteStatus')), text('liteStatus'));
        srv = { id: 's-9', type: 'https', label: OTA, status: 'ok', codes: [] };
        return say({ sources: [GH, feed, srv] });
    }).then(() => {
        is([last('code-add').source, last('code-add').code], ['s-9', id]);
        srv = Object.assign({}, srv, { codes: [{ id: 'aaaaaaaa', last4: id.slice(-4), ok: true, status: 'Active' }] });
        ok(!shown('liteInstall'));
        return say({ sources: [GH, feed, srv], components: base.concat([{ id: 'bcs-activated', source: 'feed' },
            { id: 'bcs_store@s-9', listedId: 'bcs_store', version: '3.7.0', installed: null, source: 's-9', status: 'available', blocked: 'x' }]) });
    }).then(() => {
        is(last('source-remove').id, 'gh', 'Lite moves whatever the switch says');
        return say({ sources: [feed, srv], components: [{ id: 'bcs-activated', source: 'feed' }, { id: 'bcs_store', version: '3.7.0', installed: '3.6.10', source: 's-9', status: 'update' }] });
    }).then(() => {
        ok(shown('liteInstall') && text('liteInstall') === 'Install BCS Store 3.7.0', text('liteInstall'));
        comps.liteInstall.emit('action', {});
        return sleep(60);
    }).then(() => {
        is(last('install').id, 'bcs_store');
        return say({ busy: { id: 'bcs_store', op: 'install', phase: 'download', progress: 50, total: 200 } });
    }).then(() => {
        ok(/25%/.test(text('liteStatus')) && !shown('liteInstall') && !shown('liteCheck'));
        const n = got.length;
        comps.liteInstall.emit('action', {});
        return say({ busy: null, online: false }).then(() => { is(got.length, n, 'no second install'); ok(/^No internet/.test(text('liteStatus'))); });
    }).then(() => {
        ok(!logs.some((l) => l.indexOf(id) >= 0 || l.indexOf('PM1JR38060WE74953') >= 0 || l.indexOf('k3y') >= 0), 'no id, chassis number or key in the log');
        ok(!logs.some((l) => /undefined|TypeError|failed/.test(l)), logs.join('\n'));
        console.log(`lite ${HMI}: ${checks} checks pass`);
        process.exit(0);
    }).catch((e) => { console.error(e.message, '\n', logs.join('\n'), '\n', JSON.stringify(got.slice(-5))); process.exit(1); });
});
