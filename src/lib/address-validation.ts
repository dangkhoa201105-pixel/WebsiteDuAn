export type AddressDraft = {
	label: string;
	recipientName: string;
	recipientPhone: string;
	addressDetail: string;
	addressWard: string;
	addressDistrict: string;
	addressProvince: string;
	deliveryNote: string;
	isDefault: boolean;
};

export type AddressDraftField = Exclude<keyof AddressDraft, "isDefault">;
export type AddressDraftErrors = Partial<Record<AddressDraftField, string>>;

export function isValidVietnamesePhone(phone: string) {
	const compact = phone.replace(/[\s().-]/g, "");
	return /^(?:0\d{8,10}|\+84\d{8,10})$/.test(compact);
}

export function validateAddressDraft(
	draft: AddressDraft,
	selected: { province: boolean; ward: boolean },
): AddressDraftErrors {
	const errors: AddressDraftErrors = {};
	if (!draft.label.trim()) errors.label = "Nhập tên gợi nhớ cho địa chỉ.";
	if (draft.recipientName.trim().length < 2) errors.recipientName = "Tên người nhận cần có ít nhất 2 ký tự.";
	if (!isValidVietnamesePhone(draft.recipientPhone)) errors.recipientPhone = "Nhập số điện thoại Việt Nam hợp lệ.";
	if (!selected.province || !draft.addressProvince.trim()) errors.addressProvince = "Chọn tỉnh/thành phố.";
	if (!selected.ward || !draft.addressWard.trim()) errors.addressWard = "Chọn phường/xã.";
	if (draft.addressDetail.trim().length < 5) errors.addressDetail = "Địa chỉ chi tiết cần có ít nhất 5 ký tự.";
	return errors;
}
