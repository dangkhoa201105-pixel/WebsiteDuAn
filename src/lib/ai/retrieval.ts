import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { keywordScore, matchesCriteria, toCard, type CatalogRow } from "./catalog";
import { semanticScores } from "./vector";
import type { SearchInput } from "./contracts";

const MAX_CANDIDATES = 1000;
const modeWhere = (mode: SearchInput["mode"], availableOnly: boolean): Prisma.BookWhereInput => {
  const purchase: Prisma.BookWhereInput = { salePrice: { gt: 0 }, ...(availableOnly ? { saleStock: { gt: 0 } } : {}) };
  const online: Prisma.BookWhereInput = { salePrice: { gt: 0 }, hasDigitalContent: true };
  const offline: Prisma.BookWhereInput = { salePrice: { gt: 0 }, ...(availableOnly ? {
    copies: { some: { status: "AVAILABLE" } }, reservations: { none: { status: "WAITING" } },
  } : {}) };
  return mode === "PURCHASE" ? purchase : mode === "RENT_ONLINE" ? online : mode === "RENT_OFFLINE" ? offline : { OR: [purchase, online, offline] };
};
export async function retrieve(criteria: SearchInput) {
  const rows: CatalogRow[] = await prisma.book.findMany({
    where: modeWhere(criteria.mode, criteria.availableOnly),
    select: {
      id: true, title: true, author: true, description: true, coverUrl: true, salePrice: true, saleStock: true,
      hasDigitalContent: true, category: { select: { name: true } },
      _count: { select: {
        copies: { where: { status: "AVAILABLE" } }, reservations: { where: { status: "WAITING" } },
      } },
    },
    orderBy: [{ featured: "desc" }, { id: "asc" }], take: MAX_CANDIDATES + 1,
  });
  const capped = rows.length > MAX_CANDIDATES;
  const candidates = rows.slice(0, MAX_CANDIDATES).map(row => ({ row, card: toCard(row, criteria.days) }))
    .filter(({ card }) => matchesCriteria(card, criteria));
  let vector = new Map<string, number>();
  if (process.env.BOOKNEST_AI_VECTOR === "true" && criteria.query && candidates.length) {
    try { vector = await semanticScores(criteria.query, candidates.map(x => x.row)); }
    catch { console.warn("booknest_ai_vector_unavailable"); }
  }
  const threshold = 0.48; // starting heuristic; tune using labeled Vietnamese queries
  const ranked = candidates.map(({ card }) => {
    const lexical = keywordScore(criteria.query, card);
    const semantic = vector.get(card.id);
    return { card, lexical, semantic, score: lexical + (semantic !== undefined && semantic >= threshold ? semantic : 0) };
  }).filter(item => !criteria.query || item.lexical > 0 || (item.semantic !== undefined && item.semantic >= threshold))
    .sort((a,b) => b.score - a.score || a.card.id.localeCompare(b.card.id)).slice(0, 8);
  return { books: ranked.map(x => x.card), retrieval: vector.size ? "hybrid" as const : "keyword" as const, capped };
}
