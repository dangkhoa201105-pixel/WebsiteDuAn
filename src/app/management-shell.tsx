"use client";

import {
	BookOutlined,
	CalendarOutlined,
	DashboardOutlined,
	FileSearchOutlined,
	FolderOpenOutlined,
	ReadOutlined,
	SafetyCertificateOutlined,
	ShoppingCartOutlined,
	TagsOutlined,
	TeamOutlined,
	UserOutlined,
} from "@ant-design/icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import styles from "./management-shell.module.css";

type Area = "admin" | "staff";
type NavigationItem = { href: string; label: string; icon: ReactNode };

const adminNavigation: NavigationItem[] = [
	{ href: "/admin", label: "Tổng quan", icon: <DashboardOutlined /> },
	{ href: "/admin/books", label: "Sản phẩm & sách", icon: <BookOutlined /> },
	{ href: "/admin/users", label: "Người dùng", icon: <TeamOutlined /> },
	{ href: "/admin/inventory", label: "Kho sách", icon: <FolderOpenOutlined /> },
	{ href: "/staff/loans", label: "Phiếu thuê", icon: <ReadOutlined /> },
	{ href: "/staff/orders", label: "Đơn hàng", icon: <ShoppingCartOutlined /> },
	{ href: "/staff/vouchers", label: "Ưu đãi", icon: <TagsOutlined /> },
	{ href: "/admin/reservations", label: "Đặt trước", icon: <CalendarOutlined /> },
	{ href: "/admin/security", label: "Bảo mật", icon: <SafetyCertificateOutlined /> },
	{ href: "/admin/audit-logs", label: "Nhật ký hoạt động", icon: <FileSearchOutlined /> },
];

const staffNavigation: NavigationItem[] = [
	{ href: "/staff", label: "Tổng quan", icon: <DashboardOutlined /> },
	{ href: "/staff/inventory", label: "Kho sách", icon: <FolderOpenOutlined /> },
	{ href: "/staff/loans", label: "Phiếu thuê", icon: <ReadOutlined /> },
	{ href: "/staff/orders", label: "Đơn hàng", icon: <ShoppingCartOutlined /> },
	{ href: "/staff/vouchers", label: "Ưu đãi", icon: <TagsOutlined /> },
	{ href: "/staff/reservations", label: "Đặt trước", icon: <CalendarOutlined /> },
];

const routeTitles: Record<string, string> = {
	"/admin": "Tổng quan quản trị",
	"/admin/books": "Sản phẩm & sách",
	"/admin/books/new": "Thêm sách mới",
	"/admin/inventory": "Kho sách",
	"/admin/reservations": "Hàng đợi đặt trước",
	"/admin/security": "Trung tâm bảo mật",
	"/admin/audit-logs": "Nhật ký bảo mật",
	"/staff": "Nghiệp vụ thư viện",
	"/staff/inventory": "Kho sách",
	"/staff/loans": "Phiếu thuê & bàn giao",
	"/staff/orders": "Đơn mua & giao hàng",
	"/staff/vouchers": "Mã giảm giá",
	"/staff/reservations": "Hàng đợi đặt trước",
};

function getRouteTitle(pathname: string, area: Area) {
	if (routeTitles[pathname]) return routeTitles[pathname];
	if (pathname.startsWith("/admin/books/")) return "Chỉnh sửa sách";
	return area === "admin" ? "Quản trị hệ thống" : "Nghiệp vụ thư viện";
}

export default function ManagementShell({ children, area }: { children: ReactNode; area: Area }) {
	const pathname = usePathname();

	if (area === "admin" && pathname === "/admin/users") return children;

	const navigation = area === "admin" ? adminNavigation : staffNavigation;
	const sectionName = area === "admin" ? "Quản trị hệ thống" : "Vận hành thư viện";

	return (
		<div className={styles.shell}>
			<aside className={styles.sidebar}>
				<Link href={area === "admin" ? "/admin" : "/staff"} className={styles.brand}>
					<span className={styles.brandIcon}><ReadOutlined /></span>
					<span className={styles.brandText}><strong>BookNest</strong><small>{sectionName}</small></span>
				</Link>
				<div className={styles.navCaption}>KHÔNG GIAN LÀM VIỆC</div>
				<nav className={styles.navigation} aria-label="Điều hướng quản lý">
					{navigation.map((item) => {
						const active = pathname === item.href || (
							item.href !== "/admin" &&
							item.href !== "/staff" &&
							pathname.startsWith(`${item.href}/`)
						);
						return (
							<Link
								key={item.href}
								href={item.href}
								title={item.label}
								aria-current={active ? "page" : undefined}
								className={`${styles.navItem} ${active ? styles.navActive : ""}`}
							>
								<span className={styles.navIcon}>{item.icon}</span>
								<span className={styles.navLabel}>{item.label}</span>
							</Link>
						);
					})}
				</nav>
				<div className={styles.sidebarFooter}>
					<span className={styles.statusDot} />
					<span><strong>Khu vực quản lý</strong><small>BookNest · thư viện số</small></span>
				</div>
			</aside>

			<div className={styles.mainColumn}>
				<header className={styles.topbar}>
					<div className={styles.topbarCopy}>
						<span className={styles.eyebrow}>BOOKNEST <span>/</span> {sectionName.toUpperCase()}</span>
						<strong>{getRouteTitle(pathname, area)}</strong>
					</div>
					<div className={styles.accountBadge}>
						<span className={styles.accountIcon}><UserOutlined /></span>
						<span><strong>{sectionName}</strong><small>Không gian quản lý</small></span>
					</div>
				</header>
				<div className={styles.pageContent}>{children}</div>
			</div>
		</div>
	);
}
