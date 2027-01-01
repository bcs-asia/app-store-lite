'use strict';
/* BCS Store Lite's one screen for iDrive 7 and iDrive 8 (application.xml, uiDescription.json) and its texts. The widgets, their cells and the state's
 * are those of the full Store's widget screens (apps/bcs_store/tools/gen_rhmi.js), which run on the cars.   node tools/gen_rhmi.js */
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'package', 'rhmiData');
const STATE = 'ST_OnlineApps_Store';
const TITLE = 'BCS STORE';      // the full Store's: the updater tells an installed app by it
const LANGS = ['ar_AE', 'cs_CZ', 'da_DK', 'de_DE', 'el_GR', 'en_GB', 'en_US', 'es_ES', 'es_MX', 'fi_FI', 'fr_CA', 'fr_FR', 'he_IL', 'hu_HU', 'id_ID',
    'it_IT', 'ja_JP', 'ko_KR', 'nl_BE', 'nl_NL', 'no_NO', 'pl_PL', 'pt_BR', 'pt_PT', 'ro_RO', 'ru_RU', 'sk_SK', 'sl_SI', 'sv_SE', 'th_TH', 'tr_TR',
    'uk_UA', 'vi_VN', 'zh_CN', 'zh_TW', 'zh_yue_Hans_CN', 'zh_yue_Hant_CN'];
const TEXTS = { SID_TEMP_EMPTY: '', SID_STORE_TITLE: TITLE, SID_STORE_LITE: 'BCS STORE LITE', SID_STORE_CAR_CODE: 'Car code', SID_STORE_CHECK_AGAIN: 'Check again',
    SID_STORE_STARTING: 'Starting. Please wait a moment.' };

const sid = (id) => (id ? { value: id, type: 'StringId' } : { value: '', type: 'Text' });
const bool = (value) => ({ value, type: 'Bool' });
const media = (text, freq) => ({ PrimaryText: sid(text), FrequencyText: sid(''), FrequencyVisible: bool(freq), IconVisible: bool(false), ProgressVisible: bool(false), IsPlaying: bool(false) });
const PARTS = [
    { id: 20, name: 'liteStatus', focus: 0, ID7: ['label', 'LT_Label_4Row_1TextDyn', { Text: sid('SID_STORE_STARTING') }], ID8: ['label', 'LT_ScrollLabel', { Text: sid('SID_STORE_STARTING') }] },
    { id: 21, name: 'liteCode', focus: 3, hidden: true, ID7: ['button', 'LT_Button_1Row_2Col7030_2Text', { Text1stCol: sid('SID_STORE_CAR_CODE'), Text2ndCol: sid('') }],
        ID8: ['button', 'LT_Button_MediaEntry_1Row', media('SID_STORE_CAR_CODE', true)] },
    { id: 22, name: 'liteInstall', focus: 3, hidden: true, ID7: ['button', 'LT_Button_1Row', { Text: sid('') }], ID8: ['button', 'LT_Button_MediaEntry_1Row', media('', false)] },
    { id: 23, name: 'liteCheck', focus: 3, ID7: ['button', 'LT_Button_1Row', { Text: sid('SID_STORE_CHECK_AGAIN') }], ID8: ['button', 'LT_Button_MediaEntry_1Row', media('SID_STORE_CHECK_AGAIN', false)] },
    { id: 70, name: 'storeHmiID8', focus: 0, hidden: true, ID8: ['label', 'LT_ScrollLabel', { Text: sid('') }] }
];

function write() {
    ['ID7', 'ID8'].forEach((hmi) => {
        const parts = PARTS.filter((p) => p[hmi]);
        const xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<application>',
            `    <container id="1" type="state" widget="${hmi === 'ID7' ? 'LT_State_Wide' : 'LT_State_Wide_List'}">`,
            '        <layoutGroup id="102" name="Titlebar">', '            <component id="10" type="title">', '                <property id="2" value="1"/>', '            </component>',
            '        </layoutGroup>', '        <layoutGroup id="103" name="List">', '            <property id="3" value="1"/>'];
        const components = { 10: { type: 'title', name: `${STATE}_Title`, properties: { Visible: { value: 1, type: 'UInt' } }, rows: [{ Text: sid('SID_STORE_LITE') }] } };
        parts.forEach((p) => {
            const [type, widget, cells] = p[hmi], on = p.hidden ? 0 : 1;
            xml.push(`            <component id="${p.id}" type="${type}" widget="${widget}">`, `                <property id="2" value="${on}"/>`,
                `                <property id="3" value="${p.focus}"/>`, '            </component>');
            components[p.id] = { type, name: p.name, properties: { Visible: { value: on, type: 'UInt' }, Focusable: { value: p.focus, type: 'UInt' } }, rows: [cells] };
        });
        xml.push('        </layoutGroup>', '    </container>', '</application>', '');
        const dir = path.join(DATA, 'uiDescriptions', hmi);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'application.xml'), xml.join('\n'));
        fs.writeFileSync(path.join(dir, 'uiDescription.json'), `${JSON.stringify({ schemaVersion: '1.3.0', containers: { 1: { type: 'state', name: STATE, components } } }, null, 2)}\n`);
    });
    const dir = path.join(DATA, 'variantGroups', 'Common', 'texts');
    fs.mkdirSync(dir, { recursive: true });
    LANGS.forEach((l) => fs.writeFileSync(path.join(dir, `${l}.json`), `${JSON.stringify(TEXTS, null, 2)}\n`));
}
if (require.main === module) { write(); }
module.exports = { write, LANGS };
