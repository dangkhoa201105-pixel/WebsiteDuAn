import assert from "node:assert/strict";
import test from "node:test";
import { cartAdded, heartbeatCredit, missionComplete, MISSIONS, MISSION_TURNS, vietnamDayWindow } from "../src/lib/daily-missions";

test("five missions grant exactly six bonus turns, including two for payment", () => {
  assert.equal(MISSIONS.length, 5);
  assert.equal(MISSION_TURNS, 6);
  assert.equal(MISSIONS.find(m => m.id === "PAYMENT")?.reward, 2);
});
test("Vietnam calendar resets at 00:00 local time including year transition", () => {
  assert.equal(vietnamDayWindow(new Date("2026-12-31T16:59:59Z")).day, "2026-12-31");
  const next = vietnamDayWindow(new Date("2026-12-31T17:00:00Z"));
  assert.equal(next.day, "2027-01-01");
  assert.equal(next.start.toISOString(), "2026-12-31T17:00:00.000Z");
  assert.equal(next.end.toISOString(), "2027-01-01T17:00:00.000Z");
});
test("heartbeat counts only recent server elapsed time, cannot exceed five minutes", () => {
  const now = new Date("2026-12-17T06:00:30Z");
  const before = (ms: number) => new Date(now.getTime() - ms);
  assert.equal(heartbeatCredit(null, now, 0, false), 0);
  assert.equal(heartbeatCredit(before(15000), now, 0, true), 0);
  assert.equal(heartbeatCredit(before(500), now, 0, false), 0);
  assert.equal(heartbeatCredit(before(15000), now, 0, false), 15);
  assert.equal(heartbeatCredit(before(25000), now, 0, false), 15);
  assert.equal(heartbeatCredit(before(26000), now, 0, false), 0);
  assert.equal(heartbeatCredit(before(15000), now, 297, false), 3);
  assert.equal(heartbeatCredit(before(15000), now, 300, false), 0);
});
test("mission completion cannot be earned by an unchanged or removed cart", () => {
  const old = [{ bookId: "a", quantity: 2 }];
  assert.deepEqual(cartAdded(old, old), []);
  assert.deepEqual(cartAdded(old, []), []);
  assert.deepEqual(cartAdded(old, [{bookId:"a",quantity:1}]), []);
  assert.deepEqual(cartAdded(old, [{bookId:"a",quantity:3}]), [{bookId:"a",quantity:3}]);
  assert.deepEqual(cartAdded([{bookId:"a"}], [{bookId:"a"},{bookId:"b"}]), [{bookId:"b"}]);
});
test("claim eligibility requires correct progress or verified payment", () => {
  const empty = {activeSeconds: 0, cartCompleted: false, shareCompleted: false};
  assert.equal(missionComplete("LOGIN", empty, false), true);
  for (const id of ["BROWSE","CART","SHARE","PAYMENT"] as const) assert.equal(missionComplete(id, empty, false), false);
  assert.equal(missionComplete("BROWSE", {...empty, activeSeconds:299}, false), false);
  assert.equal(missionComplete("BROWSE", {...empty, activeSeconds:300}, false), true);
  assert.equal(missionComplete("CART", {...empty, cartCompleted:true}, false), true);
  assert.equal(missionComplete("SHARE", {...empty, shareCompleted:true}, false), true);
  assert.equal(missionComplete("PAYMENT", empty, true), true);
});
