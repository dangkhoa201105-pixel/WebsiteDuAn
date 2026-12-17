import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { embed, embeddingModel, EMBEDDING_DIM } from "./gemini";
import type { CatalogRow } from "./catalog";

export function documentText(book: Pick<CatalogRow, "title" | "author" | "description" | "category">) {
  return `title: ${book.title.trim()} | text: ${[book.author, book.category.name, book.description].map(x => x.trim()).join("\n")}`.slice(0, 6000);
}
export const hashDocument = (text: string) => createHash("sha256").update(text).digest("hex");
export function vectorLiteral(values: number[]) {
  if (values.length !== EMBEDDING_DIM || values.some(n => !Number.isFinite(n)) || !values.some(n => n !== 0)) throw new Error("INVALID_VECTOR");
  return `[${values.join(",")}]`;
}

export async function semanticScores(query: string, rows: CatalogRow[]) {
  const current = new Map(rows.map(row => [row.id, hashDocument(documentText(row))]));
  const result = new Map<string, number>();
  if (!rows.length || !query.trim()) return result;
  const vector = vectorLiteral(await embed(query, "RETRIEVAL_QUERY"));
  const records = await prisma.$queryRaw<{ bookId: string; contentHash: string; similarity: number }[]>`
    SELECT "bookId", "contentHash", 1 - ("embedding" <=> ${vector}::public.vector) AS similarity
    FROM booknest_ai."BookEmbedding"
    WHERE "model" = ${embeddingModel()}
      AND "bookId" IN (${Prisma.join(rows.map(row => row.id))})
  `;
  for (const row of records) {
    if (current.get(row.bookId) === row.contentHash && Number.isFinite(row.similarity)) result.set(row.bookId, row.similarity);
  }
  return result;
}
