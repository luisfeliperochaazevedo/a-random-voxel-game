(function () {
  window.RVG = window.RVG || {};

  const CHUNK_SIZE = 16;

  // Lightweight mat4 utilities (column-major Float32Array)
  function mat4Create() {
    const out = new Float32Array(16);
    out[0] = out[5] = out[10] = out[15] = 1;
    return out;
  }

  function mat4Perspective(out, fovyRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovyRad * 0.5);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) / (near - far);
    out[11] = -1;
    out[14] = (2 * far * near) / (near - far);
    return out;
  }

  function mat4LookAngles(out, px, py, pz, yaw, pitch) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    // Forward direction: (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
    const fx = -sy * cp, fy = sp, fz = -cy * cp;
    // Right = normalize(forward x (0,1,0)) = (cy, 0, -sy)
    const rx = cy, ry = 0, rz = -sy;
    // Up = right x forward
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    out[0] = rx;  out[4] = ry;  out[8]  = rz;  out[12] = -(rx * px + ry * py + rz * pz);
    out[1] = ux;  out[5] = uy;  out[9]  = uz;  out[13] = -(ux * px + uy * py + uz * pz);
    out[2] = -fx; out[6] = -fy; out[10] = -fz; out[14] = (fx * px + fy * py + fz * pz);
    out[3] = 0;   out[7] = 0;   out[11] = 0;   out[15] = 1;
    return out;
  }

  function mat4Multiply(out, a, b) {
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  function extractFrustumPlanes(m, planes) {
    // 6 planes [a, b, c, d]
    // Left
    planes[0][0] = m[3] + m[0]; planes[0][1] = m[7] + m[4]; planes[0][2] = m[11] + m[8]; planes[0][3] = m[15] + m[12];
    // Right
    planes[1][0] = m[3] - m[0]; planes[1][1] = m[7] - m[4]; planes[1][2] = m[11] - m[8]; planes[1][3] = m[15] - m[12];
    // Bottom
    planes[2][0] = m[3] + m[1]; planes[2][1] = m[7] + m[5]; planes[2][2] = m[11] + m[9]; planes[2][3] = m[15] + m[13];
    // Top
    planes[3][0] = m[3] - m[1]; planes[3][1] = m[7] - m[5]; planes[3][2] = m[11] - m[9]; planes[3][3] = m[15] - m[13];
    // Near
    planes[4][0] = m[3] + m[2]; planes[4][1] = m[7] + m[6]; planes[4][2] = m[11] + m[10]; planes[4][3] = m[15] + m[14];
    // Far
    planes[5][0] = m[3] - m[2]; planes[5][1] = m[7] - m[6]; planes[5][2] = m[11] - m[10]; planes[5][3] = m[15] - m[14];

    for (let i = 0; i < 6; i++) {
      const p = planes[i];
      const len = Math.hypot(p[0], p[1], p[2]) || 1;
      p[0] /= len; p[1] /= len; p[2] /= len; p[3] /= len;
    }
  }

  function isBoxInFrustum(planes, minX, minY, minZ, maxX, maxY, maxZ) {
    for (let i = 0; i < 6; i++) {
      const p = planes[i];
      const px = p[0] >= 0 ? maxX : minX;
      const py = p[1] >= 0 ? maxY : minY;
      const pz = p[2] >= 0 ? maxZ : minZ;
      if (p[0] * px + p[1] * py + p[2] * pz + p[3] < 0) return false;
    }
    return true;
  }

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('Shader error:', gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function linkProgram(gl, vsSrc, fsSrc) {
    const prog = gl.createProgram();
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(prog));
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  // ==================== SHADERS ====================
  const VOXEL_VS = `#version 300 es
  precision highp float;

  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec2 aUV;
  layout(location = 2) in vec2 aTex;
  layout(location = 3) in vec4 aColorAO;
  layout(location = 4) in vec4 aLightFlags;

  uniform mat4 uViewProj;
  uniform vec3 uChunkPos;
  uniform vec3 uCamPos;

  out vec2 vUV;
  out float vTexLayer;
  out float vOverlayLayer;
  out vec3 vColor;
  out float vAO;
  out float vSky;
  out float vBlock;
  out float vWaterFlag;
  out float vShade;
  out float vDist;

  void main() {
    vec3 worldPos = aPos + uChunkPos;
    vUV = aUV;
    vTexLayer = aTex.x;
    vOverlayLayer = aTex.y;
    vColor = aColorAO.rgb;
    vAO = aColorAO.a;
    vSky = aLightFlags.x;
    vBlock = aLightFlags.y;
    vWaterFlag = aLightFlags.z;
    vShade = aLightFlags.w;
    vDist = length(worldPos - uCamPos);
    gl_Position = uViewProj * vec4(worldPos, 1.0);
  }`;

  const VOXEL_FS = `#version 300 es
  precision highp float;
  precision highp sampler2DArray;

  uniform sampler2DArray uAtlas;
  uniform float uTime;
  uniform float uSunLevel;
  uniform vec3 uSkyHorizon;
  uniform float uFogStart;
  uniform float uFogEnd;
  uniform float uTranslucentPass;
  uniform float uUnderwater;

  in vec2 vUV;
  in float vTexLayer;
  in float vOverlayLayer;
  in vec3 vColor;
  in float vAO;
  in float vSky;
  in float vBlock;
  in float vWaterFlag;
  in float vShade;
  in float vDist;

  out vec4 fragColor;

  void main() {
    vec2 uv = vUV;
    if (vWaterFlag > 0.5) {
      uv += vec2(uTime * 0.16, sin(uv.x * 3.14 + uTime * 1.8) * 0.05 + uTime * 0.09);
    }

    vec4 tex = texture(uAtlas, vec3(uv, vTexLayer));
    if (uTranslucentPass < 0.5 && tex.a < 0.45) {
      discard;
    }

    vec3 albedo;
    if (vOverlayLayer >= 0.0) {
      vec4 ov = texture(uAtlas, vec3(uv, vOverlayLayer));
      vec3 baseDirt = tex.rgb * vShade;
      vec3 grassLip = ov.rgb * vColor;
      albedo = mix(baseDirt, grassLip, ov.a);
    } else {
      albedo = tex.rgb * vColor;
    }

    // Lighting: sky light modulated by sun level + warm block light
    float skyVal = pow(vSky, 1.35) * uSunLevel;
    float blkVal = pow(vBlock, 1.45);
    vec3 skyCol = vec3(1.0, 0.99, 0.96) * skyVal;
    vec3 blkCol = vec3(1.05, 0.84, 0.58) * blkVal;
    vec3 ambient = vec3(0.08, 0.09, 0.12);
    vec3 light = max(ambient + skyCol, blkCol);
    light = clamp(light, vec3(0.06), vec3(1.15)) * vAO;

    vec3 lit = albedo * light;

    float fogT = clamp((vDist - uFogStart) / max(1.0, uFogEnd - uFogStart), 0.0, 1.0);
    fogT = fogT * fogT;
    if (uUnderwater > 0.5) {
      float uwFog = clamp(vDist / 32.0, 0.0, 0.9);
      lit = mix(lit, vec3(0.05, 0.24, 0.44), uwFog);
    } else {
      lit = mix(lit, uSkyHorizon, fogT);
    }

    float outAlpha = uTranslucentPass > 0.5 ? tex.a : 1.0;
    if (vWaterFlag > 0.5) {
      outAlpha = mix(outAlpha, 0.0, fogT * 0.85);
    }

    fragColor = vec4(lit, outAlpha);
  }`;

  const SKY_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec2 aPos;
  uniform mat4 uInvViewProj;
  out vec3 vRayDir;
  void main() {
    vec4 nearP = uInvViewProj * vec4(aPos, -1.0, 1.0);
    vec4 farP  = uInvViewProj * vec4(aPos,  1.0, 1.0);
    vRayDir = (farP.xyz / farP.w) - (nearP.xyz / nearP.w);
    gl_Position = vec4(aPos, 0.9999, 1.0);
  }`;

  const SKY_FS = `#version 300 es
  precision highp float;
  in vec3 vRayDir;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSunDir;
  uniform float uNightAmount;
  out vec4 fragColor;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  void main() {
    vec3 d = normalize(vRayDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(h, 0.55));

    // Sun & Moon
    float sunDot = dot(d, uSunDir);
    if (sunDot > 0.9965) {
      sky = mix(sky, vec3(1.0, 0.96, 0.82), smoothstep(0.9965, 0.9985, sunDot));
    } else if (sunDot > 0.94) {
      float halo = pow((sunDot - 0.94) / 0.06, 2.5) * 0.35;
      sky += vec3(1.0, 0.72, 0.42) * halo * (1.0 - uNightAmount * 0.7);
    }

    float moonDot = dot(d, -uSunDir);
    if (moonDot > 0.9972) {
      sky = mix(sky, vec3(0.86, 0.92, 1.0), smoothstep(0.9972, 0.9988, moonDot));
    }

    // Subtle crisp pixel stars at night
    if (uNightAmount > 0.05 && d.y > 0.05) {
      vec3 cell = floor(d * 180.0);
      float r = hash31(cell);
      if (r > 0.9945) {
        sky += vec3(0.85, 0.9, 1.0) * uNightAmount * smoothstep(0.05, 0.25, d.y);
      }
    }

    fragColor = vec4(sky, 1.0);
  }`;

  const LINE_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  uniform mat4 uViewProj;
  uniform vec3 uOffset;
  uniform vec3 uScale;
  void main() {
    gl_Position = uViewProj * vec4(aPos * uScale + uOffset, 1.0);
  }`;

  const LINE_FS = `#version 300 es
  precision highp float;
  uniform vec4 uColor;
  out vec4 fragColor;
  void main() {
    fragColor = uColor;
  }`;

  const CLOUD_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  uniform mat4 uViewProj;
  uniform vec3 uCloudOffset;
  uniform vec3 uCamPos;
  out float vDist;
  out float vShade;
  void main() {
    vec3 wp = aPos + uCloudOffset;
    vDist = length(wp.xz - uCamPos.xz);
    vShade = aPos.y > 0.5 ? 1.0 : 0.84;
    gl_Position = uViewProj * vec4(wp, 1.0);
  }`;

  const CLOUD_FS = `#version 300 es
  precision highp float;
  in float vDist;
  in float vShade;
  uniform vec3 uCloudColor;
  uniform float uCloudAlpha;
  out vec4 fragColor;
  void main() {
    float fade = 1.0 - smoothstep(90.0, 200.0, vDist);
    if (fade <= 0.01) discard;
    fragColor = vec4(uCloudColor * vShade, uCloudAlpha * fade);
  }`;

  function invertMat4(out, m) {
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;

    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1.0 / det;

    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  }

  function lerp3(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        powerPreference: 'high-performance',
      });
      if (!gl) {
        alert('WebGL2 is required to run A Random Voxel game.');
        throw new Error('WebGL2 unsupported');
      }
      this.gl = gl;

      this.voxelProg = linkProgram(gl, VOXEL_VS, VOXEL_FS);
      this.skyProg = linkProgram(gl, SKY_VS, SKY_FS);
      this.lineProg = linkProgram(gl, LINE_VS, LINE_FS);
      this.cloudProg = linkProgram(gl, CLOUD_VS, CLOUD_FS);

      this.u = {
        vViewProj: gl.getUniformLocation(this.voxelProg, 'uViewProj'),
        vChunkPos: gl.getUniformLocation(this.voxelProg, 'uChunkPos'),
        vCamPos: gl.getUniformLocation(this.voxelProg, 'uCamPos'),
        vAtlas: gl.getUniformLocation(this.voxelProg, 'uAtlas'),
        vTime: gl.getUniformLocation(this.voxelProg, 'uTime'),
        vSunLevel: gl.getUniformLocation(this.voxelProg, 'uSunLevel'),
        vSkyHorizon: gl.getUniformLocation(this.voxelProg, 'uSkyHorizon'),
        vFogStart: gl.getUniformLocation(this.voxelProg, 'uFogStart'),
        vFogEnd: gl.getUniformLocation(this.voxelProg, 'uFogEnd'),
        vTranslucentPass: gl.getUniformLocation(this.voxelProg, 'uTranslucentPass'),
        vUnderwater: gl.getUniformLocation(this.voxelProg, 'uUnderwater'),

        sInvViewProj: gl.getUniformLocation(this.skyProg, 'uInvViewProj'),
        sZenith: gl.getUniformLocation(this.skyProg, 'uSkyZenith'),
        sHorizon: gl.getUniformLocation(this.skyProg, 'uSkyHorizon'),
        sSunDir: gl.getUniformLocation(this.skyProg, 'uSunDir'),
        sNight: gl.getUniformLocation(this.skyProg, 'uNightAmount'),

        lViewProj: gl.getUniformLocation(this.lineProg, 'uViewProj'),
        lOffset: gl.getUniformLocation(this.lineProg, 'uOffset'),
        lScale: gl.getUniformLocation(this.lineProg, 'uScale'),
        lColor: gl.getUniformLocation(this.lineProg, 'uColor'),

        cViewProj: gl.getUniformLocation(this.cloudProg, 'uViewProj'),
        cOffset: gl.getUniformLocation(this.cloudProg, 'uCloudOffset'),
        cCamPos: gl.getUniformLocation(this.cloudProg, 'uCamPos'),
        cColor: gl.getUniformLocation(this.cloudProg, 'uCloudColor'),
        cAlpha: gl.getUniformLocation(this.cloudProg, 'uCloudAlpha'),
      };

      this.atlas = RVG.Textures.buildTextureArray(gl);

      this.proj = mat4Create();
      this.view = mat4Create();
      this.viewProj = mat4Create();
      this.invViewProj = mat4Create();
      this.frustum = Array.from({ length: 6 }, () => [0, 0, 0, 0]);

      this._initSkyQuad();
      this._initWireBox();
      this._initClouds();
      this._initUnitCubeBuffers();

      this.drawCalls = 0;
      this.renderedChunks = 0;
      this.pixelRatio = 1.0;
    }

    _initSkyQuad() {
      const gl = this.gl;
      this.skyVAO = gl.createVertexArray();
      gl.bindVertexArray(this.skyVAO);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }

    _initWireBox() {
      const gl = this.gl;
      const e = 0.003;
      const a = -e, b = 1 + e;
      const verts = new Float32Array([
        a, a, a, b, a, a,  b, a, a, b, a, b,  b, a, b, a, a, b,  a, a, b, a, a, a,
        a, b, a, b, b, a,  b, b, a, b, b, b,  b, b, b, a, b, b,  a, b, b, a, b, a,
        a, a, a, a, b, a,  b, a, a, b, b, a,  b, a, b, b, b, b,  a, a, b, a, b, b,
      ]);
      this.wireVAO = gl.createVertexArray();
      gl.bindVertexArray(this.wireVAO);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }

    _initClouds() {
      const gl = this.gl;
      const rand = RVG.Noise.mulberry32(998877);
      const boxes = [];
      const addBox = (x, z, w, d) => {
        const y0 = 0, y1 = 1;
        // 6 faces * 2 tris * 3 verts * 3 floats
        const pushQuad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
          boxes.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
        };
        pushQuad(x, y1, z + d, x + w, y1, z + d, x + w, y1, z, x, y1, z); // top
        pushQuad(x, y0, z, x + w, y0, z, x + w, y0, z + d, x, y0, z + d); // bottom
        pushQuad(x, y0, z + d, x + w, y0, z + d, x + w, y1, z + d, x, y1, z + d);
        pushQuad(x + w, y0, z, x, y0, z, x, y1, z, x + w, y1, z);
        pushQuad(x + w, y0, z + d, x + w, y0, z, x + w, y1, z, x + w, y1, z + d);
        pushQuad(x, y0, z, x, y0, z + d, x, y1, z + d, x, y1, z);
      };

      for (let i = 0; i < 65; i++) {
        const cx = (rand() - 0.5) * 320;
        const cz = (rand() - 0.5) * 320;
        const w = 10 + rand() * 22;
        const d = 8 + rand() * 18;
        addBox(cx, cz, w, d);
        if (rand() < 0.6) addBox(cx + 4, cz - 4, w * 0.7, d * 0.7);
      }

      this.cloudVertCount = boxes.length / 3;
      this.cloudVAO = gl.createVertexArray();
      gl.bindVertexArray(this.cloudVAO);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(boxes), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }

    _initUnitCubeBuffers() {
      // Dynamic small batch buffer for falling blocks & particles using VOXEL shader
      const gl = this.gl;
      this.dynVAO = gl.createVertexArray();
      this.dynVBO = gl.createBuffer();
      this.dynIBO = gl.createBuffer();
      gl.bindVertexArray(this.dynVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dynVBO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.dynIBO);
      this._setupVoxelAttribs();
      gl.bindVertexArray(null);
    }

    _setupVoxelAttribs() {
      const gl = this.gl;
      const S = RVG.Mesher.STRIDE_BYTES;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, S, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, S, 20);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, S, 28);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, S, 32);
    }

    uploadChunkMesh(chunk, meshData) {
      const gl = this.gl;
      if (!chunk.glMesh) {
        chunk.glMesh = {
          opaqueVAO: null, opaqueVBO: null, opaqueIBO: null, opaqueCount: 0,
          transVAO: null, transVBO: null, transIBO: null, transCount: 0,
        };
      }
      const m = chunk.glMesh;

      const uploadPart = (part, prefix) => {
        if (!part || part.indexCount === 0) {
          m[prefix + 'Count'] = 0;
          return;
        }
        if (!m[prefix + 'VAO']) {
          m[prefix + 'VAO'] = gl.createVertexArray();
          m[prefix + 'VBO'] = gl.createBuffer();
          m[prefix + 'IBO'] = gl.createBuffer();
          gl.bindVertexArray(m[prefix + 'VAO']);
          gl.bindBuffer(gl.ARRAY_BUFFER, m[prefix + 'VBO']);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m[prefix + 'IBO']);
          this._setupVoxelAttribs();
          gl.bindVertexArray(null);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, m[prefix + 'VBO']);
        gl.bufferData(gl.ARRAY_BUFFER, part.vertices, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m[prefix + 'IBO']);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.indices, gl.STATIC_DRAW);
        m[prefix + 'Count'] = part.indexCount;
      };

      uploadPart(meshData.opaque, 'opaque');
      uploadPart(meshData.translucent, 'trans');
    }

    disposeChunkMesh(chunk) {
      const gl = this.gl;
      const m = chunk.glMesh;
      if (!m) return;
      for (const prefix of ['opaque', 'trans']) {
        if (m[prefix + 'VAO']) gl.deleteVertexArray(m[prefix + 'VAO']);
        if (m[prefix + 'VBO']) gl.deleteBuffer(m[prefix + 'VBO']);
        if (m[prefix + 'IBO']) gl.deleteBuffer(m[prefix + 'IBO']);
      }
      chunk.glMesh = null;
    }

    resize(pixelRatio) {
      this.pixelRatio = pixelRatio;
      const dpr = Math.min(window.devicePixelRatio || 1, 2) * pixelRatio;
      const w = Math.max(1, Math.floor(window.innerWidth * dpr));
      const h = Math.max(1, Math.floor(window.innerHeight * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, w, h);
    }

    getAtmosphere(timeOfDay) {
      // timeOfDay in [0..1): 0.25 = noon, 0.5 = sunset, 0.75 = midnight, 0.0 = sunrise
      const angle = timeOfDay * Math.PI * 2;
      const sunY = Math.sin(angle);
      const sunX = Math.cos(angle);
      const sunDir = [sunX * 0.85, sunY, 0.52];
      const len = Math.hypot(sunDir[0], sunDir[1], sunDir[2]);
      sunDir[0] /= len; sunDir[1] /= len; sunDir[2] /= len;

      const dayWeight = Math.max(0, Math.min(1, (sunY + 0.15) / 0.45));
      const sunsetWeight = Math.max(0, 1 - Math.abs(sunY) / 0.24) * 0.85;
      const nightAmount = 1 - dayWeight;

      const dayZenith = [0.22, 0.54, 0.94];
      const dayHorizon = [0.65, 0.84, 0.98];
      const nightZenith = [0.02, 0.04, 0.10];
      const nightHorizon = [0.06, 0.09, 0.18];
      const sunsetHorizon = [0.95, 0.48, 0.24];

      let zenith = lerp3(nightZenith, dayZenith, dayWeight);
      let horizon = lerp3(nightHorizon, dayHorizon, dayWeight);
      horizon = lerp3(horizon, sunsetHorizon, sunsetWeight);

      const sunLevel = 0.18 + dayWeight * 0.84;

      return { sunDir, zenith, horizon, sunLevel, nightAmount };
    }

    render(world, camera, settings, timeSec, targetHit, particles) {
      const gl = this.gl;
      this.drawCalls = 0;
      this.renderedChunks = 0;

      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      const fovRad = (settings.fov * Math.PI) / 180;
      const renderDistBlocks = settings.renderDistance * CHUNK_SIZE;
      const far = Math.max(160, renderDistBlocks + 48);

      mat4Perspective(this.proj, fovRad, aspect, 0.1, far);
      mat4LookAngles(this.view, camera.x, camera.y, camera.z, camera.yaw, camera.pitch);
      mat4Multiply(this.viewProj, this.proj, this.view);
      invertMat4(this.invViewProj, this.viewProj);
      extractFrustumPlanes(this.viewProj, this.frustum);

      const atm = this.getAtmosphere(world.timeOfDay);

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.clearColor(atm.horizon[0], atm.horizon[1], atm.horizon[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // 1. Sky Dome
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.skyProg);
      gl.uniformMatrix4fv(this.u.sInvViewProj, false, this.invViewProj);
      gl.uniform3fv(this.u.sZenith, atm.zenith);
      gl.uniform3fv(this.u.sHorizon, atm.horizon);
      gl.uniform3fv(this.u.sSunDir, atm.sunDir);
      gl.uniform1f(this.u.sNight, atm.nightAmount);
      gl.bindVertexArray(this.skyVAO);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.drawCalls++;
      gl.depthMask(true);

      // Collect visible chunks
      const visible = [];
      const pcx = Math.floor(camera.x / 16);
      const pcz = Math.floor(camera.z / 16);
      const maxDistSq = (settings.renderDistance + 0.6) * (settings.renderDistance + 0.6);

      for (const chunk of world.chunks.values()) {
        if (!chunk.glMesh) continue;
        const dx = chunk.cx - pcx;
        const dz = chunk.cz - pcz;
        if (dx * dx + dz * dz > maxDistSq) continue;
        const wx = chunk.cx * 16;
        const wz = chunk.cz * 16;
        if (isBoxInFrustum(this.frustum, wx, 0, wz, wx + 16, chunk.maxSolidY + 2, wz + 16)) {
          visible.push(chunk);
        }
      }
      this.renderedChunks = visible.length;

      // Setup Voxel Shader
      gl.useProgram(this.voxelProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlas);
      gl.uniform1i(this.u.vAtlas, 0);
      gl.uniformMatrix4fv(this.u.vViewProj, false, this.viewProj);
      gl.uniform3f(this.u.vCamPos, camera.x, camera.y, camera.z);
      gl.uniform1f(this.u.vTime, timeSec);
      gl.uniform1f(this.u.vSunLevel, atm.sunLevel);
      gl.uniform3fv(this.u.vSkyHorizon, atm.horizon);
      gl.uniform1f(this.u.vFogStart, Math.max(24, renderDistBlocks * 0.58));
      gl.uniform1f(this.u.vFogEnd, Math.max(40, renderDistBlocks * 0.96));
      gl.uniform1f(this.u.vUnderwater, camera.headInWater ? 1.0 : 0.0);

      // 2. Opaque Pass
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.disable(gl.BLEND);
      gl.uniform1f(this.u.vTranslucentPass, 0.0);

      for (let i = 0; i < visible.length; i++) {
        const chunk = visible[i];
        const m = chunk.glMesh;
        if (m.opaqueCount === 0) continue;
        gl.uniform3f(this.u.vChunkPos, chunk.cx * 16, 0, chunk.cz * 16);
        gl.bindVertexArray(m.opaqueVAO);
        gl.drawElements(gl.TRIANGLES, m.opaqueCount, gl.UNSIGNED_INT, 0);
        this.drawCalls++;
      }

      // 2b. Falling sand/gravel & particles (drawn in opaque pass)
      this._renderDynamicVoxels(world, particles, camera);

      // 3. 3D Clouds (above terrain, subtle transparency)
      if (settings.clouds) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.CULL_FACE);
        gl.useProgram(this.cloudProg);
        gl.uniformMatrix4fv(this.u.cViewProj, false, this.viewProj);
        const drift = (timeSec * 1.4) % 320;
        const snapX = Math.floor(camera.x / 320) * 320 + drift;
        const snapZ = Math.floor(camera.z / 320) * 320;
        gl.uniform3f(this.u.cOffset, snapX, 108, snapZ);
        gl.uniform3f(this.u.cCamPos, camera.x, camera.y, camera.z);
        const cLum = 0.25 + atm.sunLevel * 0.75;
        gl.uniform3f(this.u.cColor, cLum, cLum, cLum * 1.02);
        gl.uniform1f(this.u.cAlpha, 0.68);
        gl.bindVertexArray(this.cloudVAO);
        gl.drawArrays(gl.TRIANGLES, 0, this.cloudVertCount);
        this.drawCalls++;
      }

      // 4. Translucent Pass (Water, Glass, Ice)
      gl.useProgram(this.voxelProg);
      gl.uniform1f(this.u.vTranslucentPass, 1.0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);

      // Sort visible back-to-front roughly by chunk center distance
      visible.sort((a, b) => {
        const da = (a.cx - pcx) ** 2 + (a.cz - pcz) ** 2;
        const db = (b.cx - pcx) ** 2 + (b.cz - pcz) ** 2;
        return db - da;
      });

      for (let i = 0; i < visible.length; i++) {
        const chunk = visible[i];
        const m = chunk.glMesh;
        if (m.transCount === 0) continue;
        gl.uniform3f(this.u.vChunkPos, chunk.cx * 16, 0, chunk.cz * 16);
        gl.bindVertexArray(m.transVAO);
        gl.drawElements(gl.TRIANGLES, m.transCount, gl.UNSIGNED_INT, 0);
        this.drawCalls++;
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);

      // 5. Targeted Block Selection Wireframe
      if (targetHit) {
        gl.useProgram(this.lineProg);
        gl.uniformMatrix4fv(this.u.lViewProj, false, this.viewProj);
        gl.uniform4f(this.u.lColor, 0.05, 0.08, 0.12, 0.85);
        gl.bindVertexArray(this.wireVAO);
        const boxes = targetHit.boxes;
        for (let i = 0; i < boxes.length; i++) {
          const bx = boxes[i];
          gl.uniform3f(this.u.lOffset, targetHit.x + bx[0], targetHit.y + bx[1], targetHit.z + bx[2]);
          gl.uniform3f(this.u.lScale, bx[3] - bx[0], bx[4] - bx[1], bx[5] - bx[2]);
          gl.drawArrays(gl.LINES, 0, 24);
          this.drawCalls++;
        }
      }

      gl.bindVertexArray(null);
    }

    _renderDynamicVoxels(world, particles) {
      const falling = world.fallingBlocks;
      const pCount = particles ? particles.length : 0;
      if (falling.length === 0 && pCount === 0) return;

      const gl = this.gl;
      const S_BYTES = RVG.Mesher.STRIDE_BYTES;
      const S_WORDS = RVG.Mesher.STRIDE_WORDS || 9;
      const totalBoxes = falling.length + pCount;
      const buf = new ArrayBuffer(totalBoxes * 24 * S_BYTES);
      const f32 = new Float32Array(buf);
      const u8 = new Uint8Array(buf);
      const idx = new Uint32Array(totalBoxes * 36);

      let vIdx = 0;
      let iIdx = 0;

      const pushBox = (cx, cy, cz, size, blockId, skyByte) => {
        const half = size * 0.5;
        const x0 = cx - half, x1 = cx + half;
        const y0 = cy, y1 = cy + size;
        const z0 = cz - half, z1 = cz + half;
        const tex = RVG.Textures.getFaceTexLayer(blockId, 0);
        const shades = [0.76, 0.76, 1.0, 0.60, 0.86, 0.86];

        const addFace = (pts, dir) => {
          const base = vIdx;
          const sh = Math.round(shades[dir] * 255);
          const uvs = [0, 1, 1, 1, 1, 0, 0, 0];
          for (let k = 0; k < 4; k++) {
            const fw = vIdx * S_WORDS;
            f32[fw] = pts[k * 3];
            f32[fw + 1] = pts[k * 3 + 1];
            f32[fw + 2] = pts[k * 3 + 2];
            f32[fw + 3] = uvs[k * 2];
            f32[fw + 4] = uvs[k * 2 + 1];
            f32[fw + 5] = tex;
            f32[fw + 6] = -1;
            const bi = vIdx * S_BYTES + 28;
            u8[bi] = sh; u8[bi + 1] = sh; u8[bi + 2] = sh; u8[bi + 3] = 255;
            u8[bi + 4] = skyByte; u8[bi + 5] = 0; u8[bi + 6] = 0; u8[bi + 7] = 255;
            vIdx++;
          }
          idx[iIdx++] = base; idx[iIdx++] = base + 1; idx[iIdx++] = base + 2;
          idx[iIdx++] = base; idx[iIdx++] = base + 2; idx[iIdx++] = base + 3;
        };

        addFace([x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1], 0);
        addFace([x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0], 1);
        addFace([x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0], 2);
        addFace([x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1], 3);
        addFace([x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1], 4);
        addFace([x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0], 5);
      };

      for (let i = 0; i < falling.length; i++) {
        const fb = falling[i];
        pushBox(fb.x + 0.5, fb.y, fb.z + 0.5, 1.0, fb.blockId, 240);
      }

      for (let i = 0; i < pCount; i++) {
        const pt = particles[i];
        pushBox(pt.x, pt.y, pt.z, pt.size, pt.blockId, 230);
      }

      gl.uniform3f(this.u.vChunkPos, 0, 0, 0);
      gl.bindVertexArray(this.dynVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dynVBO);
      gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.dynIBO);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.DYNAMIC_DRAW);
      gl.drawElements(gl.TRIANGLES, iIdx, gl.UNSIGNED_INT, 0);
      this.drawCalls++;
    }
  }

  RVG.Renderer = Renderer;
})();
