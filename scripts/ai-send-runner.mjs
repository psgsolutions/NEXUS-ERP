// ตัวกลางของ ai-send.mjs (ไม่เรียกเอง): อยู่ต่อได้แม้ตัวส่งถูกปิด และให้ตัวรับใช้ console แบบซ่อนตัวเดียว
// ตัวรับที่ไม่มี console จะทำให้ทุกคำสั่งย่อย (powershell, node, git) เปิดหน้าต่างของตัวเองบนจอผู้ใช้
import { spawn } from "node:child_process";

const { file, args, shell } = JSON.parse(process.env.AI_SEND_RUN);
delete process.env.AI_SEND_RUN;
const child = spawn(file, args, { shell, windowsHide: true, stdio: ["ignore", "inherit", "inherit"] });
child.on("error", (e) => { console.error(e.message); process.exit(127); });
child.on("exit", (code) => process.exit(code ?? 1));
