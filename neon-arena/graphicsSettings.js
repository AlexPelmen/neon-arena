'use strict';

const GraphicsSettings = (() => {
  const panel = document.createElement('details');
  panel.id = 'pause-graphics';
  panel.innerHTML = `
    <summary>Настройки графики</summary>
    <label>Spatial Ghosting <input type="checkbox" name="spatial-ghosting" checked></label>
    <label>Film Grain <input type="checkbox" name="film-grain" checked></label>
  `;
  document.getElementById('resume-btn').before(panel);

  const [ghost, grain] = panel.querySelectorAll('input');
  let effects;
  for (const input of [ghost, grain]) {
    const key = 'neon-arena.graphics.' + input.name;
    try {
      const saved = localStorage.getItem(key);
      if (saved === 'true' || saved === 'false') input.checked = saved === 'true';
    } catch { /* Хранилище недоступно. */ }
    input.addEventListener('change', () => {
      try { localStorage.setItem(key, String(input.checked)); } catch { /* Хранилище недоступно. */ }
      if (!ghost.checked) effects?.releaseGhost();
    });
  }

  return {
    render(now) {
      renderer.render(scene, camera);
      let calls = renderer.info.render.calls;
      if (!effects) {
        effects = createScreenEffects(renderer);
        // Первый кадр меню: прогреваем оба материала и затем восстанавливаем обычную сцену.
        effects.draw(now, true, true);
        effects.draw(now, false, true);
        if (!ghost.checked) effects.releaseGhost();
        renderer.render(scene, camera);
        calls = renderer.info.render.calls;
      }
      if (ghost.checked || grain.checked) calls += effects.draw(now, ghost.checked, grain.checked);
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

  // Две смещённые копии изображения образуют короткий полупрозрачный шлейф.
  const ghostPass = material({
    source: { value: null }, texel: { value: new THREE.Vector2() },
    grain: { value: false }, seed: { value: 0 },
  }, `
    uniform sampler2D source;
    uniform vec2 texel;
    uniform bool grain;
    varying vec2 vUv;
    ${noise}
    void main() {
      vec3 color = texture2D(source, vUv).rgb * 0.76;
      color += texture2D(source, vUv - texel * vec2(5.0, -2.0)).rgb * 0.17;
      color += texture2D(source, vUv - texel * vec2(12.0, -5.0)).rgb * 0.07;
      if (grain) color += grainNoise() * 0.055;
      gl_FragColor = vec4(color, 1.0);
    }
  `);

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), grainPass);
  quad.frustumCulled = false;
  postScene.add(quad);

  function releaseGhost() {
    if (frameTexture) frameTexture.dispose();
    frameTexture = null;
    ghostPass.uniforms.source.value = null;
  }

  function copyFrame() {
    renderer.getDrawingBufferSize(size);
    const width = Math.max(1, size.x), height = Math.max(1, size.y);
    if (!frameTexture || frameTexture.image.width !== width || frameTexture.image.height !== height) {
      releaseGhost();
      // Основной WebGL framebuffer создан без alpha.
      frameTexture = new THREE.DataTexture(null, width, height, THREE.RGBFormat);
      frameTexture.minFilter = frameTexture.magFilter = THREE.LinearFilter;
      frameTexture.needsUpdate = true;
      renderer.initTexture(frameTexture);
      ghostPass.uniforms.source.value = frameTexture;
      ghostPass.uniforms.texel.value.set(1 / width, 1 / height);
    }
    // В r128 copyFramebufferToTexture заново выделяет текстуру каждый кадр.
    // Копируем в уже выделенный GPU-буфер и сохраняем обычный MSAA-рендер сцены.
    const gl = renderer.getContext();
    renderer.state.activeTexture(gl.TEXTURE0);
    renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(frameTexture).__webglTexture);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    renderer.state.unbindTexture();
  }

  return {
    releaseGhost,
    draw(now, ghost, grain) {
      const pass = ghost ? ghostPass : grainPass;
      if (ghost) {
        copyFrame();
        ghostPass.uniforms.grain.value = grain;
      }
      pass.uniforms.seed.value = Math.floor(now * 0.024) % 4096;
      quad.material = pass;
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      try {
        renderer.render(postScene, postCamera);
        return renderer.info.render.calls;
      } finally {
        renderer.autoClear = autoClear;
      }
    },
  };
}
