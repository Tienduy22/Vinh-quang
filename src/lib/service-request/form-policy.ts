export type RequestKind = "booking" | "contact" | "question";
export const requestPages: Record<RequestKind,string> = {booking:"dat-lich-bao-duong-sua-chua", contact:"lien-he", question:"hoi-dap-ve-o-to"};
export const requiredMinimum: Record<RequestKind,readonly string[]> = {booking:["ten","dien_thoai","ngay_hen"],contact:["ten","dien_thoai","noi_dung"],question:["ten","dien_thoai","tieu_de","noi_dung"]};
export type RequestField = {name?:string|null; label?:string|null; required?:boolean|null; required_label?:string|null};
export type RequestFormField = RequestField & {field_type?:string|null; options?:string|null};
export function isRequired(field: RequestField, kind: RequestKind): boolean {
 return requiredMinimum[kind].includes(field.name ?? "") || (field.required ?? (field.required_label === "Bắt buộc"));
}

/** Business policy in the migrated booking page: closed Sundays and configured holidays. */
export function bookingDateError(day: string, today: string, closedDates: readonly string[] = []): string | null {
 const parsed = new Date(`${day}T00:00:00Z`);
 if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10)!==day || day<today) return "Vui lòng chọn ngày hẹn hợp lệ.";
 if (parsed.getUTCDay()===0 || closedDates.includes(day)) return "Xưởng nghỉ Chủ Nhật và ngày nghỉ đã thông báo. Vui lòng chọn ngày khác.";
 return null;
}
export function configuredClosedDates(raw: string | undefined): string[] {
 return (raw || "").split(",").map(s=>s.trim()).filter(s=>/^\d{4}-\d{2}-\d{2}$/.test(s));
}
