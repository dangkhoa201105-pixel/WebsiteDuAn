import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { test } from "node:test";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("library jobs expire a ready hold, promote its queue, and create overdue reminders", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const { runScheduledLibraryJobs } = await import("../src/lib/scheduled-jobs");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const now = new Date();
	const category = await prisma.category.create({
		data: { name: `Integration ${suffix}`, slug: `integration-${suffix}` },
	});
	const [user, waitingUser] = await Promise.all([0, 1].map((index) => prisma.user.create({
		data: {
			name: "Integration Test",
			email: `integration-${suffix}-${index}@example.test`,
			passwordHash: "unused",
		},
	})));
	const book = await prisma.book.create({
		data: {
			title: "Integration Fixture",
			slug: `integration-${suffix}`,
			author: "Test",
			description: "Disposable integration test data",
			pricePerDay: 1000,
			categoryId: category.id,
		},
	});
	try {
		const [heldCopy, loanCopy] = await Promise.all([
			prisma.bookCopy.create({ data: { bookId: book.id, barcode: `T-${suffix}-1`, status: "RESERVED" } }),
			prisma.bookCopy.create({ data: { bookId: book.id, barcode: `T-${suffix}-2`, status: "ON_LOAN", condition: "ON_LOAN" } }),
		]);
		const readyReservation = await prisma.reservation.create({
			data: { userId: user.id, bookId: book.id, copyId: heldCopy.id, status: "READY", readyUntil: new Date(now.getTime() - 1000) },
		});
		const waitingReservation = await prisma.reservation.create({
			data: { userId: waitingUser.id, bookId: book.id, status: "WAITING" },
		});
		const rental = await prisma.rental.create({
			data: {
				userId: user.id,
				bookId: book.id,
				copyId: loanCopy.id,
				startDate: new Date(now.getTime() - 14 * 86_400_000),
				dueDate: new Date(now.getTime() - 86_400_000),
				days: 7,
				total: 7000,
				status: "ACTIVE",
			},
		});
		const onlineRental = await prisma.rental.create({
			data: {
				userId: user.id,
				bookId: book.id,
				rentalMode: "ONLINE",
				startDate: new Date(now.getTime() - 8 * 86_400_000),
				dueDate: new Date(now.getTime() - 86_400_000),
				days: 7,
				total: 70_000,
				amountPaid: 70_000,
				paidAt: new Date(now.getTime() - 8 * 86_400_000),
				status: "ACTIVE",
			},
		});
		const physicalRental = await prisma.rental.create({
			data: {
				userId: user.id,
				bookId: book.id,
				rentalMode: "OFFLINE",
				startDate: new Date(now.getTime() - 8 * 86_400_000),
				dueDate: new Date(now.getTime() - 86_400_000),
				days: 7,
				total: 60_000,
				amountPaid: 100_000,
				refundableDeposit: 100_000,
				paidAt: new Date(now.getTime() - 8 * 86_400_000),
				status: "ACTIVE",
			},
		});

		const jobResult = await prisma.$transaction((tx) => runScheduledLibraryJobs(tx, now));

		const [readyAfter, waitingAfter, promotedCopy, overdueNotification, onlineAfter, physicalAfter] = await Promise.all([
			prisma.reservation.findUniqueOrThrow({ where: { id: readyReservation.id } }),
			prisma.reservation.findUniqueOrThrow({ where: { id: waitingReservation.id } }),
			prisma.bookCopy.findUniqueOrThrow({ where: { id: heldCopy.id } }),
			prisma.notification.findFirst({ where: { userId: user.id, type: "OVERDUE", referenceId: rental.id } }),
			prisma.rental.findUniqueOrThrow({ where: { id: onlineRental.id } }),
			prisma.rental.findUniqueOrThrow({ where: { id: physicalRental.id } }),
		]);
		assert.equal(readyAfter.status, "EXPIRED");
		assert.equal(waitingAfter.status, "READY");
		assert.equal(waitingAfter.copyId, heldCopy.id);
		assert.equal(promotedCopy.status, "RESERVED");
		assert.ok(overdueNotification);
		assert.equal(onlineAfter.status, "EXPIRED");
		assert.ok(physicalAfter.depositForfeitedAt);
		assert.equal(jobResult.expiredOnlineRentals, 1);
		assert.equal(jobResult.forfeitedDeposits, 1);
	} finally {
		await prisma.rental.deleteMany({ where: { bookId: book.id } });
		await prisma.notification.deleteMany({ where: { userId: user.id } });
		await prisma.reservation.deleteMany({ where: { bookId: book.id } });
		await prisma.bookCopy.deleteMany({ where: { bookId: book.id } });
		await prisma.inventoryMovement.deleteMany({ where: { bookId: book.id } });
		await prisma.book.delete({ where: { id: book.id } });
		await prisma.user.deleteMany({ where: { id: { in: [user.id, waitingUser.id] } } });
		await prisma.category.delete({ where: { id: category.id } });
		await prisma.$disconnect();
	}
});

test("parallel loan claims consume separate available copies without double-claiming", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const { takeAvailableCopy } = await import("../src/lib/library");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const category = await prisma.category.create({ data: { name: `Claim ${suffix}`, slug: `claim-${suffix}` } });
	const book = await prisma.book.create({
		data: {
			title: "Claim Fixture",
			slug: `claim-${suffix}`,
			author: "Test",
			description: "Disposable concurrency test data",
			pricePerDay: 1000,
			categoryId: category.id,
		},
	});
	try {
		await prisma.bookCopy.createMany({
			data: [
				{ bookId: book.id, barcode: `C-${suffix}-1` },
				{ bookId: book.id, barcode: `C-${suffix}-2` },
			],
		});
		const results = await Promise.all([
			prisma.$transaction((tx) => takeAvailableCopy(tx, book.id)),
			prisma.$transaction((tx) => takeAvailableCopy(tx, book.id)),
		]);
		assert.equal(results.filter(Boolean).length, 2);
		assert.equal(new Set(results.map((copy) => copy?.id)).size, 2);
		assert.equal(await prisma.bookCopy.count({ where: { bookId: book.id, status: "ON_LOAN" } }), 2);
	} finally {
		await prisma.bookCopy.deleteMany({ where: { bookId: book.id } });
		await prisma.book.delete({ where: { id: book.id } });
		await prisma.category.delete({ where: { id: category.id } });
		await prisma.$disconnect();
	}
});

test("reservation service commits reservation, copy hold, audit log, and notification atomically", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const { createReservation } = await import("../src/lib/services/reservation-service");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const category = await prisma.category.create({ data: { name: `Reservation ${suffix}`, slug: `reservation-${suffix}` } });
	const user = await prisma.user.create({
		data: { name: "Reservation Test", email: `reservation-${suffix}@example.test`, passwordHash: "unused" },
	});
	const book = await prisma.book.create({
		data: {
			title: "Reservation Fixture",
			slug: `reservation-${suffix}`,
			author: "Test",
			description: "Disposable reservation-service fixture",
			pricePerDay: 1000,
			categoryId: category.id,
		},
	});
	try {
		const copy = await prisma.bookCopy.create({ data: { bookId: book.id, barcode: `R-${suffix}` } });
		const reservation = await prisma.$transaction((tx) => createReservation(tx, { userId: user.id, bookId: book.id }));
		const [persistedCopy, movement, audit, notification] = await Promise.all([
			prisma.bookCopy.findUniqueOrThrow({ where: { id: copy.id } }),
			prisma.inventoryMovement.findFirst({ where: { bookId: book.id, type: "RESERVED" } }),
			prisma.auditLog.findFirst({ where: { entityId: reservation.id, action: "reservation.created" } }),
			prisma.notification.findFirst({
				where: { userId: user.id, type: "RESERVATION_READY", referenceId: reservation.id },
			}),
		]);
		assert.equal(reservation.status, "READY");
		assert.equal(reservation.copyId, copy.id);
		assert.equal(persistedCopy.status, "RESERVED");
		assert.ok(movement);
		assert.ok(audit);
		assert.ok(notification);

		await assert.rejects(
			prisma.$transaction((tx) => createReservation(tx, { userId: user.id, bookId: book.id })),
			(error: unknown) => error instanceof Error && "code" in error && error.code === "P2002",
		);
		assert.equal(await prisma.reservation.count({ where: { userId: user.id, bookId: book.id } }), 1);
	} finally {
		await prisma.auditLog.deleteMany({ where: { actorId: user.id } });
		await prisma.inventoryMovement.deleteMany({ where: { bookId: book.id } });
		await prisma.notification.deleteMany({ where: { userId: user.id } });
		await prisma.reservation.deleteMany({ where: { bookId: book.id } });
		await prisma.bookCopy.deleteMany({ where: { bookId: book.id } });
		await prisma.book.delete({ where: { id: book.id } });
		await prisma.user.delete({ where: { id: user.id } });
		await prisma.category.delete({ where: { id: category.id } });
		await prisma.$disconnect();
	}
});

test("order status history creates one in-app notification per distinct order state", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const { recordOrderStatusHistory } = await import("../src/lib/order-history");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const user = await prisma.user.create({
		data: { name: "Order Notification Test", email: `order-notification-${suffix}@example.test`, passwordHash: "unused" },
	});
	const order = await prisma.order.create({
		data: { userId: user.id, paymentMethod: "CASH", deliveryStatus: "AWAITING_QUOTE", total: 1000 },
	});
	try {
		await prisma.$transaction((tx) => recordOrderStatusHistory(tx, order, { note: "Created" }));
		await prisma.$transaction((tx) => recordOrderStatusHistory(tx, order, { note: "Repeated state" }));
		assert.equal(await prisma.notification.count({ where: { userId: user.id, type: "ORDER_STATUS" } }), 1);

		const updated = await prisma.order.update({ where: { id: order.id }, data: { deliveryStatus: "PREPARING" } });
		await prisma.$transaction((tx) => recordOrderStatusHistory(tx, updated, { note: "Quoted" }));
		const notifications = await prisma.notification.findMany({
			where: { userId: user.id, type: "ORDER_STATUS" },
			orderBy: { createdAt: "asc" },
		});
		assert.equal(notifications.length, 2);
		assert.equal(notifications[0].title, "Đơn mua đang chờ báo phí giao hàng");
		assert.equal(notifications[1].title, "Đơn mua đang được chuẩn bị");
		assert.notEqual(notifications[0].referenceId, notifications[1].referenceId);
	} finally {
		await prisma.order.delete({ where: { id: order.id } });
		await prisma.user.delete({ where: { id: user.id } });
		await prisma.$disconnect();
	}
});

test("online PayOS rentals activate only after a full, idempotent payment", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const { applyPayosRentalPayment, createPayosRentalOrderCode } = await import("../src/lib/payos-rentals");
	const { createRentalBatch } = await import("../src/lib/services/rental-service");
	const { hasActiveRentalReadingAccess } = await import("../src/lib/reading-access");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const user = await prisma.user.create({
		data: { name: "PayOS Rental Test", email: `payos-rental-${suffix}@example.test`, passwordHash: "unused" },
	});
	const category = await prisma.category.create({ data: { name: `PayOS Rental ${suffix}`, slug: `payos-rental-${suffix}` } });
	const book = await prisma.book.create({
		data: {
			title: "PayOS Rental Fixture",
			slug: `payos-rental-${suffix}`,
			author: "Test",
			description: "Disposable PayOS rental fixture",
			pricePerDay: 1000,
			salePrice: 100_000,
			hasDigitalContent: true,
			categoryId: category.id,
		},
	});
	let loanRequestId: string | null = null;
	let rentalId: string | null = null;
	const lateLoanRequestIds: string[] = [];
	try {
		const result = await createRentalBatch({
			userId: user.id,
			items: [{ bookId: book.id, days: 7 }],
			rentalMode: "ONLINE",
			paymentMethod: "PAYOS",
			idempotencyKey: `payos-rental-${suffix}`,
		});
		assert.ok(result.loanRequest);
		assert.equal(result.loanRequest.paymentStatus, "PENDING");
		loanRequestId = result.loanRequest.id;
		rentalId = result.rentals[0].id;
		assert.equal(result.rentals[0].status, "PENDING");
		assert.equal(result.rentals[0].amountPaid, 0);
		assert.equal(result.rentals[0].paidAt, null);
		assert.equal(await prisma.rental.count({ where: { userId: user.id, status: "ACTIVE" } }), 0);

		const orderCode = createPayosRentalOrderCode();
		const paymentLinkId = `test-link-${suffix}`;
		await prisma.loanRequest.update({
			where: { id: loanRequestId },
			data: {
				paymentOrderCode: orderCode,
				paymentLinkId,
				paymentExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
			},
		});
		const payment = { orderCode, amount: 70_000, paymentLinkId, reference: `test-reference-${suffix}` };
		await assert.rejects(applyPayosRentalPayment({ ...payment, amount: payment.amount - 1 }), {
			message: "PAYOS_AMOUNT_MISMATCH",
		});
		const stillPending = await prisma.rental.findUniqueOrThrow({ where: { id: rentalId } });
		assert.equal(stillPending.status, "PENDING");
		assert.equal(stillPending.amountPaid, 0);
		assert.deepEqual(await applyPayosRentalPayment(payment), { duplicate: false, expired: false });
		assert.deepEqual(await applyPayosRentalPayment(payment), { duplicate: true, expired: false });

		const [paidRequest, paidRental] = await Promise.all([
			prisma.loanRequest.findUniqueOrThrow({ where: { id: loanRequestId } }),
			prisma.rental.findUniqueOrThrow({ where: { id: rentalId } }),
		]);
		assert.equal(paidRequest.paymentStatus, "PAID");
		assert.equal(paidRental.status, "ACTIVE");
		assert.equal(paidRental.amountPaid, paidRental.total);
		assert.ok(paidRental.paidAt);
		assert.equal(paidRental.dueDate.getTime() - paidRental.startDate.getTime(), 7 * 24 * 60 * 60 * 1000);
		assert.equal(hasActiveRentalReadingAccess(paidRental), true);

		const late = await createRentalBatch({
			userId: user.id,
			items: [{ bookId: book.id, days: 7 }],
			rentalMode: "ONLINE",
			paymentMethod: "PAYOS",
			idempotencyKey: `payos-rental-late-${suffix}`,
		});
		assert.ok(late.loanRequest);
		lateLoanRequestIds.push(late.loanRequest.id);
		const lateOrderCode = createPayosRentalOrderCode();
		const latePaymentLinkId = `test-late-link-${suffix}`;
		await prisma.loanRequest.update({
			where: { id: late.loanRequest.id },
			data: {
				paymentOrderCode: lateOrderCode,
				paymentLinkId: latePaymentLinkId,
				paymentStatus: "EXPIRED",
				paymentExpiresAt: new Date(Date.now() - 1000),
			},
		});
		await prisma.rental.update({ where: { id: late.rentals[0].id }, data: { status: "EXPIRED" } });
		const latePayment = {
			orderCode: lateOrderCode,
			amount: 70_000,
			paymentLinkId: latePaymentLinkId,
			reference: `late-reference-${suffix}`,
		};
		assert.deepEqual(await applyPayosRentalPayment(latePayment), { duplicate: false, expired: true });
		assert.deepEqual(await applyPayosRentalPayment(latePayment), { duplicate: true, expired: true });
		const lateRental = await prisma.rental.findUniqueOrThrow({ where: { id: late.rentals[0].id } });
		assert.equal(lateRental.status, "EXPIRED");
		assert.equal(lateRental.amountPaid, lateRental.total);
		assert.equal(hasActiveRentalReadingAccess(lateRental), false);
		assert.ok(await prisma.securityAlert.findUnique({ where: { dedupeKey: `payos-late-rental-payment-${late.loanRequest.id}` } }));
	} finally {
		const loanRequestIds = [loanRequestId, ...lateLoanRequestIds].filter((id): id is string => Boolean(id));
		await prisma.auditLog.deleteMany({ where: { entityId: { in: loanRequestIds } } });
		await prisma.auditLog.deleteMany({ where: { actorId: user.id } });
		await prisma.securityAlert.deleteMany({
			where: { dedupeKey: { in: lateLoanRequestIds.map((id) => `payos-late-rental-payment-${id}`) } },
		});
		await prisma.loanRequest.deleteMany({ where: { id: { in: loanRequestIds } } });
		await prisma.rental.deleteMany({ where: { userId: user.id } });
		await prisma.book.delete({ where: { id: book.id } });
		await prisma.user.delete({ where: { id: user.id } });
		await prisma.category.delete({ where: { id: category.id } });
		await prisma.$disconnect();
	}
});

test("PayOS sandbox confirms an online rental only for its owner and records simulation", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const previousNodeEnv = process.env.NODE_ENV;
	const previousSandbox = process.env.PAYOS_SANDBOX_ENABLED;
	Object.assign(process.env, { NODE_ENV: "test" });
	process.env.PAYOS_SANDBOX_ENABLED = "true";
	const { confirmPayosSandboxRentalPayment, createPayosSandboxRentalCheckout } = await import("../src/lib/payos-sandbox");
	const { createRentalBatch } = await import("../src/lib/services/rental-service");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const [user, otherUser] = await Promise.all([0, 1].map((index) => prisma.user.create({
		data: { name: "Sandbox Test", email: `payos-sandbox-${suffix}-${index}@example.test`, passwordHash: "unused" },
	})));
	const category = await prisma.category.create({ data: { name: `Sandbox Rental ${suffix}`, slug: `sandbox-rental-${suffix}` } });
	const book = await prisma.book.create({
		data: {
			title: "Sandbox Rental Fixture",
			slug: `sandbox-rental-${suffix}`,
			author: "Test",
			description: "Disposable sandbox fixture",
			pricePerDay: 1000,
			salePrice: 100_000,
			hasDigitalContent: true,
			categoryId: category.id,
		},
	});
	let loanRequestId: string | null = null;
	try {
		const result = await createRentalBatch({
			userId: user.id,
			items: [{ bookId: book.id, days: 7 }],
			rentalMode: "ONLINE",
			paymentMethod: "PAYOS_SANDBOX",
			idempotencyKey: `payos-sandbox-${suffix}`,
		});
		assert.ok(result.loanRequest);
		assert.equal(result.loanRequest.paymentStatus, "PENDING");
		assert.equal(result.rentals[0].status, "PENDING");
		loanRequestId = result.loanRequest.id;

		const checkout = await createPayosSandboxRentalCheckout(loanRequestId);
		assert.equal(checkout.sandbox, true);
		assert.equal(checkout.amount, result.rentals[0].total);
		assert.match(checkout.qrCode, /^booknest-sandbox:\/\/payment\?/);
		await assert.rejects(confirmPayosSandboxRentalPayment({ loanRequestId, userId: otherUser.id }), {
			message: "PAYOS_SANDBOX_FORBIDDEN",
		});
		const stillPending = await prisma.rental.findUniqueOrThrow({ where: { id: result.rentals[0].id } });
		assert.equal(stillPending.status, "PENDING");
		assert.equal(stillPending.amountPaid, 0);

		assert.deepEqual(
			await confirmPayosSandboxRentalPayment({ loanRequestId, userId: user.id }),
			{ loanRequestId, paymentStatus: "PAID", sandbox: true },
		);
		const paidRental = await prisma.rental.findUniqueOrThrow({ where: { id: result.rentals[0].id } });
		assert.equal(paidRental.status, "ACTIVE");
		assert.equal(paidRental.amountPaid, paidRental.total);
		assert.equal(paidRental.dueDate.getTime() - paidRental.startDate.getTime(), 7 * 24 * 60 * 60 * 1000);
	} finally {
		if (loanRequestId) {
			await prisma.auditLog.deleteMany({ where: { entityId: loanRequestId } });
			await prisma.loanRequest.deleteMany({ where: { id: loanRequestId } });
		}
		await prisma.auditLog.deleteMany({ where: { actorId: { in: [user.id, otherUser.id] } } });
		await prisma.rental.deleteMany({ where: { userId: { in: [user.id, otherUser.id] } } });
		await prisma.book.delete({ where: { id: book.id } });
		await prisma.user.deleteMany({ where: { id: { in: [user.id, otherUser.id] } } });
		await prisma.category.delete({ where: { id: category.id } });
		await prisma.$disconnect();
		if (previousNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
		else Object.assign(process.env, { NODE_ENV: previousNodeEnv });
		if (previousSandbox === undefined) delete process.env.PAYOS_SANDBOX_ENABLED;
		else process.env.PAYOS_SANDBOX_ENABLED = previousSandbox;
	}
});

test("PayOS sandbox purchase payment requires a valid owner-owned pending order", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const previousNodeEnv = process.env.NODE_ENV;
	const previousSandbox = process.env.PAYOS_SANDBOX_ENABLED;
	Object.assign(process.env, { NODE_ENV: "test" });
	process.env.PAYOS_SANDBOX_ENABLED = "true";
	const { confirmPayosSandboxOrderPayment, createPayosSandboxOrderCheckout } = await import("../src/lib/payos-sandbox");
	const { createPurchaseOrder } = await import("../src/lib/services/purchase-service");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const [user, otherUser] = await Promise.all([0, 1].map((index) => prisma.user.create({
		data: { name: "Sandbox Purchase Test", email: `payos-sandbox-order-${suffix}-${index}@example.test`, passwordHash: "unused" },
	})));
	const category = await prisma.category.create({ data: { name: `Sandbox Order ${suffix}`, slug: `sandbox-order-${suffix}` } });
	const book = await prisma.book.create({
		data: {
			title: "Sandbox Order Fixture",
			slug: `sandbox-order-${suffix}`,
			author: "Test",
			description: "Disposable sandbox purchase fixture",
			pricePerDay: 1000,
			salePrice: 40_000,
			saleStock: 2,
			categoryId: category.id,
		},
	});
	let orderId: string | null = null;
	try {
		const result = await createPurchaseOrder({
			userId: user.id,
			items: [{ bookId: book.id, quantity: 1 }],
			paymentMethod: "PAYOS_SANDBOX",
			shippingMethod: "STANDARD",
			address: {
				recipientName: "Sandbox User",
				recipientPhone: "0900000000",
				addressDetail: "12 Test Street",
				addressWard: "Test Ward",
				addressProvince: "Test Province",
			},
			idempotencyKey: `payos-sandbox-order-${suffix}`,
		});
		orderId = result.order.id;
		assert.equal(result.order.deliveryStatus, "AWAITING_PAYMENT");
		assert.equal(result.order.shippingFee, 30_000);
		assert.equal(result.order.total, 70_000);
		const checkout = await createPayosSandboxOrderCheckout(orderId);
		assert.equal(checkout.sandbox, true);
		assert.equal(checkout.amount, 70_000);
		assert.match(checkout.qrCode, /^booknest-sandbox:\/\/payment\?/);
		await assert.rejects(confirmPayosSandboxOrderPayment({ orderId, userId: otherUser.id }), {
			message: "PAYOS_SANDBOX_FORBIDDEN",
		});
		assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).paymentStatus, "PENDING");
		const confirmed = await confirmPayosSandboxOrderPayment({ orderId, userId: user.id });
		assert.equal(confirmed.paymentStatus, "PAID");
		assert.equal(confirmed.deliveryStatus, "PREPARING");
		assert.equal(confirmed.paymentReference, "SANDBOX-SIMULATED");
	} finally {
		if (orderId) await prisma.order.deleteMany({ where: { id: orderId } });
		await prisma.auditLog.deleteMany({ where: { actorId: { in: [user.id, otherUser.id] } } });
		await prisma.inventoryMovement.deleteMany({ where: { bookId: book.id } });
		await prisma.book.delete({ where: { id: book.id } });
		await prisma.user.deleteMany({ where: { id: { in: [user.id, otherUser.id] } } });
		await prisma.category.delete({ where: { id: category.id } });
		await prisma.$disconnect();
		if (previousNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
		else Object.assign(process.env, { NODE_ENV: previousNodeEnv });
		if (previousSandbox === undefined) delete process.env.PAYOS_SANDBOX_ENABLED;
		else process.env.PAYOS_SANDBOX_ENABLED = previousSandbox;
	}
});
