-- Run explicitly on an isolated development/preview PostgreSQL database.
-- Kept outside Prisma's public schema so MVP works without the extension.
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;
CREATE SCHEMA IF NOT EXISTS booknest_ai;
CREATE TABLE IF NOT EXISTS booknest_ai."BookEmbedding" (
  "bookId" TEXT PRIMARY KEY REFERENCES public."Book"("id") ON DELETE CASCADE,
  "model" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "embedding" public.vector(768) NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Exact cosine ranking for bounded catalog; HNSW can be added after measuring.
