import assert from "node:assert/strict";
import { test } from "node:test";
import { formatRemaining, parseQuota, quotaLabel, quotaTone } from "../src/lib/quota";

const interval = { usedPercent: 17, totalPercent: 100, status: 1, endTime: 1797379954471, remainsMs: 11_480_400 };
const weekly = { usedPercent: 67, totalPercent: 100, status: 1, endTime: 1797652846473, remainsMs: 284_372_402 };

test("parses a quota snapshot and rejects unsupported or malformed payloads", () => {
    assert.deepEqual(parseQuota({ supported: true, fetchedAt: 5, pool: "general", interval, weekly }), { supported: true, fetchedAt: 5, pool: "general", interval, weekly });
    assert.deepEqual(parseQuota({ supported: true, fetchedAt: 7, error: { code: "1016", message: "invalid api key" } }), { supported: true, fetchedAt: 7, error: { code: "1016", message: "invalid api key" } });
    assert.equal(parseQuota({ supported: false, reason: "provider" }), null);
    assert.equal(parseQuota({ supported: true, interval, weekly: { usedPercent: 1 } }), null);
    assert.equal(parseQuota(null), null);
});

test("formats the time left in a window", () => {
    assert.equal(formatRemaining(11_480_400), "3 h 11 min");
    assert.equal(formatRemaining(284_372_402), "3 d 6 h");
    assert.equal(formatRemaining(25 * 60_000), "25 min");
    assert.equal(formatRemaining(30_000), "< 1 min");
    assert.equal(formatRemaining(-5), "< 1 min");
});

test("tone and label follow the window status and the used percentage", () => {
    assert.equal(quotaTone(interval), "ok");
    assert.equal(quotaTone({ ...weekly, usedPercent: 80 }), "warn");
    assert.equal(quotaTone({ ...weekly, usedPercent: 100 }), "error");
    assert.equal(quotaTone({ ...weekly, status: 2 }), "error");
    assert.equal(quotaTone({ ...weekly, status: 3 }), "none");
    assert.equal(quotaLabel(interval), "17%");
    assert.equal(quotaLabel({ ...weekly, usedPercent: 67.4 }), "67%");
    assert.equal(quotaLabel({ ...weekly, status: 3 }), "No limit");
});
