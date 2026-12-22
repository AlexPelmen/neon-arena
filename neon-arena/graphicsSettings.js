'use strict';

const GraphicsSettings = (() => {
  const panel = document.createElement('details');
  panel.id = 'pause-graphics';
  panel.innerHTML = `
    <summary>Настройки графики</summary>
    <label>Film Grain <input type="checkbox" name="film-grain" checked></label>
    <label>RGB Split <input type="checkbox" name="rgb-split" checked></label>
    <label>Vignette <input type="checkbox" name="vignette" checked></label>
  `;
  document.getElementById('resume-btn').before(panel);

  const [grain, split, vignette] = panel.querySelectorAll('input');
  let effects;
  for (const input of [grain, split, vignette]) {
    const key = 'neon-arena.graphics.' + input.name;
    try {
      const saved = localStorage.getItem(key);
      if (input.type === 'checkbox') {
        if (saved === 'true' || saved === 'false') input.checked = saved === 'true';
      } else if (saved !== null && saved !== '') {
        input.value = saved;
      }
    } catch { /* Хранилище недоступно. */ }
    input.addEventListener('change', () => {
      try {
        localStorage.setItem(key, input.type === 'checkbox' ? String(input.checked) : input.value);
      } catch { /* Хранилище недоступно. */ }
      if (!split.checked) effects?.releaseFrame();
    });
  }

  return {
    render(now) {
      renderer.render(scene, camera);
      let calls = renderer.info.render.calls;
      if (!effects) {
        effects = createScreenEffects(renderer);
        // Первый кадр меню: прогреваем все материалы и затем восстанавливаем обычную сцену.
        effects.draw(now, true, false);
        effects.draw(now, false, true);
        effects.draw(now, false, false, true);
        if (!split.checked) effects.releaseFrame();
        renderer.render(scene, camera);
        calls = renderer.info.render.calls;
      }
      if (grain.checked || split.checked || vignette.checked) {
        calls += effects.draw(now, grain.checked, split.checked, vignette.checked);
      }
      return calls;
    },
  };
})();

function createScreenEffects(renderer) {
  const size = new THREE.Vector2();
  const postScene = new THREE.Scene();
  const postCamera = new THREE.Camera();
  let frameTexture = null;

  const noise = `
    uniform float seed;
    float grainNoise() {
      vec2 p = floor(gl_FragCoord.xy) + vec2(seed * 19.17, seed * 71.13);
      vec3 v = fract(vec3(p.xyx) * 0.1031);
      v += dot(v, v.yzx + 33.33);
      return fract((v.x + v.y) * v.z) - 0.5;
    }
  `;

  function material(uniforms, fragmentShader, transparent = false) {
    return new THREE.ShaderMaterial({
      uniforms, fragmentShader, transparent, toneMapped: false, depthTest: false, depthWrite: false,
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
    });
  }

  // Зерно рисуется смешиванием поверх сцены, без копирования изображения.
  const grainPass = material({ seed: { value: 0 } }, `
    ${noise}
    void main() {
      float n = grainNoise();
      gl_FragColor = vec4(vec3(step(0.0, n)), abs(n) * 0.10);
    }
  `, true);

  // Тёмная виньетка затемняет края экрана; центр остаётся без затемнения.
  const vignettePass = material({}, `
    varying vec2 vUv;
    void main() {
      vec2 direction = vUv - vec2(0.5);
      float dist = clamp(length(direction) * 1.41421356, 0.0, 1.0);
      gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(0.45, 1.0, dist) * 0.65);
    }
  `, true);

  // RGB Split копирует текущий кадр и делит каналы по радиусу от центра экрана.
  const splitPass = material({
    source: { value: null },
    resolution: { value: new THREE.Vector2(1, 1) },
    intensity: { value: 8.0 },
    grain: { value: false }, seed: { value: 0 },
  }, `
    uniform sampler2D source;
    uniform vec2 resolution;
    uniform float intensity;
    uniform bool grain;
    varying vec2 vUv;
    ${noise}
    void main() {
      vec3 color = texture2D(source, vUv).rgb;
      // Каналы расходятся от центра: в центре эффект отсутствует, к краям усиливается.
      vec2 direction = vUv - vec2(0.5);
      float dist = clamp(length(direction) * 1.41421356, 0.0, 1.0);
      vec2 offset = normalize(direction + vec2(0.000001)) * intensity * dist * dist / resolution;
      color = vec3(
        texture2D(source, clamp(vUv + offset, 0.0, 1.0)).r,
        color.g,
        texture2D(source, clamp(vUv - offset, 0.0, 1.0)).b
      );
      if (grain) color += grainNoise() * 0.055;
      gl_FragColor = vec4(color, 1.0);
    }
  `);

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), grainPass);
  quad.frustumCulled = false;
  postScene.add(quad);

  function releaseFrame() {
    if (frameTexture) frameTexture.dispose();
    frameTexture = null;
    splitPass.uniforms.source.value = null;
  }

  function copyFrame() {
    renderer.getDrawingBufferSize(size);
    const width = Math.max(1, size.x), height = Math.max(1, size.y);
    if (!frameTexture || frameTexture.image.width !== width || frameTexture.image.height !== height) {
      releaseFrame();
      // Основной WebGL framebuffer создан без alpha.
      frameTexture = new THREE.DataTexture(null, width, height, THREE.RGBFormat);
      frameTexture.minFilter = frameTexture.magFilter = THREE.LinearFilter;
      frameTexture.needsUpdate = true;
      renderer.initTexture(frameTexture);
      splitPass.uniforms.source.value = frameTexture;
      splitPass.uniforms.resolution.value.set(width, height);
    }
    // В r128 copyFramebufferToTexture заново выделяет текстуру каждый кадр.
    // Копируем в уже выделенный GPU-буфер и сохраняем обычный MSAA-рендер сцены.
    const gl = renderer.getContext();
    renderer.state.activeTexture(gl.TEXTURE0);
    renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(frameTexture).__webglTexture);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    renderer.state.unbindTexture();
  }

  function renderPost() {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      renderer.render(postScene, postCamera);
      return renderer.info.render.calls;
    } finally {
      renderer.autoClear = autoClear;
    }
  }

  return {
    releaseFrame,
    draw(now, grain, split = false, vignette = false) {
      let calls = 0;
      if (vignette) {
        quad.material = vignettePass;
        calls += renderPost();
      }
      const pass = split ? splitPass : grainPass;
      if (split) {
        copyFrame();
        splitPass.uniforms.grain.value = grain;
      }
      pass.uniforms.seed.value = Math.floor(now * 0.024) % 4096;
      quad.material = pass;
      calls += renderPost();
      return calls;
    },
  };
}
