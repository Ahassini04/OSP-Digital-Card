const express = require("express");
const { addStamp, redeemReward, createPass } = require("../services/passService");

const router = express.Router();

// Add a stamp to a customer's card
router.post("/:customerId/stamp", (req, res) => {
  try {
    const result = addStamp(req.params.customerId);
    res.json({
      message: result.rewardEarned
        ? "Congratulations! You earned a free coffee!"
        : `Stamp added! ${result.currentStamps}/${result.maxStamps}`,
      ...result,
    });
  } catch (err) {
    if (err.message === "Customer not found") {
      return res.status(404).json({ error: err.message });
    }
    throw err;
  }
});

// Redeem a reward
router.post("/:customerId/redeem", (req, res) => {
  try {
    const result = redeemReward(req.params.customerId);
    res.json({
      message: "Reward redeemed! Enjoy your free coffee!",
      ...result,
    });
  } catch (err) {
    if (err.message === "Customer not found") {
      return res.status(404).json({ error: err.message });
    }
    if (err.message === "No rewards available to redeem") {
      return res.status(400).json({ error: err.message });
    }
    throw err;
  }
});

// Generate and download Apple Wallet pass
router.post("/:customerId/pass", async (req, res) => {
  try {
    const { buffer } = await createPass(req.params.customerId);
    res.set({
      "Content-Type": "application/vnd.apple.pkpass",
      "Content-Disposition": `attachment; filename=osp-coffee-card.pkpass`,
    });
    res.send(buffer);
  } catch (err) {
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

module.exports = router;
