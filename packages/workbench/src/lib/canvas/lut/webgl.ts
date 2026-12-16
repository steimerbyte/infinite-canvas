import { toUint8RGBA, type Lut3D } from "@infinite-canvas/shared/canvas/lut/cube";

/** Canvas element or OffscreenCanvas: the WebGL renderer works with either. */
export type LutCanvas = HTMLCanvasElement | OffscreenCanvas;

function isOffscreenCanvas(canvas: LutCanvas): canvas is OffscreenCanvas {
    return typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas;
}

export function createLutCanvas(width: number, height: number, preferOffscreen = false): LutCanvas {
    let canvas: LutCanvas;
    if (preferOffscreen && typeof OffscreenCanvas !== "undefined") canvas = new OffscreenCanvas(width, height);
    else if (typeof document !== "undefined") canvas = document.createElement("canvas");
    else if (typeof OffscreenCanvas !== "undefined") canvas = new OffscreenCanvas(width, height);
    else throw new LutWebGLError("Image processing is not available in this browser.");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

export function getLut2DContext(canvas: LutCanvas): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
    if (isOffscreenCanvas(canvas)) return canvas.getContext("2d");
    return canvas.getContext("2d");
}

export function getLutWebGL2Context(canvas: LutCanvas): WebGL2RenderingContext | null {
    if (isOffscreenCanvas(canvas)) return (canvas.getContext("webgl2", CONTEXT_ATTRIBUTES) as WebGL2RenderingContext | null) ?? null;
    return canvas.getContext("webgl2", CONTEXT_ATTRIBUTES);
}

export async function encodeLutCanvas(canvas: LutCanvas, type = "image/png", quality?: number): Promise<Blob> {
    if (isOffscreenCanvas(canvas)) {
        return canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
    }
    const { promise, resolve, reject } = Promise.withResolvers<Blob>();
    canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new LutWebGLError("Failed to encode the processed image as PNG."));
    }, type, quality);
    return promise;
}

const CONTEXT_LOST_EVENTS = ["webglcontextlost", "contextlost"] as const;

function listenContextLost(canvas: EventTarget, listener: (event: Event) => void) {
    for (const type of CONTEXT_LOST_EVENTS) canvas.addEventListener(type, listener);
}

function unlistenContextLost(canvas: EventTarget, listener: (event: Event) => void) {
    for (const type of CONTEXT_LOST_EVENTS) canvas.removeEventListener(type, listener);
}

export class LutWebGLError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "LutWebGLError";
    }
}

const VERTEX_SOURCE = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
    gl_Position = vec4(aPosition, 0.0, 1.0);
    vUv = vec2(aPosition.x * 0.5 + 0.5, 0.5 - aPosition.y * 0.5);
}`;

const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D uImage;
uniform sampler3D uLut;
uniform float uLutSize;
uniform vec3 uDomainMin;
uniform vec3 uDomainMax;
uniform float uMix;
in vec2 vUv;
out vec4 outColor;
void main() {
    vec4 source = texture(uImage, vUv);
    vec3 normalized = clamp((source.rgb - uDomainMin) / (uDomainMax - uDomainMin), 0.0, 1.0);
    vec3 coordinate = (normalized * (uLutSize - 1.0) + 0.5) / uLutSize;
    vec3 graded = texture(uLut, coordinate).rgb;
    outColor = vec4(mix(source.rgb, graded, uMix), source.a);
}`;

type Uniforms = {
    image: WebGLUniformLocation | null;
    lut: WebGLUniformLocation | null;
    size: WebGLUniformLocation | null;
    domainMin: WebGLUniformLocation | null;
    domainMax: WebGLUniformLocation | null;
    mix: WebGLUniformLocation | null;
};

function createProgram(gl: WebGL2RenderingContext) {
    const compile = (type: number, source: string) => {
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
    };
    const vertex = compile(gl.VERTEX_SHADER, VERTEX_SOURCE);
    let fragment: WebGLShader | null = null;
    let program: WebGLProgram | null = null;
    try {
        fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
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

class LutGLResources {
    private readonly gl: WebGL2RenderingContext;
    private readonly canvas: LutCanvas;
    private readonly program: WebGLProgram;
    private readonly vao: WebGLVertexArrayObject;
    private readonly buffer: WebGLBuffer;
    private readonly imageTexture: WebGLTexture;
    private readonly lutTexture: WebGLTexture;
    private readonly uniforms: Uniforms;
    private lut: Lut3D;
    private disposed = false;

    constructor(gl: WebGL2RenderingContext, canvas: LutCanvas, lut: Lut3D) {
        this.gl = gl;
        this.canvas = canvas;
        this.lut = lut;
        this.program = createProgram(gl);
        const vao = gl.createVertexArray();
        const buffer = gl.createBuffer();
        const imageTexture = gl.createTexture();
        const lutTexture = gl.createTexture();
        if (!vao || !buffer || !imageTexture || !lutTexture) throw new LutWebGLError("WebGL2 resource creation failed.");
        this.vao = vao;
        this.buffer = buffer;
        this.imageTexture = imageTexture;
        this.lutTexture = lutTexture;

        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const positionLocation = gl.getAttribLocation(this.program, "aPosition");
        if (positionLocation < 0) throw new LutWebGLError("WebGL2 vertex attribute is missing.");
        gl.enableVertexAttribArray(positionLocation);
        gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);

        gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        const image = gl.getUniformLocation(this.program, "uImage");
        const lutUniform = gl.getUniformLocation(this.program, "uLut");
        const size = gl.getUniformLocation(this.program, "uLutSize");
        const domainMin = gl.getUniformLocation(this.program, "uDomainMin");
        const domainMax = gl.getUniformLocation(this.program, "uDomainMax");
        const mix = gl.getUniformLocation(this.program, "uMix");
        if (!image || !lutUniform || !size || !domainMin || !domainMax || !mix) throw new LutWebGLError("WebGL2 shader uniforms are missing.");
        this.uniforms = { image, lut: lutUniform, size, domainMin, domainMax, mix };
        this.uploadLut(lut);
    }

    uploadLut(lut: Lut3D) {
        const gl = this.gl;
        const max3d = gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) as number;
        if (lut.size > max3d) throw new LutWebGLError(`LUT size ${lut.size} exceeds the WebGL2 3D texture limit of ${max3d}.`);
        this.lut = lut;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_3D, this.lutTexture);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, lut.size, lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, toUint8RGBA(lut));
        if (gl.getError() !== gl.NO_ERROR) throw new LutWebGLError("LUT could not be uploaded to WebGL2.");
    }

    uploadSource(source: TexImageSource, width: number, height: number) {
        if (this.disposed) throw new LutWebGLError("WebGL2 renderer is disposed.");
        const gl = this.gl;
        const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
        const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | number[];
        if (width > maxTextureSize || height > maxTextureSize || width > maxViewport[0] || height > maxViewport[1]) throw new LutWebGLError("Image is larger than the WebGL2 texture limit.");
        if (this.canvas.width !== width) this.canvas.width = width;
        if (this.canvas.height !== height) this.canvas.height = height;
        if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) throw new LutWebGLError("Image is larger than the WebGL2 drawing buffer limit.");
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
        if (gl.getError() !== gl.NO_ERROR) throw new LutWebGLError("Image could not be uploaded to WebGL2.");
    }

    draw(mix: number) {
        if (this.disposed) throw new LutWebGLError("WebGL2 renderer is disposed.");
        const gl = this.gl;
        if (gl.isContextLost()) throw new LutWebGLError("WebGL2 context was lost.");
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(this.program);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.imageTexture);
        gl.uniform1i(this.uniforms.image, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_3D, this.lutTexture);
        gl.uniform1i(this.uniforms.lut, 1);
        gl.uniform1f(this.uniforms.size, this.lut.size);
        gl.uniform3f(this.uniforms.domainMin, this.lut.domainMin[0], this.lut.domainMin[1], this.lut.domainMin[2]);
        gl.uniform3f(this.uniforms.domainMax, this.lut.domainMax[0], this.lut.domainMax[1], this.lut.domainMax[2]);
        gl.uniform1f(this.uniforms.mix, Math.min(1, Math.max(0, mix)));
        gl.bindVertexArray(this.vao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindVertexArray(null);
        if (gl.getError() !== gl.NO_ERROR) throw new LutWebGLError("WebGL2 rendering failed.");
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindTexture(gl.TEXTURE_3D, null);
        gl.deleteTexture(this.imageTexture);
        gl.deleteTexture(this.lutTexture);
        gl.deleteBuffer(this.buffer);
        gl.deleteVertexArray(this.vao);
        gl.deleteProgram(this.program);
    }
}

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false };

export class LutWebGLRenderer {
    private readonly canvas: LutCanvas;
    private readonly gl: WebGL2RenderingContext;
    private readonly resources: LutGLResources;
    private readonly onLost: (event: Event) => void;
    private disposed = false;

    constructor(canvas: LutCanvas, lut: Lut3D, onContextLost?: () => void) {
        const gl = getLutWebGL2Context(canvas);
        if (!gl) throw new LutWebGLError("WebGL2 is not available in this browser.");
        this.canvas = canvas;
        this.gl = gl;
        try {
            this.resources = new LutGLResources(gl, canvas, lut);
        } catch (error) {
            gl.getExtension("WEBGL_lose_context")?.loseContext();
            throw error;
        }
        this.onLost = (event) => {
            if (this.disposed) return;
            event.preventDefault();
            this.dispose();
            onContextLost?.();
        };
        listenContextLost(canvas, this.onLost);
    }

    setSource(source: ImageBitmap, width: number, height: number) {
        this.resources.uploadSource(source, width, height);
    }

    setLut(lut: Lut3D) {
        this.resources.uploadLut(lut);
    }

    render(mix: number) {
        this.resources.draw(mix);
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        unlistenContextLost(this.canvas, this.onLost);
        this.resources.dispose();
        this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
}

export async function renderLutWithWebGL(bitmap: ImageBitmap, lut: Lut3D, mix: number, options: { canvas?: LutCanvas } = {}): Promise<Blob> {
    const canvas = options.canvas ?? createLutCanvas(bitmap.width, bitmap.height);
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const gl = getLutWebGL2Context(canvas);
    if (!gl) throw new LutWebGLError("WebGL2 is not available in this browser.");
    let contextLost = false;
    const onLost = (event: Event) => {
        event.preventDefault();
        contextLost = true;
    };
    listenContextLost(canvas, onLost);
    let resources: LutGLResources | undefined;
    try {
        resources = new LutGLResources(gl, canvas, lut);
        resources.uploadSource(bitmap, bitmap.width, bitmap.height);
        resources.draw(mix);
        if (contextLost || gl.isContextLost()) throw new LutWebGLError("WebGL2 context was lost while rendering.");
        const blob = await encodeLutCanvas(canvas, "image/png");
        if (contextLost || gl.isContextLost()) throw new LutWebGLError("WebGL2 context was lost while rendering.");
        return blob;
    } finally {
        unlistenContextLost(canvas, onLost);
        resources?.dispose();
        gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
}
