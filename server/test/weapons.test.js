import assert from "node:assert/strict";
import { test } from "node:test";
import { jpeg, startServer } from "./helpers.js";

const knife = [{ label: "weapon", confidence: 0.4, bbox: [10, 10, 30, 30] }];

test("weapon alerts", async (t) => {
  const s = await startServer({ WEAPON_COOLDOWN_SECONDS: "0" });
  const { cookie } = await s.login();
  const frame = async (weapons) => {
    s.showWeapons(weapons);
    return (await (await s.upload(cookie, jpeg())).json()).alerts;
  };
  try {
    await t.test("a single frame is not enough", async () => {
      assert.deepEqual((await frame(knife)).filter((a) => a.type === "weapon"), []);
      for (let i = 0; i < 4; i++) await frame([]);
    });

    await t.test("a knife that drops out of view for a frame still raises a HIGH alert", async () => {
      await frame(knife);
      assert.deepEqual((await frame([])).filter((a) => a.type === "weapon"), []);
      const [alert] = (await frame(knife)).filter((a) => a.type === "weapon");
      assert.equal(alert.severity, "HIGH");
      assert.ok(alert.snapshot_path);
    });

    await t.test("nothing fires on a frame without the weapon", async () => {
      assert.deepEqual((await frame([])).filter((a) => a.type === "weapon"), []);
    });

    await t.test("knife confidence can be changed live", async () => {
      const res = await s.request("/api/settings", { method: "POST", cookie, json: { knifeConfidenceThreshold: 0.45 } });
      assert.equal((await res.json()).settings.knifeConfidenceThreshold, 0.45);
    });
  } finally {
    await s.stop();
  }
});
