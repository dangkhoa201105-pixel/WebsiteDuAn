// Server-side REST client: no SDK dependency, credentials never reach browser.
import { z } from "zod";

const part = z.object({ text: z.string().optional(), functionCall: z.object({
  name: z.string(), args: z.unknown().optional(),
}).passthrough().optional(), thought: z.boolean().optional() }).passthrough();
const content = z.object({ role: z.string().optional(), parts: z.array(part) }).passthrough();
const generation = z.object({ candidates: z.array(z.object({ content, finishReason: z.string().optional() })).optional() });
export type GeminiContent = z.infer<typeof content>;

export class AiProviderError extends Error {}
async function invoke(model: string, action: "generateContent" | "embedContent", body: unknown, timeoutMs: number) {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !/^[a-zA-Z0-9_.-]+$/.test(model)) throw new AiProviderError("AI_NOT_CONFIGURED");
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:${action}`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs), cache: "no-store",
  });
  if (!response.ok) throw new AiProviderError(`GEMINI_HTTP_${response.status}`);
  return response.json() as Promise<unknown>;
}

export async function generate(body: unknown): Promise<GeminiContent> {
  const raw = await invoke(process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "generateContent", body, 12_000);
  const parsed = generation.safeParse(raw);
  const candidate = parsed.success ? parsed.data.candidates?.[0] : undefined;
  if (!candidate || (candidate.finishReason && candidate.finishReason !== "STOP")) throw new AiProviderError("GEMINI_NO_RESULT");
  return candidate.content;
}

export const EMBEDDING_DIM = 768;
export const embeddingModel = () => process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2";
export async function embed(text: string, task: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT") {
  const model = embeddingModel();
  const legacy = model === "gemini-embedding-001";
  const formatted = legacy ? text : task === "RETRIEVAL_QUERY" ? `task: search result | query: ${text}` : text;
  const raw = await invoke(model, "embedContent", {
    model: `models/${model}`, content: { parts: [{ text: formatted }] }, ...(legacy ? { taskType: task } : {}), outputDimensionality: EMBEDDING_DIM,
  }, 8_000);
  return z.object({ embedding: z.object({ values: z.array(z.number().finite()).length(EMBEDDING_DIM) }) }).parse(raw).embedding.values;
}
