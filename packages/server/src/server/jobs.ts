import express, { Router, type Express } from "express";
import { z } from "zod";
import type { JobQueue } from "../jobs/queue.js";
import { JobError, jobStatusSchema } from "../jobs/types.js";
import { logger } from "../utils/logger.js";

const allowedJobTypes: Record<string, true> = { "storage.orphan-audit": true };
const submitSchema = z.object({ type: z.string().min(1) }).strict();
const listQuerySchema = z.object({
    type: z.string().optional(),
    status: z.union([jobStatusSchema, z.literal("")]).optional(),
}).transform(({ type, status }) => ({
    ...(type && { type }),
    ...(status && { status }),
}));

function jobErrorStatus(code: string) {
    if (code === "JOB_NOT_FOUND") return 404;
    if (code === "JOB_QUEUE_CLOSED") return 503;
    return 400;
}

export function mountJobs(app: Express, queue: JobQueue) {
    const router = Router();
    router.get("/", async (req, res) => {
        const query = listQuerySchema.parse(req.query);
        res.json(await queue.list(query));
    });
    router.get("/:id", async (req, res) => {
        const record = await queue.get(req.params.id);
        if (!record) throw new JobError("JOB_NOT_FOUND", `Job ${req.params.id} was not found.`);
        res.json(record);
    });
    router.post("/", async (req, res) => {
        const parsed = submitSchema.safeParse(req.body);
        if (!parsed.success) return void res.status(400).json({ ok: false, error: { code: "JOB_INVALID", message: "Only jobs from the allowlist can be submitted." } });
        if (!Object.hasOwn(allowedJobTypes, parsed.data.type)) return void res.status(400).json({ ok: false, error: { code: "JOB_UNKNOWN_TYPE", message: `Unknown job type: ${parsed.data.type}` } });
        const record = await queue.enqueue(parsed.data.type, {});
        res.status(202).json(record);
    });
    router.post("/:id/cancel", async (req, res) => {
        res.json(await queue.cancel(req.params.id));
    });
    router.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        if (error instanceof JobError) {
            return void res.status(jobErrorStatus(error.code)).json({
                ok: false,
                error: { code: error.code, ...(error.message && error.message !== error.code && { message: error.message }) },
            });
        }
        if (error instanceof z.ZodError) return void res.status(400).json({ ok: false, error: { code: "JOB_INVALID", message: "Invalid job request." } });
        logger.error("Job request failed", { error });
        res.status(500).json({ ok: false, error: { code: "JOB_FAILED" } });
    });
    app.use("/api/jobs", router);
}
