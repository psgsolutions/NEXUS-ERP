const fs = require('fs');
const path = require('path');

/**
 * NEXUS ERP — กันหน้าจอคิดเงินเองและเขียนฐานข้อมูลตรง (AGENTS.md กฎข้อ 14)
 * ตรวจเฉพาะไฟล์หน้าจอ: src/app/(authenticated)/** และ src/components/**
 * ใช้แทน: ฟังก์ชันใน src/lib/** (money.ts, line-amounts.ts, receivables.ts, project-outlook.ts ...) และ API
 * ยังไม่มีฟังก์ชันที่ต้องใช้ ให้ส่งงานให้ Claude
 * จุดเก่าที่ยังเหลือนับไว้ใน screen-math-baseline.json — ลดได้แล้วรัน `node scripts/check-screen-math.js --update`
 * รัน `--list` เพื่อดูทุกจุดที่เหลือ
 */

const ROOT = path.join(__dirname, '..');
const BASELINE = path.join(__dirname, 'screen-math-baseline.json');
const DIRS = ['src/app/(authenticated)', 'src/components'];
// พิกัดและขนาดตัวอักษรของตัวออกแบบเอกสาร (มม./pt) ไม่ใช่เงิน
const SKIP = new Set(['src/components/settings/FreeLayoutEditor.tsx', 'src/components/settings/explodeExact.tsx']);
const MONEY = '(?:amount|price|total|cost|balance|vat|wht|paid|budget|revenue|payable|satang|debit|credit)';
const PATTERNS = [
  { re: /Math\.(?:round|ceil|floor)\([^;]*\*\s*100\s*\)\s*\/\s*100\b/gi, label: 'ปัดสตางค์เอง (Math.round(x * 100) / 100) → roundBaht()' },
  { re: new RegExp(`\\.reduce\\([^;]*=>[^;]*\\+[^;]*\\b\\w*${MONEY}\\w*\\b`, 'gi'), label: 'รวมยอดเงินเอง (.reduce) → sumBaht()' },
  { re: new RegExp(`\\b(?:qty|quantity)\\b[\\w.)\\s|]*\\*\\s*[\\w.(\\s]*(?:price|cost)\\w*|(?:price|cost)\\w*[\\w.)\\s|]*\\*\\s*[\\w.(\\s]*\\b(?:qty|quantity)\\b`, 'gi'), label: 'จำนวน × ราคาเอง → linesTotal() / line-amounts.ts' },
  { re: /\*\s*[\w.(]*(?:vat|wht|rate|discount)\w*\)?\s*\/\s*100\b|\/\s*\(\s*100\s*\+/gi, label: 'คิดอัตรา % เอง → vatOf() / whtOf() / splitVatInclusive()' },
  { re: /\b(?:addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\(|\bsetDoc\(\s*doc\(/g, label: 'เขียน Firestore ตรงจากหน้าจอ → เรียก API' },
];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__') walk(p, out); }
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.|\.spec\./.test(e.name)) out.push(p);
  }
  return out;
}

/** จุดที่ผิดกฎในข้อความไฟล์หนึ่ง: [{ line, label }] */
function findIn(text) {
  const found = [];
  text.split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line)) return; // คอมเมนต์
    for (const { re, label } of PATTERNS) {
      const n = (line.match(re) || []).length;
      for (let k = 0; k < n; k++) found.push({ line: i + 1, label });
    }
  });
  return found;
}

function scan() {
  const all = {};
  for (const dir of DIRS) for (const file of walk(path.join(ROOT, dir))) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (SKIP.has(rel)) continue;
    const found = findIn(fs.readFileSync(file, 'utf8'));
    if (found.length) all[rel] = found;
  }
  return Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]]));
}

const show = (list) => list.map((x) => `  บรรทัด ${x.line}: ${x.label}`).join('\n');

function main() {
  const found = scan();
  const files = Object.keys(found);
  const total = files.reduce((n, f) => n + found[f].length, 0);
  if (process.argv.includes('--list')) {
    for (const f of files) console.log(`${f} (${found[f].length})\n${show(found[f])}`);
    console.log(`รวม ${total} จุดใน ${files.length} ไฟล์`);
    return 0;
  }
  if (process.argv.includes('--update')) {
    fs.writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(files.map((f) => [f, found[f].length])), null, 2) + '\n');
    console.log(`บันทึกค่าฐานใหม่: ${total} จุดใน ${files.length} ไฟล์`);
    return 0;
  }
  const base = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
  const over = files.filter((f) => found[f].length > (base[f] || 0));
  if (over.length) {
    console.error('❌ หน้าจอคิดเงินเองหรือเขียนฐานข้อมูลตรงเพิ่มขึ้น (AGENTS.md กฎข้อ 14):');
    for (const f of over) console.error(`${f} (${base[f] || 0} → ${found[f].length})\n${show(found[f])}`);
    console.error('เรียกฟังก์ชันจาก src/lib/** หรือ API แทน ยังไม่มีฟังก์ชันที่ต้องใช้ให้ส่งงานให้ Claude');
    return 1;
  }
  const reduced = Object.keys(base).filter((f) => (found[f] || []).length < base[f]);
  console.log(`✅ SCREEN MATH CHECK PASSED! เหลือจุดเก่า ${total} จุด${reduced.length ? ` · ลดลงแล้ว ${reduced.length} ไฟล์ รัน --update เพื่อบันทึกค่าฐานใหม่` : ''}`);
  return 0;
}

module.exports = { findIn };
if (require.main === module) process.exit(main());
