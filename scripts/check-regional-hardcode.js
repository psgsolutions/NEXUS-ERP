const fs = require('fs');
const path = require('path');

/**
 * NEXUS ERP — กันค่าภูมิภาค/ภาษีฝังในโค้ด (AGENTS.md กฎข้อ 6)
 * ห้ามเพิ่ม: บวก 7 ชั่วโมงเอง (`7 * 3600e3`, `"T00:00:00+07:00"`), VAT 7% แบบทศนิยม (`* 0.07`, `/ 1.07`),
 * รายการอัตราหัก ณ ที่จ่ายฝัง (`[0, 1, 2, 3, 5]`)
 * ใช้แทน: todayIn()/dateKeyIn()/startOfDayMs() (src/lib/datetime.ts) · vatOf()/splitVatInclusive() + settings.vatRate ·
 * settings.whtRates (useCompanySettings() ฝั่งหน้าจอ, getCompanySettings() ฝั่ง server)
 * จุดเก่าที่ยังเหลือนับไว้ใน regional-hardcode-baseline.json — ลดได้แล้วรัน `node scripts/check-regional-hardcode.js --update`
 */

const ROOT = path.join(__dirname, '..');
const BASELINE = path.join(__dirname, 'regional-hardcode-baseline.json');
const SKIP = new Set(['src/lib/datetime.ts', 'src/lib/company-settings.ts', 'src/lib/money.ts']);
const PATTERNS = [
  // ชั่วโมง 1–14 คูณมิลลิวินาที (ไม่นับระยะเวลาเป็นวัน เช่น 24 * 3600 * 1000 หรือ 30 * 24 * 60 * 60 * 1000)
  { re: /(?<![*\d]\s*)\b(?:[1-9]|1[0-4])\s*\*\s*(?:3600e3|3600\s*\*\s*1000|60\s*\*\s*60\s*\*\s*1000)\b/g, label: 'บวกชั่วโมงเอง (7 * 3600e3)' },
  { re: /[+-]0\d:00["'`]/g, label: 'offset เขตเวลาฝัง ("+07:00")' },
  { re: /\*\s*0\.07\b/g, label: 'VAT 7% แบบทศนิยม (* 0.07)' },
  { re: /\/\s*1\.07\b/g, label: 'แยก VAT แบบทศนิยม (/ 1.07)' },
  { re: /\[\s*0\s*,\s*1\s*,\s*2\s*,\s*3\s*,\s*5\s*\]/g, label: 'อัตราหัก ณ ที่จ่ายฝัง ([0, 1, 2, 3, 5])' },
];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '__tests__') walk(p, out); }
    else if (/\.(ts|tsx|js|jsx|mts)$/.test(e.name) && !/\.test\.|\.spec\./.test(e.name)) out.push(p);
  }
  return out;
}

function scan() {
  const counts = {};
  const details = {};
  for (const file of walk(path.join(ROOT, 'src'))) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (SKIP.has(rel)) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return; // คอมเมนต์
      for (const { re, label } of PATTERNS) {
        re.lastIndex = 0;
        const n = (line.match(re) || []).length;
        if (!n) continue;
        counts[rel] = (counts[rel] || 0) + n;
        (details[rel] = details[rel] || []).push(`  บรรทัด ${i + 1}: ${label}`);
      }
    });
  }
  return { counts, details };
}

const { counts, details } = scan();
const sorted = Object.fromEntries(Object.keys(counts).sort().map((k) => [k, counts[k]]));
if (process.argv.includes('--update')) {
  fs.writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + '\n');
  console.log(`บันทึกค่าฐานใหม่: ${Object.values(sorted).reduce((a, b) => a + b, 0)} จุดใน ${Object.keys(sorted).length} ไฟล์`);
  process.exit(0);
}
const base = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};
const over = Object.keys(sorted).filter((f) => sorted[f] > (base[f] || 0));
if (over.length) {
  console.error('❌ พบค่าเขตเวลา/อัตราภาษีฝังในโค้ดเพิ่มขึ้น (AGENTS.md กฎข้อ 6):');
  for (const f of over) console.error(`${f} (${base[f] || 0} → ${sorted[f]})\n${details[f].join('\n')}`);
  console.error('ใช้ helper ใน src/lib/datetime.ts และอัตราจากตั้งค่าบริษัทแทน');
  process.exit(1);
}
const reduced = Object.keys(base).filter((f) => (sorted[f] || 0) < base[f]);
console.log(`✅ REGIONAL HARDCODE CHECK PASSED! เหลือจุดเก่า ${Object.values(sorted).reduce((a, b) => a + b, 0)} จุด${reduced.length ? ` · ลดลงแล้ว ${reduced.length} ไฟล์ รัน --update เพื่อบันทึกค่าฐานใหม่` : ''}`);
