/**
 * BCS Store Lite: what BCS's public repository offers. It has the full BCS Store's id, so the full one installs over it as an update, and keeps
 * the data the two share (this install's id, the activation).
 *
 * It does three things: tells BCS that the car is there (the BCS feed, a source of the car's updater), shows the car code to activate it by, and,
 * once BCS has, adds BCS's own server and installs the full Store from it (src/bcs_ota.js). One screen of the HMI's own widgets: no
 * renderer, no pictures, nothing running while it is closed but the connection to the updater.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const OnlineApp = require('oap-sdk/src/core/OnlineApp.js');
const logging = require('oap-sdk/src/logging/logging');
const { UpdaterLink, here } = require('./bcs_link.js');
const { Stats } = require('./bcs_stats.js');
const { Lock } = require('./bcs_lock.js');
const { writeFileDurable } = require('./bcs_fs.js');
const vinReader = require('./bcs_vin.js');
const { FEED_URL, OTA_URL, OTA_MOVED } = require('./bcs_config.js');
const APP_ID = require('./bcs_id.js').ID;
const ota = require('./bcs_ota.js');
const { view } = require('./lite_view.js');

const logger = logging.getSDKLogger();
const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const STATE = 'ST_OnlineApps_Store';
const NAMES = ['liteStatus', 'liteCode', 'liteInstall', 'liteCheck'];
const RECHECK_MS = 2 * 60 * 1000;       // open and not activated yet: BCS is asked again this often
const TICK_MS = 5000;                   // the key and the time are looked at this often while open
const CHECK_LOCK_MS = 8000;
const HMI_MS = 4000;                    // an answer the HMI owes is waited for this long: the app never stands still for it
const HIDE_SETTLE_MS = 800;
const OPEN_TRIES = 6;
const OPEN_AGAIN_MS = 800;
const FOREGROUND = ['ENTRY_POINT', 'LUM', 'BOOKMARK', 'START_WIDGET', 'TRIGGER_HMI', 'SPEECH_COMMAND'];

const read = (n) => { try { return fs.readFileSync(path.join(DATA_DIR, n), 'utf8').trim(); } catch (e) { return ''; } };
const isTrue = (v) => v === true || v === 1 || v === 'true' || v === '1';
const secret = () => read(here().secret);

class Lite extends OnlineApp {
    constructor() {
        super();
        this._components = {};
        this._written = {};
        this._st = null;
        this._connected = false;
        this._visible = false;
        this._tried = Object.create(null);
        this._checkedAt = 0;
        this._vin = read('car-vin');
        this._vinDone = !!this._vin;
        this._told = false;
        this._lock = new Lock({ dir: () => DATA_DIR, version: () => this._version(), held: () => !secret(), known: () => false });
        this._stats = new Stats({ dir: DATA_DIR, version: () => this._version(), seed: () => secret() });
        this._client = new UpdaterLink({ reconnectMs: 3000 });
        this._client.on('moved', () => { this._tried = Object.create(null); });
        this._client.on('state', (st) => {
            if (!this._connected) { this._client.send({ op: 'hello', id: APP_ID, version: this._version() }); }
            this._connected = true;
            this._st = st;
            try { this._step(); } catch (e) { logger.warn(`lite: ${e.message}`); }
            this._render();
        });
        this._client.on('down', () => { this._connected = false; this._render(); });
        this._client.on('reply-error', (msg, op) => { if (op !== 'hello') { logger.warn(`updater refused ${op}: ${msg}`); } });
        this.on('initialized', () => this._begin().catch((e) => logger.error(`lite init failed: ${e && e.message}`)));
        this.on('shutdown', (why) => this._end(why));
        this.on('error', (e) => logger.warn(`OnlineApp error: ${e && e.message}`));
        this.on('entryPointExecute', (uuid) => this._open(uuid));
        this.on('changeVisibility', (d) => { if (d && d.visible === false) { this._show(false); } });
    }

    _version() {
        const pkg = this._packageJson || this.packageJson;
        return String((pkg && pkg.version) || '');
    }

    _begin() {
        logger.info(`BCS Store Lite ${this._version()} starting`);
        this._lock.begin();
        try { this._stats.id(); } catch (e) { logger.warn(`install id not made: ${e.message}`); }
        this._client.connect();
        this._readVin();
        if (!this.rhmiApplication) { return Promise.resolve(this.initialized()); }
        const data = this.getVisibilityData && this.getVisibilityData();
        const front = FOREGROUND.includes((data && data.reason) || this.startReason);
        const rhmi = this.rhmiApplication;
        this._state = rhmi.getByName(STATE);
        this._id8 = !!rhmi.getByName('storeHmiID8');
        NAMES.forEach((n) => { this._components[n] = rhmi.getByName(n); });
        if (!this._state || NAMES.some((n) => !this._components[n])) { return Promise.reject(new Error('uiDescription is not this app\'s')); }
        this._components.liteInstall.on('action', () => this._install());
        this._components.liteCheck.on('action', () => this._check(true));
        const known = (this.appDescription && this.appDescription.application.entryPoints) || [];
        const ours = this.getEntryPoints().find((ep) => known.some((d) => d.uuid === ep.getDescription().uuid));
        if (!ours) { return Promise.reject(new Error('no entry point handed over by the manager')); }
        this._follow(rhmi);
        return this._rows()
            .then(() => ours.init())
            .then(() => rhmi.mapEntryState(ours.getDescription().uuid, this._state))
            .then(() => ours.setAvailability('ENABLED'))
            .then(() => { if (front) { this.registerActive(); } return this.initialized(); })
            .then(() => {
                this._ready = true;
                if (this._visible) { this._report(true); } else if (front) { this._show(true); }
                this._render();
                const last = this.getLastExecutedEntryPointUuid && this.getLastExecutedEntryPointUuid();
                return last ? this._open(last) : undefined;
            });
    }

    /* The HMI has no rows of a screen until the app hands them over: it opens black, and every text written to it is refused. */
    _rows() {
        if (this._hasRows) { return Promise.resolve(); }
        let timer;
        const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('no answer')), HMI_MS); });
        const sent = Promise.resolve().then(() => this._state.updateResources()).then(() => {
            this._hasRows = true;
            this._written = {};
            this._render();
        });
        return Promise.race([sent, late]).catch((e) => logger.warn(`screen rows: ${e && e.message}`)).then(() => clearTimeout(timer));
    }

    /* Whether the screen is in front, as the HMI tells it: a tap on the tile is not the only way back to it. */
    _follow(rhmi) {
        const hide = () => {
            clearTimeout(this._hideTimer);
            this._hideTimer = setTimeout(() => this._show(false), HIDE_SETTLE_MS);
        };
        this._state.on('visible', (ev) => { if (isTrue(ev && ev.visible)) { this._show(true); } else { hide(); } });
        rhmi.on('applicationStackChanged', (stack) => {
            const on = stack && typeof stack === 'object' ? Object.keys(stack) : [];
            if (on.indexOf('ROOT_APP') >= 0) { this._show(true); } else if (on.length && this._visible) { hide(); }
        });
        rhmi.on('restoreHmi', () => {
            this._written = {};
            this._render();
        });
    }

    /* Right after the tap that started the app the HMI can still refuse the screen: it is asked again. */
    _open(uuid, tries = OPEN_TRIES) {
        if (this._ended || !this.rhmiApplication || !this._state || !uuid) { return Promise.resolve(); }
        this._show(true);
        clearTimeout(this._openTimer);
        return this._rows().then(() => this.rhmiApplication.openEntryState(uuid)).catch((e) => {
            logger.warn(`openEntryState refused: ${e && e.message}`);
            if (tries > 1 && !this._ended) { this._openTimer = setTimeout(() => { if (this._visible) { this._open(uuid, tries - 1); } }, OPEN_AGAIN_MS); }
        });
    }

    _show(on) {
        clearTimeout(this._hideTimer);
        if (this._ended || this._visible === on) { return; }
        this._visible = on;
        clearInterval(this._timer);
        if (on) {
            this._written = {};
            this._timer = setInterval(() => this._tick(), TICK_MS);
            this._tick();
        }
        this._report(on);
    }

    _report(on) {
        if (!this._ready || !this._appStatusService) { return; }
        (on ? [this.registerActive(), this.registerHmiVisible()] : [this.unregisterHmiVisible(), this.registerInactive()])
            .forEach((r) => Promise.resolve(r).catch((e) => logger.warn(`app status report failed: ${e && e.message}`)));
    }

    _tick() {
        if (!this._hasRows && this._ready) { this._rows(); }
        if (this._connected && this._st) {
            try { this._step(); } catch (e) { logger.warn(`lite: ${e.message}`); }
            if (!this._lock.active() && Date.now() - this._checkedAt >= RECHECK_MS) { this._check(false); }
        }
        this._render();
    }

    _readVin() {
        if (this._vinDone) { return; }
        const done = (vin) => {
            this._vinDone = true;
            if (vin) {
                this._vin = vin;
                try { writeFileDurable(path.join(DATA_DIR, 'car-vin'), vin); } catch (e) { /* read again next time */ }
            }
            if (this._connected && this._st) { try { this._step(); } catch (e) { logger.warn(`lite: ${e.message}`); } }
        };
        vinReader.readVin(this).then(done, () => done(''));
    }

    _feed() {
        return ((this._st && this._st.sources) || []).find((s) => s && s.type === 'https' && String(s.label || '').indexOf(FEED_URL) === 0) || null;
    }

    _ask(req) {
        const key = secret();
        return !!key && this._client.send(Object.assign({}, req, { secret: key }));
    }

    /* With each state of the updater: hear BCS's word, and ask for the one thing that is next. */
    _step() {
        const st = this._st;
        const feed = this._feed();
        const known = feed ? (/[?&]id=([0-9a-f-]{36})(&|$)/.exec(String(feed.label)) || [])[1] || '' : '';
        if (feed) { this._stats.settle(known); }
        if (!secret()) { this._lock.hold(); return; }
        if (feed && feed.status === 'ok') {
            this._told = true;
            this._lock.applyFeed((st.components || []).filter((c) => c && c.source === feed.id));
        }
        if (st.busy || this._ended) { return; }
        const now = Date.now();
        if (!feed) {
            if (this._vinDone && !(now - this._tried.feed < ota.AGAIN_MS)) {
                this._tried.feed = now;
                const hmi = (st.unit && st.unit.hmi) === 'ID8' || this._id8 ? 'ID8' : 'ID7';
                const id = this._stats.id();
                if (id) { this._ask({ op: 'source-add', type: 'https', url: `${FEED_URL}?id=${id}&v=${this._version()}&hmi=${hmi}${this._vin ? `&vin=${this._vin}` : ''}` }); }
            }
            return;
        }
        const req = ota.next(st, { url: OTA_URL, moved: OTA_MOVED, store: APP_ID, code: this._lock.active() ? this._stats.id() : '', link: here().name,
            always: true, tried: this._tried, now });
        if (req) {
            logger.info(`BCS server: ${req.op}`);
            this._ask(req);
        }
    }

    _check(pressed) {
        const now = Date.now();
        if (!this._connected || now - this._checkedAt < CHECK_LOCK_MS) { return; }
        this._checkedAt = now;
        if (pressed) { this._tried = Object.create(null); }
        this._client.send({ op: 'check' });
    }

    _install() {
        if (this._view().install) {
            logger.info('install the full BCS Store');
            this._client.send({ op: 'install', id: APP_ID });
        }
    }

    _view() {
        let id = '';
        try { id = this._stats.id(); } catch (e) { id = ''; }
        return view({ connected: this._connected, st: this._st, secret: !!secret(), feed: this._feed(), told: this._told || this._lock.told(), active: this._lock.active(),
            code: id.slice(0, 8).toUpperCase(), storeId: APP_ID, url: OTA_URL });
    }

    _render() {
        if (!this._visible || !this._hasRows || this._ended) { return; }
        const v = this._view();
        this._set('liteStatus', 'Text', v.status);
        this._set('liteCode', this._id8 ? 'FrequencyText' : 'Text2ndCol', v.code);
        this._set('liteInstall', this._id8 ? 'PrimaryText' : 'Text', v.install);
        this._seen('liteCode', !!v.code);
        this._seen('liteInstall', !!v.install);
        this._seen('liteCheck', v.check);
    }

    _set(name, cell, text) {
        const key = `${name}.${cell}`;
        if (this._written[key] === text) { return; }
        this._written[key] = text;
        Promise.resolve(this._components[name].setValue(0, cell, text, 'Text')).catch((e) => this._refused(key, e));
    }

    _seen(name, on) {
        const key = `${name}.visible`;
        if (this._written[key] === on) { return; }
        this._written[key] = on;
        Promise.resolve(this._components[name].setProperty('Visible', on ? 1 : 0, 'UInt')).catch((e) => this._refused(key, e));
    }

    /* Written again at the next look (TICK_MS). */
    _refused(key, e) {
        delete this._written[key];
        logger.warn(`${key}: ${e && e.message}`);
    }

    _end(why) {
        if (this._ended) { return this._ended; }
        logger.info(`BCS Store Lite shutting down (${why})`);
        clearInterval(this._timer);
        clearTimeout(this._hideTimer);
        clearTimeout(this._openTimer);
        this._client.close();
        this._ended = Promise.resolve().then(() => this.destroyBundles()).catch((e) => logger.info(`destroyBundles: ${e && e.message}`)).then(() => process.exit(0));
        return this._ended;
    }
}

const app = new Lite();
app.start().catch((e) => logger.error(`BCS Store Lite failed to start: ${e && e.message}`));
