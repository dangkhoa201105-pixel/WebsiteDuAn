/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Select, Space, Table, Tag, message } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OFFLINE_REFUND_PERCENT } from "@/lib/rental-pricing";

type Loan = {
	id: string;
	status: "ACTIVE" | "RETURNED" | "CANCELLED" | "EXPIRED" | "PENDING";
	rentalMode: "ONLINE" | "OFFLINE";
	startDate: string;
	dueDate: string;
	total: number;
	amountPaid: number;
	refundableDeposit: number;
	refundedAmount: number;
	depositForfeitedAt: string | null;
	book: { title: string };
	user: { name: string; email: string };
};
const refundAmount = (loan: Loan) => Math.round(loan.refundableDeposit * OFFLINE_REFUND_PERCENT / 100);

const currency = (amount: number) => new Intl.NumberFormat("vi-VN", {
	style: "currency",
	currency: "VND",
	maximumFractionDigits: 0,
}).format(amount);

export default function StaffLoansPage() {
	const router = useRouter();
	const [loans, setLoans] = useState<Loan[]>([]);
	const [conditions, setConditions] = useState<Record<string, "GOOD" | "DAMAGED" | "LOST">>({});
	const [loading, setLoading] = useState(true);
	const [returningId, setReturningId] = useState<string | null>(null);
	const [messageApi, contextHolder] = message.useMessage();

	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/loans?limit=50", { cache: "no-store" });
			const result = await response.json();
			if (response.status === 401 || response.status === 403) {
				router.push("/login?next=%2Fstaff%2Floans");
				return;
			}
			if (!response.ok) throw new Error(result.message ?? "Không thể tải phiếu thuê");
			setLoans(result.data.filter((loan: Loan) => loan.status === "PENDING" || loan.status === "ACTIVE"));
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải phiếu thuê");
		} finally {
			setLoading(false);
		}
	}, [messageApi, router]);

	useEffect(() => { void load(); }, [load]);

	const pendingLoans = loans.filter((loan) => loan.status === "PENDING");
	const activeLoans = loans.filter((loan) => loan.status === "ACTIVE");

	const handOver = async (loan: Loan) => {
		setReturningId(loan.id);
		try {
			const response = await fetch(`/api/loans/${loan.id}/handover`, { method: "POST" });
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể xác nhận bàn giao");
			messageApi.success(`Đã xác nhận bàn giao và thu mô phỏng ${currency(result.amountPaid)}; thời hạn 7 ngày bắt đầu hôm nay.`);
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể xác nhận bàn giao");
		} finally {
			setReturningId(null);
		}
	};

	const returnLoan = async (loan: Loan) => {
		setReturningId(loan.id);
		try {
			const response = await fetch(`/api/loans/${loan.id}/return`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ condition: conditions[loan.id] ?? "GOOD" }),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể ghi nhận trả sách");
			messageApi.success(result.refundAmount > 0
				? `Đã ghi nhận trả sách; khoản hoàn mô phỏng ${currency(result.refundAmount)} đã được lưu, không phải giao dịch tiền thật.`
				: loan.refundableDeposit > 0
					? "Đã ghi nhận trả sách quá hạn; khoản cọc không được hoàn."
					: "Đã ghi nhận trả sách.");
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể ghi nhận trả sách");
		} finally {
			setReturningId(null);
		}
	};

	return <main style={{ maxWidth: 1200, margin: "40px auto", padding: 24 }}>
		{contextHolder}
		<Link href="/staff">← Khu vực nhân viên</Link>
		<h1>Phiếu thuê và bàn giao sách</h1>
		<p>Thuê bản in chỉ bắt đầu khi nhân viên xác nhận bàn giao. Khi đó thu mô phỏng tổng tiền bằng giá sách (phí thuê 60% + cọc 40%); trả đúng hạn được hoàn mô phỏng tiền cọc. Hủy chỉ được khi phiếu còn chờ bàn giao.</p>
		<h2>Chờ bàn giao ({pendingLoans.length})</h2>
		<Table
			rowKey="id"
			loading={loading}
			dataSource={pendingLoans}
			scroll={{ x: 900 }}
			columns={[
				{ title: "Độc giả", render: (_: unknown, loan: Loan) => <>{loan.user.name}<br /><small>{loan.user.email}</small></> },
				{ title: "Sách", dataIndex: ["book", "title"] },
				{ title: "Phí thuê", dataIndex: "total", render: currency },
				{ title: "Cọc 40%", render: (_: unknown, loan: Loan) => currency(refundAmount(loan)) },
				{ title: "Tổng thu mô phỏng", dataIndex: "refundableDeposit", render: currency },
				{ title: "Thao tác", render: (_: unknown, loan: Loan) => <Button
					type="primary"
					loading={returningId === loan.id}
					onClick={() => void handOver(loan)}
				>Xác nhận bàn giao</Button> },
			]}
		/>
		<h2 style={{ marginTop: 32 }}>Phiếu đang hoạt động ({activeLoans.length})</h2>
		<Table
			rowKey="id"
			loading={loading}
			dataSource={activeLoans}
			scroll={{ x: 1050 }}
			columns={[
				{ title: "Độc giả", render: (_: unknown, loan: Loan) => <>{loan.user.name}<br /><small>{loan.user.email}</small></> },
				{ title: "Sách", dataIndex: ["book", "title"] },
				{ title: "Hình thức", render: (_: unknown, loan: Loan) => <Tag color={loan.rentalMode === "ONLINE" ? "green" : "blue"}>{loan.rentalMode}</Tag> },
				{ title: "Hạn", dataIndex: "dueDate", render: (value: string) => new Date(value).toLocaleString("vi-VN") },
				{ title: "Phí thuê", dataIndex: "total", render: currency },
				{ title: "Cọc", render: (_: unknown, loan: Loan) => currency(refundAmount(loan)) },
				{ title: "Đã thu mô phỏng", dataIndex: "amountPaid", render: currency },
				{ title: "Hoàn cọc nếu đúng hạn", render: (_: unknown, loan: Loan) => currency(refundAmount(loan)) },
				{ title: "Tình trạng / trả", render: (_: unknown, loan: Loan) => loan.rentalMode === "OFFLINE"
					? <Space direction="vertical">
						<Select
							value={conditions[loan.id] ?? "GOOD"}
							onChange={(value: "GOOD" | "DAMAGED" | "LOST") => setConditions((current) => ({ ...current, [loan.id]: value }))}
							options={[
								{ value: "GOOD", label: "Tốt" },
								{ value: "DAMAGED", label: "Hư hỏng" },
								{ value: "LOST", label: "Thất lạc" },
							]}
							style={{ width: 140 }}
						/>
						<Button type="primary" loading={returningId === loan.id} onClick={() => void returnLoan(loan)}>Xác nhận trả</Button>
					</Space>
					: "Thuê online tự hết hạn" },
			]}
		/>
	</main>;
}
