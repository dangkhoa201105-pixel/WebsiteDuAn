/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useState } from "react";
import { DesktopOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { Button, Card, List, Space, Tag, Typography, message } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./sessions.module.css";

type LoginSession = {
	id: string;
	userAgent: string | null;
	ipAddress: string | null;
	createdAt: string;
	lastSeenAt: string;
	expiresAt: string;
	current: boolean;
};

function describeDevice(userAgent: string | null) {
	if (!userAgent) return "Trình duyệt không xác định";
	const platform = userAgent.includes("Windows NT") ? "Windows"
		: userAgent.includes("Mac OS X") ? "macOS"
			: userAgent.includes("Android") ? "Android"
				: userAgent.includes("iPhone") || userAgent.includes("iPad") ? "iOS"
					: userAgent.includes("Linux") ? "Linux" : "Thiết bị khác";
	const browser = userAgent.includes("Edg/") ? "Edge"
		: userAgent.includes("Firefox/") ? "Firefox"
			: userAgent.includes("Chrome/") ? "Chrome"
				: userAgent.includes("Safari/") ? "Safari" : "Trình duyệt khác";
	return `${platform} · ${browser}`;
}

export default function SessionsPage() {
	const router = useRouter();
	const [sessions, setSessions] = useState<LoginSession[]>([]);
	const [loading, setLoading] = useState(true);
	const [messageApi, contextHolder] = message.useMessage();

	const loadSessions = useCallback(async () => {
		try {
			const response = await fetch("/api/account/sessions");
			const result = await response.json();
			if (response.status === 401) {
				router.push("/login?next=%2Faccount%2Fsessions");
				return;
			}
			if (!response.ok) throw new Error(result.message ?? "Không thể tải phiên đăng nhập");
			setSessions(result.data);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải phiên đăng nhập");
		} finally {
			setLoading(false);
		}
	}, [messageApi, router]);

	useEffect(() => { void loadSessions(); }, [loadSessions]);

	const revokeSession = async (item: LoginSession) => {
		const response = await fetch(`/api/account/sessions/${item.id}`, { method: "DELETE" });
		const result = await response.json();
		if (!response.ok) {
			messageApi.error(result.message ?? "Không thể thu hồi phiên");
			return;
		}
		messageApi.success("Đã thu hồi phiên đăng nhập");
		if (item.current) {
			await fetch("/api/auth/logout", { method: "POST" });
			router.push("/login");
			return;
		}
		setSessions((current) => current.filter((session) => session.id !== item.id));
	};

	return <main className={styles.page}>
		{contextHolder}
		<div className={styles.breadcrumb}><Link href="/account">Tài khoản</Link><span>›</span><span>Phiên đăng nhập</span></div>
		<header className={styles.pageHeader}>
			<div className={styles.pageIcon}><DesktopOutlined /></div>
			<div>
				<p className={styles.eyebrow}>BẢO MẬT TÀI KHOẢN</p>
				<Typography.Title level={2}>Phiên đăng nhập</Typography.Title>
				<p>Xem các thiết bị đang đăng nhập và thu hồi phiên bạn không nhận ra.</p>
			</div>
		</header>
		<div className={styles.sessionLayout}>
			<Card className={styles.sessionCard} title={`Thiết bị và phiên hoạt động (${sessions.length})`} loading={loading}>
				<List
					className={styles.sessionList}
					dataSource={sessions}
					locale={{ emptyText: "Không có phiên đăng nhập nào khác." }}
					renderItem={(item) => <List.Item
						actions={[<Button key="revoke" danger onClick={() => void revokeSession(item)}>Thu hồi</Button>]}
					>
						<List.Item.Meta
							avatar={<span className={styles.deviceIcon}><DesktopOutlined /></span>}
							title={<Space wrap><span title={item.userAgent ?? undefined}>{describeDevice(item.userAgent)}</span>{item.current && <Tag color="blue">Phiên hiện tại</Tag>}</Space>}
							description={<span>IP: {item.ipAddress ?? "Không rõ"}<br />Đăng nhập: {new Date(item.createdAt).toLocaleString("vi-VN")} · Hoạt động đến: {new Date(item.expiresAt).toLocaleString("vi-VN")}</span>}
						/>
					</List.Item>}
				/>
			</Card>
			<aside className={styles.securityPanel}>
				<div className={styles.securityIcon}><SafetyCertificateOutlined /></div>
				<h2>Bảo vệ tài khoản</h2>
				<p>Nếu phát hiện thiết bị lạ, hãy thu hồi phiên đó và đăng nhập lại bằng mật khẩu của bạn.</p>
				<div className={styles.securityNote}><SafetyCertificateOutlined />Không chia sẻ mã xác thực hoặc mật khẩu với người khác.</div>
			</aside>
		</div>
	</main>;
}
