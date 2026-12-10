import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAuthorizedBookEbook } from "@/lib/ebook";
import { getCloudinary } from "@/lib/cloudinary";

type Context = { params: Promise<{ id: string; assetId: string }> };

export const runtime = "nodejs";

export async function GET(_: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });

	const { id, assetId } = await context.params;
	const result = await getAuthorizedBookEbook(session.userId, id);
	if (result.errorStatus === 404) return NextResponse.json({ message: "Không tìm thấy sách" }, { status: 404 });
	if (result.errorStatus === 403) return NextResponse.json({ message: "Bạn không có quyền đọc sách này" }, { status: 403 });

	const asset = result.book?.readerAssets.find((item) => item.id === assetId);
	if (!asset) return NextResponse.json({ message: "Không tìm thấy nội dung ebook" }, { status: 404 });

	try {
		const cloudinary = getCloudinary();
		const signedUrl = cloudinary.url(asset.publicId, {
			resource_type: asset.resourceType,
			type: "authenticated",
			format: asset.format,
			version: asset.version,
			sign_url: true,
			secure: true,
			analytics: false,
		});
		const upstream = await fetch(signedUrl, { cache: "no-store" });
		if (!upstream.ok || !upstream.body) {
			console.error("Cloudinary ebook delivery failed:", { status: upstream.status, assetId });
			return NextResponse.json({ message: "Không thể tải nội dung ebook" }, { status: 502 });
		}

		return new Response(upstream.body, {
			headers: {
				"Content-Type": asset.mimeType,
				"Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(asset.originalFilename)}`,
				"Cache-Control": "private, no-store",
				"X-Content-Type-Options": "nosniff",
				"Referrer-Policy": "no-referrer",
			},
		});
	} catch (error) {
		console.error("Cloudinary ebook delivery failed:", {
			assetId,
			errorName: error instanceof Error ? error.name : "UnknownError",
		});
		return NextResponse.json({ message: "Không thể tải nội dung ebook" }, { status: 502 });
	}
}
