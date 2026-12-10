"use client";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Checkbox, Form, Image, Input, InputNumber, Popconfirm, Select, Upload, message } from "antd";
import type { UploadFile } from "antd";
import { UploadOutlined } from "@ant-design/icons";
import { useRouter } from "next/navigation";

type EbookAsset = { id: string; format: string; originalFilename: string; bytes: number };
type SignedUpload = {
	public_id: string;
	timestamp: number;
	signature: string;
	apiKey: string;
	cloudName: string;
	resourceType: "image";
};

export default function BookForm({ id }: { id?: string }) {
	const router = useRouter();
	const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
	const [coverUrl, setCoverUrl] = useState("");
	const [ebookAssets, setEbookAssets] = useState<EbookAsset[]>([]);
	const [ebookFiles, setEbookFiles] = useState<UploadFile[]>([]);
	const [uploading, setUploading] = useState(false);
	const [form] = Form.useForm();

	useEffect(() => {
		fetch("/api/admin/categories").then((response) => response.ok && response.json()).then((data) => data && setCategories(data));
		if (id) fetch(`/api/admin/books/${id}`).then((response) => {
			if (!response.ok) throw new Error("Không thể tải thông tin sách");
			return response.json();
		}).then((book) => {
			form.setFieldsValue(book);
			setCoverUrl(book.coverUrl ?? "");
			setEbookAssets(book.readerAssets ?? []);
		}).catch((error: Error) => message.error(error.message));
	}, [id, form]);

	const uploadEbookFiles = async (bookId: string, files: File[]) => {
		const endpoint = `/api/admin/books/${bookId}/ebook`;
		const prepareResponse = await fetch(endpoint, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ files: files.map(({ name, type, size }) => ({ name, type, size })) }),
		});
		const prepared = await prepareResponse.json();
		if (!prepareResponse.ok) throw new Error(prepared.message ?? "Không thể chuẩn bị tải ebook");

		const publicIds: string[] = [];
		try {
			const assets: { publicId: string; filename: string }[] = [];
			for (const [index, file] of files.entries()) {
				const signed: SignedUpload = prepared.uploads[index];
				const body = new FormData();
				body.append("file", file);
				body.append("api_key", signed.apiKey);
				body.append("timestamp", String(signed.timestamp));
				body.append("public_id", signed.public_id);
				body.append("type", "authenticated");
				body.append("signature", signed.signature);
				const response = await fetch(`https://api.cloudinary.com/v1_1/${signed.cloudName}/${signed.resourceType}/upload`, {
					method: "POST",
					body,
				});
				const result = await response.json();
				if (!response.ok || result.public_id !== signed.public_id) {
					throw new Error(result.error?.message ?? `Không tải được ${file.name}`);
				}
				publicIds.push(signed.public_id);
				assets.push({ publicId: signed.public_id, filename: file.name });
			}

			const finalizeResponse = await fetch(endpoint, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ assets }),
			});
			const finalized = await finalizeResponse.json();
			if (!finalizeResponse.ok) throw new Error(finalized.message ?? "Không thể lưu nội dung ebook");
		} catch (error) {
			if (publicIds.length) {
				const cleanup = await fetch(endpoint, {
					method: "DELETE",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ publicIds }),
				});
				if (!cleanup.ok) message.error("Không dọn được một số file tải lên chưa hoàn tất; vui lòng kiểm tra Cloudinary.");
			}
			throw error;
		}
	};

	const submit = async (values: Record<string, unknown>) => {
		setUploading(true);
		try {
			const response = await fetch(id ? `/api/admin/books/${id}` : "/api/admin/books", {
				method: id ? "PATCH" : "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(values),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Dữ liệu chưa hợp lệ");
			const bookId = id ?? result.id;
			const files = ebookFiles.flatMap(({ originFileObj }) => originFileObj ? [originFileObj] : []);
			if (files.length) await uploadEbookFiles(bookId, files);
			message.success(id ? "Đã cập nhật sách" : "Đã thêm sách");
			router.push("/admin/books");
		} catch (error) {
			message.error(error instanceof Error ? error.message : "Không thể lưu sách");
		} finally {
			setUploading(false);
		}
	};

	const removeEbook = async () => {
		if (!id) return;
		try {
			const response = await fetch(`/api/admin/books/${id}/ebook`, { method: "DELETE" });
			const result = await response.json();
			if (!response.ok) {
				message.error(result.message ?? "Không thể xóa ebook");
				return;
			}
			setEbookAssets([]);
			message.success("Đã xóa nội dung file ebook");
		} catch {
			message.error("Không thể kết nối đến máy chủ");
		}
	};

	return (
		<Card title={id ? "Chỉnh sửa sách" : "Thêm sách mới"} style={{ maxWidth: 720, margin: "45px auto" }}>
			<Form form={form} layout="vertical" onFinish={submit} initialValues={{ featured: false, stock: 1, pricePerDay: 10000, salePrice: 0, saleStock: 0 }}>
				<Form.Item name="title" label="Tên sách" rules={[{ required: true }]}><Input /></Form.Item>
				<Form.Item name="author" label="Tác giả" rules={[{ required: true }]}><Input /></Form.Item>
				<Form.Item name="description" label="Giới thiệu / mô tả" rules={[{ required: true }]}><Input.TextArea rows={4} /></Form.Item>
				<Alert
					type="info"
					showIcon
					style={{ marginBottom: 16 }}
					message="Nội dung đọc online"
					description="Chỉ nhập nội dung bạn sở hữu hoặc được cấp phép. Nội dung chỉ được trả về cho độc giả có phiếu mượn còn hạn hoặc đã mua sách; để trống nếu ebook chưa sẵn sàng."
				/>
				<Form.Item name="readerContent" label="Nội dung ebook (văn bản thuần, tối đa 500.000 ký tự)">
					<Input.TextArea rows={14} maxLength={500_000} showCount />
				</Form.Item>
				<Alert
					type="info"
					showIcon
					style={{ marginBottom: 16 }}
					message="Tải ebook PDF hoặc ảnh trang"
					description="Tải một file PDF hoặc tối đa 30 ảnh JPG, PNG, WebP (không trộn định dạng). Mỗi file tối đa 20 MB, tổng tối đa 50 MB. File mới sẽ thay bộ file cũ sau khi tải thành công."
				/>
				{ebookAssets.length > 0 && <Card
					size="small"
					title="Ebook đang lưu"
					style={{ marginBottom: 16 }}
					extra={<Popconfirm title="Xóa toàn bộ file ebook?" onConfirm={() => void removeEbook()}>
						<Button danger>Xóa ebook</Button>
					</Popconfirm>}
				>
					{ebookAssets.map((asset) => (
						<div key={asset.id}>{asset.originalFilename} ({asset.format.toUpperCase()}, {(asset.bytes / 1024 / 1024).toFixed(1)} MB)</div>
					))}
				</Card>}
				<Upload
					accept=".pdf,.jpg,.jpeg,.png,.webp"
					multiple
					maxCount={30}
					fileList={ebookFiles}
					beforeUpload={(file, fileList) => {
						const selected = [...ebookFiles, ...fileList].filter((item, index, files) =>
							files.findIndex((candidate) => candidate.uid === item.uid) === index,
						);
						const selectedFiles = selected.flatMap((item) => {
							if (item instanceof File) return [item];
							return item.originFileObj ? [item.originFileObj] : [];
						});
						const pdfs = selectedFiles.filter((item) => item.type === "application/pdf");
						const validImages = selectedFiles.every((item) =>
							(item.type === "application/pdf" && item.name.toLowerCase().endsWith(".pdf")) ||
							(["image/jpeg", "image/png", "image/webp"].includes(item.type) &&
								(item.type === "image/jpeg"
									? [".jpg", ".jpeg"].some((extension) => item.name.toLowerCase().endsWith(extension))
									: item.name.toLowerCase().endsWith(`.${item.type.split("/")[1]}`))),
						);
						if (selected.length > 30 || selectedFiles.length !== selected.length ||
							selectedFiles.some((item) => item.size > 20 * 1024 * 1024) ||
							selectedFiles.reduce((sum, item) => sum + item.size, 0) > 50 * 1024 * 1024) {
							message.error("Mỗi file tối đa 20 MB, tổng dung lượng tối đa 50 MB");
							return Upload.LIST_IGNORE;
						}
						if (!validImages || (pdfs.length > 0 && !(selected.length === 1 && pdfs.length === 1))) {
							message.error("Chọn một file PDF hoặc chỉ chọn ảnh JPG, PNG, WebP");
							return Upload.LIST_IGNORE;
						}
						setEbookFiles(selected.map((item) => ({ ...item, status: "done" })));
						return false;
					}}
					onRemove={(file) => setEbookFiles((current) => current.filter((item) => item.uid !== file.uid))}
				>
					<Button icon={<UploadOutlined />}>Chọn PDF hoặc ảnh trang</Button>
				</Upload>
				{ebookFiles.length > 0 && (
					<Button type="link" onClick={() => setEbookFiles([])}>Bỏ danh sách file mới chọn</Button>
				)}
				<Form.Item name="coverUrl" label="URL hình ảnh bìa"><Input placeholder="https://...jpg" onChange={(event) => setCoverUrl(event.target.value)} /></Form.Item>
				{coverUrl && <Image alt="Xem trước ảnh bìa" width={150} height={210} style={{ objectFit: "cover", marginBottom: 16 }} src={coverUrl} preview />}
				<Form.Item name="pricePerDay" label="Giá thuê mỗi ngày" rules={[{ required: true }]}><InputNumber min={1} style={{ width: "100%" }} /></Form.Item>
				<Form.Item name="stock" label="Tổng số bản dành cho thư viện" rules={[{ required: true }]}><InputNumber min={0} style={{ width: "100%" }} /></Form.Item>
				<Form.Item name="salePrice" label="Giá bán (0 = không bán)" rules={[{ required: true }]}><InputNumber min={0} style={{ width: "100%" }} /></Form.Item>
				<Form.Item name="saleStock" label="Số lượng tồn kho bán" rules={[{ required: true }]}><InputNumber min={0} style={{ width: "100%" }} /></Form.Item>
				<Form.Item name="categoryId" label="Danh mục" rules={[{ required: true }]}><Select options={categories.map((category) => ({ value: category.id, label: category.name }))} /></Form.Item>
				<Form.Item name="featured" valuePropName="checked"><Checkbox>Đưa vào sách nổi bật</Checkbox></Form.Item>
				<Button type="primary" htmlType="submit" loading={uploading} block>{id ? "LƯU THAY ĐỔI" : "THÊM SÁCH"}</Button>
			</Form>
		</Card>
	);
}
