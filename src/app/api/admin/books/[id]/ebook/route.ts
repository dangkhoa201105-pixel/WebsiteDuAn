import { randomUUID } from "node:crypto";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { getCloudinary } from "@/lib/cloudinary";
import { prisma } from "@/lib/prisma";
import { writeAuditLog } from "@/lib/audit";

type Context = { params: Promise<{ id: string }> };
const maxFileBytes = 20 * 1024 * 1024;
const maxTotalBytes = 50 * 1024 * 1024;
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const allowedFormats = new Set(["pdf", "jpg", "jpeg", "png", "webp"]);
const prepareSchema = z.object({
	files: z.array(z.object({
		name: z.string().trim().min(1).max(255),
		type: z.string(),
		size: z.number().int().positive().max(maxFileBytes),
	})).min(1).max(30),
});
const finalizeSchema = z.object({
	assets: z.array(z.object({
		publicId: z.string().min(1).max(300),
		filename: z.string().trim().min(1).max(255),
	})).min(1).max(30),
});

function cleanFilename(filename: string) {
	return path.basename(filename).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 255);
}

function isPdf(name: string, type: string) {
	return type === "application/pdf" && path.extname(name).toLowerCase() === ".pdf";
}

function isImage(name: string, type: string) {
	const extension = path.extname(name).toLowerCase();
	return allowedImageTypes.has(type) && (type === "image/jpeg"
		? extension === ".jpg" || extension === ".jpeg"
		: extension === `.${type.split("/")[1]}`);
}

export async function POST(request: Request, context: Context) {
	if (!await requireAdmin()) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Danh sách file không hợp lệ" }, { status: 400 });
	}
	const parsed = prepareSchema.safeParse(body);
	if (!parsed.success) return NextResponse.json({ message: "Chọn từ 1 đến 30 file PDF hoặc ảnh hợp lệ" }, { status: 400 });

	const files = parsed.data.files;
	const totalBytes = files.reduce((total, file) => total + file.size, 0);
	if (totalBytes > maxTotalBytes) {
		return NextResponse.json({ message: "Tổng dung lượng ebook tối đa là 50 MB" }, { status: 400 });
	}
	const pdfCount = files.filter((file) => isPdf(file.name, file.type)).length;
	const imageCount = files.filter((file) => isImage(file.name, file.type)).length;
	if (!((files.length === 1 && pdfCount === 1) || imageCount === files.length)) {
		return NextResponse.json({ message: "Tải lên một file PDF hoặc một bộ ảnh JPG, PNG, WebP; không trộn PDF và ảnh" }, { status: 400 });
	}

	const { id: bookId } = await context.params;
	if (!await prisma.book.findUnique({ where: { id: bookId }, select: { id: true } })) {
		return NextResponse.json({ message: "Không tìm thấy sách" }, { status: 404 });
	}

	try {
		const cloudinary = getCloudinary();
		const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
		const apiKey = process.env.CLOUDINARY_API_KEY;
		const apiSecret = process.env.CLOUDINARY_API_SECRET;
		if (!cloudName || !apiKey || !apiSecret) throw new Error("Cloudinary is not configured");

		const uploads = files.map(() => {
			const timestamp = Math.floor(Date.now() / 1000);
			const publicId = `booknest/ebooks/${bookId}/${randomUUID()}`;
			const signedParams = { public_id: publicId, timestamp, type: "authenticated" };
			return {
				...signedParams,
				signature: cloudinary.utils.api_sign_request(signedParams, apiSecret),
				apiKey,
				cloudName,
				resourceType: "image",
			};
		});
		return NextResponse.json({ uploads }, { headers: { "Cache-Control": "private, no-store" } });
	} catch (error) {
		console.error("Ebook upload signing failed:", error);
		return NextResponse.json({ message: "Dịch vụ lưu ebook chưa được cấu hình" }, { status: 503 });
	}
}

export async function PUT(request: Request, context: Context) {
	const session = await requireAdmin();
	if (!session) return NextResponse.json({ message: "Forbidden" }, { status: 403 });

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Danh sách file tải lên không hợp lệ" }, { status: 400 });
	}
	const parsed = finalizeSchema.safeParse(body);
	if (!parsed.success) return NextResponse.json({ message: "Danh sách file tải lên không hợp lệ" }, { status: 400 });

	const { id: bookId } = await context.params;
	const prefix = `booknest/ebooks/${bookId}/`;
	const publicIds = parsed.data.assets.map((asset) => asset.publicId);
	if (new Set(publicIds).size !== publicIds.length || publicIds.some((publicId) => !publicId.startsWith(prefix))) {
		return NextResponse.json({ message: "File tải lên không thuộc sách này" }, { status: 400 });
	}

	try {
		const cloudinary = getCloudinary();
		const verifiedAssets = await Promise.all(parsed.data.assets.map(async (input) => {
			const resource = await cloudinary.api.resource(input.publicId, {
				resource_type: "image",
				type: "authenticated",
			});
			const format = String(resource.format ?? "").toLowerCase();
			const bytes = Number(resource.bytes);
			if (
				resource.public_id !== input.publicId ||
				resource.resource_type !== "image" ||
				resource.type !== "authenticated" ||
				!allowedFormats.has(format) ||
				bytes <= 0 ||
				bytes > maxFileBytes
			) {
				throw new Error("Uploaded ebook asset failed validation");
			}
			const mimeType = format === "pdf"
				? "application/pdf"
				: format === "png" ? "image/png"
					: format === "webp" ? "image/webp" : "image/jpeg";
			return {
				publicId: input.publicId,
				format,
				mimeType,
				originalFilename: cleanFilename(input.filename),
				bytes,
				version: Number(resource.version),
			};
		}));
		const pdfCount = verifiedAssets.filter((asset) => asset.format === "pdf").length;
		if (!((verifiedAssets.length === 1 && pdfCount === 1) || pdfCount === 0)) {
			throw new Error("Upload one PDF or a collection of images, not both");
		}
		if (verifiedAssets.some((asset) => asset.format === "pdf") && verifiedAssets.length !== 1) {
			throw new Error("Upload one PDF or a collection of images, not both");
		}
		if (verifiedAssets.reduce((total, asset) => total + asset.bytes, 0) > maxTotalBytes) {
			throw new Error("Uploaded ebook files exceed the total size limit");
		}

		const { id } = await context.params;
		const existing = await prisma.ebookAsset.findMany({ where: { bookId: id } });
		await prisma.$transaction(async (tx) => {
			await tx.ebookAsset.deleteMany({ where: { bookId: id } });
			await tx.ebookAsset.createMany({
				data: verifiedAssets.map((asset, position) => ({
					bookId: id,
					publicId: asset.publicId,
					resourceType: "image",
					format: asset.format,
					mimeType: asset.mimeType,
					originalFilename: asset.originalFilename,
					bytes: asset.bytes,
					version: asset.version,
					position,
				})),
			});
			await tx.book.update({ where: { id }, data: { hasDigitalContent: true } });
			await writeAuditLog(tx, {
				actorId: session.userId,
				action: "book.ebook_uploaded",
				entity: "book",
				entityId: id,
				metadata: { assetCount: verifiedAssets.length, formats: [...new Set(verifiedAssets.map((asset) => asset.format))] },
			});
		});

		await Promise.all(existing.map(async (asset) => {
			try {
				await cloudinary.uploader.destroy(asset.publicId, { resource_type: asset.resourceType, type: "authenticated", invalidate: true });
			} catch (error) {
				console.error("Unable to remove replaced Cloudinary ebook asset:", { assetId: asset.id, error });
			}
		}));
		return NextResponse.json({
			assets: verifiedAssets.map((asset) => ({ filename: asset.originalFilename, format: asset.format, bytes: asset.bytes })),
		});
	} catch (error) {
		console.error("Ebook upload finalization failed:", error);
		return NextResponse.json({ message: "Không thể xác nhận file ebook. Kiểm tra Cloudinary và định dạng file." }, { status: 400 });
	}
}

export async function DELETE(request: Request, context: Context) {
	const session = await requireAdmin();
	if (!session) return NextResponse.json({ message: "Forbidden" }, { status: 403 });

	const { id: bookId } = await context.params;
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		body = undefined;
	}
	const cleanupInput = z.object({ publicIds: z.array(z.string().min(1).max(300)).min(1).max(30) }).safeParse(body);
	if (cleanupInput.success) {
		const prefix = `booknest/ebooks/${bookId}/`;
		if (cleanupInput.data.publicIds.some((publicId) => !publicId.startsWith(prefix))) {
			return NextResponse.json({ message: "File tải lên không thuộc sách này" }, { status: 400 });
		}
		try {
			const cloudinary = getCloudinary();
			const linkedAssets = await prisma.ebookAsset.findMany({
				where: { publicId: { in: cleanupInput.data.publicIds } },
				select: { publicId: true },
			});
			const linkedIds = new Set(linkedAssets.map((asset) => asset.publicId));
			const stagedIds = cleanupInput.data.publicIds.filter((publicId) => !linkedIds.has(publicId));
			await Promise.all(stagedIds.map((publicId) =>
				cloudinary.uploader.destroy(publicId, { resource_type: "image", type: "authenticated", invalidate: true }),
			));
			return NextResponse.json({ ok: true });
		} catch (error) {
			console.error("Unable to clean up staged ebook uploads:", error);
			return NextResponse.json({ message: "Không thể dọn file tải lên chưa xác nhận" }, { status: 502 });
		}
	}
	if (body !== undefined) {
		return NextResponse.json({ message: "Yêu cầu xóa ebook không hợp lệ" }, { status: 400 });
	}

	const existing = await prisma.ebookAsset.findMany({ where: { bookId } });
	if (existing.length === 0) return NextResponse.json({ ok: true });

	try {
		const cloudinary = getCloudinary();
		const results = await Promise.all(existing.map((asset) =>
			cloudinary.uploader.destroy(asset.publicId, {
				resource_type: asset.resourceType,
				type: "authenticated",
				invalidate: true,
			}),
		));
		if (results.some((result) => result.result !== "ok" && result.result !== "not found")) {
			console.error("Cloudinary did not confirm ebook asset deletion:", { bookId });
			return NextResponse.json({ message: "Cloudinary chưa xác nhận xóa file ebook; chưa cập nhật dữ liệu sách" }, { status: 502 });
		}
		await prisma.$transaction(async (tx) => {
			await tx.ebookAsset.deleteMany({ where: { bookId } });
			const book = await tx.book.findUnique({ where: { id: bookId }, select: { readerContent: true } });
			if (book) {
				await tx.book.update({
					where: { id: bookId },
					data: { hasDigitalContent: Boolean(book.readerContent?.trim()) },
				});
			}
			await writeAuditLog(tx, {
				actorId: session.userId,
				action: "book.ebook_removed",
				entity: "book",
				entityId: bookId,
				metadata: { assetCount: existing.length },
			});
		});
		return NextResponse.json({ ok: true });
	} catch (error) {
		console.error("Ebook asset deletion failed:", error);
		return NextResponse.json({ message: "Không thể xóa ebook; kiểm tra cấu hình Cloudinary" }, { status: 502 });
	}
}
