export interface WebGLHardwareProfile {
  isSoftwareGl: boolean;
  isConstrainedCaps: boolean;
  maxVaryingVectors: number;
  maxTextureImageUnits: number;
  maxVertexUniformVectors: number;
}

let cachedProfile: WebGLHardwareProfile | null = null;

/**
 * Inspects actual WebGL2 hardware limits once and caches the result.
 * Never throws; defaults conservatively when WebGL2 is unavailable or software-emulated.
 */
export function detectWebGLCapabilities(): WebGLHardwareProfile {
  if (cachedProfile) return cachedProfile;
  try {
    if (typeof document === 'undefined') {
      cachedProfile = {
        isSoftwareGl: false,
        isConstrainedCaps: false,
        maxVaryingVectors: 16,
        maxTextureImageUnits: 16,
        maxVertexUniformVectors: 256,
      };
      return cachedProfile;
    }

    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) {
      cachedProfile = {
        isSoftwareGl: true,
        isConstrainedCaps: true,
        maxVaryingVectors: 8,
        maxTextureImageUnits: 8,
        maxVertexUniformVectors: 128,
      };
      return cachedProfile;
    }

    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererParam = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(rendererParam) ?? '');
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);

    const maxVaryingVectors = Number(gl.getParameter(gl.MAX_VARYING_VECTORS) ?? 15);
    const maxTextureImageUnits = Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) ?? 16);
    const maxVertexUniformVectors = Number(gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) ?? 256);

    const isConstrainedCaps =
      isSoftwareGl ||
      maxVaryingVectors < 15 ||
      maxTextureImageUnits < 16 ||
      maxVertexUniformVectors < 256;

    gl.getExtension('WEBGL_lose_context')?.loseContext();

    cachedProfile = {
      isSoftwareGl,
      isConstrainedCaps,
      maxVaryingVectors,
      maxTextureImageUnits,
      maxVertexUniformVectors,
    };
    return cachedProfile;
  } catch {
    cachedProfile = {
      isSoftwareGl: true,
      isConstrainedCaps: true,
      maxVaryingVectors: 8,
      maxTextureImageUnits: 8,
      maxVertexUniformVectors: 128,
    };
    return cachedProfile;
  }
}
