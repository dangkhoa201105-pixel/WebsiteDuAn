"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { message } from "antd";
import { BookOutlined, GiftOutlined, SearchOutlined, ShoppingCartOutlined, UserOutlined } from "@ant-design/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LUCKY_SPIN_PRIZES, type LuckySpinPrize } from "@/lib/lucky-spin";
import MissionBoard from "../daily-missions/mission-board";
import styles from "./lucky-spin.module.css";

type SpinResult = {
	rewardType: LuckySpinPrize["type"];
	rewardAmount: number;
	voucherCode: string | null;
	createdAt: string;
};

type SpinStatus = {
	balance: number;
	playedToday: boolean;
	freeTurns: number;
	bonusTurns: number;
	availableTurns: number;
	result: SpinResult | null;
	vouchers: {
		code: string;
		value: number;
		minSubtotal: number;
		maxDiscount: number | null;
		expiresAt: string | null;
	}[];
	alreadySpun?: boolean;
};

function isSpinResult(value: unknown): value is SpinResult {
	return typeof value === "object" && value !== null &&
		"rewardType" in value && (value.rewardType === "COINS" || value.rewardType === "VOUCHER_10" || value.rewardType === "VOUCHER_20") &&
		"rewardAmount" in value && typeof value.rewardAmount === "number" &&
		"voucherCode" in value && (typeof value.voucherCode === "string" || value.voucherCode === null) &&
		"createdAt" in value && typeof value.createdAt === "string";
}

function parseSpinStatus(value: unknown): SpinStatus {
	if (!value || typeof value !== "object" ||
		!("balance" in value) || typeof value.balance !== "number" ||
		!("availableTurns" in value) || typeof value.availableTurns !== "number" ||
		!("freeTurns" in value) || typeof value.freeTurns !== "number" ||
		!("bonusTurns" in value) || typeof value.bonusTurns !== "number" ||
		!("playedToday" in value) || typeof value.playedToday !== "boolean" ||
		!("result" in value) || (value.result !== null && !isSpinResult(value.result)) ||
		!("vouchers" in value) || !Array.isArray(value.vouchers) ||
		!value.vouchers.every((voucher) => typeof voucher === "object" && voucher !== null &&
			"code" in voucher && typeof voucher.code === "string" &&
			"value" in voucher && typeof voucher.value === "number" &&
			"minSubtotal" in voucher && typeof voucher.minSubtotal === "number" &&
			"maxDiscount" in voucher && (typeof voucher.maxDiscount === "number" || voucher.maxDiscount === null) &&
			"expiresAt" in voucher && (typeof voucher.expiresAt === "string" || voucher.expiresAt === null))) {
		throw new Error("Không thể tải thông tin Lucky Spin.");
	}
	return {
		balance: value.balance,
		playedToday: value.playedToday,
		freeTurns: value.freeTurns, bonusTurns: value.bonusTurns, availableTurns: value.availableTurns,
		result: value.result,
		vouchers: value.vouchers,
		...("alreadySpun" in value && typeof value.alreadySpun === "boolean" ? { alreadySpun: value.alreadySpun } : {}),
	};
}

function getPrizeLabel(result: SpinResult) {
	return result.rewardType === "COINS"
		? `${result.rewardAmount.toLocaleString("vi-VN")} xu`
		: `Voucher giảm ${result.rewardAmount}%`;
}

function getPrizeIndex(result: SpinResult) {
	return LUCKY_SPIN_PRIZES.findIndex((prize) => prize.type === result.rewardType && prize.amount === result.rewardAmount);
}

function getAlignedRotation(result: SpinResult) {
	const index = getPrizeIndex(result);
	return index < 0 ? 0 : (360 - index * (360 / LUCKY_SPIN_PRIZES.length)) % 360;
}

function formatOdds(prize: LuckySpinPrize) {
	return `${(prize.weight / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
}

function prizeShortName(prize: LuckySpinPrize) {
	return prize.type === "COINS" ? `${prize.amount} Xu` : `Voucher ${prize.amount}%`;
}

function prizeIcon(prize: LuckySpinPrize) {
	return prize.type === "COINS" ? "🪙" : "🎟️";
}

export default function LuckySpinPage() {
	const router = useRouter();
	const [messageApi, contextHolder] = message.useMessage();
	const [status, setStatus] = useState<SpinStatus | null>(null);
	const [loading, setLoading] = useState(true);
	const [spinning, setSpinning] = useState(false);
	const [wheelRotation, setWheelRotation] = useState(0);
	const [error, setError] = useState("");
	const requestId = useRef<string | null>(null);
	const spinInFlight = useRef(false);

	const loadStatus = useCallback(async () => {
		const response = await fetch("/api/account/lucky-spin", { cache: "no-store" });
		const data: unknown = await response.json().catch(() => null);
		if (response.status === 401) {
			router.push("/login?next=%2Faccount%2Flucky-spin");
			return null;
		}
		if (!response.ok) throw new Error("Không thể tải thông tin Lucky Spin.");
		return parseSpinStatus(data);
	}, [router]);

	useEffect(() => {
		let active = true;
		void loadStatus().then((result) => {
			if (active && result) {
				setStatus(result);
				if (result.result) setWheelRotation(getAlignedRotation(result.result));
			}
		}).catch((loadError: unknown) => {
			if (active) setError(loadError instanceof Error ? loadError.message : "Không thể tải thông tin Lucky Spin.");
		}).finally(() => {
			if (active) setLoading(false);
		});
		return () => { active = false; };
	}, [loadStatus]);

	const reloadTurns = useCallback(() => {
      void loadStatus().then(result => { if (result && !spinInFlight.current) setStatus(result); }).catch(() => {});
    }, [loadStatus]);
    useEffect(() => {
      const timer = window.setInterval(reloadTurns, 15000);
      window.addEventListener("focus", reloadTurns);
      return () => { window.clearInterval(timer); window.removeEventListener("focus", reloadTurns); };
    }, [reloadTurns]);

    const spin = async () => {
      if (spinInFlight.current || !status || status.availableTurns <= 0) return;
      spinInFlight.current = true;
      requestId.current ??= crypto.randomUUID();
		setSpinning(true);
		setError("");
		try {
			const response = await fetch("/api/account/lucky-spin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: requestId.current }) });
			const data: unknown = await response.json().catch(() => null);
			if (response.status === 401) {
				router.push("/login?next=%2Faccount%2Flucky-spin");
				return;
			}
			if (response.status === 409) {
          requestId.current = null;
          const updated = await loadStatus();
          if (updated) setStatus(updated);
          throw new Error("Bạn không còn lượt quay. Hãy hoàn thành nhiệm vụ để nhận thêm.");
        }
        if (!response.ok) throw new Error("Không thể quay Lucky Spin. Vui lòng thử lại.");
        requestId.current = null;
			const nextStatus = parseSpinStatus(data);
			if (nextStatus.result && !nextStatus.alreadySpun) {
				const targetIndex = getPrizeIndex(nextStatus.result);
				if (targetIndex >= 0) {
					const targetAngle = (360 - targetIndex * (360 / LUCKY_SPIN_PRIZES.length)) % 360;
					setWheelRotation((current) => {
						const currentAngle = ((current % 360) + 360) % 360;
						const extraAngle = (targetAngle - currentAngle + 360) % 360;
						return current + 360 * 5 + extraAngle;
					});
					await new Promise((resolve) => window.setTimeout(resolve, 4600));
				}
			}
			setStatus(nextStatus);
			if (nextStatus.alreadySpun) {
				messageApi.info("Lượt quay này đã được ghi nhận.");
			} else if (nextStatus.result) {
				messageApi.success(`Chúc mừng! Bạn nhận được ${getPrizeLabel(nextStatus.result)}.`);
			}
		} catch (spinError) {
			setError(spinError instanceof Error ? spinError.message : "Không thể quay Lucky Spin.");
		} finally {
			spinInFlight.current = false;
			setSpinning(false);
		}
	};

	return (
		<main className={styles.page}>
			{contextHolder}
			<header className={styles.siteHeader}>
				<div className={styles.headerInner}>
					<Link className={styles.brand} href="/">
						<span className={styles.brandIcon}><BookOutlined /></span>
						<span>BookNest</span>
					</Link>
					<nav className={styles.mainNav} aria-label="Điều hướng chính">
						<Link href="/">Trang chủ</Link>
						<Link href="/#catalog">Sản phẩm</Link>
						<Link href="/#catalog">Thuê sách</Link>
						<Link href="/#catalog">Khuyến mãi</Link>
						<Link className={styles.activeNav} href="/account/lucky-spin"><GiftOutlined /> Vòng quay may mắn</Link>
					</nav>
					<div className={styles.headerActions}>
						<Link href="/#catalog" aria-label="Tìm kiếm sách"><SearchOutlined /></Link>
						<Link href="/rental/cart" aria-label="Giỏ sách"><ShoppingCartOutlined /></Link>
						<Link className={styles.userLink} href="/account" aria-label="Tài khoản"><UserOutlined /></Link>
					</div>
				</div>
			</header>

			<div className={styles.pageBackdrop}>
				<div className={styles.container}>
					<section className={styles.hero}>
						<div className={styles.heroSparkle} aria-hidden="true">✦</div>
						<div className={styles.heroRibbon}><GiftOutlined /> MỖI NGÀY MỘT CHÚT MAY MẮN</div>
						<h1>Vòng Quay May Mắn</h1>
						<p>Quay để nhận xu và voucher hấp dẫn — món quà nhỏ cho mỗi cuốn sách hay.</p>
						<div className={styles.heroFlourish} aria-hidden="true">❧ <span>✦</span> ❧</div>
					</section>

					{error && <div className={styles.errorBanner} role="alert">{error}</div>}

					<section className={styles.gameLayout} aria-label="Vòng quay may mắn">
						<aside className={styles.sideColumn}>
							<div className={`${styles.panel} ${styles.balancePanel}`}>
								<div className={styles.panelEyebrow}><span className={styles.coinIcon}>🪙</span> XU CỦA BẠN</div>
								<strong className={styles.balanceValue}>{loading ? "—" : (status?.balance ?? 0).toLocaleString("vi-VN")} <span>xu</span></strong>
								<div className={styles.panelDivider} />
								<div className={styles.turnSummary}>
									<span className={styles.turnIcon}>🎟️</span>
									<span><small>Lượt quay hiện có</small><strong>{loading ? "Đang tải..." : `${status?.availableTurns ?? 0} lượt còn lại`}</strong></span>
								</div>
							</div>

							<div className={`${styles.panel} ${styles.missionPanel}`}>
								<h2><GiftOutlined /> Nhận quà cùng BookNest</h2>
								<div className={styles.missionRow}><span className={styles.missionIcon}>📚</span><span>Một lượt miễn phí mỗi ngày</span><span className={styles.missionCheck}>✓</span></div>
								<div className={styles.missionRow}><span className={styles.missionIcon}>✨</span><span>Xu cộng thẳng vào ví</span><span className={styles.missionCheck}>✓</span></div>
								<div className={styles.missionRow}><span className={styles.missionIcon}>🎁</span><span>Voucher lưu trong tài khoản</span><span className={styles.missionCheck}>✓</span></div>
								<Link href="/account/coins" className={styles.secondaryLink}>Khám phá ví xu <span>→</span></Link>
							</div>
						</aside>

						<div className={styles.wheelColumn}>
							<div className={styles.wheelGlow} aria-hidden="true" />
							<div className={styles.wheelStage}>
								<div className={styles.pointer} aria-hidden="true"><span /></div>
								<div className={styles.wheelOuter}>
									<div
										className={`${styles.wheelFace} ${spinning ? styles.wheelSpinning : ""}`}
										style={{ transform: `rotate(${wheelRotation}deg)` }}
										aria-label="Vòng quay gồm các phần thưởng xu và voucher"
									>
										{LUCKY_SPIN_PRIZES.map((prize, index) => {
											const angle = index * (360 / LUCKY_SPIN_PRIZES.length);
											return (
												<div
													className={styles.wheelLabel}
													key={`${prize.type}-${prize.amount}`}
													style={{ transform: `translate(-50%, -50%) rotate(${angle}deg) translateY(var(--wheel-label-offset)) rotate(${-angle}deg)` }}
												>
													<span>{prizeIcon(prize)}</span>
													<strong>{prize.type === "COINS" ? prize.amount : `-${prize.amount}%`}</strong>
													<small>{prize.type === "COINS" ? "Xu" : "Voucher"}</small>
												</div>
											);
										})}
									</div>
									<div className={styles.wheelHub}><BookOutlined /></div>
									<div className={styles.wheelBulbs} aria-hidden="true" />
								</div>
							</div>
							<div className={styles.spinActions}>
								<button className={styles.spinButton} type="button" onClick={() => void spin()} disabled={loading || spinning || !status || status.availableTurns <= 0}>
									<GiftOutlined />
									{spinning ? "Đang quay..." : !status?.availableTurns ? "Hết lượt quay" : status.freeTurns ? "Quay miễn phí" : "Dùng lượt thưởng"}
								</button>
								<div className={styles.dailyBadge}><span>⚡</span><strong>1 lượt</strong><small>mỗi ngày</small></div>
							</div>
							<p className={styles.spinCaption}>{loading ? "Đang kiểm tra lượt quay..." : `${status?.freeTurns ?? 0} lượt miễn phí · ${status?.bonusTurns ?? 0} lượt thưởng bảo lưu`}</p>
							{status?.result && (
								<div className={styles.resultBanner} role="status">
									<span>🎉</span>
									<div><small>Phần thưởng gần nhất</small><strong>{getPrizeLabel(status.result)}</strong></div>
								</div>
							)}
						</div>

						<aside className={styles.sideColumn}>
							<div className={`${styles.panel} ${styles.prizePanel}`}>
								<h2><GiftOutlined /> Phần quà có thể nhận</h2>
								<div className={styles.prizeList}>
									{LUCKY_SPIN_PRIZES.map((prize) => (
										<div className={styles.prizeRow} key={`${prize.type}-${prize.amount}`}>
											<span className={styles.prizeName}><span>{prizeIcon(prize)}</span>{prizeShortName(prize)}</span>
											<span className={styles.prizeOdds}>{formatOdds(prize)}</span>
										</div>
									))}
								</div>
							</div>
							<div className={`${styles.panel} ${styles.rulesPanel}`}>
								<h2><span className={styles.infoIcon}>ⓘ</span> Quy định &amp; lưu ý</h2>
								<ul>
									<li>Mỗi tài khoản có một lượt quay miễn phí mỗi ngày.</li>
									<li>Hoàn thành 5 nhiệm vụ để nhận tối đa 6 lượt thưởng mỗi ngày; lượt đã nhận được bảo lưu.</li>
								<li>Xu được cộng ngay vào ví sau khi quay.</li>
									<li>Voucher có thể xem trong tài khoản và áp dụng khi mua sách.</li>
									<li>Kết quả quay được xác nhận an toàn bởi BookNest.</li>
								</ul>
							</div>
						</aside>
					</section>

					<MissionBoard onClaim={reloadTurns} disabled={spinning} />
					<section className={styles.rewardsSection}>
						<div className={styles.sectionHeading}>
							<h2><span>♛</span> Voucher của bạn</h2>
							<Link href="/account">Xem tài khoản <span>→</span></Link>
						</div>
						{status?.vouchers.length ? (
							<div className={styles.voucherGrid}>
								{status.vouchers.map((voucher) => (
									<article className={styles.voucherCard} key={voucher.code}>
										<div className={styles.voucherStamp}>%</div>
										<div className={styles.voucherDetails}>
											<strong>Giảm {voucher.value}%</strong>
											<span>{voucher.code}</span>
											<small>Đơn từ {voucher.minSubtotal.toLocaleString("vi-VN")}đ · Tối đa {voucher.maxDiscount?.toLocaleString("vi-VN") ?? "không giới hạn"}đ</small>
										</div>
										<span className={styles.voucherExpiry}>{voucher.expiresAt ? `HSD ${new Date(voucher.expiresAt).toLocaleDateString("vi-VN")}` : "Còn hiệu lực"}</span>
									</article>
								))}
							</div>
						) : (
							<div className={styles.emptyVoucher}>
								<span>🎟️</span>
								<p>{loading ? "Đang tải voucher của bạn..." : "Voucher bạn nhận được sẽ xuất hiện tại đây."}</p>
							</div>
						)}
					</section>
					<footer className={styles.footer}><BookOutlined /> BookNest <span>·</span> Thêm niềm vui vào mỗi trang sách</footer>
				</div>
			</div>
		</main>
	);
}
