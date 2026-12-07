/**
 * ที่อยู่คู่ค้าแบบแยกช่อง — ใช้ตัวเดียวกันทั้งตอนบันทึกทะเบียนลูกค้าและตอนเลือกลูกค้าในเอกสาร
 */

export interface AddressParts {
  line1: string;
  line2: string;
  subDistrict: string;
  district: string;
  province: string;
  postalCode: string;
}

const str = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SUB_PREFIX = "(?:ตำบล|ต\\.|แขวง)";
const DISTRICT_PREFIX = "(?:อำเภอ|อ\\.|เขต)";
const PROVINCE_PREFIX = "(?:จังหวัด|จ\\.)";
const BANGKOK = /กรุงเทพ|กทม/;

/** ตัดคำท้ายข้อความ (ต้องขึ้นต้นข้อความหรือมีช่องว่างนำหน้า) คืนค่า null ถ้าไม่ตรง */
function takeTail(text: string, pattern: string): { value: string; rest: string } | null {
  const m = text.match(new RegExp(`(?:^|[\\s,])${pattern}$`));
  if (!m) return null;
  return { value: (m[1] || "").trim(), rest: text.slice(0, m.index).replace(/[\s,]+$/, "") };
}

/** ข้อความที่อยู่เดิมช่องเดียว: แยกเฉพาะส่วนที่มีคำนำหน้าชัดเจน ที่เหลืออยู่บรรทัดแรกทั้งหมด (ไม่เดา) */
function parseAddress(text: string): AddressParts {
  let rest = str(text);
  const take = (pattern: string) => {
    const hit = takeTail(rest, pattern);
    if (!hit) return "";
    rest = hit.rest;
    return hit.value;
  };
  const postalCode = take("(\\d{5})");
  const province = take("(กรุงเทพมหานคร|กรุงเทพฯ|กรุงเทพ|กทม\\.?)") || take(`${PROVINCE_PREFIX}\\s*(\\S+)`);
  const district = take(`${DISTRICT_PREFIX}\\s*(\\S+)`);
  const subDistrict = take(`${SUB_PREFIX}\\s*(\\S+)`);
  return { line1: rest, line2: "", subDistrict, district, province, postalCode };
}

/** บรรทัดแรกที่มีที่อยู่เต็มติดมา (ข้อมูลเก่า) ตัดส่วนตำบล–รหัสไปรษณีย์ที่ซ้ำกับช่องแยกออก */
function stripRepeatedTail(line: string, p: AddressParts): string {
  let rest = line;
  let hits = 0;
  const tails: [string, string][] = [
    [p.postalCode, ""],
    [p.province, PROVINCE_PREFIX],
    [p.district, DISTRICT_PREFIX],
    [p.subDistrict, SUB_PREFIX],
  ];
  for (const [value, prefix] of tails) {
    if (!value) continue;
    const hit = takeTail(rest, `${prefix ? `(?:${prefix}\\s*)?` : ""}${escapeRe(value)}`);
    if (hit) { rest = hit.rest; hits++; }
  }
  // ตรงเพียงคำเดียวอาจเป็นชื่อหมู่บ้านที่พ้องกับตำบล จึงไม่ตัด
  return hits >= 2 ? rest : line;
}

/** อ่านที่อยู่จากเรคคอร์ดลูกค้า: ช่องแยกก่อน ถ้าไม่มีจึงแยกจากข้อความรวม */
export function customerAddressParts(record: any): AddressParts {
  const r = record || {};
  const house = str(r.addrLine1) || str(r.addressNo) || str(r.address_detail);
  const building = str(r.building);
  const soi = str(r.soi);
  const road = str(r.road);
  const subDistrict = str(r.subDistrict);
  const district = str(r.district);
  const plain = typeof r.address === "string" ? str(r.address) : "";

  if (!house && !building && !soi && !road && !subDistrict && !district && plain) return parseAddress(plain);

  const parts: AddressParts = {
    line1: house,
    line2: str(r.addrLine2),
    subDistrict,
    district,
    province: str(r.province),
    postalCode: str(r.postalCode) || str(r.zipCode),
  };
  parts.line1 = stripRepeatedTail(parts.line1, parts);
  if (building && !parts.line1.includes(building)) parts.line1 = [parts.line1, building].filter(Boolean).join(" ");
  if (!parts.line2) {
    parts.line2 = [
      soi && !parts.line1.includes(soi) ? (/^(ซอย|ซ\.)/.test(soi) ? soi : `ซอย ${soi}`) : "",
      road && !parts.line1.includes(road) ? (/^(ถนน|ถ\.)/.test(road) ? road : `ถนน ${road}`) : "",
    ].filter(Boolean).join(" ");
  }
  return parts;
}

/** ประกอบเป็นข้อความสำหรับพิมพ์บนเอกสาร เติม ตำบล/อำเภอ/จังหวัด (กรุงเทพฯ ใช้ แขวง/เขต) ถ้ายังไม่มี */
export function formatAddress(p: Partial<AddressParts>): string {
  const province = str(p.province);
  const bkk = BANGKOK.test(province);
  const withPrefix = (value: unknown, existing: string, prefix: string) => {
    const v = str(value);
    return !v || new RegExp(`^${existing}`).test(v) ? v : `${prefix}${v}`;
  };
  return [
    str(p.line1),
    str(p.line2),
    withPrefix(p.subDistrict, SUB_PREFIX, bkk ? "แขวง" : "ตำบล"),
    withPrefix(p.district, DISTRICT_PREFIX, bkk ? "เขต" : "อำเภอ"),
    bkk ? province : withPrefix(province, PROVINCE_PREFIX, "จังหวัด"),
    str(p.postalCode),
  ].filter(Boolean).join(" ");
}
