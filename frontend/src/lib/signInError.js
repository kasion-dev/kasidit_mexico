// What to tell someone when signInWithPopup fails. `null` = say nothing.
// Firebase notices a closed window only about 8 seconds later.
export function signInError(err) {
  const code = String(err?.code || err?.message || "unknown error");
  // A second press replaced the first window; that one is still open.
  if (code === "auth/cancelled-popup-request") return null;
  if (code === "auth/popup-closed-by-user") return { type: "info", text: "ปิดหน้าต่างเข้าสู่ระบบก่อนเสร็จ · ลองใหม่อีกครั้ง" };
  if (code === "auth/popup-blocked") return { type: "error", text: "เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป · อนุญาตป๊อปอัปสำหรับเว็บนี้แล้วลองใหม่" };
  if (code === "auth/network-request-failed") return { type: "error", text: "เชื่อมต่ออินเทอร์เน็ตไม่ได้ · ตรวจสอบเครือข่ายแล้วลองใหม่" };
  return { type: "error", text: `เข้าสู่ระบบไม่สำเร็จ (${code}) · ลองใหม่อีกครั้ง` };
}
