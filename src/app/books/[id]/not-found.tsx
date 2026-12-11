import Link from "next/link";
import styles from "./book-details.module.css";

export default function BookNotFound() {
	return (
		<main className={styles.page}>
			<section className={styles.notFound}>
				<p className={styles.eyebrow}>KHÔNG TÌM THẤY SÁCH</p>
				<h1>Đầu sách này không tồn tại</h1>
				<p>Liên kết có thể đã thay đổi hoặc sách không còn trong danh mục.</p>
				<Link href="/#catalog">Quay lại danh sách sách</Link>
			</section>
		</main>
	);
}
