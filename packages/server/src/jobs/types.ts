import { z } from "zod";

export type JobJsonValue = null | boolean | number | string | JobJsonValue[] | { [key: string]: JobJsonValue };

export const jobJsonSchema: z.ZodType<JobJsonValue> = z.lazy(() => z.union([
    z.null(), z.boolean(), z.number().finite(), z.string(), z.array(jobJsonSchema), z.record(jobJsonSchema),
]));

export const jobStatusSchema = z.enum(["queued", "running", "completed", "failed", "cancelled"]);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export const jobErrorSchema = z.object({ code: z.string().min(1), message: z.string().optional() }).strict();
export type JobErrorInfo = z.infer<typeof jobErrorSchema>;

export const jobRecordSchema = z.object({
    id: z.string().regex(/^job-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    type: z.string().min(1),
    status: jobStatusSchema,
    priority: z.number().int(),
    payload: jobJsonSchema,
    attempts: z.number().int().nonnegative(),
    maxAttempts: z.number().int().positive(),
    runAt: z.number().finite().nonnegative(),
    createdAt: z.number().finite().nonnegative(),
    updatedAt: z.number().finite().nonnegative(),
    startedAt: z.number().finite().nonnegative().optional(),
    finishedAt: z.number().finite().nonnegative().optional(),
    progress: z.number().min(0).max(1).optional(),
    result: jobJsonSchema.optional(),
    error: jobErrorSchema.optional(),
    cancelRequested: z.boolean().optional(),
}).strict();
export type JobRecord = z.infer<typeof jobRecordSchema>;

export type JobHandlerOptions = {
    concurrency?: number;
    recoverable?: boolean;
    timeoutMs?: number;
};

export type JobContext = {
    job: JobRecord;
    signal: AbortSignal;
    progress: (value: number) => void;
};

export type JobHandler = (context: JobContext) => unknown | Promise<unknown>;

export type JobQueueOptions = {
    globalConcurrency?: number;
};

export class JobError extends Error {
    constructor(public code: string, message?: string, public retryable = false, options?: ErrorOptions) {
        super(message ?? code, options);
        this.name = "JobError";
    }
}
