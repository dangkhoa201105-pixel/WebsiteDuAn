import { z } from "zod";

export const chatSchema = z.object({
  message: z.string().trim().min(1).max(700),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    text: z.string().trim().min(1).max(1000),
  }).strict()).max(6).default([]),
}).strict();

export const searchSchema = z.object({
  query: z.string().trim().max(200),
  mode: z.enum(["ANY", "PURCHASE", "RENT_ONLINE", "RENT_OFFLINE"]).default("ANY"),
  maxBudget: z.number().int().min(0).max(100_000_000).optional(),
  days: z.union([z.literal(3), z.literal(5), z.literal(7)]).default(7),
  availableOnly: z.boolean().default(true),
}).strict();

export type SearchInput = z.infer<typeof searchSchema>;
export type ChatInput = z.infer<typeof chatSchema>;
export type RentalOption = { fee: number; due: number; deposit: number; refundIfOnTime: number; available: boolean; days: number };
export type BookCard = {
  id: string; title: string; author: string; category: string; description: string;
  coverUrl: string | null; saleStock: number; salePrice: number;
  online: RentalOption | null; offline: RentalOption | null;
};
export type ChatResult = {
  reply: string; books: BookCard[];
  criteria?: SearchInput;
  retrieval: "keyword" | "hybrid" | "none";
  reranked: boolean;
  capped?: boolean;
};
