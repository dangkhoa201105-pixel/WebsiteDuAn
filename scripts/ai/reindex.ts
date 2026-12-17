import { prisma } from "../../src/lib/prisma";
import { embed, embeddingModel } from "../../src/lib/ai/gemini";
import { documentText, hashDocument, vectorLiteral } from "../../src/lib/ai/vector";

async function main() {
  if (process.env.BOOKNEST_AI_REINDEX_CONFIRM !== "YES") throw new Error("Set BOOKNEST_AI_REINDEX_CONFIRM=YES after verifying the isolated DATABASE_URL and API costs.");
  if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY missing");
  const limit = Number(process.env.BOOKNEST_AI_REINDEX_LIMIT || 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error("REINDEX_LIMIT must be 1..1000");
  const current = await prisma.$queryRaw<{ bookId: string; model: string; contentHash: string }[]>`SELECT "bookId", "model", "contentHash" FROM booknest_ai."BookEmbedding"`;
  const existing = new Map(current.map(b => [b.bookId,b]));
  let processed = 0, skipped = 0;
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.book.findMany({
      orderBy: { id: "asc" }, take: 100, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, title: true, author: true, description: true, category: { select: { name: true } } },
    });
    if (!rows.length) break;
    for (const row of rows) {
      const text = documentText(row), hash = hashDocument(text), old = existing.get(row.id);
      if (old?.model === embeddingModel() && old.contentHash === hash) { skipped++; continue; }
      if (processed >= limit) { console.log({ processed, skipped, more: true }); return; }
      const vector = vectorLiteral(await embed(text, "RETRIEVAL_DOCUMENT"));
      await prisma.$executeRaw`
        INSERT INTO booknest_ai."BookEmbedding" ("bookId","model","contentHash","embedding")
        VALUES (${row.id},${embeddingModel()},${hash},${vector}::public.vector)
        ON CONFLICT ("bookId") DO UPDATE SET "model"=EXCLUDED."model","contentHash"=EXCLUDED."contentHash","embedding"=EXCLUDED."embedding","updatedAt"=now()
      `;
      processed++;
      if (processed % 10 === 0) console.log({ processed });
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    cursor = rows.at(-1)!.id;
  }
  console.log({ processed, skipped, more: false });
}

main().catch(() => { console.error("Reindex failed. Verify database schema, extension, model, API key and quota; rerun safely to resume."); process.exitCode = 1; }).finally(()=>prisma.$disconnect());
