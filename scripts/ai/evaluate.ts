import { readFile } from "node:fs/promises";
import { z } from "zod";
import { prisma } from "../../src/lib/prisma";
import { retrieve } from "../../src/lib/ai/retrieval";
import { searchSchema } from "../../src/lib/ai/contracts";

const casesSchema = z.array(z.object({ query: z.string().min(1).max(200), relevantIds: z.array(z.string().min(1)).min(1) })).min(1).max(50);
function metric(ids: string[], expectedIds: string[]) {
  const gold = new Set(expectedIds);
  const hits = ids.slice(0, 5).filter(id => gold.has(id)).length;
  return { precision5: hits / 5, recall5: hits / gold.size };
}
async function main() {
  if (process.env.BOOKNEST_AI_EVAL_CONFIRM !== "YES") throw new Error("Set BOOKNEST_AI_EVAL_CONFIRM=YES; verify test DB and API quota.");
  const path = process.argv[2];
  if (!path) throw new Error("Usage: npm run ai:evaluate -- path/to/labeled.json");
  const cases = casesSchema.parse(JSON.parse(await readFile(path, "utf8")));
  const expected = [...new Set(cases.flatMap(c=>c.relevantIds))];
  if (await prisma.book.count({where:{id:{in:expected}}}) !== expected.length) throw new Error("Label contains IDs absent from the database");
  const results = [];
  for (const item of cases) {
    const start = performance.now();
    const baseline = await prisma.book.findMany({
      where: { OR: [{title:{contains:item.query,mode:"insensitive"}},{author:{contains:item.query,mode:"insensitive"}}] },
      select:{id:true}, orderBy:[{featured:"desc"},{createdAt:"desc"}], take:5,
    });
    const baselineMs = performance.now()-start;
    const criteria = searchSchema.parse({query:item.query,availableOnly:false});
    const startAi = performance.now();
    const ai = await retrieve(criteria);
    const aiMs = performance.now()-startAi;
    results.push({query:item.query,baseline:{...metric(baseline.map(b=>b.id),item.relevantIds),ms:Math.round(baselineMs)},retrieval:{...metric(ai.books.map(b=>b.id),item.relevantIds),ms:Math.round(aiMs),mode:ai.retrieval,capped:ai.capped}});
  }
  const mean=(values:number[])=>values.reduce((a,b)=>a+b,0)/values.length;
  console.log(JSON.stringify({ cases:results, summary:{
    baseline:{precision5:mean(results.map(r=>r.baseline.precision5)),recall5:mean(results.map(r=>r.baseline.recall5)),ms:mean(results.map(r=>r.baseline.ms))},
    retrieval:{precision5:mean(results.map(r=>r.retrieval.precision5)),recall5:mean(results.map(r=>r.retrieval.recall5)),ms:mean(results.map(r=>r.retrieval.ms)),hybridCases:results.filter(r=>r.retrieval.mode==="hybrid").length,cappedCases:results.filter(r=>r.retrieval.capped).length}
  }},null,2));
}
main().catch(error=>{console.error(error instanceof Error?error.message:"Evaluation failed");process.exitCode=1;}).finally(()=>prisma.$disconnect());
