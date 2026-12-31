'use strict';
/* BCS Store Lite's source package bcs_store@<version>.src.tgz (built on the head unit, like the full Store's).   node tools/build.js
 * What it shares with the full Store is copied from apps/bcs_store first and committed here, so this folder is whole on its own: in BCS's
 * public repository the full Store is not there, and the copies are used as they are. */
const fs = require('fs');
const path = require('path');
const HERE = path.join(__dirname, '..');
const FULL = path.join(HERE, '..', 'bcs_store');
const link = require(path.join(HERE, '..', '..', 'tools', 'oap_link.js'));
const SHARED = ['src/bcs_link.js', 'src/bcs_stats.js', 'src/bcs_lock.js', 'src/bcs_fs.js', 'src/bcs_net.js', 'src/bcs_vin.js', 'src/bcs_id.js', 'src/bcs_config.js', 'src/bcs_ota.js', 'lib/client.js'];

SHARED.forEach((f) => {
    const from = path.join(FULL, f), to = path.join(HERE, f);
    if (!fs.existsSync(from)) { return; }
    const data = fs.readFileSync(from);
    if (!fs.existsSync(to) || !fs.readFileSync(to).equals(data)) {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, data);
        console.error(`${f} copied from apps/bcs_store: commit it`);
    }
});
require('./gen_rhmi.js').write();
const m = link.readManifest(HERE);
const out = path.join(HERE, `${m.id}@${m.version}.src.tgz`);
console.log(`${path.basename(out)}: ${link.packSource(HERE, out).length} files, ${fs.statSync(out).size} bytes`);
