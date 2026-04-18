const express = require("express");
const crypto = require("crypto");
const { getDb } = require("../models/database");

const router = express.Router();

// Register a new customer
router.post("/register", (req, res) => {
  const { name, phone, email } = req.body;

  if (!name) {
    return res.status(400).json({ error: "Name is required" });
  }
  if (!phone && !email) {
    return res
      .status(400)
      .json({ error: "Either phone or email is required" });
  }

  const db = getDb();
  const id = crypto.randomUUID();

  try {
    db.prepare(
      "INSERT INTO customers (id, name, phone, email) VALUES (?, ?, ?, ?)"
    ).run(id, name, phone || null, email || null);

    const customer = db.prepare("SELECT * FROM customers WHERE id = ?").get(id);
    res.status(201).json(customer);
  } catch (err) {
    if (err.message.includes("UNIQUE")) {
      return res
        .status(409)
        .json({ error: "Customer with this phone or email already exists" });
    }
    throw err;
  }
});

// Get customer info
router.get("/:id", (req, res) => {
  const db = getDb();
  const customer = db
    .prepare("SELECT * FROM customers WHERE id = ?")
    .get(req.params.id);

  if (!customer) {
    return res.status(404).json({ error: "Customer not found" });
  }

  res.json(customer);
});

// List all customers
router.get("/", (req, res) => {
  const db = getDb();
  const customers = db
    .prepare(
      "SELECT id, name, phone, email, current_stamps, rewards_earned, rewards_redeemed FROM customers ORDER BY created_at DESC"
    )
    .all();
  res.json(customers);
});

// Lookup customer by phone or email
router.get("/lookup/:identifier", (req, res) => {
  const db = getDb();
  const { identifier } = req.params;

  const customer = db
    .prepare("SELECT * FROM customers WHERE phone = ? OR email = ?")
    .get(identifier, identifier);

  if (!customer) {
    return res.status(404).json({ error: "Customer not found" });
  }

  res.json(customer);
});

module.exports = router;
