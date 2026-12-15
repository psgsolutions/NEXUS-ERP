/**
 * เลขฐานสิบแบบแม่นยำ (เศษส่วนของ BigInt) — ใช้เมื่อสูตรห้ามปัดเศษระหว่างทาง
 * ปัดครั้งเดียวตอนแปลงออกด้วย toBaht()/toPercent() · ยอดที่บันทึกบัญชียังใช้ money.ts (สตางค์)
 */
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TEN = BigInt(10);
const abs = (n: bigint) => (n < ZERO ? -n : n);
const gcd = (a: bigint, b: bigint): bigint => { while (b) [a, b] = [b, a % b]; return a; };

export class Exact {
  private constructor(private readonly n: bigint, private readonly d: bigint) {}

  private static make(n: bigint, d: bigint): Exact {
    if (d < ZERO) { n = -n; d = -d; }
    const g = gcd(abs(n), d) || ONE;
    return new Exact(n / g, d / g);
  }

  /** อ่านจากข้อความฐานสิบของตัวเลข (0.1 = 1/10 พอดี) · ค่าที่อ่านไม่ได้ = 0 */
  static of(v: unknown): Exact {
    if (v instanceof Exact) return v;
    const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(v ?? "").replace(/,/g, "").trim());
    if (!m || !(m[2] || m[3])) return new Exact(ZERO, ONE);
    const frac = m[3] || "";
    const exp = Number(m[4] || 0) - frac.length;
    if (Math.abs(exp) > 400) return new Exact(ZERO, ONE);
    const n = BigInt(`${m[2] || ""}${frac}`) * (m[1] === "-" ? -ONE : ONE);
    return exp >= 0 ? Exact.make(n * TEN ** BigInt(exp), ONE) : Exact.make(n, TEN ** BigInt(-exp));
  }

  add(o: unknown): Exact { const b = Exact.of(o); return Exact.make(this.n * b.d + b.n * this.d, this.d * b.d); }
  sub(o: unknown): Exact { const b = Exact.of(o); return Exact.make(this.n * b.d - b.n * this.d, this.d * b.d); }
  mul(o: unknown): Exact { const b = Exact.of(o); return Exact.make(this.n * b.n, this.d * b.d); }
  /** หารด้วยศูนย์ = 0 */
  div(o: unknown): Exact { const b = Exact.of(o); return b.n === ZERO ? Exact.of(0) : Exact.make(this.n * b.d, this.d * b.n); }
  get isNegative(): boolean { return this.n < ZERO; }

  /** ปัดครึ่งออกจากศูนย์ตามจำนวนตำแหน่ง */
  round(digits = 2): number {
    const scale = TEN ** BigInt(digits);
    const x = abs(this.n) * scale;
    const q = (x * BigInt(2) + this.d) / (this.d * BigInt(2));
    const r = Number(q) / Number(scale);
    return this.n < ZERO && r !== 0 ? -r : r;
  }
  toBaht(): number { return this.round(2); }
  /** สัดส่วน → % ทศนิยม 2 ตำแหน่ง (0.156 → 15.6) */
  toPercent(): number { return this.mul(100).round(2); }
}

export const exactSum = (list: Exact[]): Exact => list.reduce((s, x) => s.add(x), Exact.of(0));
