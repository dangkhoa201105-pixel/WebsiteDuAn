import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env.TEST_DATABASE_URL;
const isolated = url && ["localhost","127.0.0.1","::1"].includes(new URL(url).hostname) &&
  new URL(url).pathname.startsWith("/booknest_test_");

test("daily missions: concurrent claims/spins, replay, midnight, and SePay eligibility", {
  skip: !isolated && "Requires a disposable local booknest_test_* PostgreSQL database",
}, async () => {
  assert.equal(process.env.DATABASE_URL, url);
  const { prisma } = await import("../src/lib/prisma");
  const { claimMission, getMissionStatus, recordCartMission, recordHeartbeat, recordShareMission } = await import("../src/lib/services/daily-mission-service");
  const { playLuckySpin, getLuckySpinStatus } = await import("../src/lib/services/lucky-spin-service");
  const { vietnamDayWindow } = await import("../src/lib/daily-missions");
  const suffix = randomUUID();
  const user = await prisma.user.create({ data: { name: "Mission Test", email: suffix + "@example.test", passwordHash: "unused" } });
  const uid = user.id;
  const now = new Date();
  const { start, end } = vietnamDayWindow(now);
  const clock = new Date(start.getTime() + 60_000);
  assert.equal(await claimMission(uid,"CART",clock), "incomplete");
  const claims = await Promise.all(Array.from({length:4},()=>claimMission(uid,"LOGIN",clock)));
  assert.equal(claims.filter(x=>x==="claimed").length,1);
  await prisma.$transaction(tx=>recordCartMission(tx,uid,clock));
  assert.equal(await claimMission(uid,"CART",clock),"claimed");
  await recordShareMission(uid,clock);
  assert.equal(await claimMission(uid,"SHARE",clock),"claimed");
  await recordHeartbeat(uid,true,clock);
  for (let i=1;i<=20;i++) {
    const at = new Date(clock.getTime()+i*15_000);
    await Promise.all([recordHeartbeat(uid,false,at),recordHeartbeat(uid,false,at)]);
  }
  const status=await getMissionStatus(uid,clock);
  assert.equal(status.activeSeconds,300);
  assert.equal(await claimMission(uid,"BROWSE",clock),"claimed");
  const cat=await prisma.category.create({data:{name:suffix,slug:suffix}});
  const book=await prisma.book.create({data:{title:"Test",slug:suffix,author:"Test",description:"Test",pricePerDay:1000,categoryId:cat.id}});
  const paymentCode = "BN" + randomBytes(8).toString("hex").toUpperCase();
  const order=await prisma.order.create({data:{userId:uid,paymentMethod:"SEPAY",paymentStatus:"PENDING",status:"CONFIRMED",deliveryStatus:"AWAITING_PAYMENT",total:10000,
    sepayPaymentCode:paymentCode,paymentExpiresAt:new Date(Date.now()+600_000),
    items:{create:{bookId:book.id,title:"Test",unitPrice:10000,quantity:1,subtotal:10000}}}});
  assert.equal(await claimMission(uid,"PAYMENT",clock),"incomplete");
  // A sandbox/simulated paid order must not count.
  const simulated = await prisma.order.create({data:{userId:uid,paymentMethod:"SEPAY_TEST",paymentStatus:"PAID",status:"CONFIRMED",total:10000,paidAt:clock,
    items:{create:{bookId:book.id,title:"Test",unitPrice:10000,quantity:1,subtotal:10000}}}});
  assert.ok(simulated.id);
  assert.equal(await claimMission(uid,"PAYMENT",clock),"incomplete");
  // Exercise the actual authenticated webhook with fake credentials in the disposable DB.
  const secret = "local-fixture-only-secret-123456789";
  Object.assign(process.env, {
    SEPAY_REAL_PAYMENTS_ENABLED:"true", SEPAY_REAL_PAYMENTS_CONFIRMATION:"I_UNDERSTAND_REAL_PAYMENTS",
    SEPAY_BANK_ACCOUNT:"1234567890", SEPAY_BANK_BIN:"970436", SEPAY_WEBHOOK_SECRET:secret, SEPAY_MAX_PAYMENT_AMOUNT_VND:"2000000",
  });
  const { POST: webhook } = await import("../src/app/api/payments/sepay/webhook/route");
  const transfer = { id: Number.parseInt(randomBytes(6).toString("hex"),16), gateway:"Local fixture", transactionDate:new Date().toISOString(),
    accountNumber:"1234567890", transferType:"in", transferAmount:10000, content:paymentCode, code:paymentCode };
  const request = (payload: typeof transfer, valid=true) => {
    const body=JSON.stringify(payload);
    const timestamp=String(Math.floor(Date.now()/1000));
    const signature=createHmac("sha256",secret).update(timestamp+".").update(body).digest("hex");
    return new Request("http://localhost/api/payments/sepay/webhook", {method:"POST",headers:{
      "x-sepay-timestamp":timestamp,"x-sepay-signature":"sha256="+(valid?signature:"0".repeat(64)), "content-type":"application/json",
    },body});
  };
  assert.equal((await webhook(request(transfer,false))).status,401);
  assert.equal(await claimMission(uid,"PAYMENT",clock),"incomplete");
  assert.equal((await webhook(request({...transfer,id:transfer.id+1,transferAmount:9999}))).status,200);
  assert.equal(await claimMission(uid,"PAYMENT",clock),"incomplete");
  assert.equal((await webhook(request(transfer))).status,200);
  assert.equal((await webhook(request(transfer))).status,200);
  assert.equal((await prisma.order.findUniqueOrThrow({where:{id:order.id}})).paymentStatus,"PAID");
  assert.equal(await claimMission(uid,"PAYMENT",clock),"claimed");
  assert.equal(await claimMission(uid,"PAYMENT",clock),"already-claimed");
  assert.equal((await getMissionStatus(uid,clock)).claimedTurns,6);
  assert.equal((await getMissionStatus(uid,end)).claimedTurns,0);
  assert.equal((await getMissionStatus(uid,end)).activeSeconds,0);
  assert.equal((await getMissionStatus(uid,end)).bonusTurns,6);
  const spinRequest=randomUUID();
  const same=await Promise.all([playLuckySpin(uid,spinRequest),playLuckySpin(uid,spinRequest)]);
  assert.equal(same[0].result?.id,same[1].result?.id);
  assert.equal(same.filter(x=>x.alreadySpun).length,1);
  const spins=await Promise.all(Array.from({length:8},()=>playLuckySpin(uid,randomUUID())));
  assert.equal(spins.filter(x=>x.result).length,6);
  assert.equal((await getLuckySpinStatus(uid)).availableTurns,0);
  assert.equal(await prisma.luckySpinPlay.count({where:{userId:uid}}),7);
  assert.equal(await prisma.luckySpinPlay.count({where:{userId:uid,freeSpinDate:{not:null}}}),1);
  // Disposable database is dropped by the existing local integration runner.
});
