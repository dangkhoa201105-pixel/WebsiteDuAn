/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Form, Input, InputNumber, Select, Space, Table, Tag, message } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Voucher = {
	id: string;
	code: string;
	description: string | null;
	type: "FIXED" | "PERCENT";
	value: number;
	minSubtotal: number;
	maxDiscount: number | null;
	usageLimit: number | null;
	usedCount: number;
	startsAt: string;
	expiresAt: string | null;
	isActive: boolean;
	_count: { redemptions: number };
};
type VoucherForm = {
	code: string;
	description?: string;
	type: "FIXED" | "PERCENT";
	value: number;
	minSubtotal?: number;
	maxDiscount?: number;
	usageLimit?: number;
	startsAt: string;
	expiresAt?: string;
};
const currency = (value: number) => new Intl.NumberFormat("vi-VN").format(value) + "đ";
const dateTimeInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function StaffVouchersPage() {
	const router = useRouter();
	const [vouchers, setVouchers] = useState<Voucher[]>([]);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [messageApi, contextHolder] = message.useMessage();
	const [form] = Form.useForm<VoucherForm>();

	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/admin/vouchers", { cache: "no-store" });
			const result = await response.json();
			if (response.status === 401 || response.status === 403) {
				router.push("/login?next=%2Fstaff%2Fvouchers");
				return;
			}
			if (!response.ok) throw new Error(result.message ?? "Không thể tải mã giảm giá");
			setVouchers(result.data);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải mã giảm giá");
		} finally {
			setLoading(false);
		}
	}, [messageApi, router]);

	useEffect(() => { void load(); }, [load]);

	const create = async (values: VoucherForm) => {
		setSaving(true);
		try {
			const response = await fetch("/api/admin/vouchers", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					...values,
					startsAt: new Date(values.startsAt).toISOString(),
					expiresAt: values.expiresAt ? new Date(values.expiresAt).toISOString() : null,
				}),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể tạo mã giảm giá");
			messageApi.success("Đã tạo mã giảm giá");
			form.resetFields();
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tạo mã giảm giá");
		} finally {
			setSaving(false);
		}
	};

	const toggle = async (voucher: Voucher) => {
		try {
			const response = await fetch(`/api/admin/vouchers/${voucher.id}`, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ isActive: !voucher.isActive }),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể cập nhật mã giảm giá");
			messageApi.success(voucher.isActive ? "Đã tắt mã giảm giá" : "Đã bật mã giảm giá");
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể cập nhật mã giảm giá");
		}
	};

	return <main style={{ maxWidth: 1300, margin: "40px auto", padding: 24 }}>
		{contextHolder}
		<Link href="/staff">← Khu vực nhân viên</Link>
		<h1>Mã giảm giá</h1>
		<p>Chỉ mã do nhân viên tạo mới được áp dụng. Tắt mã không xóa lịch sử sử dụng và các đơn đã ghi nhận.</p>
		<Form form={form} layout="vertical" initialValues={{ type: "FIXED", startsAt: dateTimeInput(new Date()) }} onFinish={create} style={{ maxWidth: 760 }}>
			<Space wrap align="start">
				<Form.Item name="code" label="Mã" rules={[{ required: true, min: 3, max: 32 }]}><Input maxLength={32} placeholder="VD: BOOK10" /></Form.Item>
				<Form.Item name="type" label="Loại" rules={[{ required: true }]}><Select style={{ width: 170 }} options={[
					{ value: "FIXED", label: "Giảm số tiền (VND)" },
					{ value: "PERCENT", label: "Giảm theo phần trăm" },
				]} /></Form.Item>
				<Form.Item name="value" label="Giá trị" rules={[{ required: true, type: "number", min: 1 }]}><InputNumber min={1} max={2_000_000_000} /></Form.Item>
			</Space>
			<Form.Item name="description" label="Mô tả"><Input maxLength={250} /></Form.Item>
			<Space wrap align="start">
				<Form.Item name="minSubtotal" label="Đơn tối thiểu (VND)"><InputNumber min={0} max={2_000_000_000} /></Form.Item>
				<Form.Item name="maxDiscount" label="Giảm tối đa (VND)"><InputNumber min={1} max={2_000_000_000} /></Form.Item>
				<Form.Item name="usageLimit" label="Số lượt tối đa"><InputNumber min={1} max={1_000_000} /></Form.Item>
			</Space>
			<Space wrap align="start">
				<Form.Item name="startsAt" label="Bắt đầu" rules={[{ required: true }]}><Input type="datetime-local" /></Form.Item>
				<Form.Item name="expiresAt" label="Hết hạn"><Input type="datetime-local" /></Form.Item>
			</Space>
			<div><Button type="primary" htmlType="submit" loading={saving}>Tạo mã</Button></div>
		</Form>
		<Table
			rowKey="id"
			loading={loading}
			dataSource={vouchers}
			scroll={{ x: 1100 }}
			style={{ marginTop: 28 }}
			columns={[
				{ title: "Mã", dataIndex: "code", render: (code: string, voucher: Voucher) => <><strong>{code}</strong><br />{voucher.description}</> },
				{ title: "Ưu đãi", render: (_: unknown, voucher: Voucher) => voucher.type === "PERCENT" ? `${voucher.value}%${voucher.maxDiscount ? ` · tối đa ${currency(voucher.maxDiscount)}` : ""}` : currency(voucher.value) },
				{ title: "Điều kiện", render: (_: unknown, voucher: Voucher) => `Tối thiểu ${currency(voucher.minSubtotal)} · đã dùng ${voucher.usedCount}${voucher.usageLimit ? `/${voucher.usageLimit}` : ""}` },
				{ title: "Thời hạn", render: (_: unknown, voucher: Voucher) => `${new Date(voucher.startsAt).toLocaleString("vi-VN")} – ${voucher.expiresAt ? new Date(voucher.expiresAt).toLocaleString("vi-VN") : "không giới hạn"}` },
				{ title: "Trạng thái", render: (_: unknown, voucher: Voucher) => <Tag color={voucher.isActive ? "green" : "default"}>{voucher.isActive ? "Đang bật" : "Đã tắt"}</Tag> },
				{ title: "Thao tác", render: (_: unknown, voucher: Voucher) => <Button onClick={() => void toggle(voucher)}>{voucher.isActive ? "Tắt mã" : "Bật mã"}</Button> },
			]}
		/>
	</main>;
}
