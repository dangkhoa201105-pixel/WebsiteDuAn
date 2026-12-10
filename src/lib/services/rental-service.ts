import { Prisma } from "@prisma/client";
import type { PaymentMethod, RentalMode } from "@prisma/client";
import { writeAuditLog } from "@/lib/audit";
import { hashRentalRequest } from "@/lib/commerce-requests";
import { recordInventoryMovement, refreshBookInventory, takeAvailableCopy } from "@/lib/library";
import { prisma } from "@/lib/prisma";
import { getRentalQuote } from "@/lib/rental-pricing";

type RentalItemInput = { bookId: string; days: number };

export async function createRentalBatch(input: {
	userId: string;
	items: RentalItemInput[];
	rentalMode: RentalMode;
	paymentMethod: PaymentMethod;
	idempotencyKey: string | null;
}) {
	if (new Set(input.items.map((item) => item.bookId)).size !== input.items.length) {
		throw new Error("DUPLICATE_RENTAL_BOOK");
	}
	const requestHash = hashRentalRequest(input.items, input.rentalMode, input.paymentMethod);

	if (input.idempotencyKey) {
		const previous = await prisma.loanRequest.findUnique({
			where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: input.idempotencyKey } },
			include: {
				rentals: {
					include: { book: { select: { id: true, title: true, author: true, coverUrl: true } } },
					orderBy: { bookId: "asc" },
				},
			},
		});
		if (previous) {
			if (previous.requestHash !== requestHash || previous.rentals.length !== input.items.length) {
				throw new Error("IDEMPOTENCY_CONFLICT");
			}
			return { rentals: previous.rentals, loanRequest: previous, created: false };
		}
	}

	try {
		const result = await prisma.$transaction(async (tx) => {
			const loanRequest = input.idempotencyKey
				? await tx.loanRequest.create({
					data: {
						userId: input.userId,
						idempotencyKey: input.idempotencyKey,
						requestHash,
						paymentMethod: input.paymentMethod,
						paymentStatus: ["PAYOS", "PAYOS_SANDBOX", "SEPAY", "SEPAY_TEST"].includes(input.paymentMethod)
							? "PENDING"
							: input.rentalMode === "ONLINE" ? "PAID" : "PENDING",
					},
				})
				: null;
			const bookIds = input.items.map((item) => item.bookId);
			const books = await tx.book.findMany({ where: { id: { in: bookIds } } });
			if (books.length !== bookIds.length) throw new Error("BOOK_NOT_FOUND");
			const createdRentals: Array<Awaited<ReturnType<typeof tx.rental.create>>> = [];
			for (const item of input.items) {
				const book = books.find((candidate) => candidate.id === item.bookId);
				if (!book) throw new Error("BOOK_NOT_FOUND");
				if (book.salePrice <= 0) throw new Error("BOOK_PRICE_UNAVAILABLE");
				if (input.rentalMode === "ONLINE" && !book.hasDigitalContent) {
					throw new Error("DIGITAL_CONTENT_UNAVAILABLE");
				}
				const copy = input.rentalMode === "OFFLINE" ? await takeAvailableCopy(tx, book.id, "RESERVED") : null;
				if (input.rentalMode === "OFFLINE" && !copy) throw new Error("BOOK_UNAVAILABLE");
				if (input.rentalMode === "OFFLINE") {
					const waitingReservations = await tx.reservation.count({
						where: { bookId: book.id, status: "WAITING" },
					});
					if (waitingReservations > 0) throw new Error("BOOK_HAS_WAITING_RESERVATIONS");
				}
				const quote = getRentalQuote(book.salePrice, input.rentalMode, item.days);
				const startDate = new Date();
				const dueDate = new Date(startDate.getTime() + item.days * 24 * 60 * 60 * 1000);
				const pendingHandover = input.rentalMode === "OFFLINE";
				const pendingPayment = input.rentalMode === "ONLINE" &&
					["PAYOS", "PAYOS_SANDBOX", "SEPAY", "SEPAY_TEST"].includes(input.paymentMethod);
				const awaitingStart = pendingHandover || pendingPayment;
				const rental = await tx.rental.create({
					data: {
						userId: input.userId,
						bookId: book.id,
						rentalMode: input.rentalMode,
						startDate,
						dueDate,
						days: item.days,
						total: quote.rentalFee,
						amountPaid: awaitingStart ? 0 : quote.amountDue,
						refundableDeposit: quote.refundableDeposit,
						paidAt: awaitingStart ? null : startDate,
						...(copy ? { copyId: copy.id } : {}),
						loanRequestId: loanRequest?.id,
						status: awaitingStart ? "PENDING" : "ACTIVE",
					},
					include: { book: { select: { id: true, title: true, author: true, coverUrl: true } } },
				});
				createdRentals.push(rental);
				if (copy) {
					await recordInventoryMovement(tx, {
						bookId: book.id,
						copyId: copy.id,
						actorId: input.userId,
						type: "RESERVED",
						quantity: 1,
					});
					await refreshBookInventory(tx, book.id);
				}
				await writeAuditLog(tx, {
					actorId: input.userId,
					action: "loan.created",
					entity: "rental",
					entityId: rental.id,
					metadata: {
						rentalMode: input.rentalMode,
						paymentMethod: input.paymentMethod,
						rentalFee: quote.rentalFee,
						amountPaid: awaitingStart ? 0 : quote.amountDue,
						refundableDeposit: quote.refundableDeposit,
						status: awaitingStart ? "PENDING" : "ACTIVE",
					},
				});
			}
			return { rentals: createdRentals, loanRequest };
		});
		return { ...result, created: true };
	} catch (error) {
		if (
			input.idempotencyKey &&
			((error instanceof Error && error.message === "BOOK_UNAVAILABLE") ||
				(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"))
		) {
			const previous = await prisma.loanRequest.findUnique({
				where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: input.idempotencyKey } },
				include: {
					rentals: {
						include: { book: { select: { id: true, title: true, author: true, coverUrl: true } } },
						orderBy: { bookId: "asc" },
					},
				},
			});
			if (previous?.requestHash === requestHash && previous.rentals.length === input.items.length) {
				return { rentals: previous.rentals, loanRequest: previous, created: false };
			}
			if (previous) throw new Error("IDEMPOTENCY_CONFLICT");
		}
		throw error;
	}
}
