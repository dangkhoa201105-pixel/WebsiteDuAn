import assert from "node:assert/strict";
import test from "node:test";
import { isValidVietnamesePhone, validateAddressDraft, type AddressDraft } from "../src/lib/address-validation";

const address: AddressDraft = {
	label: "Nhà riêng",
	recipientName: "Nguyễn Văn A",
	recipientPhone: "090 123 4567",
	addressDetail: "123 Nguyễn Ái Quốc",
	addressWard: "Phường Tân Tiến",
	addressDistrict: "Thành phố Biên Hòa",
	addressProvince: "Tỉnh Đồng Nai",
	deliveryNote: "",
	isDefault: true,
};

test("Vietnamese phone validation accepts national and +84 forms", () => {
	assert.equal(isValidVietnamesePhone("090 123 4567"), true);
	assert.equal(isValidVietnamesePhone("+84 (90) 123-4567"), true);
	assert.equal(isValidVietnamesePhone("12345"), false);
});

test("address validation requires the current province and ward administrative levels", () => {
	const errors = validateAddressDraft(address, { province: true, ward: true });

	assert.equal(errors.addressProvince, undefined);
	assert.equal(errors.addressWard, undefined);
});

test("address validation rejects a missing modern ward even if a legacy district is present", () => {
	const errors = validateAddressDraft(address, { province: true, ward: false });

	assert.equal(errors.addressWard, "Chọn phường/xã.");
	assert.equal(errors.addressDistrict, undefined);
});
