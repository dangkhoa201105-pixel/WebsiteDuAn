"use client";

import { useEffect, useState } from "react";
import { Button, Card, Table, Typography } from "antd";
import MissionBoard from "../daily-missions/mission-board";
import { useRouter } from "next/navigation";

type CoinTransaction = {
	id: string;
	type: "EARN" | "SPEND" | "REFUND" | "ADJUST" | "SPIN";
	amount: number;
	balanceAfter: number;
	description: string;
	createdAt: string;
};

const typeLabels: Record<CoinTransaction["type"], string> = {
	EARN: "Tích xu",
	SPEND: "Dùng xu",
	REFUND: "Hoàn xu",
	ADJUST: "Điều chỉnh",
	SPIN: "Thưởng Lucky Spin",
};

function isCoinTransaction(value: unknown): value is CoinTransaction {
	if (!value || typeof value !== "object") return false;
	return "id" in value && typeof value.id === "string" &&
		"type" in value && (value.type === "EARN" || value.type === "SPEND" || value.type === "REFUND" || value.type === "ADJUST" || value.type === "SPIN") &&
		"amount" in value && typeof value.amount === "number" && Number.isSafeInteger(value.amount) &&
		"balanceAfter" in value && typeof value.balanceAfter === "number" && Number.isSafeInteger(value.balanceAfter) &&
		"description" in value && typeof value.description === "string" &&
		"createdAt" in value && typeof value.createdAt === "string";
}

export default function AccountCoinsPage() {
	const router = useRouter();
	const [balance, setBalance] = useState(0);
	const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");

	useEffect(() => {
		let active = true;
		void fetch("/api/account/coins", { cache: "no-store" }).then(async (response) => {
			const result: unknown = await response.json().catch(() => null);
			if (response.status === 401) {
				router.push("/login?next=%2Faccount%2Fcoins");
				return;
			}
			if (!response.ok || !result || typeof result !== "object" ||
				!("balance" in result) || typeof result.balance !== "number" ||
				!Number.isSafeInteger(result.balance) || result.balance < 0 ||
				!("transactions" in result) || !Array.isArray(result.transactions) ||
				!result.transactions.every(isCoinTransaction)) {
				throw new Error("Không thể tải ví xu BookNest.");
			}
			if (active) {
				setBalance(result.balance);
				setTransactions(result.transactions.filter(isCoinTransaction));
			}
		}).catch((loadError: unknown) => {
			if (active) setError(loadError instanceof Error ? loadError.message : "Không thể tải ví xu BookNest.");
		}).finally(() => {
			if (active) setLoading(false);
		});
		return () => { active = false; };
	}, [router]);

	return (
		<main style={{ maxWidth: 1000, margin: "32px auto", padding: "0 16px" }}>
			<Typography.Title level={2}>Ví BookNest Xu</Typography.Title>
			<Card style={{ marginBottom: 20 }}>
				<Typography.Text>Số dư</Typography.Text>
				<Typography.Title level={1} style={{ margin: "8px 0" }}>{balance.toLocaleString("vi-VN")} xu</Typography.Title>
				<Typography.Paragraph style={{ marginBottom: 0 }}>
					100 xu = 1.000đ giảm giá sách. Xu chỉ dùng cho đơn mua sách, không áp dụng cho phí giao hàng hoặc đơn thuê.
				</Typography.Paragraph>
			</Card>
			{error && <Typography.Text type="danger" role="alert">{error}</Typography.Text>}
			<MissionBoard />
			<Card title="Lịch sử giao dịch">
				<Table<CoinTransaction>
					rowKey="id"
					loading={loading}
					dataSource={transactions}
					pagination={{ pageSize: 10 }}
					columns={[
						{ title: "Thời gian", dataIndex: "createdAt", render: (value: string) => new Date(value).toLocaleString("vi-VN") },
						{ title: "Loại", dataIndex: "type", render: (value: CoinTransaction["type"]) => typeLabels[value] },
						{ title: "Chi tiết", dataIndex: "description" },
						{ title: "Số xu", dataIndex: "amount", align: "right", render: (value: number) => `${value > 0 ? "+" : ""}${value.toLocaleString("vi-VN")}` },
						{ title: "Số dư sau giao dịch", dataIndex: "balanceAfter", align: "right", render: (value: number) => `${value.toLocaleString("vi-VN")} xu` },
					]}
				/>
			</Card>
			<Button style={{ marginTop: 16 }} onClick={() => router.push("/account")}>Quay lại tài khoản</Button>
		</main>
	);
}
