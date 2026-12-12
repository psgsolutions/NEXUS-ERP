/**
 * รายการโครงการ -> รายการใบเสนอราคา (ฟังก์ชันล้วน)
 * ใช้ตอนปรับใบเสนอราคาตามคำขอเปลี่ยนแปลงที่อนุมัติแล้ว (รายการโครงการคือข้อมูลล่าสุด)
 */

import { DEFAULT_VAT_RATE, divRound, fromSatang, rateBp, roundBaht, splitVatInclusiveSatang, toSatang, vatOnBaseSatang } from "./money";

const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = roundBaht;

/** รูปแบบเดียวกับที่หน้าสร้างโครงการส่งให้ /api/quotations (ผ่าน normalizeLines อีกชั้น) */
export function projectItemsToQuotationLines(items: any[]): Record<string, any>[] {
  return (Array.isArray(items) ? items : []).map((it) => {
    if (it.kind === "GROUP") return { itemType: "GROUP_HEADER", productName: String(it.name || ""), qty: 0, unitPrice: 0 };
    return {
      itemType: it.kind === "LABOR" ? "LABOR" : it.kind === "SERVICE" ? "SERVICE" : "PRODUCT",
      productId: it.productId || "", sku: it.sku || "", productName: String(it.name || ""),
      description: String(it.details || ""), details: String(it.details || ""),
      qty: num(it.qty), uom: it.unit || (it.kind === "LABOR" ? "งาน" : "ชิ้น"),
      costPrice: num(it.unitCost), unitPrice: num(it.unitPrice),
      discountType: it.discountType === "AMOUNT" ? "AMOUNT" : "PERCENT", discountValue: num(it.discountValue),
      whtRate: num(it.whtRate), isOptional: !!it.isOptional,
    };
  });
}

/**
 * ยอดใบเสนอราคาจากรายการที่ normalize แล้ว (lineTotal หลังส่วนลดบรรทัด)
 * subTotal/netTotal = หลังส่วนลดท้ายบิล, VAT ตามประเภทภาษีของใบเสนอราคา, หัก ณ ที่จ่ายตาม whtRate ของบรรทัด
 * vatRate: อัตรา VAT (%) ของบริษัท (settings.vatRate) ไม่ส่ง = 7%
 */
export function quotationTotals(lines: Record<string, any>[], taxType: any, docDiscountAmount: any = 0, vatRate: number = DEFAULT_VAT_RATE) {
  const counted = lines.filter((l) => l.itemType !== "GROUP_HEADER" && !l.isOptional);
  const lineSum = r2(counted.reduce((s, l) => s + num(l.lineTotal), 0));
  const disc = r2(Math.min(Math.max(0, num(docDiscountAmount)), lineSum));
  const net = r2(lineSum - disc);
  const t = String(taxType || "EXCLUSIVE").toUpperCase();
  // สตางค์ (จำนวนเต็ม): VAT และหัก ณ ที่จ่ายปัดครั้งเดียว (src/lib/money.ts)
  const netS = toSatang(net), lineSumS = toSatang(lineSum);
  let vat = 0, grand = net;
  const inclusive = t === "INCLUSIVE";
  if (inclusive) vat = fromSatang(splitVatInclusiveSatang(netS, vatRate).vat);
  else if (t !== "NONE" && t !== "EXEMPT") { const v = vatOnBaseSatang(netS, vatRate); vat = fromSatang(v); grand = fromSatang(netS + v); }
  // Σ ยอดบรรทัด × อัตรา × (หลังส่วนลดท้ายบิล ÷ รวมบรรทัด) [÷ (1 + VAT%) ถ้ารวม VAT]
  let whtNum = BigInt(0);
  for (const l of counted) whtNum += BigInt(toSatang(l.lineTotal)) * BigInt(rateBp(Math.max(0, num(l.whtRate))));
  whtNum *= BigInt(netS) * BigInt(inclusive ? 10000 : 1);
  const whtDen = BigInt(10000) * BigInt(lineSumS) * BigInt(inclusive ? 10000 + rateBp(vatRate) : 1);
  const wht = lineSumS > 0 ? fromSatang(divRound(whtNum, whtDen)) : 0;
  return {
    subTotal: net, netTotal: net, docDiscountAmount: disc, discountTotal: disc,
    vatAmount: vat, grandTotal: grand, whtAmount: wht, netPayable: r2(grand - wht),
  };
}
