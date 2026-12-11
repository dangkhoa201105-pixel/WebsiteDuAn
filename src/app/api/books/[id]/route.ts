import { NextResponse } from "next/server";
import { findBookByIdentifier, findRelatedBooks } from "@/lib/book-details";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
	const { id } = await context.params;
	const book = await findBookByIdentifier(id);
	if (!book) return NextResponse.json({ message: "Không tìm thấy sách" }, { status: 404 });
	const relatedBooks = await findRelatedBooks(book);
	return NextResponse.json({ ...book, relatedBooks }, { headers: { "Cache-Control": "no-store" } });
}
