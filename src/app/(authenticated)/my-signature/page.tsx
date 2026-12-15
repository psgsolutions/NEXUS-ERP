"use client";

import React from "react";
import { PenLine } from "lucide-react";
import { DocumentPageHeader } from "@/components/ui/Base";
import { SignatureManager } from "@/components/settings/SignatureManager";

/** ลายเซ็นของฉัน (ทุกคน) · ลายเซ็นของพนักงาน (ฝ่ายบุคคล) — ลายเซ็นผูกกับรหัสผู้ใช้เสมอ */
export default function MySignaturePage() {
  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-transparent">
      <div className="p-6 pb-0 shrink-0">
        <DocumentPageHeader
          title="ลายเซ็นอิเล็กทรอนิกส์"
          subtitle="ลายเซ็นผูกกับบัญชีผู้ใช้ · ตราบริษัทและช่องลงนามตั้งโดยผู้ดูแลบริษัท"
          showBack={false}
        />
      </div>
      <div className="flex-1 overflow-y-auto p-6">
        <SignatureManager />
      </div>
    </div>
  );
}
