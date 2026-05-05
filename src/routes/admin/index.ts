// Admin router — composed of feature-area sub-routers.

import { Router } from "express";
import authRouter from "./auth";
import membersRouter from "./members";
import statsRouter from "./stats";
import walletDesignRouter from "./wallet-design";

const router = Router();

router.use(authRouter);
router.use(membersRouter);
router.use(statsRouter);
router.use(walletDesignRouter);

export default router;
