/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useState } from "react";
import {
	Avatar,
	Button,
	Dropdown,
	Form,
	Input,
	Modal,
	Pagination,
	Select,
	Space,
	Table,
	Tag,
	Tooltip,
	message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
	BarChartOutlined,
	BookOutlined,
	CalendarOutlined,
	CheckCircleFilled,
	DashboardOutlined,
	EditOutlined,
	EyeOutlined,
	FileTextOutlined,
	FilterOutlined,
	LockFilled,
	MoreOutlined,
	PlusOutlined,
	ReadOutlined,
	ReloadOutlined,
	SearchOutlined,
	SettingOutlined,
	ShoppingCartOutlined,
	SafetyCertificateOutlined,
	TeamOutlined,
	UserAddOutlined,
	UserOutlined,
} from "@ant-design/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./users.module.css";

type Role = "USER" | "LIBRARIAN" | "ADMIN";
type Status = "ACTIVE" | "LOCKED";
type User = {
	id: string;
	name: string;
	email: string;
	phone: string;
	avatarUrl: string | null;
	role: Role;
	status: Status;
	createdAt: string;
	_count: { rentals: number; orders: number };
};
type UserStats = { total: number; active: number; locked: number; newThisMonth: number };
type UserProfile = { name: string; role: Role; avatarUrl: string | null };
type PageResponse = {
	data: User[];
	meta: { page: number; limit: number; total: number; pageCount: number };
	stats: UserStats;
};
type UserForm = {
	name: string;
	email: string;
	phone: string;
	password?: string;
	role: Role;
	status?: Status;
};

const roleLabels: Record<Role, string> = {
	ADMIN: "Quản trị viên",
	LIBRARIAN: "Nhân viên",
	USER: "Khách hàng",
};
const statusLabels: Record<Status, string> = {
	ACTIVE: "Hoạt động",
	LOCKED: "Bị khóa",
};
const formatDate = (value: string) => new Date(value).toLocaleString("vi-VN", {
	day: "2-digit",
	month: "2-digit",
	year: "numeric",
	hour: "2-digit",
	minute: "2-digit",
});
const formatCount = (value: number) => value.toLocaleString("vi-VN");
const initials = (name: string) => name.trim().split(/\s+/).slice(-2).map((part) => part[0]).join("").toUpperCase();

export default function UsersPage() {
	const router = useRouter();
	const [form] = Form.useForm<UserForm>();
	const [users, setUsers] = useState<User[]>([]);
	const [stats, setStats] = useState<UserStats>({ total: 0, active: 0, locked: 0, newThisMonth: 0 });
	const [profile, setProfile] = useState<UserProfile | null>(null);
	const [searchInput, setSearchInput] = useState("");
	const [search, setSearch] = useState("");
	const [role, setRole] = useState<Role | "ALL">("ALL");
	const [status, setStatus] = useState<Status | "ALL">("ALL");
	const [joinedWithin, setJoinedWithin] = useState("all");
	const [page, setPage] = useState(1);
	const [pageSize, setPageSize] = useState(10);
	const [total, setTotal] = useState(0);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [refreshKey, setRefreshKey] = useState(0);
	const [modalMode, setModalMode] = useState<"create" | "edit" | "view" | null>(null);
	const [selectedUser, setSelectedUser] = useState<User | null>(null);
	const [messageApi, contextHolder] = message.useMessage();

	useEffect(() => {
		const timeout = window.setTimeout(() => setSearch(searchInput.trim()), 300);
		return () => window.clearTimeout(timeout);
	}, [searchInput]);

	useEffect(() => {
		let cancelled = false;
		void fetch("/api/account", { cache: "no-store" }).then(async (response) => {
			if (response.status === 401 || response.status === 403) {
				router.replace("/login?next=%2Fadmin%2Fusers");
				return null;
			}
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể tải thông tin quản trị viên");
			return result as UserProfile;
		}).then((result) => {
			if (result && !cancelled) setProfile(result);
		}).catch((error: unknown) => {
			if (!cancelled) messageApi.error(error instanceof Error ? error.message : "Không thể tải thông tin quản trị viên");
		});
		return () => { cancelled = true; };
	}, [messageApi, router]);

	const load = useCallback(async () => {
		setLoading(true);
		const params = new URLSearchParams({
			page: String(page),
			limit: String(pageSize),
			joinedWithin,
		});
		if (search) params.set("q", search);
		if (role !== "ALL") params.set("role", role);
		if (status !== "ALL") params.set("status", status);
		try {
			const response = await fetch(`/api/admin/users?${params}`, { cache: "no-store" });
			const result = await response.json() as PageResponse & { message?: string };
			if (response.status === 401 || response.status === 403) {
				router.replace("/login?next=%2Fadmin%2Fusers");
				return;
			}
			if (!response.ok) throw new Error(result.message ?? "Không thể tải danh sách tài khoản");
			setUsers(result.data);
			setStats(result.stats);
			setTotal(result.meta.total);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải danh sách tài khoản");
		} finally {
			setLoading(false);
		}
	}, [joinedWithin, messageApi, page, pageSize, role, router, search, status]);

	useEffect(() => { void load(); }, [load, refreshKey]);

	const changeFilters = (change: () => void) => {
		setPage(1);
		change();
	};

	const update = async (user: User, changes: { role?: Role; status?: Status }) => {
		try {
			const response = await fetch("/api/admin/users", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ id: user.id, ...changes }),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể cập nhật tài khoản");
			messageApi.success(changes.status ? `Đã ${changes.status === "LOCKED" ? "khóa" : "mở khóa"} tài khoản` : "Đã cập nhật vai trò");
			setRefreshKey((current) => current + 1);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể cập nhật tài khoản");
		}
	};

	const openCreate = () => {
		form.resetFields();
		form.setFieldsValue({ role: "USER" });
		setSelectedUser(null);
		setModalMode("create");
	};

	const openEdit = (user: User) => {
		form.setFieldsValue({ name: user.name, email: user.email, phone: user.phone, role: user.role, status: user.status });
		setSelectedUser(user);
		setModalMode("edit");
	};

	const submitForm = async (values: UserForm) => {
		setSaving(true);
		try {
			let response: Response;
			if (modalMode === "create") {
				response = await fetch("/api/admin/users", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(values),
				});
			} else {
				if (!selectedUser) throw new Error("Không tìm thấy tài khoản cần cập nhật");
				const changes: { id: string; name: string; email: string; phone: string; role?: Role; status?: Status } = {
					id: selectedUser.id,
					name: values.name,
					email: values.email,
					phone: values.phone,
				};
				if (values.role !== selectedUser.role) changes.role = values.role;
				if (values.status !== selectedUser.status) changes.status = values.status;
				response = await fetch("/api/admin/users", {
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(changes),
				});
			}
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể lưu tài khoản");
			messageApi.success(modalMode === "create" ? "Đã thêm người dùng" : "Đã cập nhật tài khoản");
			setModalMode(null);
			setSelectedUser(null);
			form.resetFields();
			if (page !== 1) setPage(1);
			setRefreshKey((current) => current + 1);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể lưu tài khoản");
		} finally {
			setSaving(false);
		}
	};

	const resetFilters = () => {
		setSearchInput("");
		setSearch("");
		setRole("ALL");
		setStatus("ALL");
		setJoinedWithin("all");
		setPage(1);
	};

	const columns: ColumnsType<User> = [
		{
			title: "Người dùng",
			key: "user",
			width: 225,
			render: (_value, user) => <div className={styles.userCell}>
				<Avatar src={user.avatarUrl || undefined} className={styles.avatar}>{initials(user.name)}</Avatar>
				<div className={styles.userIdentity}>
					<strong>{user.name}</strong>
					<span>{user.email}</span>
				</div>
			</div>,
		},
		{ title: "Số điện thoại", dataIndex: "phone", width: 140, render: (value: string) => value || "Chưa cập nhật" },
		{
			title: "Vai trò",
			dataIndex: "role",
			width: 140,
			render: (value: Role) => <Tag className={`${styles.roleTag} ${styles[`role${value}`]}`}>
				{value === "ADMIN" ? <SafetyCertificateOutlined /> : value === "LIBRARIAN" ? <ReadOutlined /> : <UserOutlined />}
				{roleLabels[value]}
			</Tag>,
		},
		{
			title: "Trạng thái",
			dataIndex: "status",
			width: 125,
			render: (value: Status) => <Tag className={`${styles.statusTag} ${value === "ACTIVE" ? styles.activeTag : styles.lockedTag}`}>
				<span className={styles.statusDot} />{statusLabels[value]}
			</Tag>,
		},
		{ title: "Ngày tham gia", dataIndex: "createdAt", width: 160, render: (value: string) => formatDate(value) },
		{
			title: "Hoạt động",
			key: "activity",
			width: 140,
			render: (_value, user) => <span className={styles.activityCell}>
				{formatCount(user._count.orders)} đơn · {formatCount(user._count.rentals)} lượt thuê
			</span>,
		},
		{
			title: "Thao tác",
			key: "actions",
			width: 142,
			align: "right",
			render: (_value, user) => <Space size={6} className={styles.actions}>
				<Tooltip title="Xem chi tiết">
					<Button aria-label={`Xem ${user.name}`} className={styles.actionButton} icon={<EyeOutlined />} onClick={() => { setSelectedUser(user); setModalMode("view"); }} />
				</Tooltip>
				<Tooltip title="Chỉnh sửa">
					<Button aria-label={`Chỉnh sửa ${user.name}`} className={styles.actionButton} icon={<EditOutlined />} onClick={() => openEdit(user)} />
				</Tooltip>
				<Dropdown
					trigger={["click"]}
					menu={{
						items: [{ key: "toggle-status", label: user.status === "ACTIVE" ? "Khóa tài khoản" : "Mở khóa tài khoản", danger: user.status === "ACTIVE" }],
						onClick: () => Modal.confirm({
							title: `${user.status === "ACTIVE" ? "Khóa" : "Mở khóa"} tài khoản ${user.name}?`,
							content: user.status === "ACTIVE"
								? "Người dùng sẽ bị đăng xuất và không thể đăng nhập cho đến khi được mở khóa."
								: "Người dùng có thể đăng nhập lại sau khi tài khoản được mở khóa.",
							okText: user.status === "ACTIVE" ? "Khóa tài khoản" : "Mở khóa",
							cancelText: "Hủy",
							okButtonProps: { danger: user.status === "ACTIVE" },
							onOk: () => update(user, { status: user.status === "ACTIVE" ? "LOCKED" : "ACTIVE" }),
						}),
					}}
				>
					<Button aria-label={`Thao tác khác với ${user.name}`} className={styles.actionButton} icon={<MoreOutlined />} />
				</Dropdown>
			</Space>,
		},
	];

	return <div className={styles.dashboard}>
		{contextHolder}
		<aside className={styles.sidebar}>
			<Link href="/admin" className={styles.brand}>
				<span className={styles.brandIcon}><ReadOutlined /></span>
				<span><strong>BookNest</strong><small>Quản trị hệ thống</small></span>
			</Link>
			<nav className={styles.navigation} aria-label="Điều hướng quản trị">
				<Link href="/admin" className={styles.navItem}><DashboardOutlined /><span>Tổng quan</span></Link>
				<Link href="/admin/books" className={styles.navItem}><BookOutlined /><span>Quản lý sách</span></Link>
				<Link href="/staff/orders" className={styles.navItem}><ShoppingCartOutlined /><span>Quản lý đơn hàng</span></Link>
				<Link href="/staff/loans" className={styles.navItem}><CalendarOutlined /><span>Quản lý thuê sách</span></Link>
				<Link href="/admin/users" className={`${styles.navItem} ${styles.navActive}`}><TeamOutlined /><span>Quản lý người dùng</span></Link>
				<Link href="/admin/reservations" className={styles.navItem}><FileTextOutlined /><span>Quản lý đặt trước</span></Link>
				<Link href="/admin" className={styles.navItem}><BarChartOutlined /><span>Báo cáo thống kê</span></Link>
				<Link href="/admin/security" className={styles.navItem}><SettingOutlined /><span>Trung tâm bảo mật</span></Link>
				<Link href="/admin/audit-logs" className={styles.navItem}><SafetyCertificateOutlined /><span>Nhật ký hoạt động</span></Link>
			</nav>
			<Link href="/admin/security" className={styles.supportCard}>
				<span className={styles.supportIcon}><SafetyCertificateOutlined /></span>
				<strong>Trung tâm bảo mật</strong>
				<span>Theo dõi cảnh báo và hoạt động quản trị.</span>
				<span className={styles.supportLink}>Mở trung tâm <span aria-hidden="true">→</span></span>
			</Link>
		</aside>

		<div className={styles.mainColumn}>
			<header className={styles.topbar}>
				<div className={styles.topbarSearch}>
					<SearchOutlined />
					<Input
						aria-label="Tìm kiếm người dùng"
						placeholder="Tìm kiếm người dùng..."
						value={searchInput}
						onChange={(event) => {
							setSearchInput(event.target.value);
							setPage(1);
						}}
						bordered={false}
					/>
				</div>
				<div className={styles.adminProfile}>
					<Avatar src={profile?.avatarUrl || undefined} icon={!profile?.avatarUrl ? <UserOutlined /> : undefined} />
					<span><strong>{profile?.name ?? "Quản trị viên"}</strong><small>Quản trị viên</small></span>
				</div>
			</header>

			<main className={styles.content}>
				<div className={styles.breadcrumb}><Link href="/admin">Tổng quan</Link><span>/</span><strong>Quản lý người dùng</strong></div>
				<section className={styles.pageHeading}>
					<div className={styles.headingCopy}>
						<span className={styles.headingIcon}><TeamOutlined /></span>
						<div><h1>Quản lý người dùng</h1><p>Quản lý tài khoản người dùng trên hệ thống</p></div>
					</div>
					<Button type="primary" icon={<PlusOutlined />} className={styles.addButton} onClick={openCreate}>Thêm người dùng</Button>
				</section>

				<section className={styles.statsGrid} aria-label="Thống kê người dùng">
					<article className={`${styles.statCard} ${styles.statBlue}`}>
						<span className={styles.statIcon}><TeamOutlined /></span>
						<div className={styles.statCopy}><span>Tổng người dùng</span><strong>{formatCount(stats.total)}</strong></div>
						<svg className={styles.sparkline} viewBox="0 0 140 32" aria-hidden="true"><path d="M2 26 18 21 29 24 43 14 54 18 69 9 81 15 94 6 105 13 119 4 138 2" /></svg>
					</article>
					<article className={`${styles.statCard} ${styles.statGreen}`}>
						<span className={styles.statIcon}><CheckCircleFilled /></span>
						<div className={styles.statCopy}><span>Đang hoạt động</span><strong>{formatCount(stats.active)}</strong></div>
						<svg className={styles.sparkline} viewBox="0 0 140 32" aria-hidden="true"><path d="M2 24 17 20 29 22 42 13 54 17 67 11 80 14 94 7 105 12 119 5 138 2" /></svg>
					</article>
					<article className={`${styles.statCard} ${styles.statRed}`}>
						<span className={styles.statIcon}><LockFilled /></span>
						<div className={styles.statCopy}><span>Bị khóa</span><strong>{formatCount(stats.locked)}</strong></div>
						<svg className={styles.sparkline} viewBox="0 0 140 32" aria-hidden="true"><path d="M2 27 16 24 29 18 42 21 55 13 68 16 81 8 94 12 107 7 120 8 138 3" /></svg>
					</article>
					<article className={`${styles.statCard} ${styles.statPurple}`}>
						<span className={styles.statIcon}><UserAddOutlined /></span>
						<div className={styles.statCopy}><span>Đăng ký mới (tháng này)</span><strong>{formatCount(stats.newThisMonth)}</strong></div>
						<svg className={styles.sparkline} viewBox="0 0 140 32" aria-hidden="true"><path d="M2 28 16 25 29 22 42 24 55 15 68 18 81 11 94 13 107 7 120 9 138 2" /></svg>
					</article>
				</section>

				<section className={styles.filterBar} aria-label="Bộ lọc người dùng">
					<div className={styles.filterSearch}>
						<SearchOutlined />
						<Input
							aria-label="Tìm theo tên email hoặc số điện thoại"
							placeholder="Nhập tên, email hoặc số điện thoại..."
							value={searchInput}
							onChange={(event) => {
								setSearchInput(event.target.value);
								setPage(1);
							}}
							bordered={false}
						/>
					</div>
					<Select
						aria-label="Lọc vai trò"
						value={role}
						onChange={(value: Role | "ALL") => changeFilters(() => setRole(value))}
						options={[
							{ value: "ALL", label: "Tất cả vai trò" },
							{ value: "ADMIN", label: "Quản trị viên" },
							{ value: "LIBRARIAN", label: "Nhân viên" },
							{ value: "USER", label: "Khách hàng" },
						]}
					/>
					<Select
						aria-label="Lọc trạng thái"
						value={status}
						onChange={(value: Status | "ALL") => changeFilters(() => setStatus(value))}
						options={[
							{ value: "ALL", label: "Tất cả trạng thái" },
							{ value: "ACTIVE", label: "Hoạt động" },
							{ value: "LOCKED", label: "Bị khóa" },
						]}
					/>
					<Select
						aria-label="Lọc thời gian tham gia"
						value={joinedWithin}
						onChange={(value) => changeFilters(() => setJoinedWithin(value))}
						options={[
							{ value: "all", label: <><CalendarOutlined />&nbsp; Tất cả thời gian</> },
							{ value: "30", label: "30 ngày gần đây" },
							{ value: "90", label: "90 ngày gần đây" },
							{ value: "365", label: "365 ngày gần đây" },
						]}
					/>
					<Button type="primary" icon={<FilterOutlined />} className={styles.filterButton} onClick={() => setPage(1)}>Lọc</Button>
					<Button icon={<ReloadOutlined />} className={styles.resetButton} onClick={resetFilters}>Đặt lại</Button>
				</section>

				<section className={styles.tableCard} aria-label="Danh sách người dùng">
					<Table<User>
						rowKey="id"
						columns={columns}
						dataSource={users}
						loading={loading}
						pagination={false}
						scroll={{ x: 1040 }}
						className={styles.userTable}
						locale={{ emptyText: search || role !== "ALL" || status !== "ALL" || joinedWithin !== "all" ? "Không tìm thấy người dùng phù hợp" : "Chưa có người dùng" }}
					/>
					<footer className={styles.tableFooter}>
						<span>Hiển thị {total === 0 ? 0 : (page - 1) * pageSize + 1} – {Math.min(page * pageSize, total)} trong tổng số {formatCount(total)} người dùng</span>
						<div className={styles.paginationControls}>
							<Pagination
								current={page}
								pageSize={pageSize}
								total={total}
								showSizeChanger={false}
								showLessItems
								onChange={(nextPage) => setPage(nextPage)}
								aria-label="Phân trang người dùng"
							/>
							<Select
								aria-label="Số người dùng mỗi trang"
								value={pageSize}
								onChange={(value: number) => {
									setPageSize(value);
									setPage(1);
								}}
								options={[
									{ value: 10, label: "10 / trang" },
									{ value: 20, label: "20 / trang" },
									{ value: 50, label: "50 / trang" },
								]}
								className={styles.pageSizeSelect}
							/>
						</div>
					</footer>
				</section>
			</main>
		</div>

		<Modal
			title={modalMode === "create" ? "Thêm người dùng" : modalMode === "edit" ? "Chỉnh sửa tài khoản" : "Chi tiết người dùng"}
			open={modalMode !== null}
			onCancel={() => { setModalMode(null); setSelectedUser(null); form.resetFields(); }}
			onOk={() => modalMode === "view" ? setModalMode(null) : form.submit()}
			okText={modalMode === "create" ? "Tạo tài khoản" : modalMode === "edit" ? "Lưu thay đổi" : "Đóng"}
			cancelButtonProps={{ style: { display: modalMode === "view" ? "none" : undefined } }}
			okButtonProps={{ loading: saving }}
			destroyOnClose
		>
			{modalMode === "view" && selectedUser && <div className={styles.detailPanel}>
				<div className={styles.detailHeader}>
					<Avatar size={64} src={selectedUser.avatarUrl || undefined}>{initials(selectedUser.name)}</Avatar>
					<div><h2>{selectedUser.name}</h2><span>{roleLabels[selectedUser.role]}</span></div>
				</div>
				<dl className={styles.detailList}>
					<div><dt>Email</dt><dd>{selectedUser.email}</dd></div>
					<div><dt>Số điện thoại</dt><dd>{selectedUser.phone || "Chưa cập nhật"}</dd></div>
					<div><dt>Trạng thái</dt><dd>{statusLabels[selectedUser.status]}</dd></div>
					<div><dt>Ngày tham gia</dt><dd>{formatDate(selectedUser.createdAt)}</dd></div>
					<div><dt>Đơn mua</dt><dd>{formatCount(selectedUser._count.orders)}</dd></div>
					<div><dt>Lượt thuê</dt><dd>{formatCount(selectedUser._count.rentals)}</dd></div>
				</dl>
			</div>}
			{(modalMode === "create" || modalMode === "edit") && <Form<UserForm> form={form} layout="vertical" onFinish={submitForm}>
				<Form.Item name="name" label="Họ và tên" rules={[{ required: true, min: 2, max: 80, message: "Vui lòng nhập họ tên (2–80 ký tự)" }]}>
					<Input placeholder="Nguyễn Văn A" />
				</Form.Item>
				<Form.Item name="email" label="Email" rules={[{ required: true, type: "email", max: 254, message: "Vui lòng nhập email hợp lệ" }]}>
					<Input placeholder="email@example.com" />
				</Form.Item>
				<Form.Item name="phone" label="Số điện thoại" rules={[{ required: true, min: 9, max: 20, message: "Vui lòng nhập số điện thoại hợp lệ" }]}>
					<Input placeholder="0901234567" />
				</Form.Item>
				{modalMode === "create" && <Form.Item name="password" label="Mật khẩu tạm" rules={[{ required: true, min: 8, max: 128, message: "Mật khẩu cần có từ 8 đến 128 ký tự" }]}>
					<Input.Password autoComplete="new-password" placeholder="Tối thiểu 8 ký tự" />
				</Form.Item>}
				<Form.Item name="role" label="Vai trò" rules={[{ required: true }]}>
					<Select options={[
						{ value: "USER", label: "Khách hàng" },
						{ value: "LIBRARIAN", label: "Nhân viên" },
						{ value: "ADMIN", label: "Quản trị viên" },
					]} />
				</Form.Item>
				{modalMode === "edit" && <Form.Item name="status" label="Trạng thái" rules={[{ required: true }]}>
					<Select options={[
						{ value: "ACTIVE", label: "Hoạt động" },
						{ value: "LOCKED", label: "Bị khóa" },
					]} />
				</Form.Item>}
			</Form>}
		</Modal>
	</div>;
}
