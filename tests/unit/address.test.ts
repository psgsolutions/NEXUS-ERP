import { describe, expect, it } from "vitest";
import { customerAddressParts, formatAddress } from "@/lib/address";

const bangkok = {
  address_detail: "505-507 ถนนสมเด็จเจ้าพระยา",
  addressNo: "505-507 ถนนสมเด็จเจ้าพระยา",
  road: "",
  subDistrict: "คลองสาน",
  district: "คลองสาน",
  province: "กรุงเทพมหานคร",
  zipCode: "10600",
  address: "505-507 ถนนสมเด็จเจ้าพระยา คลองสาน คลองสาน กรุงเทพมหานคร 10600",
};

describe("customerAddressParts", () => {
  it("อ่านจากช่องแยก ถนนไม่ถูกย้ายไปรวมกับตำบลอำเภอ", () => {
    expect(customerAddressParts(bangkok)).toEqual({
      line1: "505-507 ถนนสมเด็จเจ้าพระยา",
      line2: "",
      subDistrict: "คลองสาน",
      district: "คลองสาน",
      province: "กรุงเทพมหานคร",
      postalCode: "10600",
    });
  });

  it("อาคาร ซอย ถนน จากฟอร์มเพิ่มลูกค้า", () => {
    const p = customerAddressParts({ addressNo: "99/1", building: "อาคารเอ ชั้น 2", soi: "สุขใจ 3", road: "ถนนพระราม 9", subDistrict: "บางกะปิ", district: "ห้วยขวาง", province: "กรุงเทพมหานคร", zipCode: "10310" });
    expect(p.line1).toBe("99/1 อาคารเอ ชั้น 2");
    expect(p.line2).toBe("ซอย สุขใจ 3 ถนนพระราม 9");
  });

  it("ค่าที่แก้ล่าสุด (addressNo) มาก่อน address_detail ที่ค้างอยู่", () => {
    expect(customerAddressParts({ ...bangkok, addressNo: "1 ถนนใหม่" }).line1).toBe("1 ถนนใหม่");
  });

  it("บรรทัดแรกที่มีที่อยู่เต็มติดมา ไม่แสดงตำบลอำเภอซ้ำ", () => {
    expect(customerAddressParts({ ...bangkok, address_detail: "", addressNo: bangkok.address }).line1).toBe("505-507 ถนนสมเด็จเจ้าพระยา");
  });

  it("ไม่ตัดชื่อหมู่บ้านที่พ้องกับตำบลเพียงคำเดียว", () => {
    expect(customerAddressParts({ addressNo: "12 หมู่ 3 บ้าน บางพลี", subDistrict: "บางพลี", district: "เมือง", province: "สมุทรปราการ" }).line1).toBe("12 หมู่ 3 บ้าน บางพลี");
  });

  it("ข้อความช่องเดียวที่มีคำนำหน้า แยกได้ครบ", () => {
    expect(customerAddressParts({ address: "10 ถนนเจริญเมือง ต.วัดเกต อ.เมืองเชียงใหม่ จ.เชียงใหม่ 50000" })).toEqual({
      line1: "10 ถนนเจริญเมือง",
      line2: "",
      subDistrict: "วัดเกต",
      district: "เมืองเชียงใหม่",
      province: "เชียงใหม่",
      postalCode: "50000",
    });
  });

  it("ข้อความช่องเดียวที่ไม่มีคำนำหน้า ไม่เดา เก็บไว้บรรทัดแรก", () => {
    const p = customerAddressParts({ address: "5 ถนนสุขุมวิท คลองเตย คลองเตย 10110" });
    expect(p.line1).toBe("5 ถนนสุขุมวิท คลองเตย คลองเตย");
    expect(p.postalCode).toBe("10110");
    expect(p.subDistrict).toBe("");
  });

  it("ไม่มีข้อมูล คืนช่องว่าง", () => {
    expect(formatAddress(customerAddressParts(null))).toBe("");
  });
});

describe("formatAddress", () => {
  it("กรุงเทพฯ ใช้ แขวง/เขต", () => {
    expect(formatAddress(customerAddressParts(bangkok))).toBe("505-507 ถนนสมเด็จเจ้าพระยา แขวงคลองสาน เขตคลองสาน กรุงเทพมหานคร 10600");
  });

  it("ต่างจังหวัดใช้ ตำบล/อำเภอ/จังหวัด และไม่เติมซ้ำ", () => {
    expect(formatAddress({ line1: "10", subDistrict: "ต.วัดเกต", district: "เมือง", province: "เชียงใหม่", postalCode: "50000" })).toBe("10 ต.วัดเกต อำเภอเมือง จังหวัดเชียงใหม่ 50000");
  });

  it("ประกอบแล้วแยกกลับได้เหมือนเดิม", () => {
    const p = { line1: "10 ถนนเจริญเมือง", line2: "", subDistrict: "วัดเกต", district: "เมือง", province: "เชียงใหม่", postalCode: "50000" };
    expect(customerAddressParts({ address: formatAddress(p) })).toEqual(p);
  });
});
