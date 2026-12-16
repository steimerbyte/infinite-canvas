import { z } from "zod";

export type ObjectStorageConfig = {
    /**
     * Root URL of the S3-compatible upload service.
     */
    endpoint: string;
    /**
     * Signing region required by the service.
     */
    region: string;
    /**
     * Bucket that receives reference assets.
     */
    bucket: string;
    /**
     * Access ID with write permission.
     */
    accessKeyId: string;
    /**
     * Access key used to sign uploads.
     */
    secretAccessKey: string;
    /**
     * Public read URL corresponding to object paths in the bucket.
     */
    publicBaseUrl: string;
    /**
     * true uses path-style addressing, false uses virtual-hosted-style addressing.
     */
    forcePathStyle: boolean;
};

export const objectStorageConfigSchema: z.ZodType<ObjectStorageConfig> = z.object({
    endpoint: z.string(), region: z.string(), bucket: z.string(), accessKeyId: z.string(),
    secretAccessKey: z.string(), publicBaseUrl: z.string(), forcePathStyle: z.boolean(),
});
