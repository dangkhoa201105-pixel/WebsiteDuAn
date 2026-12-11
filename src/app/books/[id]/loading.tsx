import styles from "./book-details.module.css";

export default function LoadingBookDetails() {
	return (
		<main className={styles.page} aria-busy="true">
			<div className={styles.loading} role="status">Đang tải thông tin sách...</div>
		</main>
	);
}
