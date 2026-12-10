import { Prisma } from "@prisma/client";
import type { PaymentMethod, ShippingMethod } from "@prisma/client";
import { writeAuditLog } from "@/lib/audit";
import { aggregatePurchaseItems, hashPurchaseRequest, type PurchaseAddress } from "@/lib/commerce-requests";
import { recordInventoryMovement } from "@/lib/library";
import { prisma } from "@/lib/prisma";
import { calculateVoucherDiscount, normalizeVoucherCode } from "@/lib/vouchers";
import { recordOrderStatusHistory } from "@/lib/order-history";
import { getShippingFee } from "@/lib/delivery-pricing";
import { getCoinDiscount, getMaxRedeemableCoins } from "@/lib/booknest-coins";
import { spendCoinsForOrder } from "@/lib/coin-ledger";

type PurchaseItemInput = { bookId: string; quantity: number };
type PurchaseOrder = Prisma.OrderGetPayload<{ include: { items: true } }>;

export async function createPurchaseOrder(input: {
	userId: string;
	items: PurchaseItemInput[];
	paymentMethod: PaymentMethod;
	shippingMethod: ShippingMethod;
	address?: PurchaseAddress;
	addressId?: string | null;
	voucherCode?: string | null;
	coinsToUse?: number;
	idempotencyKey: string | null;
}) {
	const coinsToUse = input.coinsToUse ?? 0;
	const quantities = aggregatePurchaseItems(input.items);
	const addressRecord = input.addressId
		? await prisma.userAddress.findFirst({ where: { id: input.addressId, userId: input.userId } })
		: null;
	if (input.addressId && !addressRecord) throw new Error("ADDRESS_NOT_FOUND");
	const address: PurchaseAddress | null = addressRecord
		? {
			recipientName: addressRecord.recipientName,
			recipientPhone: addressRecord.recipientPhone,
			addressDetail: addressRecord.addressDetail,
			addressWard: addressRecord.addressWard,
			addressDistrict: addressRecord.addressDistrict,
			addressProvince: addressRecord.addressProvince,
			deliveryNote: addressRecord.deliveryNote,
		}
		: input.address ?? null;
	if (!address) throw new Error("ADDRESS_REQUIRED");
	const voucherCode = input.voucherCode ? normalizeVoucherCode(input.voucherCode) : null;
	const requestHash = hashPurchaseRequest(quantities, input.paymentMethod, address, input.shippingMethod, voucherCode, coinsToUse);

	if (input.idempotencyKey) {
		const previous = await prisma.order.findUnique({
			where: { idempotencyKey: input.idempotencyKey },
			include: { items: true },
		});
		if (previous) {
			if (previous.userId !== input.userId || previous.requestHash !== requestHash) {
				throw new Error("IDEMPOTENCY_CONFLICT");
			}
			return { order: previous, created: false };
		}
	}

	try {
		const order = await prisma.$transaction(async (tx) => {
			const books = await tx.book.findMany({ where: { id: { in: [...quantities.keys()] } } });
			if (books.length !== quantities.size) throw new Error("BOOK_NOT_FOUND");
			const items = books.map((book) => {
				const quantity = quantities.get(book.id) ?? 0;
				if (book.salePrice <= 0) throw new Error("BOOK_NOT_FOR_SALE");
				if (book.saleStock < quantity) throw new Error("SALE_STOCK_UNAVAILABLE");
				if (book.salePrice > 100_000_000) throw new Error("INVALID_BOOK_PRICE");
				return { book, quantity, subtotal: book.salePrice * quantity };
			});
			const total = items.reduce((sum, item) => sum + item.subtotal, 0);
			if (!Number.isSafeInteger(total) || total > 2_000_000_000) throw new Error("ORDER_TOTAL_TOO_LARGE");
			let voucher: { id: string; discountAmount: number } | null = null;
			if (voucherCode) {
				const now = new Date();
				const configuredVoucher = await tx.voucher.findUnique({ where: { code: voucherCode } });
				if (
					!configuredVoucher ||
					(configuredVoucher.issuedToUserId !== null && configuredVoucher.issuedToUserId !== input.userId) ||
					!configuredVoucher.isActive ||
					configuredVoucher.startsAt > now ||
					(configuredVoucher.expiresAt !== null && configuredVoucher.expiresAt <= now) ||
					(configuredVoucher.usageLimit !== null && configuredVoucher.usedCount >= configuredVoucher.usageLimit) ||
					total < configuredVoucher.minSubtotal
				) {
					throw new Error("VOUCHER_UNAVAILABLE");
				}
				if (await tx.voucherRedemption.findUnique({
					where: { voucherId_userId: { voucherId: configuredVoucher.id, userId: input.userId } },
					select: { id: true },
				})) throw new Error("VOUCHER_ALREADY_USED");
				const discountAmount = calculateVoucherDiscount(total, configuredVoucher);
				const reserved = await tx.voucher.updateMany({
					where: {
						id: configuredVoucher.id,
						isActive: true,
						startsAt: { lte: now },
						OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
						minSubtotal: { lte: total },
						...(configuredVoucher.usageLimit === null ? {} : { usedCount: { lt: configuredVoucher.usageLimit } }),
					},
					data: { usedCount: { increment: 1 } },
				});
				if (reserved.count !== 1) throw new Error("VOUCHER_UNAVAILABLE");
				voucher = { id: configuredVoucher.id, discountAmount };
			}
			const payableSubtotal = total - (voucher?.discountAmount ?? 0);
			const wallet = coinsToUse > 0
				? await tx.coinWallet.findUnique({ where: { userId: input.userId }, select: { balance: true } })
				: null;
			const maxRedeemableCoins = getMaxRedeemableCoins({
				balance: wallet?.balance ?? 0,
				productSubtotal: total,
				voucherDiscount: voucher?.discountAmount ?? 0,
			});
			if (coinsToUse > maxRedeemableCoins) throw new Error("COINS_UNAVAILABLE");
			const coinDiscount = getCoinDiscount(coinsToUse);
			const payableProductTotal = payableSubtotal - coinDiscount;
			const shippingFee = getShippingFee(input.shippingMethod);
			const payableTotal = payableProductTotal + shippingFee;
			if (!Number.isSafeInteger(payableTotal) || payableTotal > 2_000_000_000) {
				throw new Error("ORDER_TOTAL_TOO_LARGE");
			}

			for (const item of items) {
				const reserved = await tx.book.updateMany({
					where: { id: item.book.id, saleStock: { gte: item.quantity } },
					data: { saleStock: { decrement: item.quantity } },
				});
				if (reserved.count !== 1) throw new Error("SALE_STOCK_UNAVAILABLE");
				await recordInventoryMovement(tx, {
					bookId: item.book.id,
					actorId: input.userId,
					type: "BOOK_SALE",
					quantity: -item.quantity,
					notes: "Xuất kho bán sách",
				});
			}

			const created = await tx.order.create({
				data: {
					userId: input.userId,
					paymentMethod: input.paymentMethod,
					paymentStatus: "PENDING",
					deliveryStatus: input.paymentMethod === "CASH" ? "PREPARING" : "AWAITING_PAYMENT",
					subtotal: total,
					total: payableTotal,
					shippingFee,
					discountAmount: voucher?.discountAmount ?? 0,
					coinsSpent: coinsToUse,
					coinDiscount,
					voucherCode,
					voucherId: voucher?.id ?? null,
					recipientName: address.recipientName,
					recipientPhone: address.recipientPhone,
					addressDetail: address.addressDetail,
					addressWard: address.addressWard,
					addressDistrict: address.addressDistrict ?? null,
					addressProvince: address.addressProvince,
					deliveryNote: address.deliveryNote ?? null,
					shippingMethod: input.shippingMethod,
					addressId: addressRecord?.id ?? null,
					idempotencyKey: input.idempotencyKey,
					requestHash,
					items: {
						create: items.map(({ book, quantity, subtotal }) => ({
							bookId: book.id,
							title: book.title,
							unitPrice: book.salePrice,
							quantity,
							subtotal,
						})),
					},
				},
				include: { items: true },
			});
			await spendCoinsForOrder(tx, {
				userId: input.userId,
				orderId: created.id,
				coins: coinsToUse,
			});
			if (voucher) {
				await tx.voucherRedemption.create({
					data: {
						voucherId: voucher.id,
						userId: input.userId,
						orderId: created.id,
						discountAmount: voucher.discountAmount,
					},
				});
			}
			await recordOrderStatusHistory(tx, created, {
				actorId: input.userId,
				note: `Tạo đơn mua, đã tính phí giao hàng ${input.shippingMethod === "EXPRESS" ? "nhanh" : "tiêu chuẩn"} ${shippingFee.toLocaleString("vi-VN")}đ.`,
			});
			await writeAuditLog(tx, {
				actorId: input.userId,
				action: "order.created",
				entity: "order",
				entityId: created.id,
				metadata: {
					total: created.total,
					subtotal: created.subtotal,
					discountAmount: created.discountAmount,
					coinsSpent: created.coinsSpent,
					coinDiscount: created.coinDiscount,
					shippingFee: created.shippingFee,
					paymentMethod: created.paymentMethod,
				},
			});
			return created;
		});
		return { order, created: true };
	} catch (error) {
		if (
			(error instanceof Error && error.message === "SALE_STOCK_UNAVAILABLE") ||
			(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
		) {
			if (input.idempotencyKey) {
				const previous = await prisma.order.findUnique({
					where: { idempotencyKey: input.idempotencyKey },
					include: { items: true },
				});
				if (previous?.userId === input.userId && previous.requestHash === requestHash) {
					return { order: previous, created: false };
				}
				if (previous) throw new Error("IDEMPOTENCY_CONFLICT");
			}
			if (voucherCode && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
				const redemption = await prisma.voucherRedemption.findFirst({
					where: { userId: input.userId, voucher: { code: voucherCode } },
					select: { id: true },
				});
				if (redemption) throw new Error("VOUCHER_ALREADY_USED");
			}
		}
		throw error;
	}
}

export type { PurchaseOrder };
