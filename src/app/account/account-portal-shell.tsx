"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
	AppstoreOutlined,
	BookOutlined,
	CalendarOutlined,
	DesktopOutlined,
	EnvironmentOutlined,
	FileTextOutlined,
	GiftOutlined,
	HomeOutlined,
	LogoutOutlined,
	ReadOutlined,
	SearchOutlined,
	UserOutlined,
	BellOutlined,
} from "@ant-design/icons";
import { ConfigProvider, message } from "antd";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import styles from "./account-portal.module.css";

type AccountSummary = { name: string; email: string; avatarUrl: string | null };

const accountLinks = [
	{ href: "/account", label: "Thông tin cá nhân", icon: <UserOutlined /> },
	{ href: "/account/addresses", label: "Sổ địa chỉ", icon: <EnvironmentOutlined /> },
	{ href: "/account/history", label: "Lịch sử giao dịch", icon: <FileTextOutlined /> },
	{ href: "/account/lucky-spin", label: "Lucky Spin", icon: <GiftOutlined /> },
	{ href: "/account/library", label: "Tủ sách online", icon: <BookOutlined /> },
	{ href: "/account/reservations", label: "Đặt trước sách", icon: <CalendarOutlined /> },
	{ href: "/account/reading", label: "Hồ sơ đọc sách", icon: <ReadOutlined /> },
	{ href: "/account/sessions", label: "Phiên đăng nhập", icon: <DesktopOutlined /> },
];

export default function AccountPortalShell({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	const router = useRouter();
	const [account, setAccount] = useState<AccountSummary | null>(null);
	const [accountError, setAccountError] = useState("");
	const [search, setSearch] = useState("");
	const [loggingOut, setLoggingOut] = useState(false);
	const [messageApi, contextHolder] = message.useMessage();

	useEffect(() => {
		let active = true;
		void (async () => {
			try {
				const response = await fetch("/api/account", { cache: "no-store" });
				if (!response.ok) throw new Error("Không thể tải thông tin tài khoản.");
				const data = await response.json() as AccountSummary;
				if (active) setAccount(data);
			} catch (error) {
				if (active) setAccountError(error instanceof Error ? error.message : "Không thể tải thông tin tài khoản.");
			}
		})();
		return () => { active = false; };
	}, []);

	const submitSearch = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const query = search.trim();
		router.push(query ? `/?q=${encodeURIComponent(query)}#catalog` : "/#catalog");
	};

	const logout = async () => {
		if (loggingOut) return;
		setLoggingOut(true);
		try {
			const response = await fetch("/api/auth/logout", { method: "POST" });
			if (!response.ok) throw new Error("Không thể đăng xuất. Vui lòng thử lại.");
			router.push("/");
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể đăng xuất.");
		} finally {
			setLoggingOut(false);
		}
	};

	return (
		<ConfigProvider theme={{ token: { colorPrimary: "#6756dd", borderRadius: 10, fontFamily: "Inter, Segoe UI, sans-serif" } }}>
			<div className={`${styles.portal} ${pathname === "/account/lucky-spin" ? styles.luckySpinPortal : ""}`}>
				{contextHolder}
				<aside className={styles.sidebar}>
					<Link className={styles.brand} href="/" aria-label="BookNest - Trang chủ">
						<span className={styles.brandIcon}><BookOutlined /></span>
						<span>BookNest</span>
					</Link>
					<nav className={styles.sideNavigation} aria-label="Điều hướng tài khoản">
						<div className={styles.primaryLinks}>
							<Link className={styles.navLink} href="/"><HomeOutlined /><span>Trang chủ</span></Link>
							<Link className={styles.navLink} href="/#catalog"><SearchOutlined /><span>Tìm kiếm</span></Link>
							<Link className={styles.navLink} href="/#catalog"><AppstoreOutlined /><span>Danh mục</span></Link>
						</div>
						<p className={styles.groupLabel}>TÀI KHOẢN</p>
						<div className={styles.accountLinks}>
							{accountLinks.map((item) => {
								const active = item.href === "/account" ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
								return (
									<Link className={`${styles.navLink} ${active ? styles.activeLink : ""}`} href={item.href} key={item.href} aria-current={active ? "page" : undefined}>
										{item.icon}<span>{item.label}</span>
									</Link>
								);
							})}
						</div>
					</nav>
					<button className={styles.logoutButton} onClick={() => void logout()} disabled={loggingOut} type="button">
						<LogoutOutlined /><span>{loggingOut ? "Đang đăng xuất..." : "Đăng xuất"}</span>
					</button>
				</aside>

				<div className={styles.stage}>
					<header className={styles.topbar}>
						<Link className={styles.mobileBrand} href="/" aria-label="BookNest - Trang chủ">
							<span className={styles.brandIcon}><BookOutlined /></span> BookNest
						</Link>
						<form className={styles.searchForm} onSubmit={submitSearch} role="search">
							<SearchOutlined />
							<input aria-label="Tìm kiếm sách, tác giả" placeholder="Tìm kiếm sách, tác giả..." value={search} onChange={(event) => setSearch(event.target.value)} />
							<button type="submit">Tìm</button>
						</form>
						<div className={styles.topbarActions}>
							<Link className={styles.notificationLink} href="/account/reading" aria-label="Thông báo và nhắc hạn">
								<BellOutlined />
								<span className={styles.notificationDot} />
							</Link>
							<Link className={styles.accountChip} href="/account" title={accountError || account?.email || "Tài khoản"}>
								<span className={styles.avatar}>
									{account?.avatarUrl ? <img src={account.avatarUrl} alt="" /> : account?.name?.slice(0, 1).toUpperCase() ?? <UserOutlined />}
								</span>
								<span className={styles.accountName}>{account?.name ?? (accountError ? "Tài khoản" : "Đang tải...")}</span>
								<span className={styles.accountChevron}>⌄</span>
							</Link>
						</div>
					</header>
					<div className={styles.content}>{children}</div>
				</div>
			</div>
		</ConfigProvider>
	);
}
