const fs = require('fs');
const path = require('path');

/**
 * NEXUS ERP — UI Primitive Guard (C-21)
 * 1) ปุ่ม/ช่องกรอกของคอมโพเนนต์กลาง (PillButton, PillInput, PillSelect) ใช้ความสูง 3 ขนาดเท่านั้น:
 *    h-8 ตาราง/แถบเครื่องมือ · h-9 ฟอร์ม · h-12 POS/มือถือ (ไม่ใส่ = ค่าตั้งต้น h-8)
 * 2) <button> <input> <select> <textarea> ดิบนอก src/components/ui ห้ามเพิ่มจากค่าฐาน (ui-primitives-baseline.json)
 *    ช่องที่ต้องดิบโดยธรรมชาติไม่นับ: input type file/range/checkbox/radio/color/hidden
 * 3) ห้ามเพิ่มปุ่มสีทึบ (docs/UI_STANDARD_TH.md ข้อ 6) และ <Link>/<a> ที่แต่งเป็นปุ่มเอง (ใช้ PillLink) จากค่าฐาน
 * 4) <button> ใน src/components/ui ที่กำหนดความสูง h-8/h-9/h-12 ต้องครอบด้วย controlSize()
 * ลดได้แล้ว: node scripts/check-ui-primitives.js --update เพื่อบันทึกค่าฐานใหม่
 */

const ROOT = path.join(__dirname, '..');
const BASELINE = path.join(__dirname, 'ui-primitives-baseline.json');
const ALLOWED_H = new Set(['h-8', 'h-9', 'h-12']);
const NATIVE_INPUT = /\btype=("|\{["'`]?)(file|range|checkbox|radio|color|hidden)\b/;

/** จุดจบของแท็กที่เริ่มที่ i (ข้าม {} และสตริง) */
function tagEnd(s, i) {
  let depth = 0, q = null;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (q) { if (c === q && s[j - 1] !== '\\') q = null; continue; }
    if (c === '"' || (depth > 0 && (c === "'" || c === '`'))) { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return j;
  }
  return s.length - 1;
}

function scan(file) {
  const s = fs.readFileSync(file, 'utf8');
  const lineOf = (i) => s.slice(0, i).split('\n').length;
  const raw = { button: 0, input: 0, select: 0, textarea: 0 };
  const heights = [];
  const re = /<(button|input|select|textarea|PillButton|PillInput|PillSelect)(?=[\s/>])/g;
  let m;
  while ((m = re.exec(s))) {
    const tag = s.slice(m.index, tagEnd(s, m.index) + 1);
    if (m[1].startsWith('Pill')) {
      const cls = (tag.match(/className=("[^"]*"|\{[^}]*\})/) || [])[1] || '';
      for (const h of cls.match(/(?<![\w:\[-])h-(\d+|\[[^\]]+\])(?![\w\]-])/g) || []) {
        if (!ALLOWED_H.has(h)) heights.push(`${m[1]} ${h} (บรรทัด ${lineOf(m.index)})`);
      }
    } else if (!(m[1] === 'input' && NATIVE_INPUT.test(tag))) {
      raw[m[1]]++;
    }
  }
  return { raw, heights };
}

/** พื้นสีเต็มแบบไม่มีค่าความโปร่ง (ไม่นับ hover:/focus: และ bg-x/20) */
const SOLID_BG = /(?<![\w:\-])bg-(nexus-teal|nexus-blue|danger|warning|(?:cyan|blue|emerald|amber|rose|red|green)-[4-7]00)(?![\w\/\-\[])/;

/** ปุ่มสีทึบ, ลิงก์ที่แต่งเป็นปุ่มเอง, ปุ่มกลางที่ไม่ผ่าน controlSize */
function scanStyle(file) {
  const s = fs.readFileSync(file, 'utf8');
  const out = { solid: 0, linkButton: 0, uiHeights: [] };
  const re = /<(button|PillButton|PillLink|Link|a)(?=[\s/>])/g;
  let m;
  while ((m = re.exec(s))) {
    const tag = s.slice(m.index, tagEnd(s, m.index) + 1);
    if (SOLID_BG.test(tag)) out.solid++;
    if ((m[1] === 'Link' || m[1] === 'a') && /rounded-(full|xl|lg)/.test(tag) && /(?<![\w:\-])h-(7|8|9|10|11|12)(?![\w\-])/.test(tag)) out.linkButton++;
    // เฉพาะปุ่มใน components/ui (ผู้เรียกใช้ผลนี้กับโฟลเดอร์นั้นเท่านั้น)
    if (m[1] === 'button' && /className="[^"]*(?<![\w:\-])h-(8|9|12)(?![\w\-])[^"]*"/.test(tag)) {
      out.uiHeights.push(`บรรทัด ${s.slice(0, m.index).split('\n').length}`);
    }
  }
  return out;
}

function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(f.name)) out.push(p);
  }
  return out;
}

const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
const files = walk(path.join(ROOT, 'src'));
const current = {};
const heightErrors = [];
for (const f of files) {
  const r = rel(f);
  const { raw, heights } = scan(f);
  heights.forEach((h) => heightErrors.push(`${r}: ${h}`));
  const style = scanStyle(f);
  const isUi = r.startsWith('src/components/ui/');
  if (isUi) style.uiHeights.forEach((h) => heightErrors.push(`${r}: <button> ${h} ต้องครอบด้วย controlSize()`));
  const entry = isUi || !(raw.button + raw.input + raw.select + raw.textarea) ? {} : { ...raw };
  if (style.solid) entry.solid = style.solid;
  if (style.linkButton) entry.linkButton = style.linkButton;
  if (Object.keys(entry).length) current[r] = entry;
}

console.log('🧩 Running NEXUS ERP UI Primitive Guard: PillButton/PillInput heights + raw controls vs baseline...');

if (process.argv.includes('--update')) {
  fs.writeFileSync(BASELINE, JSON.stringify(current, null, 2) + '\n');
  const sum = (keys) => Object.values(current).reduce((a, r) => a + keys.reduce((b, k) => b + (r[k] || 0), 0), 0);
  console.log(`📝 Baseline updated: ${Object.keys(current).length} files, ${sum(['button', 'input', 'select', 'textarea'])} raw controls, ${sum(['solid'])} solid buttons, ${sum(['linkButton'])} link buttons.`);
  process.exit(0);
}

const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
const grew = [];
let improved = 0;
for (const [file, r] of Object.entries(current)) {
  const b = baseline[file] || {};
  for (const k of Object.keys(r)) {
    const what = k === 'solid' ? 'ปุ่มสีทึบ' : k === 'linkButton' ? 'ลิงก์ที่แต่งเป็นปุ่ม' : `raw <${k}>`;
    const fix = k === 'solid' ? 'ใช้ variant ของ PillButton (พื้นโปร่ง)' : k === 'linkButton' ? 'ใช้ PillLink' : 'ใช้ PillButton/PillInput/PillSelect';
    if (r[k] > (b[k] || 0)) grew.push(`${file}: ${what} ${b[k] || 0} → ${r[k]} (${fix} จาก @/components/ui/Base)`);
    else if (r[k] < (b[k] || 0)) improved++;
  }
}

if (heightErrors.length || grew.length) {
  console.error('\n❌ UI PRIMITIVE CHECK FAILED!');
  heightErrors.forEach((e) => console.error(e.includes('controlSize') ? `  - ${e}` : `  - ${e} → ใช้ h-8 (ตาราง/แถบเครื่องมือ), h-9 (ฟอร์ม) หรือ h-12 (POS/มือถือ)`));
  grew.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}
console.log(`✅ UI PRIMITIVE CHECK PASSED!${improved ? ` (${improved} counts below baseline — run with --update to lock in)` : ''}`);
process.exit(0);
