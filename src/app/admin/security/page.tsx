/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Col, Input, Row, Select, Space, Table, Tag, message } from "antd";
import Link from "next/link";

type Alert = {
	id: string;
	type: string;
	severity: string;
	status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
	description: string;
	createdAt: string;
	user: { name: string; email: string } | null;
};
type SensitiveChange = { id: string; action: string; createdAt: string; actor: { name: string; email: string } | null };
type LoginAttempt = {
	id: string;
	email: string;
	ipAddress: string;
	success: boolean;
	createdAt: string;
	user: { name: string; email: string } | null;
};
type AccountActivity = {
	id: string;
	action: string;
	entity: string;
	entityId: string | null;
	metadata: unknown;
	createdAt: string;
	actor: { name: string; email: string } | null;
};
type SecurityData = {
	data: Alert[];
	counts: Array<{ status: string; _count: { id: number } }>;
	failedLoginsLast24Hours: number;
	loginAttempts: LoginAttempt[];
	sensitiveChanges: SensitiveChange[];
	accountActivity: AccountActivity[];
};

export default function SecurityPage() {
	const [result, setResult] = useState<SecurityData | null>(null);
	const [status, setStatus] = useState("");
	const [loginResult, setLoginResult] = useState("");
	const [accountEmail, setAccountEmail] = useState("");
	const [emailFilter, setEmailFilter] = useState("");
	const [messageApi, contextHolder] = message.useMessage();
	const load = useCallback(async () => {
		const params = new URLSearchParams();
		if (status) params.set("status", status);
		if (loginResult) params.set("loginResult", loginResult);
		if (emailFilter) params.set("accountEmail", emailFilter);
		const query = params.size ? `?${params.toString()}` : "";
		const response = await fetch(`/api/admin/security/alerts${query}`, { cache: "no-store" });
		const body = await response.json();
		if (!response.ok) {
			messageApi.error(body.message ?? "Không thể tải trung tâm bảo mật");
			return;
		}
		setResult(body);
	}, [emailFilter, loginResult, messageApi, status]);
	useEffect(() => { void load(); }, [load]);

	const updateAlert = async (id: string, nextStatus: "ACKNOWLEDGED" | "RESOLVED") => {
		const response = await fetch("/api/admin/security/alerts", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ id, status: nextStatus }),
		});
		const body = await response.json();
		if (!response.ok) messageApi.error(body.message ?? "Không thể cập nhật cảnh báo");
		else { messageApi.success("Đã cập nhật cảnh báo"); await load(); }
	};

	return <main style={{ maxWidth: 1200, margin: "45px auto", padding: 24 }}>
		{contextHolder}
		<Link href="/admin">← Dashboard</Link>
		<h1>Trung tâm bảo mật</h1>
		<Row gutter={[16, 16]} style={{ margin: "20px 0" }}>
			<Col xs={24} sm={12}><Card title="Đăng nhập thất bại trong 24 giờ">{result?.failedLoginsLast24Hours ?? "—"}</Card></Col>
			{(result?.counts ?? []).map((count) => <Col xs={12} sm={6} key={count.status}><Card title={`Cảnh báo ${count.status}`}>{count._count.id}</Card></Col>)}
		</Row>
		<Space style={{ marginBottom: 16 }}><span>Trạng thái cảnh báo</span><Select allowClear value={status || undefined} onChange={(value) => setStatus(value ?? "")} options={[
			{ value: "OPEN", label: "Mới" },
			{ value: "ACKNOWLEDGED", label: "Đã tiếp nhận" },
			{ value: "RESOLVED", label: "Đã xử lý" },
		]} style={{ width: 170 }} /></Space>
		<Card title="Cảnh báo tự động">
			<Table rowKey="id" dataSource={result?.data ?? []} columns={[
				{ title: "Thời điểm", dataIndex: "createdAt", render: (value: string) => new Date(value).toLocaleString("vi-VN") },
				{ title: "Loại", dataIndex: "type" },
				{ title: "Mức độ", dataIndex: "severity", render: (value: string) => <Tag color={value === "HIGH" || value === "CRITICAL" ? "red" : "orange"}>{value}</Tag> },
				{ title: "Tài khoản", render: (_: unknown, alert: Alert) => alert.user ? `${alert.user.name} (${alert.user.email})` : "—" },
				{ title: "Chi tiết", dataIndex: "description" },
				{ title: "Trạng thái", dataIndex: "status" },
				{ title: "Cập nhật", render: (_: unknown, alert: Alert) => alert.status === "OPEN" ? <Button onClick={() => void updateAlert(alert.id, "ACKNOWLEDGED")}>Tiếp nhận</Button>
					: alert.status === "ACKNOWLEDGED" ? <Button type="primary" onClick={() => void updateAlert(alert.id, "RESOLVED")}>Đánh dấu xử lý</Button> : "—" },
			]} />
		</Card>
		<Card
			title="Lịch sử đăng nhập trong 24 giờ gần nhất (tối đa 100 lượt mới nhất)"
			style={{ marginTop: 20 }}
			extra={<Select
					aria-label="Lọc kết quả đăng nhập"
					value={loginResult || "all"}
					onChange={(value) => setLoginResult(value === "all" ? "" : value)}
					options={[
						{ value: "all", label: "Tất cả kết quả" },
						{ value: "success", label: "Đăng nhập thành công" },
						{ value: "failed", label: "Đăng nhập thất bại" },
					]}
					style={{ width: 210 }}
				/>}
		>
			<Table rowKey="id" dataSource={result?.loginAttempts ?? []} pagination={{ pageSize: 10 }} scroll={{ x: 760 }} columns={[
				{ title: "Thời điểm", dataIndex: "createdAt", render: (value: string) => new Date(value).toLocaleString("vi-VN") },
				{ title: "Kết quả", dataIndex: "success", render: (success: boolean) => <Tag color={success ? "green" : "red"}>{success ? "Thành công" : "Thất bại"}</Tag> },
				{ title: "Tài khoản nhập", dataIndex: "email" },
				{ title: "Tài khoản khớp", render: (_: unknown, attempt: LoginAttempt) => attempt.user ? `${attempt.user.name} (${attempt.user.email})` : "Không tìm thấy tài khoản" },
				{ title: "IP", dataIndex: "ipAddress" },
			]} />
			<p style={{ color: "#666", marginTop: 12 }}>
				Chỉ Admin xem được nhật ký này. Email ở cột “Tài khoản nhập” là email được gửi trong yêu cầu; nếu đăng nhập thất bại do nhập sai email, hệ thống không thể xác định danh tính thật của người thử.
			</p>
		</Card>
		<Card
			title="Hoạt động tài khoản trong 30 ngày gần nhất (tối đa 200 hoạt động)"
			style={{ marginTop: 20 }}
			extra={<Space wrap>
				<Input.Search
					aria-label="Lọc hoạt động theo email"
					placeholder="Lọc hoạt động theo email"
					value={accountEmail}
					onChange={(event) => setAccountEmail(event.target.value)}
					onSearch={setEmailFilter}
					allowClear
					style={{ width: 230 }}
				/>
				<Link href="/admin/audit-logs"><Button>Nhật ký đầy đủ</Button></Link>
			</Space>}
		>
			<Table rowKey="id" dataSource={result?.accountActivity ?? []} pagination={{ pageSize: 10 }} scroll={{ x: 900 }} columns={[
				{ title: "Thời điểm", dataIndex: "createdAt", render: (value: string) => new Date(value).toLocaleString("vi-VN") },
				{ title: "Tài khoản", render: (_: unknown, activity: AccountActivity) => activity.actor ? `${activity.actor.name} (${activity.actor.email})` : "Hệ thống/không xác định" },
				{ title: "Hành động", dataIndex: "action", render: (value: string) => <Tag>{value}</Tag> },
				{ title: "Đối tượng", render: (_: unknown, activity: AccountActivity) => `${activity.entity}${activity.entityId ? ` · ${activity.entityId}` : ""}` },
				{ title: "Chi tiết", dataIndex: "metadata", render: (value: unknown) => value ? JSON.stringify(value) : "—" },
			]} />
			<p style={{ color: "#666", marginTop: 12 }}>
				Nhật ký phản ánh các thao tác mà ứng dụng có ghi nhận (đăng ký, đăng nhập, mượn, mua, đặt trước, thay đổi hồ sơ và thao tác quản trị); không theo dõi mọi lần xem trang hoặc thao tác chưa được ghi log.
			</p>
		</Card>
		<Card title="Thay đổi nhạy cảm trong 24 giờ" style={{ marginTop: 20 }}>
			<Table rowKey="id" dataSource={result?.sensitiveChanges ?? []} columns={[
				{ title: "Thời điểm", dataIndex: "createdAt", render: (value: string) => new Date(value).toLocaleString("vi-VN") },
				{ title: "Thao tác", dataIndex: "action" },
				{ title: "Người thực hiện", render: (_: unknown, row: SensitiveChange) => row.actor ? `${row.actor.name} (${row.actor.email})` : "—" },
			]} />
		</Card>
	</main>;
}
