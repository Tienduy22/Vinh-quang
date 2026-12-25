export function serviceIcon(title: string): string {
	const text = title
		.toLocaleLowerCase("vi")
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.replace(/đ/g, "d");

	if (/bao duong|dau may|dinh ky/.test(text)) return "oil";
	if (/hop so|dong co/.test(text)) return "gear";
	if (/phanh|thang/.test(text)) return "brake";
	if (/chan doan|kiem tra|loi xe/.test(text)) return "engine";
	if (/cuu ho|ho tro tan noi/.test(text)) return "truck";
	if (/ac quy|dien/.test(text)) return "battery";
	if (/dieu hoa|lam mat/.test(text)) return "snow";
	return "wrench";
}
