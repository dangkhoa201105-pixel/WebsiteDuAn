"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
	ArrowLeftOutlined,
	CheckOutlined,
	CloseOutlined,
	DeleteOutlined,
	EditOutlined,
	EnvironmentFilled,
	EnvironmentOutlined,
	HomeOutlined,
	LoadingOutlined,
	PhoneOutlined,
	PlusOutlined,
	SaveOutlined,
	UserOutlined,
} from "@ant-design/icons";
import { message } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	validateAddressDraft,
	type AddressDraft,
	type AddressDraftErrors,
	type AddressDraftField,
} from "@/lib/address-validation";
import styles from "./addresses.module.css";

type Address = {
	id: string;
	label: string;
	recipientName: string;
	recipientPhone: string;
	addressDetail: string;
	addressWard: string;
	addressDistrict: string | null;
	addressProvince: string;
	deliveryNote: string | null;
	isDefault: boolean;
};
type GeographyOption = { code: number | string; name: string };
type GeographyLevel = "provinces" | "wards";
type GeographyOptions = { provinces: GeographyOption[]; wards: GeographyOption[] };
type GeographyLoading = { provinces: boolean; wards: boolean };
type GeographyCodes = { province: string; ward: string };

const emptyAddress: AddressDraft = {
	label: "Nhà riêng",
	recipientName: "",
	recipientPhone: "",
	addressDetail: "",
	addressWard: "",
	addressDistrict: "",
	addressProvince: "",
	deliveryNote: "",
	isDefault: false,
};

function normalizeAdministrativeName(value: string) {
	return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/^(tinh|thanh pho|quan|huyen|thi xa|phuong|xa)\s+/, "")
		.replace(/\s+/g, " ")
		.trim();
}

async function fetchGeography(level: GeographyLevel, parentCode?: number, signal?: AbortSignal): Promise<GeographyOption[]> {
	const query = new URLSearchParams({ level });
	if (parentCode !== undefined) query.set("parentCode", String(parentCode));
	const response = await fetch(`/api/geography?${query}`, { signal, cache: "force-cache" });
	const result: unknown = await response.json();
	if (!response.ok) {
		const errorMessage = typeof result === "object" && result !== null && "message" in result && typeof result.message === "string"
			? result.message
			: "Không tải được dữ liệu địa giới.";
		throw new Error(errorMessage);
	}
	if (typeof result !== "object" || result === null || !("data" in result) || !Array.isArray(result.data)) {
		throw new Error("Dữ liệu địa giới nhận được không hợp lệ.");
	}
	return result.data.reduce<GeographyOption[]>((options, item) => {
		if (typeof item !== "object" || item === null || !("code" in item) || !("name" in item)) {
			throw new Error("Dữ liệu địa giới nhận được không hợp lệ.");
		}
		const { code, name } = item;
		if ((typeof code !== "number" && typeof code !== "string") || typeof name !== "string") {
			throw new Error("Dữ liệu địa giới nhận được không hợp lệ.");
		}
		options.push({ code, name });
		return options;
	}, []);
}

function findOption(options: GeographyOption[], name: string) {
	const normalized = normalizeAdministrativeName(name);
	return options.find((option) => normalizeAdministrativeName(option.name) === normalized);
}

function appendSavedOption(options: GeographyOption[], name: string, code: string): GeographyOption[] {
	if (!name || findOption(options, name)) return options;
	return [...options, { code, name }];
}

export default function AccountAddressesPage() {
	const router = useRouter();
	const [messageApi, contextHolder] = message.useMessage();
	const [addresses, setAddresses] = useState<Address[]>([]);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [actionId, setActionId] = useState<string | null>(null);
	const [editing, setEditing] = useState<Address | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<Address | null>(null);
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState<AddressDraft>(emptyAddress);
	const [geography, setGeography] = useState<GeographyOptions>({ provinces: [], wards: [] });
	const [geographyLoading, setGeographyLoading] = useState<GeographyLoading>({ provinces: false, wards: false });
	const [geographyCodes, setGeographyCodes] = useState<GeographyCodes>({ province: "", ward: "" });
	const [geographyError, setGeographyError] = useState("");
	const [touched, setTouched] = useState<Partial<Record<AddressDraftField, boolean>>>({});
	const [submitted, setSubmitted] = useState(false);
	const savingRef = useRef(false);
	const geographyController = useRef<AbortController | null>(null);

	const load = useCallback(async () => {
		setLoading(true);
		try {
			const response = await fetch("/api/account/addresses", { cache: "no-store" });
			if (response.status === 401) {
				router.push("/login?next=%2Faccount%2Faddresses");
				return;
			}
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể tải sổ địa chỉ");
			setAddresses(result.data);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải sổ địa chỉ");
		} finally {
			setLoading(false);
		}
	}, [messageApi, router]);

	// eslint-disable-next-line react-hooks/set-state-in-effect
	useEffect(() => { void load(); }, [load]);

	const closeEditor = () => {
		if (savingRef.current) return;
		geographyController.current?.abort();
		setOpen(false);
	};

	const openEditor = async (address?: Address) => {
		geographyController.current?.abort();
		const controller = new AbortController();
		geographyController.current = controller;
		setEditing(address ?? null);
		setDraft(address ? {
			label: address.label,
			recipientName: address.recipientName,
			recipientPhone: address.recipientPhone,
			addressDetail: address.addressDetail,
			addressWard: address.addressWard,
			addressDistrict: address.addressDistrict ?? "",
			addressProvince: address.addressProvince,
			deliveryNote: address.deliveryNote ?? "",
			isDefault: address.isDefault,
		} : { ...emptyAddress, isDefault: addresses.length === 0 });
		setGeography({ provinces: [], wards: [] });
		setGeographyCodes({ province: "", ward: "" });
		setGeographyError("");
		setGeographyLoading({ provinces: true, wards: false });
		setTouched({});
		setSubmitted(false);
		setOpen(true);

		try {
			const provinces = await fetchGeography("provinces", undefined, controller.signal);
			if (controller.signal.aborted) return;
			const provinceMatch = address ? findOption(provinces, address.addressProvince) : undefined;
			const provinceOptions = address
				? appendSavedOption(provinces, address.addressProvince, "saved-province")
				: provinces;
			const provinceCode = provinceMatch ? String(provinceMatch.code) : address ? "saved-province" : "";
			setGeography((current) => ({ ...current, provinces: provinceOptions }));
			setGeographyCodes((current) => ({ ...current, province: provinceCode }));

			let wards: GeographyOption[] = [];
			if (provinceMatch && typeof provinceMatch.code === "number") {
				setGeographyLoading({ provinces: false, wards: true });
				wards = await fetchGeography("wards", provinceMatch.code, controller.signal);
			}
			if (controller.signal.aborted) return;
			const wardMatch = address ? findOption(wards, address.addressWard) : undefined;
			if (address) wards = appendSavedOption(wards, address.addressWard, "saved-ward");
			const wardCode = wardMatch ? String(wardMatch.code) : address ? "saved-ward" : "";
			setGeography((current) => ({ ...current, wards }));
			setGeographyCodes((current) => ({ ...current, ward: wardCode }));
		} catch (error) {
			if (!controller.signal.aborted) {
				setGeographyError(error instanceof Error ? error.message : "Không tải được dữ liệu địa giới.");
			}
		} finally {
			if (!controller.signal.aborted) setGeographyLoading({ provinces: false, wards: false });
		}
	};

	const loadChildren = async (level: "wards", parentCode: number) => {
		geographyController.current?.abort();
		const controller = new AbortController();
		geographyController.current = controller;
		setGeographyError("");
		setGeographyLoading((current) => ({ ...current, [level]: true }));
		try {
			const options = await fetchGeography(level, parentCode, controller.signal);
			if (controller.signal.aborted) return;
			setGeography((current) => ({ ...current, [level]: options }));
		} catch (error) {
			if (!controller.signal.aborted) {
				setGeographyError(error instanceof Error ? error.message : "Không tải được dữ liệu địa giới.");
			}
		} finally {
			if (!controller.signal.aborted) setGeographyLoading((current) => ({ ...current, [level]: false }));
		}
	};

	const handleProvinceChange = (code: string) => {
		const selected = geography.provinces.find((option) => String(option.code) === code);
		setGeographyCodes({ province: code, ward: "" });
		setGeography((current) => ({ ...current, wards: [] }));
		setDraft((current) => ({ ...current, addressProvince: selected?.name ?? "", addressDistrict: "", addressWard: "" }));
		if (selected && typeof selected.code === "number") void loadChildren("wards", selected.code);
	};

	const handleWardChange = (code: string) => {
		const selected = geography.wards.find((option) => String(option.code) === code);
		setGeographyCodes((current) => ({ ...current, ward: code }));
		setDraft((current) => ({ ...current, addressDistrict: "", addressWard: selected?.name ?? "" }));
	};

	const errors: AddressDraftErrors = validateAddressDraft(draft, {
		province: Boolean(geographyCodes.province),
		ward: Boolean(geographyCodes.ward),
	});
	const fieldError = (field: AddressDraftField) => (submitted || touched[field]) ? errors[field] : undefined;

	const save = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (savingRef.current) return;
		setSubmitted(true);
		if (Object.keys(errors).length > 0) return;
		savingRef.current = true;
		setSaving(true);
		try {
			const response = await fetch(editing ? `/api/account/addresses/${editing.id}` : "/api/account/addresses", {
				method: editing ? "PATCH" : "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ...draft, addressDistrict: draft.addressDistrict.trim() || null }),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể lưu địa chỉ");
			messageApi.success("Đã lưu địa chỉ");
			geographyController.current?.abort();
			setOpen(false);
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể lưu địa chỉ");
		} finally {
			savingRef.current = false;
			setSaving(false);
		}
	};

	const setDefault = async (address: Address) => {
		setActionId(address.id);
		try {
			const response = await fetch(`/api/account/addresses/${address.id}`, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ isDefault: true }),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể đặt mặc định");
			messageApi.success("Đã đặt làm địa chỉ mặc định");
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể đặt mặc định");
		} finally {
			setActionId(null);
		}
	};

	const remove = async () => {
		if (!deleteTarget) return;
		setActionId(deleteTarget.id);
		try {
			const response = await fetch(`/api/account/addresses/${deleteTarget.id}`, { method: "DELETE" });
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể xóa địa chỉ");
			messageApi.success("Đã xóa địa chỉ");
			setDeleteTarget(null);
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể xóa địa chỉ");
		} finally {
			setActionId(null);
		}
	};

	const updateField = (field: AddressDraftField, value: string) => {
		setDraft((current) => ({ ...current, [field]: value }));
	};

	const renderFieldError = (field: AddressDraftField) => {
		const error = fieldError(field);
		return error ? <span className={styles.fieldError} id={`${field}-error`}>{error}</span> : null;
	};

	return (
		<main className={styles.page}>
			{contextHolder}
			<div className={styles.ambient} aria-hidden="true" />
			<div className={styles.container}>
				<Link className={styles.backLink} href="/account"><ArrowLeftOutlined /> Quay lại tài khoản</Link>

				<header className={styles.header}>
					<div className={styles.heading}>
						<div className={styles.headingIcon}><EnvironmentFilled /></div>
						<div>
							<p className={styles.eyebrow}>TÀI KHOẢN CỦA BẠN</p>
							<h1>Sổ địa chỉ</h1>
							<p className={styles.subtitle}>Quản lý địa chỉ nhận hàng để thanh toán nhanh chóng và thuận tiện hơn.</p>
						</div>
					</div>
					<button className={styles.primaryButton} onClick={() => void openEditor()} type="button">
						<PlusOutlined /> Thêm địa chỉ
					</button>
				</header>

				<section className={styles.addressSection} aria-label="Danh sách địa chỉ">
					<div className={styles.sectionHeader}>
						<div>
							<h2>Địa chỉ đã lưu</h2>
							<p>{addresses.length} địa chỉ nhận hàng</p>
						</div>
						<EnvironmentOutlined />
					</div>
					{loading ? (
						<div className={styles.loadingState}><LoadingOutlined /> Đang tải sổ địa chỉ...</div>
					) : addresses.length === 0 ? (
						<div className={styles.emptyState}>
							<div className={styles.emptyIcon}><HomeOutlined /></div>
							<h3>Chưa có địa chỉ nào</h3>
							<p>Thêm địa chỉ nhận hàng để không phải nhập lại thông tin mỗi lần đặt sách.</p>
							<button className={styles.primaryButton} onClick={() => void openEditor()} type="button">
								<PlusOutlined /> Thêm địa chỉ đầu tiên
							</button>
						</div>
					) : (
						<div className={styles.addressList}>
							{addresses.map((address) => (
								<article className={`${styles.addressCard} ${address.isDefault ? styles.defaultCard : ""}`} key={address.id}>
									<div className={styles.cardTop}>
										<div className={styles.cardLabel}>
											<div className={styles.cardHomeIcon}><HomeOutlined /></div>
											<div>
												<h3>{address.label}</h3>
												<span className={`${styles.badge} ${address.isDefault ? styles.defaultBadge : styles.secondaryBadge}`}>
													{address.isDefault && <CheckOutlined />} {address.isDefault ? "Mặc định" : "Phụ"}
												</span>
											</div>
										</div>
										<div className={styles.cardActions}>
											{!address.isDefault && (
												<button className={styles.textAction} onClick={() => void setDefault(address)} disabled={actionId === address.id} type="button">
													{actionId === address.id ? <LoadingOutlined /> : null} Đặt mặc định
												</button>
											)}
											<button className={styles.iconAction} aria-label={`Sửa địa chỉ ${address.label}`} onClick={() => void openEditor(address)} type="button">
												<EditOutlined />
											</button>
											<button className={`${styles.iconAction} ${styles.deleteAction}`} aria-label={`Xóa địa chỉ ${address.label}`} onClick={() => setDeleteTarget(address)} type="button">
												<DeleteOutlined />
											</button>
										</div>
									</div>
									<div className={styles.cardInfo}>
										<p><UserOutlined /><strong>{address.recipientName}</strong></p>
										<p><PhoneOutlined />{address.recipientPhone}</p>
										<p className={styles.addressText}><EnvironmentOutlined />{[
											address.addressDetail,
											address.addressWard,
											address.addressDistrict,
											address.addressProvince,
										].filter(Boolean).join(", ")}</p>
										{address.deliveryNote && <p className={styles.deliveryNote}>Ghi chú giao hàng: {address.deliveryNote}</p>}
									</div>
								</article>
							))}
						</div>
					)}
				</section>
				<p className={styles.addressNotice}>Địa chỉ đã lưu chỉ áp dụng cho đơn hàng mới. Đơn đã đặt vẫn giữ nguyên thông tin giao hàng.</p>
			</div>

			{open && (
				<div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) closeEditor(); }}>
					<section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="address-modal-title">
						<div className={styles.modalHeader}>
							<div className={styles.modalTitleIcon}><EnvironmentFilled /></div>
							<div>
								<h2 id="address-modal-title">{editing ? "Chỉnh sửa địa chỉ" : "Thêm địa chỉ mới"}</h2>
								<p>Nhập đầy đủ thông tin để giao hàng chính xác.</p>
							</div>
							<div className={styles.modalIllustration} aria-hidden="true">
								<svg viewBox="0 0 170 100" fill="none">
									<path d="m12 30 33-14 39 13 39-20 35 12v48l-36 18-39-13-42 17-29-13V30Z" fill="#eee9ff" />
									<path d="M43 25v50m42-46v46m39-66v69M22 51l31 14 34-13 39 13 29-17" stroke="#cbc0f2" strokeWidth="2" />
									<path d="m48 48 15-12 15 12v17H48V48Z" fill="#8C72DB" />
									<path d="M57 65V52h12v13m34-15h19v18h-19z" fill="#c6b7f4" />
									<path d="M108 18c0-10 8-18 18-18s18 8 18 18c0 14-18 34-18 34s-18-20-18-34Z" fill="#7655D0" />
									<circle cx="126" cy="18" r="6" fill="white" />
									<path d="M19 79h18m91-1h23" stroke="#a99ada" strokeWidth="3" strokeLinecap="round" />
								</svg>
							</div>
							<button className={styles.closeButton} onClick={closeEditor} disabled={saving} aria-label="Đóng" type="button"><CloseOutlined /></button>
						</div>

						<form className={styles.addressForm} onSubmit={save} noValidate>
							{geographyError && <p className={styles.geographyError} role="alert">{geographyError}</p>}
							<div className={styles.formGrid}>
								<label className={`${styles.field} ${fieldError("label") ? styles.fieldInvalid : ""}`}>
									<span>Tên gợi nhớ <b>*</b></span>
									<input value={draft.label} onChange={(event) => updateField("label", event.target.value)} onBlur={() => setTouched((current) => ({ ...current, label: true }))} maxLength={40} placeholder="Ví dụ: Nhà riêng, Công ty" aria-required="true" aria-invalid={Boolean(fieldError("label"))} aria-describedby={fieldError("label") ? "label-error" : undefined} />
									{renderFieldError("label")}
								</label>
								<div className={styles.formRow}>
									<label className={`${styles.field} ${fieldError("recipientName") ? styles.fieldInvalid : ""}`}>
										<span>Tên người nhận <b>*</b></span>
										<input value={draft.recipientName} onChange={(event) => updateField("recipientName", event.target.value)} onBlur={() => setTouched((current) => ({ ...current, recipientName: true }))} maxLength={120} placeholder="Nhập họ và tên" aria-required="true" aria-invalid={Boolean(fieldError("recipientName"))} aria-describedby={fieldError("recipientName") ? "recipientName-error" : undefined} />
										{renderFieldError("recipientName")}
									</label>
									<label className={`${styles.field} ${fieldError("recipientPhone") ? styles.fieldInvalid : ""}`}>
										<span>Số điện thoại <b>*</b></span>
										<input value={draft.recipientPhone} onChange={(event) => updateField("recipientPhone", event.target.value)} onBlur={() => setTouched((current) => ({ ...current, recipientPhone: true }))} maxLength={20} inputMode="tel" placeholder="Ví dụ: 090 123 4567" aria-required="true" aria-invalid={Boolean(fieldError("recipientPhone"))} aria-describedby={fieldError("recipientPhone") ? "recipientPhone-error" : undefined} />
										{renderFieldError("recipientPhone")}
									</label>
								</div>
								<label className={`${styles.field} ${fieldError("addressProvince") ? styles.fieldInvalid : ""}`}>
									<span>Tỉnh/Thành phố <b>*</b></span>
									<select value={geographyCodes.province} onChange={(event) => handleProvinceChange(event.target.value)} onBlur={() => setTouched((current) => ({ ...current, addressProvince: true }))} disabled={geographyLoading.provinces} aria-required="true" aria-invalid={Boolean(fieldError("addressProvince"))} aria-describedby={fieldError("addressProvince") ? "addressProvince-error" : undefined}>
										<option value="">{geographyLoading.provinces ? "Đang tải dữ liệu..." : "Chọn tỉnh/thành phố"}</option>
										{geography.provinces.map((option) => <option key={`${option.code}`} value={`${option.code}`}>{option.name}</option>)}
									</select>
									{renderFieldError("addressProvince")}
								</label>
								<label className={`${styles.field} ${fieldError("addressWard") ? styles.fieldInvalid : ""}`}>
									<span>Phường/Xã/Đặc khu <b>*</b></span>
									<select value={geographyCodes.ward} onChange={(event) => handleWardChange(event.target.value)} onBlur={() => setTouched((current) => ({ ...current, addressWard: true }))} disabled={!geographyCodes.province || geographyLoading.wards} aria-required="true" aria-invalid={Boolean(fieldError("addressWard"))} aria-describedby={fieldError("addressWard") ? "addressWard-error" : undefined}>
										<option value="">{geographyLoading.wards ? "Đang tải dữ liệu..." : "Chọn phường/xã/đặc khu"}</option>
										{geography.wards.map((option) => <option key={`${option.code}`} value={`${option.code}`}>{option.name}</option>)}
									</select>
									{renderFieldError("addressWard")}
								</label>
								<p className={styles.geographyNote}>Danh mục địa giới sau sắp xếp năm 2025. Địa chỉ đã lưu trước đây vẫn giữ nguyên quận/huyện cũ cho đến khi bạn chọn lại phường/xã.</p>
								<label className={`${styles.field} ${fieldError("addressDetail") ? styles.fieldInvalid : ""}`}>
									<span>Địa chỉ chi tiết <b>*</b></span>
									<input value={draft.addressDetail} onChange={(event) => updateField("addressDetail", event.target.value)} onBlur={() => setTouched((current) => ({ ...current, addressDetail: true }))} maxLength={300} placeholder="Số nhà, tên đường, tòa nhà..." aria-required="true" aria-invalid={Boolean(fieldError("addressDetail"))} aria-describedby={fieldError("addressDetail") ? "addressDetail-error" : undefined} />
									{renderFieldError("addressDetail")}
								</label>
								<label className={styles.field}>
									<span>Ghi chú giao hàng <small>(không bắt buộc)</small></span>
									<textarea value={draft.deliveryNote} onChange={(event) => updateField("deliveryNote", event.target.value)} maxLength={500} rows={2} placeholder="Ví dụ: Gọi trước khi giao, để sách ở quầy lễ tân..." />
								</label>
							</div>

							<label className={styles.defaultToggle}>
								<input type="checkbox" checked={draft.isDefault} onChange={(event) => setDraft((current) => ({ ...current, isDefault: event.target.checked }))} />
								<span className={styles.toggleTrack} aria-hidden="true"><span /></span>
								<span><strong>Đặt làm địa chỉ mặc định</strong><small>Địa chỉ này sẽ được chọn sẵn khi thanh toán.</small></span>
							</label>

							<div className={styles.modalActions}>
								<button className={styles.secondaryButton} onClick={closeEditor} disabled={saving} type="button">Hủy bỏ</button>
								<button className={styles.primaryButton} disabled={saving || geographyLoading.provinces || Boolean(geographyError)} type="submit">
									{saving ? <LoadingOutlined /> : <SaveOutlined />}
									{saving ? "Đang lưu..." : "Lưu địa chỉ"}
								</button>
							</div>
						</form>
					</section>
				</div>
			)}

			{deleteTarget && (
				<div className={styles.confirmBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteTarget(null); }}>
					<section className={styles.confirmModal} role="alertdialog" aria-modal="true" aria-labelledby="delete-title">
						<div className={styles.confirmIcon}><DeleteOutlined /></div>
						<h2 id="delete-title">Xóa địa chỉ này?</h2>
						<p>Địa chỉ đã lưu trong các đơn hàng cũ vẫn được giữ nguyên.</p>
						<div className={styles.modalActions}>
							<button className={styles.secondaryButton} onClick={() => setDeleteTarget(null)} disabled={Boolean(actionId)} type="button">Hủy</button>
							<button className={`${styles.primaryButton} ${styles.dangerButton}`} onClick={() => void remove()} disabled={Boolean(actionId)} type="button">
								{actionId ? <LoadingOutlined /> : <DeleteOutlined />} Xóa địa chỉ
							</button>
						</div>
					</section>
				</div>
			)}
		</main>
	);
}
