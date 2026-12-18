import { useMemo } from "react";
import { limit, orderBy, where } from "firebase/firestore";
import { useSharedDocs } from "@/hooks/useSharedDocs";
import { mergeStockMovements } from "@/lib/stock-movement-list";

/** ประวัติการเคลื่อนไหวสต็อกล่าสุดของบริษัท: stockMovements (บันทึกจากหน้าจอเดิม) + companies/{c}/stock_movements (รับ เบิก โอน) */
export function useStockMovementList(companyId: string | null | undefined) {
  const legacy = useSharedDocs(companyId ? "stockMovements" : "", [where("companyId", "==", companyId || ""), orderBy("createdAt", "desc"), limit(20)]);
  const engine = useSharedDocs(companyId ? `companies/${companyId}/stock_movements` : "", [orderBy("timestamp", "desc"), limit(20)]);
  const movements = useMemo(() => mergeStockMovements(legacy.docs, engine.docs), [legacy.docs, engine.docs]);
  const failed = legacy.error || engine.error;
  // ไม่ใช้ข้อมูลจำลอง: แสดงข้อความแทน
  const error = !failed ? "" : failed.code === "failed-precondition"
    ? "ฐานข้อมูลยังสร้างดัชนี (index) สำหรับประวัติสต็อกไม่เสร็จ กรุณาลองใหม่ภายหลัง"
    : "โหลดประวัติการเคลื่อนไหวสินค้าไม่สำเร็จ";
  return { movements, loading: legacy.loading || engine.loading, error };
}

/** ประวัติล่าสุด 10 รายการของสินค้าหนึ่งตัว */
export function useProductMovements(companyId: string | null | undefined, productId: string | null | undefined) {
  const { docs } = useSharedDocs(companyId && productId ? "stockMovements" : "", [where("companyId", "==", companyId || ""), where("productId", "==", productId || ""), orderBy("createdAt", "desc"), limit(10)]);
  return useMemo(() => docs.map((x): any => ({ id: x.docId, ...x.data })), [docs]);
}
