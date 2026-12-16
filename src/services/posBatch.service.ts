import * as admin from 'firebase-admin';
import { adminDb } from '@/lib/firebase-admin';
import { processStockMovements, StockMovement } from '@/lib/stock-service';
import { prepareSequence } from '@/lib/sequence-server';
import { sellerSnapshot } from '@/lib/documents/seller.server';
import { getProduct } from '@/lib/product-store.server';
import { isStockItem } from '@/lib/product-kind';
import { assertPeriodOpen } from '@/lib/period-close-service';
import { groupIdOfCompany } from '@/lib/company-group.server';
import { getCompanySettings } from '@/lib/company-settings.server';
import { splitRevenueByAccount } from '@/lib/revenue-accounts';
import { posChange, posLineAmount, posQty, posTotals, posUnitPrice } from '@/lib/pos-calc';
import { ApiAuthError } from '@/lib/api-auth';
import { formatAmount } from '@/lib/company-settings';

/**
 * [SERVER-ONLY: Admin SDK] ใช้ผ่าน POST /api/pos/checkout เท่านั้น
 */

export type POSPaymentMethod = 'CASH' | 'PROMPTPAY' | 'TRANSFER' | 'CARD';
export interface POSCheckoutPayload {
  companyId: string;
  userId: string;
  items: Array<{ id: string; qty: number }>;
  paymentMethod?: POSPaymentMethod;
  cashReceived?: number;
  /** ส่วนลดท้ายบิล (บาท ก่อน VAT) */
  discount?: number;
  /** ยอดชำระที่หน้าจอแสดง (และใช้สร้าง QR) · ไม่ตรงกับที่ server คิด = ไม่บันทึก */
  expectedTotal?: number;
  /** เลขอ้างอิงการโอน/สลิปบัตร */
  paymentRef?: string;
  /** ลูกค้า (ถ้าขอใบกำกับภาษีเต็มรูป) */
  customer?: { name?: string; taxId?: string; branch?: string; address?: string };
}

export interface POSCheckoutResult {
  success: boolean; transactionId: string; transactionNo: string;
  items: Array<{ productId: string; sku: string; name: string; qty: number; price: number; amount: number }>;
  subTotal: number; discount: number; netBeforeVat: number; vatRate: number; vatAmount: number; grandTotal: number;
  paymentMethod: POSPaymentMethod; cashReceived: number; change: number; paymentRef: string;
  customer: { name: string; taxId: string; branch: string; address: string } | null;
  createdAt: string;
}

// บัญชีรับเงินตามช่องทางชำระ
const RECEIPT_ACCOUNT: Record<POSPaymentMethod, { code: string; name: string }> = {
  CASH: { code: '1111-00', name: 'เงินสด' },
  TRANSFER: { code: '1112-00', name: 'เงินฝากธนาคาร' },
  CARD: { code: '1113-00', name: 'ลูกหนี้บัตรเครดิต' },
  PROMPTPAY: { code: '1112-00', name: 'เงินฝากธนาคาร' },
};

/**
 * ขายหน้าร้าน (ราคาแยก VAT ตามอัตราในตั้งค่าบริษัท) ใน transaction เดียว:
 *  - ตัดสต็อกสินค้า (products) ผ่าน stock engine + ลงต้นทุนขาย Dr 5111-00 / Cr 1141-00
 *  - บันทึกบิล (companies/{id}/sales_transactions) + รายได้ Dr เงินสด/ธนาคาร / Cr 4111-00 (สินค้า) หรือ 4112-00 (บริการ) / Cr ภาษีขาย 2121-00
 * ราคาใช้ราคาขายหน้าร้านจากฐานข้อมูล (ไม่เชื่อราคาที่หน้าเว็บส่งมา)
 */
export async function processPOSBatchCheckout(payload: POSCheckoutPayload): Promise<POSCheckoutResult> {
  const { companyId, userId } = payload;
  const paymentMethod: POSPaymentMethod = payload.paymentMethod && RECEIPT_ACCOUNT[payload.paymentMethod] ? payload.paymentMethod : 'CASH';

  // รวมจำนวนตามสินค้า
  const qtyById = new Map<string, number>();
  for (const it of payload.items || []) {
    const qty = posQty(it.qty);
    if (it.id && qty > 0) qtyById.set(it.id, (qtyById.get(it.id) || 0) + qty);
  }
  if (qtyById.size === 0) throw new Error('ไม่มีรายการสินค้า');

  // ราคาและชื่อจากฐานข้อมูล
  const lines: Array<{ productId: string; sku: string; name: string; qty: number; price: number; amount: number; itemType: string; stocked: boolean }> = [];
  const groupId = await groupIdOfCompany(companyId);
  for (const [productId, qty] of Array.from(qtyById.entries())) {
    const p = (await getProduct(companyId, productId, groupId))?.data;
    if (!p) throw new Error(`ไม่พบสินค้า ${productId}`);
    // หน้าร้านขายเป็นหน่วยเล็กสุด: สินค้าหลายหน่วยใช้ราคาหน่วยเล็กสุดจากตารางหน่วย (รวมบวกปลีกและค่าที่แก้เอง)
    const price = posUnitPrice(p);
    lines.push({ productId, sku: p.sku || productId, name: p.name || productId, qty, price, amount: posLineAmount({ price, qty }), itemType: String(p.itemType || p.productType || 'PRODUCT').toUpperCase(), stocked: isStockItem(p) });
  }

  const { vatRate } = await getCompanySettings(companyId);
  const { subTotal, discount, netBeforeVat, vatAmount, grandTotal } = posTotals(lines, payload.discount, vatRate);
  // ราคาหรืออัตราภาษีถูกแก้ระหว่างขาย: ห้ามบันทึกยอดที่ไม่ใช่ยอดที่ลูกค้าเห็น
  if (payload.expectedTotal !== undefined && posChange(payload.expectedTotal, grandTotal) !== 0) {
    throw new ApiAuthError(409, `ราคาสินค้าหรือภาษีเปลี่ยนระหว่างขาย ยอดปัจจุบันคือ ${formatAmount(grandTotal)} บาท ให้พักบิล รีเฟรชหน้า แล้วเรียกบิลกลับมาตรวจยอดอีกครั้ง`);
  }
  const paymentRef = String(payload.paymentRef || '').trim().slice(0, 60);
  const c = payload.customer || {};
  const customer = c.name || c.taxId ? { name: String(c.name || '').trim().slice(0, 160), taxId: String(c.taxId || '').replace(/\D/g, '').slice(0, 13), branch: String(c.branch || '').trim().slice(0, 40), address: String(c.address || '').trim().slice(0, 300) } : null;
  const cashReceived = paymentMethod === 'CASH' ? Number(payload.cashReceived ?? grandTotal) : grandTotal;
  if (paymentMethod === 'CASH' && cashReceived < grandTotal) throw new Error('ยอดเงินที่รับไม่พอ');
  const change = posChange(cashReceived, grandTotal);

  const [takeNo, seller] = await Promise.all([prepareSequence('POS', companyId), sellerSnapshot(companyId)]);
  let transactionNo = '';
  let seqCommit: (() => void) | null = null;
  const journalRef = adminDb.collection(`companies/${companyId}/journal_entries`).doc();
  const now = admin.firestore.FieldValue.serverTimestamp();
  const account = RECEIPT_ACCOUNT[paymentMethod];

  // งานบริการ/ไลเซนส์ไม่ตัดสต็อก
  const movements: StockMovement[] = lines.filter((l) => l.stocked).map((l) => ({
    companyId,
    productId: l.productId,
    type: 'OUT',
    quantity: l.qty,
    referenceId: '',
    userId,
  }));

  const writeSale = (tx: admin.firestore.Transaction) => {
    seqCommit?.();
    tx.set(adminDb.collection(`companies/${companyId}/sales_transactions`).doc(transactionNo), {
      companyId,
      transactionNo,
      sellerSnapshot: seller,
      items: lines,
      subTotal,
      discount,
      netBeforeVat,
      vatRate,
      vatAmount,
      grandTotal,
      paymentMethod,
      cashReceived,
      change,
      paymentRef,
      customer,
      createdBy: userId,
      createdAt: now,
      isDeleted: false,
    });
    tx.set(journalRef, {
      companyId,
      date: now,
      bookType: 'JV',
      description: `[AUTO] ขายหน้าร้าน ${transactionNo}`,
      reference: transactionNo,
      totalDebit: grandTotal,
      totalCredit: grandTotal,
      status: 'draft',
      items: [
        { accountCode: account.code, accountName: account.name, debit: grandTotal, credit: 0 },
        ...splitRevenueByAccount(lines, netBeforeVat).map((r) => ({ accountCode: r.accountCode, accountName: r.accountName, debit: 0, credit: r.amount })),
        { accountCode: '2121-00', accountName: 'ภาษีขาย', debit: 0, credit: vatAmount },
      ],
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
    });
  };
  const readSale = async (tx: admin.firestore.Transaction) => {
    // อ่านตัวนับก่อนการเขียน — ทุกครั้งที่ทรานแซกชันลองใหม่จะได้เลขใหม่ที่ถูกต้อง
    const seq = await takeNo(tx);
    transactionNo = seq.number;
    seqCommit = seq.commit;
    movements.forEach((m) => { m.referenceId = transactionNo; });
  };
  if (movements.length) await processStockMovements(movements, writeSale, readSale);
  else {
    // ขายเฉพาะงานบริการ: ไม่มีการตัดสต็อก แต่ยังตรวจงวดบัญชีและบันทึกการขายในทรานแซกชันเดียว
    await assertPeriodOpen(companyId);
    await adminDb.runTransaction(async (tx) => { await readSale(tx); writeSale(tx); });
  }

  return {
    success: true, transactionId: transactionNo, transactionNo, items: lines,
    subTotal, discount, netBeforeVat, vatRate, vatAmount, grandTotal,
    paymentMethod, cashReceived, change, paymentRef, customer,
    createdAt: new Date().toISOString(),
  };
}
