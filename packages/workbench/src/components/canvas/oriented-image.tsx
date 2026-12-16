import type { CSSProperties, ImgHTMLAttributes } from "react";
import { displayTransformStyle, isIdentityImageTransform } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";

export type OrientedImageBox = { width: number; height: number };

type NodeTransformSource = {
    metadata?: {
        imageTransform?: Partial<ImageTransform> | null;
        images?: readonly unknown[] | null;
    } | null;
};

/** Batch nodes keep their slots unrotated; identity/missing transforms return undefined. */
export function nodeImageTransform(node: NodeTransformSource): Partial<ImageTransform> | undefined {
    if ((node.metadata?.images?.length ?? 0) > 1) return undefined;
    const transform = node.metadata?.imageTransform;
    if (!transform || isIdentityImageTransform(transform)) return undefined;
    return transform;
}

/** CSS style for an oriented layer; pass the element's pixel box for 90/270 layout swap. */
export function orientedImageStyle(transform?: Partial<ImageTransform> | null, box?: OrientedImageBox): CSSProperties {
    const style = displayTransformStyle(transform, box);
    return style;
}

export type OrientedImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "transform"> & {
    transform?: Partial<ImageTransform> | null;
    /** Pixel box of the unrotated layout; required for 90/270 rotations to swap width/height. */
    box?: OrientedImageBox;
};

/** `<img>` wrapper applying the shared non-destructive transform style to preview/overlay/thumbnail layers. */
export function OrientedImage({ transform, box, style, ...props }: OrientedImageProps) {
    const identity = !transform || isIdentityImageTransform(transform);
    return <img {...props} style={identity ? style : { ...style, ...orientedImageStyle(transform, box) }} />;
}
