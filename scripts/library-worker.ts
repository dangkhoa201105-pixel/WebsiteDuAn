import { prisma } from "../src/lib/prisma";
import { reconcileExpiredPayosOrders } from "../src/lib/payos-orders";
import { reconcileExpiredPayosRentals } from "../src/lib/payos-rentals";
import { expirePayosSandboxPayments } from "../src/lib/payos-sandbox";
import { expireSePayPayments } from "../src/lib/sepay-payments";
import { runScheduledLibraryJobs } from "../src/lib/scheduled-jobs";

const intervalSeconds = Number(process.env.LIBRARY_WORKER_INTERVAL_SECONDS ?? 60);
if (!Number.isInteger(intervalSeconds) || intervalSeconds < 10 || intervalSeconds > 3600) {
	throw new Error("LIBRARY_WORKER_INTERVAL_SECONDS must be an integer between 10 and 3600");
}

let activeRun: Promise<void> | null = null;
let stopping = false;

async function runOnce() {
	if (activeRun || stopping) return;
	activeRun = (async () => {
		const startedAt = Date.now();
		try {
			const result = await prisma.$transaction((tx) => runScheduledLibraryJobs(tx), { maxWait: 10_000, timeout: 60_000 });
			const [expiredPayosOrders, expiredPayosRentals, expiredPayosSandbox, expiredSePayPayments] = await Promise.all([
				reconcileExpiredPayosOrders(),
				reconcileExpiredPayosRentals(),
				expirePayosSandboxPayments(),
				expireSePayPayments(),
			]);
			console.log(JSON.stringify({
				event: "library_worker_completed",
				dueLoanNotifications: result.dueLoanNotifications,
				expiredOnlineRentals: result.expiredOnlineRentals,
				forfeitedDeposits: result.forfeitedDeposits,
				expiredPayosOrders,
				expiredPayosRentals,
				expiredPayosSandboxOrders: expiredPayosSandbox.orders,
				expiredPayosSandboxRentals: expiredPayosSandbox.rentals,
				expiredSePayPayments,
				durationMs: Date.now() - startedAt,
				timestamp: new Date().toISOString(),
			}));
		} catch (error) {
			console.error(JSON.stringify({
				event: "library_worker_failed",
				errorName: error instanceof Error ? error.name : "UnknownError",
				durationMs: Date.now() - startedAt,
				timestamp: new Date().toISOString(),
			}));
		}
	})();
	try {
		await activeRun;
	} finally {
		activeRun = null;
	}
}

const timer = setInterval(() => void runOnce(), intervalSeconds * 1000);
console.log(JSON.stringify({ event: "library_worker_started", intervalSeconds, timestamp: new Date().toISOString() }));
void runOnce();

async function shutdown(signal: string) {
	if (stopping) return;
	stopping = true;
	clearInterval(timer);
	if (activeRun) await activeRun;
	await prisma.$disconnect();
	console.log(JSON.stringify({ event: "library_worker_stopped", signal, timestamp: new Date().toISOString() }));
	process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
