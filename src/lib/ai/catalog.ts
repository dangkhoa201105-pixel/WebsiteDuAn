import { getRentalQuote, getOfflineDepositRefund } from "../rental-pricing";
import type { BookCard, SearchInput } from "./contracts";

export type CatalogRow = {
  id: string; title: string; author: string; description: string; coverUrl: string | null;
  salePrice: number; saleStock: number; hasDigitalContent: boolean;
  category: { name: string };
  _count: { copies: number; reservations: number };
};

export function toCard(book: CatalogRow, days: SearchInput["days"]): BookCard {
  const validPrice = book.salePrice > 0 && Number.isSafeInteger(book.salePrice);
  const online = validPrice && book.hasDigitalContent ? getRentalQuote(book.salePrice, "ONLINE", days) : null;
  const offline = validPrice ? getRentalQuote(book.salePrice, "OFFLINE", days) : null;
  const dueDate = new Date(0);
  return {
    id: book.id, title: book.title, author: book.author, category: book.category.name,
    description: book.description.slice(0, 500), coverUrl: book.coverUrl,
    salePrice: book.salePrice, saleStock: book.saleStock,
    online: online ? { fee: online.rentalFee, due: online.amountDue, deposit: 0, refundIfOnTime: 0, available: true, days } : null,
    offline: offline ? {
      fee: offline.rentalFee, due: offline.amountDue, deposit: offline.amountDue - offline.rentalFee,
      refundIfOnTime: getOfflineDepositRefund(offline.refundableDeposit, dueDate, dueDate),
      available: book._count.copies > 0 && book._count.reservations === 0, days,
    } : null,
  };
}

export function matchesCriteria(book: BookCard, criteria: SearchInput) {
  const within = (amount: number) => criteria.maxBudget === undefined || amount <= criteria.maxBudget;
  const purchase = book.salePrice > 0 && (!criteria.availableOnly || book.saleStock > 0) && within(book.salePrice);
  const online = !!book.online && (!criteria.availableOnly || book.online.available) && within(book.online.due);
  const offline = !!book.offline && (!criteria.availableOnly || book.offline.available) && within(book.offline.due);
  return criteria.mode === "PURCHASE" ? purchase : criteria.mode === "RENT_ONLINE" ? online : criteria.mode === "RENT_OFFLINE" ? offline : purchase || online || offline;
}

export const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const stop = new Set(["sach", "cho", "toi", "minh", "ve", "va", "cua", "de", "mot", "cac", "nhung", "hay", "tim", "giup", "muon"]);
export function keywordScore(query: string, book: BookCard) {
  const normalized = normalize(query);
  if (!normalized) return 1;
  const tokens = [...new Set(normalized.split(" ").filter(word => !stop.has(word)))];
  if (!tokens.length) return 1;
  const title = normalize(book.title), author = normalize(book.author), category = normalize(book.category), desc = normalize(book.description);
  const words = (str: string) => new Set(str.split(" "));
  const t = words(title), a = words(author), c = words(category), d = words(desc);
  const score = tokens.reduce((sum, word) => sum + (t.has(word) ? 5 : a.has(word) ? 4 : c.has(word) ? 3 : d.has(word) ? 1 : 0), 0);
  return score / (tokens.length * 5) + (title.includes(normalized) || author.includes(normalized) ? 1 : 0);
}
