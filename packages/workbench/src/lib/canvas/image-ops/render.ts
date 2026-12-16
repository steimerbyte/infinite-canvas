import type { Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";
import { IMAGE_ADJUST_KINDS, type ImageOpSegment } from "@infinite-canvas/shared/canvas/image-ops/params";
import { normalizeImageTransform, transformDimensions } from "@infinite-canvas/shared/canvas/image-ops/transform";
import type { CanvasLutReference, ImageTransform } from "@infinite-canvas/shared/canvas/image-ops/types";
import { createLutCanvas, getLut2DContext, getLutWebGL2Context, LutWebGLRenderer, LutWebGLError, type LutCanvas } from "../lut/webgl";
import {
    ADJUST_FRAGMENT_SOURCE,
    ADJUST_UNIFORM_BY_KIND,
    ADJUST_VERTEX_SOURCE,
    adjustUniformsForOps,
    hasDuplicateAdjustKinds,
    type AdjustUniformValues,
} from "./shader";

const CONTEXT_LOST_EVENTS = ["webglcontextlost", "contextlost"] as const;

function listenContextLost(canvas: EventTarget, listener: (event: Event) => void) {
    for (const type of CONTEXT_LOST_EVENTS) canvas.addEventListener(type, listener);
}

function unlistenContextLost(canvas: EventTarget, listener: (event: Event) => void) {
    for (const type of CONTEXT_LOST_EVENTS) canvas.removeEventListener(type, listener);
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new LutWebGLError("WebGL2 shader creation failed.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new LutWebGLError(`WebGL2 shader compilation failed: ${log || "unknown error"}`);
    }
    return shader;
}

function createAdjustProgram(gl: WebGL2RenderingContext): WebGLProgram {
    const vertex = compileShader(gl, gl.VERTEX_SHADER, ADJUST_VERTEX_SOURCE);
    let fragment: WebGLShader | null = null;
    let program: WebGLProgram | null = null;
    try {
        fragment = compileShader(gl, gl.FRAGMENT_SHADER, ADJUST_FRAGMENT_SOURCE);
        program = gl.createProgram();
        if (!program) throw new LutWebGLError("WebGL2 program creation failed.");
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(program);
            throw new LutWebGLError(`WebGL2 program linking failed: ${log || "unknown error"}`);
        }
        return program;
    } catch (error) {
        if (program) gl.deleteProgram(program);
        throw error;
    } finally {
        gl.deleteShader(vertex);
        if (fragment) gl.deleteShader(fragment);
    }
}

/**
 * One-pass WebGL2 renderer for a contiguous adjust segment (float uniforms, straight alpha,
 * no pixel readback). Mirrors LutWebGLRenderer's canvas/texture conventions so adjust and LUT
 * passes chain without color or orientation changes.
 */
export class AdjustWebGLRenderer {
    private readonly canvas: LutCanvas;
    private readonly gl: WebGL2RenderingContext;
    private readonly program: WebGLProgram;
    private readonly vao: WebGLVertexArrayObject;
    private readonly buffer: WebGLBuffer;
    private readonly texture: WebGLTexture;
    private readonly imageLocation: WebGLUniformLocation;
    private readonly uniformLocations: Record<(typeof IMAGE_ADJUST_KINDS)[number], WebGLUniformLocation>;
    private readonly onLost: (event: Event) => void;
    private onContextLost?: () => void;
    private lost = false;
    private disposed = false;

    constructor(canvas: LutCanvas, onContextLost?: () => void) {
        this.canvas = canvas;
        this.onContextLost = onContextLost;
        const gl = getLutWebGL2Context(canvas);
        if (!gl) throw new LutWebGLError("WebGL2 is not available in this browser.");
        this.gl = gl;
        try {
            this.program = createAdjustProgram(gl);
            const vao = gl.createVertexArray();
            const buffer = gl.createBuffer();
            const texture = gl.createTexture();
            if (!vao || !buffer || !texture) throw new LutWebGLError("WebGL2 resource creation failed.");
            this.vao = vao;
            this.buffer = buffer;
            this.texture = texture;

            gl.bindVertexArray(this.vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
            const positionLocation = gl.getAttribLocation(this.program, "aPosition");
            if (positionLocation < 0) throw new LutWebGLError("WebGL2 vertex attribute is missing.");
            gl.enableVertexAttribArray(positionLocation);
            gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
            gl.bindVertexArray(null);
            gl.bindBuffer(gl.ARRAY_BUFFER, null);

            gl.bindTexture(gl.TEXTURE_2D, this.texture);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

            const imageLocation = gl.getUniformLocation(this.program, "uImage");
            if (!imageLocation) throw new LutWebGLError("WebGL2 shader uniforms are missing.");
            this.imageLocation = imageLocation;
            const uniformLocations = {} as Record<(typeof IMAGE_ADJUST_KINDS)[number], WebGLUniformLocation>;
            for (const kind of IMAGE_ADJUST_KINDS) {
                const location = gl.getUniformLocation(this.program, ADJUST_UNIFORM_BY_KIND[kind]);
                if (!location) throw new LutWebGLError("WebGL2 shader uniforms are missing.");
                uniformLocations[kind] = location;
            }
            this.uniformLocations = uniformLocations;
        } catch (error) {
            gl.getExtension("WEBGL_lose_context")?.loseContext();
            throw error;
        }
        this.onLost = (event) => {
            if (this.disposed) return;
            event.preventDefault();
            this.lost = true;
            this.disposed = true;
            unlistenContextLost(this.canvas, this.onLost);
            this.releaseResources();
            this.onContextLost?.();
        };
        listenContextLost(canvas, this.onLost);
    }

    setSource(source: TexImageSource, width: number, height: number) {
        if (this.disposed) throw new LutWebGLError("WebGL2 renderer is disposed.");
        const gl = this.gl;
        const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
        const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | number[];
        if (width > maxTextureSize || height > maxTextureSize || width > maxViewport[0] || height > maxViewport[1]) throw new LutWebGLError("Image is larger than the WebGL2 texture limit.");
        if (this.canvas.width !== width) this.canvas.width = width;
        if (this.canvas.height !== height) this.canvas.height = height;
        if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) throw new LutWebGLError("Image is larger than the WebGL2 drawing buffer limit.");
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
        if (gl.getError() !== gl.NO_ERROR) throw new LutWebGLError("Image could not be uploaded to WebGL2.");
    }

    render(values: AdjustUniformValues) {
        if (this.disposed || this.lost) throw new LutWebGLError("WebGL2 renderer is disposed.");
        const gl = this.gl;
        if (gl.isContextLost()) {
            this.lost = true;
            throw new LutWebGLError("WebGL2 context was lost.");
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(this.program);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.uniform1i(this.imageLocation, 0);
        for (const kind of IMAGE_ADJUST_KINDS) gl.uniform1f(this.uniformLocations[kind], values[kind]);
        gl.bindVertexArray(this.vao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindVertexArray(null);
        if (gl.getError() !== gl.NO_ERROR) throw new LutWebGLError("WebGL2 rendering failed.");
        if (this.lost || gl.isContextLost()) throw new LutWebGLError("WebGL2 context was lost while rendering.");
    }

    private releaseResources() {
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.deleteTexture(this.texture);
        gl.deleteBuffer(this.buffer);
        gl.deleteVertexArray(this.vao);
        gl.deleteProgram(this.program);
    }

    dispose(loseContext = true) {
        if (this.disposed) return;
        this.disposed = true;
        unlistenContextLost(this.canvas, this.onLost);
        this.releaseResources();
        if (loseContext) this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
}

export type RenderOpsStackWebGLOptions = {
    resolveLut: (reference: CanvasLutReference) => Lut3D | null | undefined;
    checkAborted?: () => void;
    onContextLost?: () => void;
};

export type OpsWebGLPipeline = {
    canvas: LutCanvas;
    width: number;
    height: number;
    dispose: () => void;
};

/**
 * Runs segmented ops as WebGL2 passes: one AdjustWebGLRenderer pass per adjust run and the existing
 * LutWebGLRenderer pass per LUT op. The final canvas holds the rendered pixels and stays valid until
 * `dispose()` is called; intermediate contexts are released once the next pass has uploaded them.
 */
export function renderOpsStackWebGL(
    source: TexImageSource,
    width: number,
    height: number,
    segments: readonly ImageOpSegment[],
    options: RenderOpsStackWebGLOptions,
): OpsWebGLPipeline {
    if (!segments.length) throw new LutWebGLError("No image ops to render.");
    let currentSource: TexImageSource = source;
    let currentCanvas: LutCanvas | null = null;
    let disposeCurrent: (() => void) | null = null;
    try {
        for (const segment of segments) {
            options.checkAborted?.();
            const canvas = createLutCanvas(width, height, true);
            if (segment.kind === "adjust") {
                if (hasDuplicateAdjustKinds(segment.ops)) throw new LutWebGLError("Duplicate adjustment kinds require the CPU fallback.");
                const renderer = new AdjustWebGLRenderer(canvas, options.onContextLost);
                try {
                    renderer.setSource(currentSource, width, height);
                    disposeCurrent?.();
                    disposeCurrent = null;
                    renderer.render(adjustUniformsForOps(segment.ops));
                } catch (error) {
                    renderer.dispose();
                    throw error;
                }
                disposeCurrent = () => renderer.dispose();
            } else {
                const lut = options.resolveLut(segment.op.lut);
                if (!lut) throw new LutWebGLError("Unresolved LUT reference in image op stack.");
                const renderer = new LutWebGLRenderer(canvas, lut, options.onContextLost);
                try {
                    // LutWebGLRenderer only needs a TexImageSource here (ImageBitmap or the previous pass canvas).
                    renderer.setSource(currentSource as ImageBitmap, width, height);
                    disposeCurrent?.();
                    disposeCurrent = null;
                    renderer.render(segment.op.mix);
                } catch (error) {
                    renderer.dispose();
                    throw error;
                }
                disposeCurrent = () => renderer.dispose();
            }
            currentSource = canvas;
            currentCanvas = canvas;
        }
    } catch (error) {
        disposeCurrent?.();
        throw error;
    }
    const finalCanvas = currentCanvas;
    if (!finalCanvas) throw new LutWebGLError("No image ops to render.");
    return {
        canvas: finalCanvas,
        width,
        height,
        dispose: () => {
            disposeCurrent?.();
            disposeCurrent = null;
        },
    };
}

export type OrientedCanvasTransform = {
    width: number;
    height: number;
    /** Canvas 2D setTransform matrix [a, b, c, d, e, f] mapping continuous source coords into oriented output. */
    matrix: readonly [number, number, number, number, number, number];
};

/**
 * Canvas 2D transform matrix matching shared `transformPixelData` exactly (flips in source space,
 * then clockwise rotation, continuous coordinates with pixel centers at +0.5). No resampling.
 */
export function orientedCanvasTransform(width: number, height: number, transform?: Partial<ImageTransform> | null): OrientedCanvasTransform {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !Number.isInteger(width) || !Number.isInteger(height)) {
        throw new RangeError("Image dimensions must be positive integers.");
    }
    const normalized = normalizeImageTransform(transform);
    const output = transformDimensions(width, height, normalized);
    const flipH = normalized.flipH;
    let matrix: readonly [number, number, number, number, number, number];
    switch (normalized.rotate) {
        case 90:
            matrix = flipH ? [0, -1, -1, 0, height, width] : [0, 1, -1, 0, height, 0];
            break;
        case 180:
            matrix = flipH ? [1, 0, 0, -1, 0, height] : [-1, 0, 0, -1, width, height];
            break;
        case 270:
            matrix = flipH ? [0, 1, 1, 0, 0, 0] : [0, -1, 1, 0, 0, width];
            break;
        default:
            matrix = flipH ? [-1, 0, 0, 1, width, 0] : [1, 0, 0, 1, 0, 0];
            break;
    }
    return { width: output.width, height: output.height, matrix };
}

/** Draw a source into a new canvas oriented by a 90-degree transform (no smoothing / no resampling). */
export function drawOrientedImage(
    source: CanvasImageSource,
    width: number,
    height: number,
    transform?: Partial<ImageTransform> | null,
): { canvas: LutCanvas; width: number; height: number } {
    const oriented = orientedCanvasTransform(width, height, transform);
    const canvas = createLutCanvas(oriented.width, oriented.height, true);
    const context = getLut2DContext(canvas);
    if (!context) throw new Error("2D canvas context is not available.");
    context.imageSmoothingEnabled = false;
    const [a, b, c, d, e, f] = oriented.matrix;
    context.setTransform(a, b, c, d, e, f);
    context.drawImage(source, 0, 0);
    context.setTransform(1, 0, 0, 1, 0, 0);
    return { canvas, width: oriented.width, height: oriented.height };
}
