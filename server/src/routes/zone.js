import { Router } from "express";
import { statements } from "../db.js";

export const zoneRouter = Router();

zoneRouter.get("/", (req, res) => {
  const row = statements.getSetting.get("restricted_zone");
  res.json({ zone: JSON.parse(row.value) });
});

zoneRouter.post("/", (req, res) => {
  const { zone } = req.body ?? {};

  if (!Array.isArray(zone) || zone.length < 3 || zone.length > 100) {
    return res.status(400).json({ error: "zone must be an array of 3 to 100 {x, y} points" });
  }
  for (const point of zone) {
    // A null / non-object entry would make the destructuring below throw (a 500).
    if (point === null || typeof point !== "object") {
      return res.status(400).json({ error: "each point must be an object with numeric x and y" });
    }
    const { x, y } = point;
    if (typeof x !== "number" || typeof y !== "number" || x < 0 || x > 1 || y < 0 || y > 1) {
      return res.status(400).json({
        error: "each point must have numeric x, y between 0 and 1 (fraction of frame size)",
      });
    }
  }

  // Keep only x and y, so nothing else a client sends is stored.
  const clean = zone.map(({ x, y }) => ({ x, y }));
  statements.setSetting.run({ key: "restricted_zone", value: JSON.stringify(clean) });
  res.json({ zone: clean });
});
