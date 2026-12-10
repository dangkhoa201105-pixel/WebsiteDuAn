/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOutlined, CalendarOutlined, ClockCircleOutlined } from "@ant-design/icons";
import { Button, Empty, Modal, Space, Tag, message } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OFFLINE_REFUND_PERCENT } from "@/lib/rental-pricing";
import styles from "./reservations.module.css";

type Reservation = {
	id: string;
	status: "WAITING" | "READY" | "FULFILLED" | "CANCELLED" | "EXPIRED";
	createdAt: string;
	readyUntil: string | null;
	queuePosition: number;
	book: { title: string; author: string; salePrice: number };
	copy: { barcode: string } | null;
};

export default function ReservationsPage() {
	const router = useRouter();
	const [reservations, setReservations] = useState<Reservation[]>([]);
	const [loading, setLoading] = useState(true);
	const [reservationToClaim, setReservationToClaim] = useState<Reservation | null>(null);
	const [claiming, setClaiming] = useState(false);
	const [messageApi, contextHolder] = message.useMessage();
	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/reservations");
			const result = await response.json();
			if (response.status === 401) {
				router.push("/login?next=%2Faccount%2Freservations");
				return;
			}
			if (!response.ok) throw new Error(result.message ?? "Không thể tải hàng đợi");
			setReservations(result);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải hàng đợi");
		} finally {
			setLoading(false);
		}
	}, [messageApi, router]);
	useEffect(() => { void load(); }, [load]);

	const cancel = async (id: string) => {
		const response = await fetch(`/api/reservations/${id}`, { method: "DELETE" });
		const result = await response.json();
		if (!response.ok) {
			messageApi.error(result.message ?? "Không thể hủy đặt trước");
			return;
		}
		messageApi.success("Đã hủy đặt trước");
		await load();
	};

	const claim = async () => {
		if (!reservationToClaim) return;
		setClaiming(true);
		try {
			const response = await fetch(`/api/reservations/${reservationToClaim.id}/claim`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ days: 7 }),
			});
			const result = await response.json();
			if (!response.ok) {
				messageApi.error(result.message ?? "Không thể xác nhận mượn");
				await load();
				return;
			}
			messageApi.success("Đã tạo phiếu thuê chờ bàn giao; thời hạn và khoản thu mô phỏng bắt đầu khi nhân viên giao sách.");
			router.push("/account/history");
		} catch {
			messageApi.error("Không thể kết nối đến máy chủ. Hãy kiểm tra lịch sử thuê trước khi thử lại.");
		} finally {
			setClaiming(false);
			setReservationToClaim(null);
		}
	};

	const statusLabel: Record<Reservation["status"], string> = {
		WAITING: "Đang chờ",
		READY: "Đã sẵn sàng",
		FULFILLED: "Đã nhận sách",
		CANCELLED: "Đã hủy",
		EXPIRED: "Hết hạn",
	};

	return <main className={styles.page}>
		{contextHolder}
		<div className={styles.breadcrumb}><Link href="/account">Tài khoản</Link><span>›</span><span>Đặt trước sách</span></div>
		<header className={styles.pageHeader}>
			<div className={styles.pageIcon}><CalendarOutlined /></div>
			<div>
				<p className={styles.eyebrow}>YÊU CẦU CỦA BẠN</p>
				<h1>Đặt trước sách</h1>
				<p>Theo dõi vị trí hàng đợi và tình trạng các sách bạn đã đặt trước.</p>
			</div>
		</header>
		<div className={styles.reservationLayout}>
			<section className={styles.reservationPanel} aria-label="Danh sách đặt trước">
				<div className={styles.panelHeading}>
					<div><h2>Danh sách đặt trước</h2><p>{reservations.length} yêu cầu</p></div>
					<CalendarOutlined />
				</div>
				{loading ? <div className={styles.loadingState}>Đang tải danh sách đặt trước...</div> : reservations.length === 0
					? <div className={styles.emptyState}><Empty description="Bạn chưa có yêu cầu đặt trước nào" /></div>
					: <div className={styles.reservationList}>
						{reservations.map((reservation) => (
							<article className={styles.reservationCard} key={reservation.id}>
								<div className={styles.bookCover}><BookOutlined /></div>
								<div className={styles.reservationInfo}>
									<h3>{reservation.book.title}</h3>
									<p>{reservation.book.author}</p>
									<span>Đặt trước ngày {new Date(reservation.createdAt).toLocaleDateString("vi-VN")}</span>
									<span>{reservation.status === "WAITING" ? `Vị trí hàng đợi: ${reservation.queuePosition}` : reservation.copy?.barcode ? `Mã bản sách: ${reservation.copy.barcode}` : "Theo dõi trạng thái yêu cầu"}</span>
								</div>
								<div className={styles.reservationActions}>
									<Tag color={reservation.status === "READY" ? "green" : reservation.status === "WAITING" ? "blue" : "default"}>{statusLabel[reservation.status]}</Tag>
									{reservation.status === "READY" && reservation.readyUntil && <span className={styles.readyUntil}><ClockCircleOutlined /> Giữ đến {new Date(reservation.readyUntil).toLocaleString("vi-VN")}</span>}
									<Space wrap>
										{reservation.status === "READY" && <Button type="primary" onClick={() => setReservationToClaim(reservation)}>Nhận sách</Button>}
										{(reservation.status === "READY" || reservation.status === "WAITING") && <Button danger onClick={() => void cancel(reservation.id)}>Hủy đặt trước</Button>}
									</Space>
								</div>
							</article>
						))}
					</div>}
			</section>
			<aside className={styles.noticePanel}>
				<div className={styles.noticeIcon}><CalendarOutlined /></div>
				<h2>Bạn sẽ được thông báo</h2>
				<p>Khi sách sẵn sàng, yêu cầu sẽ chuyển sang trạng thái nhận sách. Sách được giữ trong 48 giờ.</p>
				<div className={styles.noticeRule}><ClockCircleOutlined /><span>Xác nhận nhận sách trong thời hạn giữ để tạo phiếu chờ bàn giao.</span></div>
			</aside>
		</div>
		<Modal
			title="Tạo phiếu thuê chờ bàn giao"
			open={reservationToClaim !== null}
			confirmLoading={claiming}
			okText="Tạo phiếu"
			cancelText="Quay lại"
			onCancel={() => setReservationToClaim(null)}
			onOk={() => void claim()}
		>
			{reservationToClaim && <p>{reservationToClaim.book.title}: phí thuê 60% giá sách; cọc 40% ({Math.round(reservationToClaim.book.salePrice * OFFLINE_REFUND_PERCENT / 100).toLocaleString("vi-VN")}đ). Nhân viên chỉ thu mô phỏng và bắt đầu 7 ngày khi bàn giao. Hủy được trước bàn giao; trả đúng hạn được hoàn mô phỏng tiền cọc, trả trễ không được hoàn. Không thu/hoàn tiền thật.</p>}
		</Modal>
	</main>;
}
