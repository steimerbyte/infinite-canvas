import { uploadImage, type UploadedImage } from "@workbench/services/image-storage";

/** Upload an image to get image info that can be written into a node; local content is saved under a new key, while already-saved images reuse their original key. */
export async function prepareImage(input: string | Blob, signal: AbortSignal): Promise<Omit<UploadedImage, "url"> & { url?: string }> {
    const { url, ...image } = await uploadImage(input, { signal });
    if (!url.startsWith("blob:")) return { ...image, url };
    URL.revokeObjectURL(url);
    return image;
}
