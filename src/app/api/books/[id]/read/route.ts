import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAuthorizedBookEbook } from "@/lib/ebook";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });

	const { id } = await context.params;
	const result = await getAuthorizedBookEbook(session.userId, id);
	if (result.errorStatus === 404) return NextResponse.json({ message: "Không tìm thấy sách" }, { status: 404 });
	if (result.errorStatus === 403) {
		return NextResponse.json({ message: "Bạn cần có phiếu thuê ebook còn hạn hoặc đã mua sách để đọc online" }, { status: 403 });
	}
	const book = result.book;
	if (!book || (!book.readerContent?.trim() && book.readerAssets.length === 0)) {
		return NextResponse.json({ message: "Nội dung ebook chưa được bổ sung. Vui lòng thử lại sau." }, { status: 409 });
	}

	return NextResponse.json(
		{
			book: { id: book.id, title: book.title, author: book.author },
			content: book.readerContent,
			assets: book.readerAssets.map(({ id: assetId, format, mimeType, originalFilename }) => ({
				id: assetId,
				format,
				mimeType,
				filename: originalFilename,
				src: `/api/books/${book.id}/ebook/${assetId}`,
			})),
			accessType: result.accessType,
			expiresAt: result.expiresAt,
		},
		{ headers: { "Cache-Control": "private, no-store" } },
	);
}
