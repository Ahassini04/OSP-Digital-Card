import { Router, Request, Response } from "express";
import { addPoints, redeemPoints, createPass } from "../services/passService";

const router = Router();

router.post("/:customerId/add-points", async (req: Request, res: Response) => {
  const points = parseInt(req.body.points, 10);
  if (!points || points <= 0) {
    return res.status(400).json({ error: "Points must be a positive number" });
  }
  try {
    const result = await addPoints(req.params.customerId as string, points);
    res.json({
      message: `${result.pointsAdded} points added!`,
      ...result,
    });
  } catch (err: any) {
    if (err.message === "Customer not found") {
      return res.status(404).json({ error: err.message });
    }
    throw err;
  }
});

router.post("/:customerId/redeem-points", async (req: Request, res: Response) => {
  const points = parseInt(req.body.points, 10);
  if (!points || points <= 0) {
    return res.status(400).json({ error: "Points must be a positive number" });
  }
  try {
    const result = await redeemPoints(req.params.customerId as string, points);
    res.json({
      message: `${result.pointsRedeemed} points redeemed!`,
      ...result,
    });
  } catch (err: any) {
    if (err.message === "Customer not found") {
      return res.status(404).json({ error: err.message });
    }
    if (err.message.startsWith("Not enough points")) {
      return res.status(400).json({ error: err.message });
    }
    throw err;
  }
});

router.post("/:customerId/pass", async (req: Request, res: Response) => {
  try {
    const { buffer } = await createPass(req.params.customerId as string);
    res.set({
      "Content-Type": "application/vnd.apple.pkpass",
      "Content-Disposition": "attachment; filename=osp-loyalty-card.pkpass",
    });
    res.send(buffer);
  } catch (err: any) {
    if (err.message === "Customer not found") {
      return res.status(404).json({ error: err.message });
    }
    if (err.message.includes("Missing Apple certificates")) {
      return res.status(503).json({
        error: "Pass signing not configured",
        details: err.message,
      });
    }
    throw err;
  }
});

export default router;
