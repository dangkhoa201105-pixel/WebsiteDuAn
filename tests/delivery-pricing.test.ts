import assert from "node:assert/strict";
import test from "node:test";
import { getShippingFee } from "../src/lib/delivery-pricing";

test("delivery pricing uses fixed standard and express fees", () => {
	assert.equal(getShippingFee("STANDARD"), 30_000);
	assert.equal(getShippingFee("EXPRESS"), 45_000);
});
