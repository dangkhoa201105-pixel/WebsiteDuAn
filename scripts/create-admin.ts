import { PrismaClient } from "@prisma/client";
import { loadEnvConfig } from "@next/env";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { writeAuditLog } from "../src/lib/audit";
import { createSecurityAlert } from "../src/lib/security";

loadEnvConfig(process.cwd());

const prisma = new PrismaClient();

async function main() {
	const databaseUrl = process.env.DATABASE_URL;
	const email = process.env.NEW_ADMIN_EMAIL?.trim().toLowerCase();
	const suppliedPassword = process.env.NEW_ADMIN_PASSWORD;
	const generatePassword = process.env.GENERATE_ADMIN_PASSWORD === "true";

	if (!databaseUrl) throw new Error("DATABASE_URL is required");
	if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
		throw new Error("NEW_ADMIN_EMAIL must be a valid email address");
	}
	if ((!suppliedPassword && !generatePassword) || (suppliedPassword && generatePassword)) {
		throw new Error("Set exactly one of NEW_ADMIN_PASSWORD or GENERATE_ADMIN_PASSWORD=true");
	}
	const password = suppliedPassword ?? randomBytes(24).toString("base64url");
	if (password.length < 16) {
		throw new Error("NEW_ADMIN_PASSWORD must be at least 16 characters");
	}

	const hostname = new URL(databaseUrl).hostname;
	const isLocalDatabase = ["localhost", "127.0.0.1", "::1"].includes(hostname);
	if (isLocalDatabase && process.env.ALLOW_LOCAL_ADMIN_CREATION !== "true") {
		throw new Error("Refusing to create a production admin in a local database");
	}

	const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
	if (existing) throw new Error("That email already exists; choose a different email. No account was changed.");

	const passwordHash = await bcrypt.hash(password, 12);
	const user = await prisma.$transaction(async (tx) => {
		const created = await tx.user.create({
			data: {
				name: process.env.NEW_ADMIN_NAME?.trim() || "BookNest Admin",
				email,
				passwordHash,
				role: "ADMIN",
			},
			select: { id: true, email: true, role: true },
		});
		await writeAuditLog(tx, {
			action: "user.created",
			entity: "user",
			entityId: created.id,
			metadata: { role: created.role, provisionedBy: "db:create-admin" },
		});
		await createSecurityAlert(tx, {
			type: "ROLE_CHANGED",
			severity: "HIGH",
			description: "An administrator account was created by the trusted provisioning command.",
			userId: created.id,
			metadata: { provisionedBy: "db:create-admin" },
		});
		return created;
	});
	console.log(`Created ${user.role} account ${user.email}.`);
	if (generatePassword) {
		console.log(`One-time password: ${password}`);
		console.log("Save this password securely; it will not be shown again.");
	}
}

main()
	.catch((error: unknown) => {
		console.error("Admin account creation failed:", error instanceof Error ? error.message : error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
