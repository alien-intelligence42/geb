import * as THREE from 'three';

const RAIN_COUNT = 576;
const RAIN_WIDTH = 16;
const RAIN_HEIGHT = 10;

// Camera-centred weather is presentation only. Neither the sky nor the rain
// participates in picking, collision, or the authoritative game state.
export function createWeather(): {
  group: THREE.Group;
  setSky(texture: THREE.Texture | null, intensity: number): void;
  update(t: number, camera: THREE.Camera, reduced: boolean): void;
  dispose(): void;
} {
  const group = new THREE.Group();
  group.name = 'harbor-weather';
  const skyGeometry = new THREE.SphereGeometry(65, 40, 24);
  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPanorama: { value: null },
      uPanoramaReady: { value: 0 },
      uSkyExposure: { value: .38 },
      uZenith: { value: new THREE.Color('#111d29') },
      uHorizon: { value: new THREE.Color('#35434f') },
      uCloud: { value: new THREE.Color('#53616d') },
      uWarm: { value: new THREE.Color('#655c51') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uPanorama;
      uniform float uPanoramaReady;
      uniform float uSkyExposure;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uCloud;
      uniform vec3 uWarm;
      varying vec3 vDirection;

      float hash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * .1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float noise(vec2 p) {
        vec2 cell = floor(p), f = fract(p);
        vec2 blend = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), blend.x),
                   mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0)), blend.x), blend.y);
      }

      float fbm(vec2 p) {
        float sum = 0.0;
        float weight = .52;
        mat2 turn = mat2(.8, -.6, .6, .8);
        for (int i = 0; i < 5; i++) {
          sum += weight * noise(p);
          p = turn * p * 2.03 + vec2(13.7, 5.4);
          weight *= .48;
        }
        return sum;
      }

      void main() {
        vec3 direction = normalize(vDirection);
        float elevation = max(direction.y, 0.0);
        vec3 color = mix(uHorizon, uZenith, smoothstep(-.04, .77, direction.y));

        // Two cloud scales give broad, heavy banks with quieter wisps across
        // them. The bounded denominator keeps the horizon free of aliasing.
        vec2 cloudPoint = direction.xz * 2.8 / (.42 + elevation);
        vec2 drift = vec2(uTime * .003, -uTime * .0011);
        float broad = fbm(cloudPoint * .77 + drift);
        float detail = fbm(cloudPoint * 2.35 + drift * 1.3 + vec2(6.3, -9.8));
        float body = smoothstep(.22, .76, broad * .76 + detail * .24);
        float skyMask = smoothstep(-.16, .12, direction.y);
        color = mix(color, uCloud, (.10 + body * .28) * skyMask);
        color *= 1.0 - smoothstep(.49, .82, broad) * .37 * skyMask;
        color += uCloud * (detail - .5) * .055 * skyMask;

        // Only a broad, muted remnant of light on the north-west horizon;
        // there is no sun disc, white bloom, or brightly lit cloud edge.
        vec3 duskDirection = normalize(vec3(-.72, .025, -.69));
        float dusk = pow(max(dot(direction, duskDirection), 0.0), 12.0)
                   * exp(-pow((direction.y - .035) / .17, 2.0));
        color = mix(color, uWarm, dusk * .27);
        color *= mix(.67, 1.0, smoothstep(-.55, -.03, direction.y));

        if (uPanoramaReady > .5) {
          vec2 uv = vec2(atan(direction.z, direction.x) / 6.28318530718 + .5,
                         asin(clamp(direction.y, -1.0, 1.0)) / 3.14159265359 + .5);
          color = texture2D(uPanorama, uv).rgb * uSkyExposure;
        }

        gl_FragColor = vec4(max(color, vec3(.002)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const sky = new THREE.Mesh(skyGeometry, skyMaterial);
  sky.name = 'storm-sky';
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.raycast = () => {};

  const seeds = new Float32Array(RAIN_COUNT * 5);
  const vertices = new Float32Array(RAIN_COUNT * 6);
  let state = 0x5f3759df;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < RAIN_COUNT; i++) {
    const offset = i * 5;
    seeds[offset] = random() * RAIN_WIDTH;
    seeds[offset + 1] = random() * RAIN_HEIGHT;
    seeds[offset + 2] = random() * RAIN_WIDTH;
    seeds[offset + 3] = 5.6 + random() * 2.7;
    seeds[offset + 4] = .16 + random() * .17;
  }
  const rainGeometry = new THREE.BufferGeometry();
  const positionAttribute = new THREE.BufferAttribute(vertices, 3);
  positionAttribute.setUsage(THREE.DynamicDrawUsage);
  rainGeometry.setAttribute('position', positionAttribute);
  rainGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 14);
  const rainMaterial = new THREE.LineBasicMaterial({
    color: '#82949e',
    transparent: true,
    opacity: .20,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: false,
  });
  const rain = new THREE.LineSegments(rainGeometry, rainMaterial);
  rain.name = 'rain';
  rain.renderOrder = 5;
  rain.raycast = () => {};
  group.add(sky, rain);

  const cameraPosition = new THREE.Vector3();
  let disposed = false;
  let lastRainTime = Number.NaN;
  const wrap = (n: number, extent: number) => ((n % extent) + extent) % extent;

  function setRain(time: number) {
    if (time === lastRainTime) return;
    lastRainTime = time;
    for (let i = 0; i < RAIN_COUNT; i++) {
      const seed = i * 5, vertex = i * 6;
      const speed = seeds[seed + 3], length = seeds[seed + 4];
      const x = wrap(seeds[seed] + time * .68, RAIN_WIDTH) - RAIN_WIDTH / 2;
      const y = wrap(seeds[seed + 1] - time * speed, RAIN_HEIGHT) - 3.5;
      const z = wrap(seeds[seed + 2] - time * .24, RAIN_WIDTH) - RAIN_WIDTH / 2;
      vertices[vertex] = x;
      vertices[vertex + 1] = y;
      vertices[vertex + 2] = z;
      vertices[vertex + 3] = x - length * .68 / speed;
      vertices[vertex + 4] = y + length;
      vertices[vertex + 5] = z + length * .24 / speed;
    }
    positionAttribute.needsUpdate = true;
  }
  setRain(0);

  return {
    group,
    setSky(texture, intensity) {
      skyMaterial.uniforms.uPanorama.value = texture;
      skyMaterial.uniforms.uPanoramaReady.value = texture ? 1 : 0;
      skyMaterial.uniforms.uSkyExposure.value = intensity;
    },
    update(t, camera, reduced) {
      if (disposed) return;
      camera.getWorldPosition(cameraPosition);
      if (group.parent) group.parent.worldToLocal(cameraPosition);
      group.position.copy(cameraPosition);
      const time = reduced ? 0 : t / 1000;
      skyMaterial.uniforms.uTime.value = time;
      setRain(time);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      group.clear();
      skyGeometry.dispose();
      skyMaterial.dispose();
      rainGeometry.dispose();
      rainMaterial.dispose();
    },
  };
}
