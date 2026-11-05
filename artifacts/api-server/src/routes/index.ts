import { Router, type IRouter } from "express";
import healthRouter from "./health";
import weathergptRouter from "./weathergpt";

const router: IRouter = Router();

router.use(healthRouter);
router.use(weathergptRouter);

export default router;
