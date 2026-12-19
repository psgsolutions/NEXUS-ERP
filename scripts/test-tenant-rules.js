/**
 * Tenant-isolation tests for firestore.rules (runs against the Firestore Emulator only)
 *
 *   npx firebase emulators:exec --only firestore --project demo-nexus "node scripts/test-tenant-rules.js"
 */
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, addDoc, writeBatch } = require('firebase/firestore');
const fs = require('fs');
const path = require('path');

// uid/อีเมลของ SUPERADMIN เดิมที่เคยฝังในกฎ — ตอนนี้ต้องไม่มีสิทธิ์พิเศษถ้าไม่มี custom claim
const LEGACY_SUPERADMIN_UID = 'fgIglIug2dh4aNMMeachaugIyFM2';

async function main() {
  const testEnv = await initializeTestEnvironment({
    projectId: 'demo-nexus',
    firestore: {
      rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080
    }
  });

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/adminA'), { companyId: 'A', role: 'ADMIN' });
    await setDoc(doc(db, 'users/userA'), { companyId: 'A', role: 'SALES' });
    await setDoc(doc(db, 'users/adminR'), { companyId: 'A', role: 'ADMIN', roles: ['ADMIN', 'HR'] });
    await setDoc(doc(db, 'users/acctA'), { companyId: 'A', role: 'ACCOUNTANT', roles: ['ACCOUNTANT'] });
    await setDoc(doc(db, 'users/buyerA'), { companyId: 'A', role: 'PURCHASING', roles: ['PURCHASING'] });
    await setDoc(doc(db, 'users/legacyAcct'), { companyId: 'A', role: 'accountant' });
    await setDoc(doc(db, 'users/userB'), { companyId: 'B', role: 'ADMIN' });
    // บัญชีที่ถูกระงับ / รออนุมัติ / ถูกปฏิเสธ (ยังมีโปรไฟล์และ companyId เดิม)
    await setDoc(doc(db, 'users/suspA'), { companyId: 'A', role: 'ADMIN', roles: ['ADMIN', 'ACCOUNTANT'], status: 'SUSPENDED' });
    await setDoc(doc(db, 'users/pendA'), { companyId: 'A', role: 'SALES', status: 'PENDING' });
    await setDoc(doc(db, 'users/rejA'), { companyId: 'A', role: 'SALES', status: 'rejected' });
    await setDoc(doc(db, 'users/activeA'), { companyId: 'A', role: 'SALES', status: 'ACTIVE' });
    // ลูกค้า: มีตำแหน่ง CUSTOMER อย่างเดียว (แบบใหม่และแบบเก่า) · พนักงานที่มี CUSTOMER พ่วงยังเป็นพนักงาน
    await setDoc(doc(db, 'users/custA'), { companyId: 'A', role: 'CUSTOMER', roles: ['CUSTOMER'], status: 'ACTIVE' });
    await setDoc(doc(db, 'users/custOld'), { companyId: 'A', role: 'customer' });
    await setDoc(doc(db, 'users/custEmpty'), { companyId: 'A', role: 'CUSTOMER', roles: [] });
    await setDoc(doc(db, 'users/staffCust'), { companyId: 'A', role: 'SALES', roles: ['SALES', 'CUSTOMER'] });
    await setDoc(doc(db, 'companies/A/service_tickets/TK1'), { companyId: 'A', status: 'NEW', customerId: 'C1' });
    for (const s of ['appointments', 'visits', 'sla_segments', 'internal']) await setDoc(doc(db, `companies/A/service_tickets/TK1/${s}/X1`), { companyId: 'A' });
    for (const c of ['customer_accounts', 'reminders', 'service_reports']) await setDoc(doc(db, `companies/A/${c}/X1`), { companyId: 'A' });
    await setDoc(doc(db, 'assets/asA'), { companyId: 'A', name: 'รถยนต์', cost: 800000 });
    await setDoc(doc(db, 'warehouses/A_WH-01'), { companyId: 'A', code: 'WH-01' });
    await setDoc(doc(db, 'kits/kA'), { companyId: 'A', name: 'ชุดกล้อง' });
    await setDoc(doc(db, 'companies/A/subcontractor_rates/r1'), { companyId: 'A', ratePerUnit: 500 });
    await setDoc(doc(db, 'companies/A'), { name: 'Company A' });
    await setDoc(doc(db, 'companies/B'), { name: 'Company B', groupId: 'G1' });
    await setDoc(doc(db, 'companies/A/quotations/q1'), { companyId: 'A' });
    await setDoc(doc(db, 'companies/B/quotations/q2'), { companyId: 'B' });
    await setDoc(doc(db, 'companies/A/auditLogs/l1'), { companyId: 'A' });
    await setDoc(doc(db, 'products/pA'), { companyId: 'A', name: 'A product' });
    await setDoc(doc(db, 'products/pB'), { companyId: 'B', name: 'B product' });
    await setDoc(doc(db, 'logs/logA'), { companyId: 'A' });
    await setDoc(doc(db, 'periodClosings/A_2026_01'), { companyId: 'A', status: 'closed' });
    await setDoc(doc(db, 'companies/A/quotations/qDraft'), { companyId: 'A', status: 'DRAFT' });
    await setDoc(doc(db, 'companies/A/quotations/qSent'), { companyId: 'A', status: 'SENT' });
    await setDoc(doc(db, 'companies/A/quotations/qSent/lines/l1'), { qty: 1 });
    await setDoc(doc(db, 'companies/A/receipts/RE-1'), { companyId: 'A', status: 'posted' });
    await setDoc(doc(db, 'employees/eA'), { companyId: 'A', name: 'A' });
    await setDoc(doc(db, 'companies/A/invoices/inv1'), { companyId: 'A', invoiceNo: 'INV-26-0001' });
    await setDoc(doc(db, 'companies/A/invoices/invSample'), { companyId: 'A', isSample: true });
    await setDoc(doc(db, 'employees/eB'), { companyId: 'B', name: 'B' });
    await setDoc(doc(db, 'companies/A/projects/P1'), { companyId: 'A', status: 'In Progress' });
    await setDoc(doc(db, 'companies/A/customer_refunds/RF-1'), { companyId: 'A', amount: 100 });
    await setDoc(doc(db, 'companies/A/counters/RE'), { lastSeq: 5 });
    await setDoc(doc(db, 'companies/A/journal_entries/J1'), { companyId: 'A', status: 'draft' });
    await setDoc(doc(db, 'companies/A/financialLedgers/LD-DRAFT'), { companyId: 'A', status: 'DRAFT', amount: 100 });
    await setDoc(doc(db, 'companies/A/financialLedgers/LD-POSTED'), { companyId: 'A', status: 'POSTED', amount: 100 });
    await setDoc(doc(db, 'taxFilings/T1'), { companyId: 'A' });
    await setDoc(doc(db, 'companies/A/payrolls/P1'), { companyId: 'A' });
    await setDoc(doc(db, 'companies/A/payments/PV1'), { companyId: 'A' });
    await setDoc(doc(db, 'companies/A/jobs/JOB-1'), { companyId: 'A', status: 'ASSIGNED' });
    await setDoc(doc(db, 'companies/A/portal_requests/PR1'), { companyId: 'A', status: 'NEW', phoneNumber: '0812345678' });
    await setDoc(doc(db, 'service_tickets/ST1'), { companyId: 'A', status: 'NEW', phoneNumber: '0812345678' });
    await setDoc(doc(db, 'rate_limits/portal_ip_h_x_1'), { count: 1 });
    await setDoc(doc(db, 'document_shares/tok1'), { companyId: 'A', type: 'invoice', id: 'I1' });
    await setDoc(doc(db, 'companies/A/document_sends/S1'), { companyId: 'A', channel: 'email' });
    // เครือ: A ไม่มี groupId (= เครือ A), B อยู่เครือ G1 ร่วมกับ C
    await setDoc(doc(db, 'groups/A/products/P1'), { sku: 'SKU-1', name: 'กลาง' });
    await setDoc(doc(db, 'groups/G1'), { name: 'เครือ G1', adminUids: [] });
    await setDoc(doc(db, 'groups/G1/products/P9'), { sku: 'SKU-9', name: 'กลาง G1' });
    await setDoc(doc(db, 'groups/G1/products/P9/history/h1'), { action: 'create' });
    await setDoc(doc(db, 'companies/A/bank_accounts/BA1'), { companyId: 'A', name: 'K-Bank' });
    await setDoc(doc(db, 'companies/A/cheques/RE1'), { companyId: 'A', status: 'PENDING' });
    for (const c of ['purchase_requests', 'purchase_orders', 'expenses', 'withholding_taxes', 'sales_orders', 'work_orders', 'delivery_notes', 'cash_advances', 'petty_cash']) {
      await setDoc(doc(db, `companies/A/${c}/D1`), { companyId: 'A', status: 'PENDING_APPROVAL' });
    }
    await setDoc(doc(db, 'companies/A/petty_cash/D1/vouchers/V1'), { companyId: 'A', status: 'PENDING', total: 100 });
    await setDoc(doc(db, 'companies/A/projects/P1/change_orders/co1'), { status: 'PENDING' });
  });

  const anon = testEnv.unauthenticatedContext().firestore();
  const stranger = testEnv.authenticatedContext('stranger', { email: 'x@evil.com' }).firestore();
  const userA = testEnv.authenticatedContext('userA', { email: 'a@a.com' }).firestore();
  const adminA = testEnv.authenticatedContext('adminA', { email: 'admin@a.com' }).firestore();
  const adminR = testEnv.authenticatedContext('adminR', { email: 'adminr@a.com' }).firestore();
  const acctA = testEnv.authenticatedContext('acctA', { email: 'acct@a.com' }).firestore();
  const buyerA = testEnv.authenticatedContext('buyerA', { email: 'buyer@a.com' }).firestore();
  const legacyAcct = testEnv.authenticatedContext('legacyAcct', { email: 'legacy@a.com' }).firestore();
  const userB = testEnv.authenticatedContext('userB', { email: 'b@b.com' }).firestore();
  const superUid = testEnv.authenticatedContext('super-uid', { email: 'root@nexus.co', superadmin: true }).firestore();
  const legacyUid = testEnv.authenticatedContext(LEGACY_SUPERADMIN_UID, {}).firestore();
  const suspA = testEnv.authenticatedContext('suspA', { email: 'susp@a.com' }).firestore();
  const claimSuper = testEnv.authenticatedContext('newboss', { email: 'boss@nexus.co', superadmin: true }).firestore();
  const fakeClaim = testEnv.authenticatedContext('faker', { email: 'faker@a.com', superadmin: 'true' }).firestore();
  const pendA = testEnv.authenticatedContext('pendA', { email: 'pend@a.com' }).firestore();
  const rejA = testEnv.authenticatedContext('rejA', { email: 'rej@a.com' }).firestore();
  const activeA = testEnv.authenticatedContext('activeA', { email: 'active@a.com' }).firestore();
  const superEmail = testEnv.authenticatedContext('other-uid', { email: 'sadmin@admin.com' }).firestore();

  const byCompany = (db, col, c) => getDocs(query(collection(db, col), where('companyId', '==', c)));

  const cases = [
    // Membership
    ['anonymous cannot read products', () => assertFails(getDoc(doc(anon, 'products/pA')))],
    ['user without profile cannot read products', () => assertFails(getDoc(doc(stranger, 'products/pA')))],
    ['user without profile cannot query products', () => assertFails(byCompany(stranger, 'products', 'A'))],
    ['user without profile cannot write company tree', () => assertFails(setDoc(doc(stranger, 'companies/A/quotations/x'), { companyId: 'A' }))],

    // Root collections
    ['member reads own-company product', () => assertSucceeds(getDoc(doc(userA, 'products/pA')))],
    ['member cannot read other-company product', () => assertFails(getDoc(doc(userA, 'products/pB')))],
    ['member can check a non-existent doc', () => assertSucceeds(getDoc(doc(userA, 'products/none')))],
    ['member queries products filtered by own company', () => assertSucceeds(byCompany(userA, 'products', 'A'))],
    ['member cannot query products without company filter', () => assertFails(getDocs(collection(userA, 'products')))],
    ['member cannot query other company products', () => assertFails(byCompany(userA, 'products', 'B'))],
    ['member cannot create product directly (API only)', () => assertFails(addDoc(collection(userA, 'products'), { companyId: 'A' }))],
    ['member cannot create own-company doc in generic root collection (API only)', () => assertFails(addDoc(collection(userA, 'kits'), { companyId: 'A' }))],
    ['member cannot create kit for other company', () => assertFails(addDoc(collection(userA, 'kits'), { companyId: 'B' }))],
    ['member cannot edit own product directly', () => assertFails(updateDoc(doc(adminA, 'products/pA'), { name: 'x' }))],
    ['member cannot create root supplier directly', () => assertFails(addDoc(collection(adminA, 'suppliers'), { companyId: 'A' }))],
    ['member cannot create root contractor directly', () => assertFails(addDoc(collection(adminA, 'contractors'), { companyId: 'A' }))],
    ['member cannot create root customer directly', () => assertFails(addDoc(collection(adminA, 'customers'), { companyId: 'A' }))],
    ['member cannot write company customer directly', () => assertFails(addDoc(collection(adminA, 'companies/A/customers'), { companyId: 'A', name: 'x' }))],
    ['member listens to own-company product changes by updatedAt', () => assertSucceeds(getDocs(query(collection(userA, 'companies/A/products'), where('updatedAt', '>', new Date(0)))))],
    ['member listens to own-group product changes by updatedAt', () => assertSucceeds(getDocs(query(collection(userA, 'groups/A/products'), where('updatedAt', '>', new Date(0)))))],
    ['member cannot listen to other-company product changes', () => assertFails(getDocs(query(collection(userA, 'companies/B/products'), where('updatedAt', '>', new Date(0)))))],
    ['member cannot write company product layer directly', () => assertFails(setDoc(doc(adminA, 'companies/A/products/pA'), { pricing: { pricePOS: 1 } }))],
    ['member reads company customer', () => assertSucceeds(getDocs(collection(userA, 'companies/A/customers')))],
    ['member cannot create product for other company', () => assertFails(addDoc(collection(userA, 'products'), { companyId: 'B' }))],
    ['member cannot update other company product', () => assertFails(updateDoc(doc(userA, 'products/pB'), { name: 'hacked' }))],
    ['member cannot move own product to other company', () => assertFails(updateDoc(doc(userA, 'products/pA'), { companyId: 'B' }))],
    ['member cannot delete other company product', () => assertFails(deleteDoc(doc(userA, 'products/pB')))],

    // Company tree
    ['member reads own company doc', () => assertSucceeds(getDoc(doc(userA, 'companies/A')))],
    ['member cannot edit company doc (tax id is printed on tax invoices)', () => assertFails(updateDoc(doc(userA, 'companies/A'), { taxId: '0000000000000' }))],
    ['admin cannot edit company doc directly', () => assertFails(updateDoc(doc(adminA, 'companies/A'), { name: 'X' }))],
    ['member reads sequence formats', () => assertSucceeds(getDoc(doc(userA, 'companies/A/settings/sequence_formats')))],
    ['admin cannot write sequence formats directly', () => assertFails(setDoc(doc(adminA, 'companies/A/settings/sequence_formats'), { QT: 'X-[0000]' }))],
    ['member cannot read other company doc', () => assertFails(getDoc(doc(userA, 'companies/B')))],
    ['member cannot list all companies', () => assertFails(getDocs(collection(userA, 'companies')))],
    ['member reads own company subcollection', () => assertSucceeds(getDoc(doc(userA, 'companies/A/quotations/q1')))],
    ['member cannot read other company subcollection', () => assertFails(getDoc(doc(userA, 'companies/B/quotations/q2')))],
    ['member writes own company subcollection', () => assertSucceeds(setDoc(doc(userA, 'companies/A/site_notes/n1'), { companyId: 'A' }))],
    ['member cannot write other company subcollection', () => assertFails(setDoc(doc(userA, 'companies/B/site_notes/n1'), { companyId: 'B' }))],
    ['member cannot create a company', () => assertFails(setDoc(doc(userA, 'companies/C'), { name: 'C' }))],

    // Users / privilege escalation
    ['user reads own profile', () => assertSucceeds(getDoc(doc(userA, 'users/userA')))],
    ['user queries users of own company', () => assertSucceeds(byCompany(userA, 'users', 'A'))],
    ['user cannot read other company profile', () => assertFails(getDoc(doc(userA, 'users/userB')))],
    ['user cannot change own role', () => assertFails(updateDoc(doc(userA, 'users/userA'), { role: 'ADMIN' }))],
    ['user cannot change own company', () => assertFails(updateDoc(doc(userA, 'users/userA'), { companyId: 'B' }))],
    ['stranger cannot create own profile', () => assertFails(setDoc(doc(stranger, 'users/stranger'), { companyId: 'A', role: 'ADMIN' }))],
    // บัญชีและตำแหน่ง: สร้าง/กำหนดผ่าน API (SUPERADMIN) เท่านั้น
    ['company admin cannot create user directly', () => assertFails(setDoc(doc(adminA, 'users/newA'), { companyId: 'A', role: 'SALES' }))],
    ['company admin cannot change user roles', () => assertFails(updateDoc(doc(adminA, 'users/userA'), { roles: ['EXECUTIVE'] }))],
    ['company admin cannot change user legacy role', () => assertFails(updateDoc(doc(adminA, 'users/userA'), { role: 'ADMIN' }))],
    ['company admin cannot change user status', () => assertFails(updateDoc(doc(adminA, 'users/userA'), { status: 'ACTIVE' }))],
    ['company admin edits user name', () => assertSucceeds(updateDoc(doc(adminA, 'users/userA'), { name: 'สมชาย' }))],
    ['roles-array admin edits user name', () => assertSucceeds(updateDoc(doc(adminR, 'users/userA'), { phone: '081' }))],
    ['user cannot grant self roles', () => assertFails(updateDoc(doc(userA, 'users/userA'), { roles: ['ADMIN'] }))],
    ['company admin cannot create SUPERADMIN', () => assertFails(setDoc(doc(adminA, 'users/newA2'), { companyId: 'A', role: 'SUPERADMIN' }))],
    ['company admin cannot create user in other company', () => assertFails(setDoc(doc(adminA, 'users/newB'), { companyId: 'B', role: 'SALES' }))],
    ['company admin cannot edit other company user', () => assertFails(updateDoc(doc(adminA, 'users/userB'), { role: 'SALES' }))],

    // Append-only and server-only
    ['member cannot create company audit log (server only)', () => assertFails(addDoc(collection(userA, 'companies/A/auditLogs'), { companyId: 'A' }))],
    ['audit log cannot be edited', () => assertFails(updateDoc(doc(userA, 'companies/A/auditLogs/l1'), { companyId: 'A', x: 1 }))],
    ['audit log cannot be deleted', () => assertFails(deleteDoc(doc(userA, 'companies/A/auditLogs/l1')))],

    // ---------- financialLedgers: เขียนผ่าน API เท่านั้น (เดิมทุกคนในบริษัทสร้าง/แก้ก่อน POSTED ได้) ----------
    ['member cannot create ledger entry directly', () => assertFails(addDoc(collection(userA, 'companies/A/financialLedgers'), { companyId: 'A', status: 'DRAFT', amount: 1 }))],
    ['accountant cannot create ledger entry directly', () => assertFails(setDoc(doc(acctA, 'companies/A/financialLedgers/LD-NEW'), { companyId: 'A', status: 'DRAFT', amount: 1 }))],
    ['admin cannot create ledger entry directly', () => assertFails(setDoc(doc(adminA, 'companies/A/financialLedgers/LD-NEW2'), { companyId: 'A', status: 'DRAFT', amount: 1 }))],
    ['accountant cannot edit DRAFT ledger entry directly', () => assertFails(updateDoc(doc(acctA, 'companies/A/financialLedgers/LD-DRAFT'), { amount: 999 }))],
    ['member cannot flip DRAFT ledger to POSTED directly', () => assertFails(updateDoc(doc(userA, 'companies/A/financialLedgers/LD-DRAFT'), { status: 'POSTED' }))],
    ['accountant cannot edit POSTED ledger entry', () => assertFails(updateDoc(doc(acctA, 'companies/A/financialLedgers/LD-POSTED'), { amount: 1 }))],
    ['accountant cannot delete ledger entry', () => assertFails(deleteDoc(doc(acctA, 'companies/A/financialLedgers/LD-DRAFT')))],
    ['other company cannot create ledger entry', () => assertFails(setDoc(doc(userB, 'companies/A/financialLedgers/LD-X'), { companyId: 'A', status: 'DRAFT' }))],
    ['member cannot write ledger sub-document', () => assertFails(setDoc(doc(acctA, 'companies/A/financialLedgers/LD-DRAFT/lines/l1'), { amount: 1 }))],
    ['accountant still reads ledger entry', () => assertSucceeds(getDoc(doc(acctA, 'companies/A/financialLedgers/LD-POSTED')))],
    ['sales cannot read ledger entry', () => assertFails(getDoc(doc(userA, 'companies/A/financialLedgers/LD-POSTED')))],
    ['member cannot create root log (server only, C-07)', () => assertFails(addDoc(collection(userA, 'logs'), { companyId: 'A', createdBy: 'adminA' }))],
    ['member still reads own company logs', () => assertSucceeds(getDoc(doc(userA, 'logs/logA')))],
    ['root log cannot be edited', () => assertFails(updateDoc(doc(userA, 'logs/logA'), { x: 1 }))],
    ['counters are server-only', () => assertFails(setDoc(doc(userA, 'counters/A_QT-26'), { seq: 1 }))],
    ['period closings readable by company', () => assertSucceeds(byCompany(userA, 'periodClosings', 'A'))],
    ['period closings are server-only', () => assertFails(setDoc(doc(userA, 'periodClosings/A_2026_02'), { companyId: 'A' }))],

    // Quotations: create on screen, edit via API only, delete only before sending
    ['member cannot create quotation directly (API only)', () => assertFails(setDoc(doc(userA, 'companies/A/quotations/qNew'), { companyId: 'A', status: 'DRAFT' }))],
    ['member cannot create quotation as APPROVED', () => assertFails(setDoc(doc(userA, 'companies/A/quotations/qBad'), { companyId: 'A', status: 'Approved' }))],
    ['member cannot update a quotation directly', () => assertFails(updateDoc(doc(userA, 'companies/A/quotations/qDraft'), { grandTotal: 1 }))],
    ['member cannot edit a sent quotation', () => assertFails(updateDoc(doc(userA, 'companies/A/quotations/qSent'), { grandTotal: 1 }))],
    ['member cannot hard-delete draft quotation (void via API, C-08)', () => assertFails(deleteDoc(doc(userA, 'companies/A/quotations/qDraft')))],
    ['member cannot delete sent quotation', () => assertFails(deleteDoc(doc(userA, 'companies/A/quotations/qSent')))],
    ['cannot create quotation + lines in a batch from client', async () => {
      const b = writeBatch(userA);
      b.set(doc(userA, 'companies/A/quotations/qBatch'), { companyId: 'A', status: 'SENT' });
      b.set(doc(userA, 'companies/A/quotations/qBatch/lines/l1'), { qty: 2 });
      return assertFails(b.commit());
    }],
    ['cannot add lines to a sent quotation later', () => assertFails(setDoc(doc(userA, 'companies/A/quotations/qSent/lines/l2'), { qty: 9 }))],
    ['cannot change lines of a sent quotation', () => assertFails(updateDoc(doc(userA, 'companies/A/quotations/qSent/lines/l1'), { qty: 9 }))],
    ['client cannot write quotation audit log', () => assertFails(addDoc(collection(userA, 'companies/A/quotations/qSent/audit_logs'), { action: 'FAKE' }))],
    ['member reads sent quotation lines', () => assertSucceeds(getDocs(collection(userA, 'companies/A/quotations/qSent/lines')))],

    // Server-only business documents
    ['member reads receipt', () => assertSucceeds(getDoc(doc(userA, 'companies/A/receipts/RE-1')))],
    ['member cannot edit receipt', () => assertFails(updateDoc(doc(userA, 'companies/A/receipts/RE-1'), { status: 'cancelled' }))],
    ['member cannot create payment', () => assertFails(setDoc(doc(userA, 'companies/A/payments/PV-1'), { companyId: 'A' }))],
    ['member cannot write payroll', () => assertFails(setDoc(doc(userA, 'companies/A/payrolls/2026-10'), { companyId: 'A' }))],
    // ข้อมูลพนักงาน (เงินเดือน/บัญชีธนาคาร) อ่านได้เฉพาะ HR/บัญชี/ผู้บริหาร
    ['HR reads own-company employee', () => assertSucceeds(getDoc(doc(adminR, 'employees/eA')))],
    ['accountant reads own-company employee', () => assertSucceeds(getDoc(doc(acctA, 'employees/eA')))],
    ['sales cannot read employee record', () => assertFails(getDoc(doc(userA, 'employees/eA')))],
    ['accountant cannot read other-company employee', () => assertFails(getDoc(doc(acctA, 'employees/eB')))],
    ['member cannot edit employee (salary) directly', () => assertFails(updateDoc(doc(adminA, 'employees/eA'), { salary: 999999 }))],
    ['member cannot write attendance directly', () => assertFails(addDoc(collection(userA, 'attendance'), { companyId: 'A', type: 'IN' }))],

    // Journals & tax filings: API only (posting needs role, period and separation-of-duties checks)
    // ข้อมูลการเงินอ่านตามตำแหน่ง
    ['accountant reads journal', () => assertSucceeds(getDoc(doc(acctA, 'companies/A/journal_entries/J1')))],
    ['legacy lowercase accountant reads journal', () => assertSucceeds(getDoc(doc(legacyAcct, 'companies/A/journal_entries/J1')))],
    ['legacy admin reads journal', () => assertSucceeds(getDoc(doc(adminA, 'companies/A/journal_entries/J1')))],
    ['sales cannot read journal', () => assertFails(getDoc(doc(userA, 'companies/A/journal_entries/J1')))],
    ['system admin (roles) cannot read journal', () => assertFails(getDoc(doc(adminR, 'companies/A/journal_entries/J1')))],
    ['sales cannot read payment voucher', () => assertFails(getDoc(doc(userA, 'companies/A/payments/PV1')))],
    // งานมอบหมาย: อ่านได้ในบริษัท เขียนผ่าน /api/jobs เท่านั้น
    ['member reads job', () => assertSucceeds(getDoc(doc(userA, 'companies/A/jobs/JOB-1')))],
    ['member cannot accept job directly', () => assertFails(updateDoc(doc(userA, 'companies/A/jobs/JOB-1'), { status: 'ACCEPTED' }))],
    ['admin cannot create job directly', () => assertFails(setDoc(doc(adminA, 'companies/A/jobs/JOB-2'), { companyId: 'A' }))],
    // งานหน้างาน: ลูกค้าอ่าน/เขียนฐานข้อมูลตรงไม่ได้ · พนักงานอ่านใบแจ้งได้ แต่ส่วนย่อยใต้ใบแจ้งผ่าน API เท่านั้น
    ...['custA', 'custOld', 'custEmpty'].flatMap((uid) => {
      const db = testEnv.authenticatedContext(uid).firestore();
      return [
        ...['companies/A', 'companies/A/service_tickets/TK1', 'companies/A/service_tickets/TK1/internal/X1', 'companies/A/quotations/q1', 'companies/A/projects/P1', 'companies/A/jobs/JOB-1', 'companies/A/service_reports/X1', 'products/pA', 'groups/A/products/P1', 'service_tickets/ST1', 'logs/logA', 'users/userA'].map((p) =>
          [`customer ${uid} cannot read ${p}`, () => assertFails(getDoc(doc(db, p)))]),
        [`customer ${uid} cannot write`, () => assertFails(setDoc(doc(db, 'companies/A/projects/PX'), { companyId: 'A' }))],
        [`customer ${uid} reads own profile`, () => assertSucceeds(getDoc(doc(db, `users/${uid}`)))],
      ];
    }),
    ['staff with extra CUSTOMER role still reads', () => assertSucceeds(getDoc(doc(testEnv.authenticatedContext('staffCust').firestore(), 'companies/A/projects/P1')))],
    ['member reads service ticket', () => assertSucceeds(getDoc(doc(userA, 'companies/A/service_tickets/TK1')))],
    ...['appointments', 'visits', 'sla_segments', 'internal'].flatMap((s) => [
      [`member cannot read ticket ${s}`, () => assertFails(getDoc(doc(userA, `companies/A/service_tickets/TK1/${s}/X1`)))],
      [`admin cannot write ticket ${s}`, () => assertFails(setDoc(doc(adminA, `companies/A/service_tickets/TK1/${s}/X2`), { companyId: 'A' }))],
    ]),
    ...['customer_accounts', 'reminders', 'service_reports'].map((c) => [`admin cannot write ${c}`, () => assertFails(setDoc(doc(adminA, `companies/A/${c}/X2`), { companyId: 'A' }))]),
    ['member cannot read customer accounts', () => assertFails(getDoc(doc(userA, 'companies/A/customer_accounts/X1')))],
    // พอร์ทัลแจ้งซ่อม: ลูกค้าส่งผ่าน /api/portal/repair เท่านั้น
    ['anonymous cannot write portal ticket directly', () => assertFails(setDoc(doc(anon, 'service_tickets/X1'), { companyId: 'A', status: 'NEW' }))],
    ['member cannot create legacy portal ticket', () => assertFails(setDoc(doc(userA, 'service_tickets/X2'), { companyId: 'A', status: 'NEW' }))],
    ['member reads legacy portal ticket', () => assertSucceeds(getDoc(doc(userA, 'service_tickets/ST1')))],
    ['member lists own legacy portal tickets', () => assertSucceeds(byCompany(userA, 'service_tickets', 'A'))],
    ['other company cannot read legacy portal ticket', () => assertFails(getDoc(doc(userB, 'service_tickets/ST1')))],
    ['member cannot accept legacy portal ticket directly', () => assertFails(updateDoc(doc(userA, 'service_tickets/ST1'), { status: 'ACCEPTED' }))],
    ['member reads portal inbox', () => assertSucceeds(getDoc(doc(userA, 'companies/A/portal_requests/PR1')))],
    ['anonymous cannot read portal inbox', () => assertFails(getDoc(doc(anon, 'companies/A/portal_requests/PR1')))],
    ['anonymous cannot write portal inbox', () => assertFails(setDoc(doc(anon, 'companies/A/portal_requests/PR2'), { companyId: 'A' }))],
    ['admin cannot write portal inbox directly', () => assertFails(updateDoc(doc(adminA, 'companies/A/portal_requests/PR1'), { status: 'DISMISSED' }))],
    ['member cannot read rate limits', () => assertFails(getDoc(doc(userA, 'rate_limits/portal_ip_h_x_1')))],
    ['member cannot read share links', () => assertFails(getDoc(doc(userA, 'document_shares/tok1')))],
    ['member cannot create share link directly', () => assertFails(setDoc(doc(userA, 'document_shares/tok2'), { companyId: 'A' }))],
    ['anonymous cannot read share links', () => assertFails(getDoc(doc(anon, 'document_shares/tok1')))],
    ['member reads send log', () => assertSucceeds(getDoc(doc(userA, 'companies/A/document_sends/S1')))],
    ['member cannot fake send log', () => assertFails(setDoc(doc(userA, 'companies/A/document_sends/S2'), { companyId: 'A' }))],
    // ประวัติการออกแบบเอกสาร: บันทึก/ย้อนผ่าน /api/settings/document-profile เท่านั้น
    ['admin cannot write design version directly', () => assertFails(setDoc(doc(adminA, 'companies/A/design_versions/v1'), { design: {} }))],
    ['member cannot delete design history', () => assertFails(deleteDoc(doc(userA, 'companies/A/design_versions/v0')))],
    // ลายเซ็น/ตราประทับอิเล็กทรอนิกส์: อ่าน/เขียนผ่าน /api/settings/document-signing เท่านั้น
    ['member cannot fake a confirmed bill', () => assertFails(setDoc(doc(userA, 'companies/A/photo_inbox/P1'), { status: 'CONFIRMED' }))],
    ['nobody reads LINE link codes', () => assertFails(getDoc(doc(adminA, 'line_links/123456')))],
    ['nobody writes LINE accounts', () => assertFails(setDoc(doc(userA, 'line_users/U1'), { uid: 'x' }))],
    ['member cannot read attachments directly', () => assertFails(getDoc(doc(userA, 'companies/A/attachments/F1')))],
    ['member cannot write attachments directly', () => assertFails(setDoc(doc(userA, 'companies/A/attachments/F2'), { data: 'x' }))],
    ['member reads issued letters', () => assertSucceeds(getDoc(doc(userA, 'companies/A/letters/L1')))],
    ['member cannot write letters directly', () => assertFails(setDoc(doc(userA, 'companies/A/letters/L2'), { number: 'X' }))],
    ['admin cannot read signatures directly', () => assertFails(getDoc(doc(adminA, 'companies/A/document_assets/signing')))],
    ['member cannot read signatures', () => assertFails(getDoc(doc(userA, 'companies/A/document_assets/signing')))],
    ['admin cannot write signatures directly', () => assertFails(setDoc(doc(adminA, 'companies/A/document_assets/signing'), { stamp: '' }))],
    // รหัสคำขอกันบันทึกซ้ำ: server เท่านั้น
    ['admin cannot read request keys', () => assertFails(getDoc(doc(adminA, 'companies/A/request_keys/quotation_abc')))],
    ['admin cannot write a company document template directly', () => assertFails(setDoc(doc(adminA, 'companies/A/design_templates/t1'), { name: 'x' }))],
    ['member cannot write a stock count directly', () => assertFails(setDoc(doc(userA, 'companies/A/stock_counts/SC-1'), { lines: [] }))],
    ['admin cannot read price alerts directly (cost/GP)', () => assertFails(getDoc(doc(adminA, 'companies/A/price_alerts/quotation_Q1_P1')))],
    ['member cannot write price alerts directly', () => assertFails(setDoc(doc(userA, 'companies/A/price_alerts/quotation_Q1_P1'), { status: 'dismissed' }))],
    ['member cannot read lots directly (lot cost)', () => assertFails(getDoc(doc(userA, 'companies/A/stock_lots/LOT-1')))],
    ['admin cannot read quotation selling costs directly', () => assertFails(getDoc(doc(adminA, 'companies/A/quotation_selling_costs/Q1')))],
    ['admin cannot write quotation selling costs directly', () => assertFails(setDoc(doc(adminA, 'companies/A/quotation_selling_costs/Q1'), { status: 'APPROVED' }))],
    ['member cannot read shared field history directly', () => assertFails(getDoc(doc(userA, 'companies/A/field_history/quotation.remark')))],
    ['member cannot write shared field history directly', () => assertFails(setDoc(doc(userA, 'companies/A/field_history/quotation.remark'), { values: [] }))],
    ['admin cannot read another user field history', () => assertFails(getDoc(doc(adminA, 'companies/A/field_history_users/userA/fields/quotation.remark')))],
    ['admin cannot write another user field history', () => assertFails(setDoc(doc(adminA, 'companies/A/field_history_users/userA/fields/quotation.remark'), { values: [] }))],
    ['admin cannot write lots directly', () => assertFails(setDoc(doc(adminA, 'companies/A/stock_lots/LOT-1'), { qtyRemaining: 99 }))],
    ['member cannot forge a request key', () => assertFails(setDoc(doc(userA, 'companies/A/request_keys/quotation_abc'), { result: { id: 'x' } }))],
    ['member cannot reset rate limits', () => assertFails(setDoc(doc(userA, 'rate_limits/portal_ip_h_x_1'), { count: 0 }))],
    // ข้อมูลกลางของเครือ
    ['member reads own implicit group master', () => assertSucceeds(getDoc(doc(userA, 'groups/A/products/P1')))],
    ['member lists own group master', () => assertSucceeds(getDocs(collection(userA, 'groups/A/products')))],
    ['member cannot write group master directly', () => assertFails(setDoc(doc(adminA, 'groups/A/products/P2'), { sku: 'X' }))],
    ['member cannot edit group master directly', () => assertFails(updateDoc(doc(adminA, 'groups/A/products/P1'), { name: 'แก้' }))],
    ['member cannot forge unique key', () => assertFails(setDoc(doc(adminA, 'groups/A/unique_keys/k1'), { id: 'P1' }))],
    ['other group cannot read master', () => assertFails(getDoc(doc(userA, 'groups/G1/products/P9')))],
    ['group member reads shared master', () => assertSucceeds(getDoc(doc(userB, 'groups/G1/products/P9')))],
    ['group member reads master history', () => assertSucceeds(getDoc(doc(userB, 'groups/G1/products/P9/history/h1')))],
    ['other group cannot read history', () => assertFails(getDoc(doc(userA, 'groups/G1/products/P9/history/h1')))],
    ['company in group B cannot read implicit group A', () => assertFails(getDoc(doc(userB, 'groups/A/products/P1')))],
    ['anonymous cannot read master', () => assertFails(getDoc(doc(anon, 'groups/A/products/P1')))],
    ['member cannot create group', () => assertFails(setDoc(doc(adminA, 'groups/NEW'), { name: 'x' }))],
    ['superadmin creates group', () => assertSucceeds(setDoc(doc(superUid, 'groups/NEW'), { name: 'x' }))],
    // ทะเบียนธนาคาร/เช็ค
    ['sales reads bank account list (receipt form)', () => assertSucceeds(getDoc(doc(userA, 'companies/A/bank_accounts/BA1')))],
    ['accountant cannot write bank account directly', () => assertFails(setDoc(doc(acctA, 'companies/A/bank_accounts/BA2'), { companyId: 'A' }))],
    ['accountant reads cheque', () => assertSucceeds(getDoc(doc(acctA, 'companies/A/cheques/RE1')))],
    ['sales cannot read cheque', () => assertFails(getDoc(doc(userA, 'companies/A/cheques/RE1')))],
    ['accountant cannot clear cheque directly', () => assertFails(updateDoc(doc(acctA, 'companies/A/cheques/RE1'), { status: 'CLEARED' }))],
    ['accountant reads payment voucher', () => assertSucceeds(getDoc(doc(acctA, 'companies/A/payments/PV1')))],
    ['HR reads payroll', () => assertSucceeds(getDoc(doc(adminR, 'companies/A/payrolls/P1')))],
    ['sales cannot read payroll', () => assertFails(getDoc(doc(userA, 'companies/A/payrolls/P1')))],
    ['purchasing cannot read payroll', () => assertFails(getDoc(doc(buyerA, 'companies/A/payrolls/P1')))],
    ['purchasing reads expenses', () => assertSucceeds(getDoc(doc(buyerA, 'companies/A/expenses/D1')))],
    ['sales cannot read expenses', () => assertFails(getDoc(doc(userA, 'companies/A/expenses/D1')))],
    ['sales cannot list journal subcollection', () => assertFails(getDoc(doc(userA, 'companies/A/journal_entries/J1/notes/n1')))],
    ['sales cannot read legacy root journal', () => assertFails(getDoc(doc(userA, 'journal_entries/x')))],
    ['member cannot create journal directly', () => assertFails(setDoc(doc(userA, 'companies/A/journal_entries/J2'), { companyId: 'A', status: 'posted' }))],
    ['admin cannot post journal directly', () => assertFails(updateDoc(doc(adminA, 'companies/A/journal_entries/J1'), { status: 'posted' }))],
    ['admin cannot delete journal', () => assertFails(deleteDoc(doc(adminA, 'companies/A/journal_entries/J1')))],
    ['member cannot write legacy root journal', () => assertFails(setDoc(doc(userA, 'journal_entries/x'), { companyId: 'A' }))],
    ['accountant reads own tax filing', () => assertSucceeds(getDoc(doc(acctA, 'taxFilings/T1')))],
    ['sales cannot read tax filing', () => assertFails(getDoc(doc(userA, 'taxFilings/T1')))],
    ['member cannot create tax filing', () => assertFails(setDoc(doc(userA, 'taxFilings/T2'), { companyId: 'A' }))],
    ['member cannot fake tax filing lock', () => assertFails(setDoc(doc(userA, 'companies/A/tax_filing_locks/L1'), { isLocked: true }))],
    // จัดซื้อ / ค่าใช้จ่าย / ขาย / งานบริการ: อ่านได้ เขียนผ่าน API เท่านั้น
    ...['purchase_requests', 'purchase_orders', 'expenses', 'withholding_taxes', 'sales_orders', 'work_orders', 'delivery_notes', 'cash_advances', 'petty_cash'].flatMap((c) => [
      [`member reads ${c}`, () => assertSucceeds(getDoc(doc(['expenses', 'withholding_taxes'].includes(c) ? acctA : userA, `companies/A/${c}/D1`)))],
      [`member cannot create ${c}`, () => assertFails(setDoc(doc(userA, `companies/A/${c}/D2`), { companyId: 'A' }))],
      [`admin cannot approve ${c} directly`, () => assertFails(updateDoc(doc(adminA, `companies/A/${c}/D1`), { status: 'APPROVED' }))],
      [`admin cannot delete ${c} directly`, () => assertFails(deleteDoc(doc(adminA, `companies/A/${c}/D1`)))],
    ]),
    ['admin cannot mark petty cash voucher reimbursed directly', () => assertFails(updateDoc(doc(adminA, 'companies/A/petty_cash/D1/vouchers/V1'), { status: 'REIMBURSED' }))],
    ['member cannot add petty cash voucher directly', () => assertFails(setDoc(doc(userA, 'companies/A/petty_cash/D1/vouchers/V2'), { companyId: 'A', total: 1 }))],
    ['member reads work order photo', () => assertSucceeds(getDoc(doc(userA, 'companies/A/work_orders/D1/attachments/after')))],
    ['member cannot upload work order photo directly (API only)', () => assertFails(setDoc(doc(userA, 'companies/A/work_orders/D1/attachments/after'), { companyId: 'A', type: 'after' }))],
    ['member cannot upload photo to other company work order', () => assertFails(setDoc(doc(userA, 'companies/B/work_orders/D1/attachments/after'), { companyId: 'B' }))],
    ['member cannot write other work order subcollection', () => assertFails(setDoc(doc(userA, 'companies/A/work_orders/D1/logs/x'), { companyId: 'A' }))],
    ['member cannot write depreciation run', () => assertFails(setDoc(doc(userA, 'assetDepreciations/A_2026-10'), { companyId: 'A' }))],

    // Company document counters: API only (tax numbers RE/QT/RF live here)
    ["member reads company counter", () => assertSucceeds(getDoc(doc(userA, "companies/A/counters/RE")))],
    ["member cannot bump company counter", () => assertFails(setDoc(doc(userA, "companies/A/counters/RE"), { lastSeq: 1 }))],
    ["admin cannot reset company counter", () => assertFails(updateDoc(doc(adminA, "companies/A/counters/RE"), { lastSeq: 0 }))],

    // Customer refunds: API only
    ['accountant reads customer refund', () => assertSucceeds(getDoc(doc(acctA, 'companies/A/customer_refunds/RF-1')))],
    ['sales cannot read customer refund', () => assertFails(getDoc(doc(userA, 'companies/A/customer_refunds/RF-1')))],
    ['member cannot create customer refund directly', () => assertFails(setDoc(doc(userA, 'companies/A/customer_refunds/RF-2'), { amount: 1 }))],
    ['admin cannot edit customer refund', () => assertFails(updateDoc(doc(adminA, 'companies/A/customer_refunds/RF-1'), { amount: 999 }))],

    // Project change orders: API only; other project subcollections stay client-writable
    ['member reads project change order', () => assertSucceeds(getDoc(doc(userA, 'companies/A/projects/P1/change_orders/co1')))],
    ['member cannot create change order directly', () => assertFails(setDoc(doc(userA, 'companies/A/projects/P1/change_orders/co2'), { status: 'APPROVED' }))],
    ['admin cannot approve change order directly', () => assertFails(updateDoc(doc(adminA, 'companies/A/projects/P1/change_orders/co1'), { status: 'APPROVED' }))],
    ['member writes other project subcollection', () => assertSucceeds(setDoc(doc(userA, 'companies/A/projects/P1/notes/n1'), { text: 'x' }))],
    ['member writes project document', () => assertSucceeds(updateDoc(doc(userA, 'companies/A/projects/P1'), { note: 'x' }))],
    ['other company cannot read change order', () => assertFails(getDoc(doc(userB, 'companies/A/projects/P1/change_orders/co1')))],

    // Tax documents
    ['member reads invoice', () => assertSucceeds(getDoc(doc(userA, 'companies/A/invoices/inv1')))],
    ['member cannot create invoice directly', () => assertFails(setDoc(doc(userA, 'companies/A/invoices/inv2'), { companyId: 'A' }))],
    ['member cannot edit invoice balance', () => assertFails(updateDoc(doc(userA, 'companies/A/invoices/inv1'), { balance: 0 }))],
    ['member cannot delete real invoice', () => assertFails(deleteDoc(doc(userA, 'companies/A/invoices/inv1')))],
    ['member cannot delete sample invoice directly (API only)', () => assertFails(deleteDoc(doc(userA, 'companies/A/invoices/invSample')))],
    ['member cannot write credit note directly', () => assertFails(setDoc(doc(userA, 'companies/A/cndn/c1'), { companyId: 'A' }))],
    ['member cannot write billing note directly', () => assertFails(setDoc(doc(userA, 'companies/A/billing_notes/b1'), { companyId: 'A' }))],

    // SUPERADMIN
    ['superadmin (claim) reads other company', () => assertSucceeds(getDoc(doc(superUid, 'companies/B/quotations/q2')))],
    ['superadmin (claim) lists all companies', () => assertSucceeds(getDocs(collection(superUid, 'companies')))],
    ['superadmin (claim) queries products without filter', () => assertSucceeds(getDocs(collection(superUid, 'products')))],
    ['superadmin (claim) reads other company product', () => assertSucceeds(getDoc(doc(superUid, 'products/pB')))],
    ['superadmin creates user with any role', () => assertSucceeds(setDoc(doc(superUid, 'users/boss'), { companyId: 'B', role: 'SUPERADMIN' }))],

    // ---------- C-02: บัญชีที่ถูกระงับ/รออนุมัติ/ถูกปฏิเสธ เข้าข้อมูลบริษัทไม่ได้ (แม้ยังมี companyId และ token เดิม) ----------
    ['suspended admin cannot read own company quotation', () => assertFails(getDoc(doc(suspA, 'companies/A/quotations/q1')))],
    ['suspended admin cannot read company profile', () => assertFails(getDoc(doc(suspA, 'companies/A')))],
    ['suspended admin cannot list own company products', () => assertFails(getDocs(query(collection(suspA, 'products'), where('companyId', '==', 'A'))))],
    ['suspended admin cannot write project', () => assertFails(setDoc(doc(suspA, 'companies/A/projects/PX'), { companyId: 'A', name: 'x' }))],
    ['suspended accountant cannot read journals', () => assertFails(getDoc(doc(suspA, 'companies/A/journal_entries/J1')))],
    ['suspended admin cannot read colleagues', () => assertFails(getDoc(doc(suspA, 'users/userA')))],
    ['suspended admin cannot update colleague', () => assertFails(updateDoc(doc(suspA, 'users/userA'), { phone: '1' }))],
    ['suspended user still reads own profile (shows the suspended message)', () => assertSucceeds(getDoc(doc(suspA, 'users/suspA')))],
    ['pending user cannot read company data', () => assertFails(getDoc(doc(pendA, 'companies/A/projects/P1')))],
    ['pending user cannot create root log', () => assertFails(setDoc(doc(pendA, 'logs/lp'), { companyId: 'A' }))],
    ['rejected user (lowercase status) cannot read company data', () => assertFails(getDoc(doc(rejA, 'companies/A/quotations/q1')))],
    ['explicit ACTIVE user reads company data', () => assertSucceeds(getDoc(doc(activeA, 'companies/A/quotations/q1')))],

    // ---------- C-03: root collection ที่ไม่มีกฎเฉพาะ เขียนจากหน้าจอไม่ได้ (อ่านในบริษัทได้ตามเดิม) ----------
    ['sales cannot change fixed asset cost (root assets)', () => assertFails(updateDoc(doc(userA, 'assets/asA'), { cost: 1 }))],
    ['admin cannot create root asset', () => assertFails(setDoc(doc(adminA, 'assets/asNew'), { companyId: 'A', cost: 1 }))],
    ['admin cannot delete root asset', () => assertFails(deleteDoc(doc(adminA, 'assets/asA')))],
    ['member reads own company asset', () => assertSucceeds(getDoc(doc(acctA, 'assets/asA')))],
    ['admin cannot write root warehouses', () => assertFails(setDoc(doc(adminA, 'warehouses/A_WH-01'), { companyId: 'A', racks: [] }, { merge: true }))],
    ['admin cannot create root kit', () => assertFails(setDoc(doc(adminA, 'kits/kNew'), { companyId: 'A', name: 'x' }))],
    ['member cannot create root doc without companyId', () => assertFails(setDoc(doc(adminA, 'anything/x1'), { name: 'orphan' }))],
    ['member cannot forge root stock movement', () => assertFails(setDoc(doc(adminA, 'stockMovements/m1'), { companyId: 'A', qty: 5 }))],
    ['member lists own company kits', () => assertSucceeds(getDocs(query(collection(userA, 'kits'), where('companyId', '==', 'A'))))],
    ['sales cannot write subcontractor rate', () => assertFails(setDoc(doc(userA, 'companies/A/subcontractor_rates/r2'), { companyId: 'A', ratePerUnit: 1 }))],
    ['member reads subcontractor rates', () => assertSucceeds(getDoc(doc(userA, 'companies/A/subcontractor_rates/r1')))],

    // ---------- C-17: SUPERADMIN ด้วย custom claim (ไม่ต้องเป็น uid/อีเมลที่เขียนตายตัว) ----------
    ['superadmin claim reads any company', () => assertSucceeds(getDoc(doc(claimSuper, 'companies/B/quotations/q2')))],
    ['superadmin claim creates user', () => assertSucceeds(setDoc(doc(claimSuper, 'users/viaClaim'), { companyId: 'B', role: 'SALES' }))],
    ['string "true" claim is not superadmin', () => assertFails(getDoc(doc(fakeClaim, 'companies/B/quotations/q2')))],
    // ไม่มี uid/อีเมลฝังในกฎแล้ว: บัญชีเดิมต้องมี claim เท่านั้น
    ['legacy superadmin uid without claim cannot read other company', () => assertFails(getDoc(doc(legacyUid, 'companies/B/quotations/q2')))],
    ['legacy superadmin uid without claim cannot list companies', () => assertFails(getDocs(collection(legacyUid, 'companies')))],
    ['legacy superadmin uid without claim cannot create user', () => assertFails(setDoc(doc(legacyUid, 'users/viaUid'), { companyId: 'B', role: 'SALES' }))],
    ['sadmin email without claim cannot read other company product', () => assertFails(getDoc(doc(superEmail, 'products/pB')))],
    ['sadmin email without claim cannot create group', () => assertFails(setDoc(doc(superEmail, 'groups/NEW2'), { name: 'x' }))],
    ['claim false is not superadmin', () => assertFails(getDoc(doc(testEnv.authenticatedContext('nope', { superadmin: false }).firestore(), 'companies/B/quotations/q2')))],
  ];

  let passed = 0;
  for (const [name, fn] of cases) {
    try {
      await fn();
      passed++;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      console.log(`  FAIL  ${name}\n        ${String(err.message || err).split('\n')[0]}`);
    }
  }

  await testEnv.cleanup();
  console.log(`\n${passed}/${cases.length} passed`);
  process.exit(passed === cases.length ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
