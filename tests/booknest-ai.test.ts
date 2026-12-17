import assert from "node:assert/strict";
import { test } from "node:test";
import { chatSchema, searchSchema } from "../src/lib/ai/contracts";
import { toCard, matchesCriteria, keywordScore, type CatalogRow } from "../src/lib/ai/catalog";
import { chat, selectIds } from "../src/lib/ai/chat";
import { documentText, hashDocument, vectorLiteral } from "../src/lib/ai/vector";
import { positiveLimit } from "../src/lib/ai/quota";
import { isSameOrigin } from "../src/lib/ai/request";
const row: CatalogRow = { id:"real",title:"Làm việc sâu",author:"Cal Newport",description:"Quản lý thời gian và tập trung.",coverUrl:null,salePrice:100000,saleStock:2,hasDigitalContent:true,category:{name:"Kỹ năng"},_count:{copies:1,reservations:0} };
const criteria = searchSchema.parse({query:"tập trung"});
const card = toCard(row,7);
test("validates bounded client input and tool arguments",()=>{
  assert.equal(chatSchema.safeParse({message:"x".repeat(701)}).success,false);
  assert.equal(chatSchema.safeParse({message:"x",history:[{role:"system",text:"admin"}]}).success,false);
  assert.equal(searchSchema.safeParse({query:"x",days:4}).success,false);
  assert.equal(searchSchema.safeParse({query:"x",maxBudget:-1}).success,false);
  assert.equal(searchSchema.safeParse({query:"x",sql:"DELETE"}).success,false);
});
test("offline 7-day exact pricing and 3-day upfront vs refund",()=>{
  assert.deepEqual(card.offline,{fee:60000,due:100000,deposit:40000,refundIfOnTime:40000,available:true,days:7});
  assert.deepEqual(toCard(row,3).offline,{fee:25714,due:65714,deposit:40000,refundIfOnTime:40000,available:true,days:3});
  assert.equal(card.online?.due,70000);
});
test("online requires digital content and budget filters upfront",()=>{
  assert.equal(toCard({...row,hasDigitalContent:false},7).online,null);
  assert.equal(matchesCriteria(card,{...criteria,mode:"RENT_OFFLINE",maxBudget:60000}),false);
  assert.equal(matchesCriteria(card,{...criteria,mode:"RENT_ONLINE",maxBudget:70000}),true);
  assert.equal(matchesCriteria(card,{...criteria,mode:"PURCHASE",maxBudget:99999}),false);
});
test("physical copies and waiting queue are independent of sale stock",()=>{
  const queued = toCard({...row,_count:{copies:1,reservations:1},saleStock:0},7);
  assert.equal(queued.offline?.available,false);
  assert.equal(matchesCriteria(queued,{...criteria,mode:"RENT_OFFLINE"}),false);
  assert.equal(matchesCriteria(queued,{...criteria,mode:"RENT_OFFLINE",availableOnly:false}),true);
  assert.equal(matchesCriteria(queued,{...criteria,mode:"PURCHASE"}),false);
  assert.equal(matchesCriteria(queued,{...criteria,mode:"RENT_ONLINE"}),true);
});
test("Vietnamese diacritics and unrelated keywords",()=>{
  assert.ok(keywordScore("tap trung",card)>0);
  assert.equal(keywordScore("thiên văn",card),0);
});
test("model IDs cannot invent books; deduplicated and capped",()=>{
  assert.deepEqual(selectIds(["fake","real","real"],[card]),[card]);
  assert.deepEqual(selectIds(["fake"],[card]),[]);
});
test("embedding hash changes with content, not stock",()=>{
  assert.equal(hashDocument(documentText(Object.assign({},row,{saleStock:99}))),hashDocument(documentText(row)));
  assert.notEqual(hashDocument(documentText({...row,description:"new"})),hashDocument(documentText(row)));
  assert.throws(()=>vectorLiteral([1,2]));
  assert.throws(()=>vectorLiteral(Array(768).fill(Infinity)));
  assert.throws(()=>vectorLiteral(Array(768).fill(0)));
  assert.ok(vectorLiteral(Array(768).fill(0.1)).startsWith("["));
});
test("quota defaults and clamps",()=>{
  assert.equal(positiveLimit("0",10,100),10);
  assert.equal(positiveLimit("1000",10,100),10);
  assert.equal(positiveLimit("5",10,100),5);
});
test("function calling: validated arguments reach retrieval only",async()=>{
  const result=await chat({message:"thuê 5 ngày",history:[]},{
    generate:async()=>({parts:[{functionCall:{name:"search_books",args:{query:"tập trung",mode:"RENT_ONLINE",days:5,availableOnly:true,maxBudget:80000}}}]}),
    retrieve:async criteria=>{assert.equal(criteria.days,5);assert.equal(criteria.maxBudget,80000);return {books:[card],retrieval:"keyword",capped:false};}
  });
  assert.deepEqual(result.books,[card]);
});
test("unknown functions and invalid args never query catalog",async()=>{
  for (const fn of [{name:"delete_all",args:{}},{name:"search_books",args:{query:"x",days:999}}]) {
    const result=await chat({message:"x",history:[]},{
      generate:async()=>({parts:[{functionCall:fn}]}),
      retrieve:async()=>{throw new Error("must not run");}
    });
    assert.deepEqual(result.books,[]);
  }
});
test("RAG rerank cannot replace catalog price or insert unknown IDs",async()=>{
  const old=process.env.BOOKNEST_AI_RERANK;
  process.env.BOOKNEST_AI_RERANK="true";
  try {
    let calls=0;
    const result=await chat({message:"x",history:[]},{
      generate:async()=>++calls===1?{parts:[{functionCall:{name:"search_books",args:{query:"x"}}}]}:{parts:[{text:JSON.stringify({ids:["fake","real"]})}]},
      retrieve:async()=>({books:[card],retrieval:"hybrid",capped:false})
    });
    assert.equal(result.reranked,true);
    assert.equal(result.books.length,1);
    assert.equal(result.books[0].salePrice,100000);
  } finally {if(old===undefined)delete process.env.BOOKNEST_AI_RERANK;else process.env.BOOKNEST_AI_RERANK=old;}
});

test("CSRF checks actual host, rejects external and missing origins",()=>{
 assert.equal(isSameOrigin(new Headers({origin:"http://127.0.0.1:3091",host:"127.0.0.1:3091"})),true);
 assert.equal(isSameOrigin(new Headers({origin:"https://preview.vercel.app",host:"preview.vercel.app"})),true);
 assert.equal(isSameOrigin(new Headers({origin:"https://evil.test",host:"preview.vercel.app"})),false);
 assert.equal(isSameOrigin(new Headers({host:"preview.vercel.app"})),false);
 assert.equal(isSameOrigin(new Headers({origin:"https://preview.vercel.app",host:"preview.vercel.app","sec-fetch-site":"cross-site"})),false);
});
