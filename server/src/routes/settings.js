import { Router } from "express";
import { getSettings, updateSettings, settingLimits } from "../lib/liveSettings.js";

export const settingsRouter = Router();

settingsRouter.get("/", (req, res) => {
  res.json({ settings: getSettings(), limits: settingLimits() });
});

settingsRouter.post("/", (req, res) => {
  const result = updateSettings(req.body);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ settings: result.settings, limits: settingLimits() });
});
