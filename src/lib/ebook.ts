import { prisma } from "@/lib/prisma";
import { hasActiveRentalReadingAccess, hasPermanentPurchaseReadingAccess } from "@/lib/reading-access";

export async function getAuthorizedBookEbook(userId: string, bookId: string, now = new Date()) {
	const [book, rental, purchase] = await Promise.all([
		prisma.book.findUnique({
			where: { id: bookId },
			select: {
				id: true,
				title: true,
				author: true,
				readerContent: true,
				hasDigitalContent: true,
				readerAssets: {
					orderBy: { position: "asc" },
					select: {
						id: true,
						format: true,
						mimeType: true,
						originalFilename: true,
						publicId: true,
						resourceType: true,
						version: true,
					},
				},
			},
		}),
		prisma.rental.findFirst({
			where: {
				userId,
				bookId,
				rentalMode: "ONLINE",
				status: "ACTIVE",
				returnedAt: null,
				dueDate: { gt: now },
			},
			select: { rentalMode: true, status: true, returnedAt: true, dueDate: true },
			orderBy: { dueDate: "desc" },
		}),
		prisma.order.findFirst({
			where: {
				userId,
				status: "CONFIRMED",
				paymentStatus: "PAID",
				items: { some: { bookId } },
			},
			select: { status: true, paymentStatus: true },
		}),
	]);

	if (!book) return { book: null, accessType: null, expiresAt: null, errorStatus: 404 as const };

	const hasRentalAccess = hasActiveRentalReadingAccess(rental, now);
	const hasPurchaseAccess = hasPermanentPurchaseReadingAccess(purchase);
	if (!hasRentalAccess && !hasPurchaseAccess) {
		return { book, accessType: null, expiresAt: null, errorStatus: 403 as const };
	}

	return {
		book,
		accessType: hasPurchaseAccess ? "PURCHASE" as const : "RENTAL" as const,
		expiresAt: hasPurchaseAccess ? null : rental?.dueDate.toISOString() ?? null,
		errorStatus: null,
	};
}
