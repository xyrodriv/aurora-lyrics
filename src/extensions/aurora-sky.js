/**
 * Aurora sky - moving curtains of light in the colors of a picture or a video.
 *
 * It has the same methods as Kawarp, so either one can draw a backdrop. Kawarp
 * warps a blurred copy of the picture. The sky takes only four colors from it.
 *
 *   const sky = new AuroraSky(canvas, { speed: 1, wave: 1, softness: 1 });
 *   await sky.loadImage("cover.jpg");
 *   sky.start();
 */
// The position and streaks of each curtain change slowly across the screen, so they
// are worked out at the points of this grid and the GPU blends between them. Only
// the glow itself is drawn for every pixel, which keeps its edges clean.
const GRID_COLUMNS = 64;
const GRID_ROWS = 16;
const GRID_INDEX_COUNT = GRID_COLUMNS * GRID_ROWS * 6;
const VERTEX = `
precision highp float;
attribute vec2 p;
uniform float aspect; uniform float time; uniform float wave;
varying vec3 v_distance; varying vec3 v_rays; varying float v_height;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float edge(float x, float height, float seed) {
  return height + wave * (.16 * sin(x * 1.9 + time * .13 + seed) + .2 * (noise(vec2(x * 1.6 + seed, time * .07)) - .5));
}
float rays(float x, float seed) { return .5 + .5 * noise(vec2(x * 11. + seed * 3. + time * .1, time * .22)); }
void main() {
  gl_Position = vec4(p * 2. - 1., 0., 1.);
  vec2 at = vec2(p.x * aspect, p.y);
  vec2 q = at + .3 * wave * (vec2(noise(at * 1.4 + time * .05), noise(at * 1.2 - time * .04 + 7.)) - .5);
  v_distance = q.y - vec3(edge(q.x, .12, 1.7), edge(q.x, .42, 4.1), edge(q.x, .74, 8.6));
  v_rays = vec3(rays(q.x, 1.7), rays(q.x, 4.1), rays(q.x, 8.6));
  v_height = p.y;
}`;
const FRAGMENT = `
precision highp float;
uniform vec3 colors[4]; uniform vec3 grade; uniform float bright; uniform float grain; uniform float seed; uniform float softness;
varying vec3 v_distance; varying vec3 v_rays; varying float v_height;
void main() {
  // Long fade above an edge, short one below it. Both are 1 on the edge itself.
  vec3 glow = exp(min(-v_distance * (2.4 + v_rays), v_distance * 13.) / softness) * (.55 + .6 * v_rays) * vec3(.75, .8, .2);
  vec3 color = colors[0] * (.55 + .5 * v_height) + colors[2] * glow.x + colors[1] * glow.y + colors[3] * glow.z;
  // Cap brightness so white text stays readable. Bright pictures get a higher cap,
  // and ease into it, or most of their sky would be one flat grey.
  float light = dot(pow(color, vec3(2.2)), vec3(.2126, .7152, .0722));
  float cap = mix(.095, .44, bright);
  float shown = mix(min(light, cap), cap * (1. - exp(-light / cap)), bright);
  color *= pow(shown / max(light, .001), 1. / 2.2);
  // The grade is brightness, contrast and saturation. Contrast turns around a
  // dark grey, because the whole sky is dark.
  color = mix(vec3(dot(color, vec3(.2126, .7152, .0722))), color, grade.z) * grade.x;
  color = (color - .18) * grade.y + .18;
  // The grain hides the steps between dark shades. A new seed moves it every frame.
  vec3 p = fract((gl_FragCoord.xyx + seed) * .1031);
  p += dot(p, p.yzx + 33.33);
  gl_FragColor = vec4(color + (fract((p.x + p.y) * p.z) - .5) * grain, 1.);
}`;
const UNIFORMS = ["aspect", "time", "wave", "softness", "colors", "grade", "bright", "grain", "seed"];

// The add-on's default slider values. They give the look of the website, and
// moving a slider changes the sky from there.
const NEUTRAL = { brightness: 0.75, contrast: 1.15, outputSaturation: 1.25, dithering: 0.02 };
const NEUTRAL_GRAIN = 1 / 90;

// Options that glide to a new value, and how fast. At 5 most of the way takes
// about half a second.
const SMOOTH_OPTIONS = ["speed", "wave", "softness", ...Object.keys(NEUTRAL)];
const SMOOTH_RATE = 5;
// Seconds to come to a stop on pause, and to get back up to speed.
const PAUSE_SECONDS = 1.6;

// The curtains drift slowly, so more frames than this cannot be seen. The website
// uses the same rate.
const MAX_FPS = 30;

const SAMPLE_SIZE = 48;
// A video changes its picture all the time, so its colors build up over several
// samples. One short shot does not repaint the sky.
const VIDEO_SAMPLE_MS = 1500;
const VIDEO_MEMORY = 0.7;
const IMAGE_FADE = 2.4;
const VIDEO_FADE = 0.9;

// Shown until the first picture. Colors run base, main curtain, lower curtain,
// top glow. The last number is how bright the picture is, from 0 to 1.
const GREY_SKY = [...[16, 16, 18, 74, 74, 80, 42, 42, 46, 138, 138, 146].map((part) => part / 255), 0];

// Colors are compared in OKLab, where equal distances look equally different.
// l is lightness, and a and b together are the hue and how colorful it is.
const toLinear = (part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
const fromLinear = (part) => (part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055);

function toLab(red, green, blue) {
  const r = toLinear(red), g = toLinear(green), b = toLinear(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function toRgb(lightness, a, b) {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}

// Sorts the pixels of a picture into small boxes of similar color. Each box is
// [weight, sum of l, sum of a, sum of b], so pictures can be added together.
function countColors(source) {
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  const pixels = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
  const boxes = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const weight = pixels[i + 3] / 255;
    if (!weight) continue;
    const [l, a, b] = toLab(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255);
    const key = [Math.round(l * 10), Math.round(a * 25), Math.round(b * 25)].join();
    const box = boxes.get(key) || [0, 0, 0, 0];
    box[0] += weight;
    box[1] += l * weight;
    box[2] += a * weight;
    box[3] += b * weight;
    boxes.set(key, box);
  }
  return boxes;
}

function addColors(boxes, past, memory) {
  for (const [key, old] of past) {
    // Colors that have not been seen for a while are dropped.
    if (old[0] < 0.5) continue;
    const box = boxes.get(key) || [0, 0, 0, 0];
    boxes.set(key, box.map((value, i) => value + old[i] * memory));
  }
  return boxes;
}

// Lightness matters less than hue here, because the sky sets its own.
const colorDistance = (x, y) => Math.hypot((x.l - y.l) * 0.4, x.a - y.a, x.b - y.b);

// The main colors of a picture, strongest first.
function groupColors(boxes) {
  const groups = [];
  let total = 0;
  for (const [weight, l, a, b] of [...boxes.values()].sort((x, y) => y[0] - x[0])) {
    const color = { weight, l: l / weight, a: a / weight, b: b / weight };
    total += weight;
    const near = groups.find((group) => colorDistance(group, color) < 0.07);
    if (!near) {
      groups.push(color);
      continue;
    }
    // Colorful pixels lead, or shadows and highlights would dull the group. In a
    // grey group every pixel counts the same, or a little skin would tint white.
    near.grey ??= Math.hypot(near.a, near.b) < 0.02;
    const leadOf = (part) => part.weight * (near.grey ? 1 : 0.03 + Math.hypot(part.a, part.b));
    near.lead ??= leadOf(near);
    const lead = leadOf(color);
    const share = lead / (near.lead + lead);
    for (const part of ["l", "a", "b"]) near[part] += (color[part] - near[part]) * share;
    near.lead += lead;
    near.weight += weight;
  }
  for (const group of groups) {
    group.chroma = Math.hypot(group.a, group.b);
    // A color counts by the space it fills. Colorful ones count for more, and
    // near black for less, because it is often only shadow.
    group.score = (group.weight / total) * (0.15 + Math.min(group.chroma, 0.2) * 6) * Math.min(1, 0.25 + group.l * 2);
  }
  return groups.sort((x, y) => y.score - x.score);
}

// How colorful a color is, from 0 for greys to 1 for strong colors.
const ramp = (value, from, to) => Math.min(1, Math.max(0, (value - from) / (to - from)));
const vividness = (color) => ramp(color.chroma, 0.015, 0.09);

// Gives a color the lightness of its place in the sky. It stays as colorful as it
// was for its lightness, so skin stays soft and neon stays neon. Colors that are
// clearly there get a little more, because the sky glows.
function shade(color, lightness) {
  const boost = 1 + 0.45 * vividness(color);
  let chroma = Math.min(0.21, (color.chroma / Math.max(color.l, 0.3)) * lightness * boost);
  const angle = Math.atan2(color.b, color.a) + (color.turn || 0);
  for (;;) {
    const rgb = toRgb(lightness, Math.cos(angle) * chroma, Math.sin(angle) * chroma);
    // Screens cannot show every color, so it fades until it fits.
    if (chroma < 0.005 || rgb.every((part) => part > -0.001 && part < 1.001)) {
      return rgb.map((part) => fromLinear(Math.min(1, Math.max(0, part))));
    }
    chroma *= 0.94;
  }
}

// Null when there is nothing to see in the picture.
function skyFromColors(boxes) {
  const groups = groupColors(boxes);
  const main = groups[0];
  if (!main) return null;
  const picked = [main];
  // The next colors have to be strong enough to notice, and unlike those before.
  while (picked.length < 3) {
    let best = null, bestScore = main.score * 0.05;
    for (const group of groups) {
      const apart = Math.min(...picked.map((color) => colorDistance(color, group)));
      const score = group.score * (apart / 0.15) ** 2;
      if (apart > 0.06 && score > bestScore) [best, bestScore] = [group, score];
    }
    // A picture with a single color gets a neighbor of it.
    picked.push(best || { ...main, turn: picked.length === 1 ? -0.35 : 0.3 });
  }
  const [, second, third] = picked;
  // A mostly white cover gives a bright sky, and a dark one stays dark.
  const total = groups.reduce((sum, group) => sum + group.weight, 0);
  const bright = ramp(groups.reduce((sum, group) => sum + group.l * group.weight, 0) / total, 0.5, 0.92);
  // Greys sit lower than colors, or they would fill the sky and hide its shapes.
  // White is the exception, because lower down it would just be grey.
  const height = (color, grey, vivid, white) => {
    const pale = grey + (white - grey) * ramp(color.l, 0.6, 0.95) * bright;
    return shade(color, pale + (vivid - pale) * vividness(color));
  };
  const largest = groups.reduce((most, group) => (group.weight > most.weight ? group : most));
  return [
    ...height(bright > 0 ? largest : main, 0.17, 0.21, 0.52),
    ...height(main, 0.42, 0.57, 0.8),
    ...height(second, 0.34, 0.5 + 0.14 * bright, 0.66),
    ...height(third, 0.62, 0.76, 0.9),
    bright,
  ];
}

function loadPicture(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    image.src = src;
  });
}

export class AuroraSky {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) throw new Error("WebGL not supported");
    this.gl = gl;
    // The caller changes animationSpeed with the music. speed is the listener's own
    // setting and multiplies it. An animationSpeed of 0 is a pause.
    this.options = { animationSpeed: 1, animationSpeedResponse: 0.05, speed: 1, wave: 1, softness: 1, ...NEUTRAL };
    this.isPlaying = false;
    this.disposed = false;
    this.hasImage = false;
    this.video = null;
    this.videoColors = null;
    this.nextVideoSampleAt = 0;
    this.colors = GREY_SKY;
    this.target = GREY_SKY;
    this.fade = IMAGE_FADE;
    this.time = 40;
    this.easedSpeed = options.animationSpeed || 1;
    // From 0 when standing still to 1 at full speed.
    this.motion = options.animationSpeed === 0 ? 0 : 1;
    this.seed = 0;
    // What is on screen now. The options are where it is heading.
    this.shown = {};
    this.lastFrameTime = performance.now();
    this.nextPaintAt = 0;
    this.minFrameMs = 1000 / MAX_FPS;
    this.animationId = null;
    this.createProgram();
    this.setOptions(options);
  }

  createProgram() {
    const gl = this.gl;
    const points = [], indexes = [];
    for (let y = 0; y <= GRID_ROWS; y++) {
      for (let x = 0; x <= GRID_COLUMNS; x++) points.push(x / GRID_COLUMNS, y / GRID_ROWS);
    }
    for (let y = 0; y < GRID_ROWS; y++) {
      for (let x = 0; x < GRID_COLUMNS; x++) {
        const at = y * (GRID_COLUMNS + 1) + x, above = at + GRID_COLUMNS + 1;
        indexes.push(at, at + 1, above, above, at + 1, above + 1);
      }
    }
    this.points = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.points);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    this.indexes = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexes);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indexes), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.bindAttribLocation(program, 0, "p");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Sky shader failed to link");
    gl.useProgram(program);
    this.program = program;
    this.at = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
  }

  get transitionDuration() { return this.options.transitionDuration; }
  set transitionDuration(value) { this.options.transitionDuration = value; }

  getOptions() { return { ...this.options }; }

  // Kawarp options without a meaning here, such as blurPasses, do nothing.
  setOptions(options) {
    for (const [key, value] of Object.entries(options)) {
      if (value !== undefined) this.options[key] = value;
    }
    if (options.maxFps !== undefined) this.setMaxFps(options.maxFps);
    // Without a picture or a running loop there is nothing to glide.
    if (this.isPlaying && this.hasImage) return;
    for (const key of SMOOTH_OPTIONS) this.shown[key] = this.options[key];
    if (this.hasImage) this.draw();
  }

  setMaxFps(fps) {
    const next = 1000 / Math.min(MAX_FPS, Number(fps) > 0 ? Number(fps) : MAX_FPS);
    if (next === this.minFrameMs) return;
    this.minFrameMs = next;
    this.nextPaintAt = 0;
  }

  resize() {
    // Changing a canvas size clears it, so paint before the browser shows it.
    if (this.hasImage) this.draw();
  }

  async loadImage(src, isCurrentRequest) {
    if (!src) return;
    const image = await loadPicture(src);
    // Shrinking to a bitmap first keeps the decode off the main thread.
    const small = await createImageBitmap(image, { resizeWidth: SAMPLE_SIZE, resizeHeight: SAMPLE_SIZE, resizeQuality: "medium" });
    if (this.disposed || (isCurrentRequest && !isCurrentRequest())) return;
    // A video that started meanwhile owns the colors.
    if (this.video && this.videoColors) return;
    // An SVG without a fixed size gives an empty bitmap, so read the picture itself.
    const colors = skyFromColors(countColors(small)) || skyFromColors(countColors(image));
    small.close();
    this.showColors(colors || GREY_SKY, IMAGE_FADE);
  }

  loadImageElement(source) {
    this.showColors(skyFromColors(countColors(source)) || GREY_SKY, IMAGE_FADE);
  }

  loadVideo(video) {
    if (this.disposed) return;
    if (video !== this.video) {
      this.video = video;
      this.videoColors = null;
    }
    this.sampleVideo(performance.now());
  }

  unloadVideo() {
    this.video = null;
    this.videoColors = null;
  }

  sampleVideo(now) {
    const video = this.video;
    this.nextVideoSampleAt = now + VIDEO_SAMPLE_MS;
    if (!video || video.readyState < 2 || (video.paused && this.videoColors)) return;
    let boxes;
    try { boxes = countColors(video); } catch (_) { return; }
    this.videoColors = this.videoColors ? addColors(boxes, this.videoColors, VIDEO_MEMORY) : boxes;
    const colors = skyFromColors(this.videoColors);
    if (colors) this.showColors(colors, VIDEO_FADE);
    else if (!this.hasImage) this.showColors(GREY_SKY, VIDEO_FADE);
  }

  // The side panel uses this to darken its lyrics over bright pictures. The sky
  // has its own brightness limit, so there is nothing to darken.
  sampleSource() { return Promise.resolve(null); }

  showColors(colors, fade) {
    this.target = colors;
    this.fade = fade;
    if (this.hasImage && this.isPlaying) return;
    this.hasImage = true;
    this.colors = colors;
    this.draw();
  }

  start() {
    if (this.disposed || this.isPlaying) return;
    this.isPlaying = true;
    this.lastFrameTime = performance.now();
    this.animationId = requestAnimationFrame(this.loop);
  }

  stop() {
    this.isPlaying = false;
    cancelAnimationFrame(this.animationId);
  }

  loop = (now) => {
    if (!this.isPlaying) return;
    this.animationId = requestAnimationFrame(this.loop);
    if (now + 0.5 < this.nextPaintAt) return;
    // Carry the deadline forward, or a cap that does not divide the refresh rate
    // always rounds down.
    const late = now >= this.nextPaintAt + this.minFrameMs;
    this.nextPaintAt = (late ? now : this.nextPaintAt) + this.minFrameMs;
    if (this.video && now >= this.nextVideoSampleAt) this.sampleVideo(now);
    this.advance(now);
    if (this.hasImage) this.draw();
  };

  advance(now) {
    const step = Math.min(0.1, Math.max(0, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.seed = Math.random() * 1000;
    const { options, shown } = this;
    const glide = 1 - Math.exp(-step * SMOOTH_RATE);
    for (const key of SMOOTH_OPTIONS) shown[key] += (options[key] - shown[key]) * glide;
    // A pause keeps the last speed, so playing again returns to it.
    const paused = options.animationSpeed === 0;
    if (!paused) this.easedSpeed += (options.animationSpeed - this.easedSpeed) * options.animationSpeedResponse;
    this.motion = Math.min(1, Math.max(0, this.motion + (paused ? -step : step) / PAUSE_SECONDS));
    // The curve starts and ends gently.
    const motion = this.motion * this.motion * (3 - 2 * this.motion);
    this.time += step * this.easedSpeed * shown.speed * motion;
    if (this.colors !== this.target) {
      const amount = Math.min(1, step * this.fade);
      const target = this.target;
      const next = this.colors.map((value, i) => value + (target[i] - value) * amount);
      this.colors = next.every((value, i) => Math.abs(target[i] - value) < 0.001) ? target : next;
    }
  }

  renderFrame(time) {
    if (time !== undefined) this.time = 40 + time;
    else this.advance(performance.now());
    if (this.hasImage) this.draw();
  }

  draw() {
    if (this.disposed) return;
    const { gl, at, shown } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform1f(at.aspect, this.canvas.width / this.canvas.height);
    gl.uniform1f(at.time, this.time);
    gl.uniform1f(at.wave, shown.wave);
    gl.uniform1f(at.softness, Math.max(0.1, shown.softness));
    gl.uniform3fv(at.colors, this.colors.slice(0, 12));
    gl.uniform1f(at.bright, this.colors[12]);
    gl.uniform3f(at.grade, shown.brightness / NEUTRAL.brightness, shown.contrast / NEUTRAL.contrast, shown.outputSaturation / NEUTRAL.outputSaturation);
    gl.uniform1f(at.grain, (shown.dithering / NEUTRAL.dithering) * NEUTRAL_GRAIN);
    gl.uniform1f(at.seed, this.seed);
    gl.drawElements(gl.TRIANGLES, GRID_INDEX_COUNT, gl.UNSIGNED_SHORT, 0);
  }

  dispose() {
    if (this.disposed) return;
    this.stop();
    this.unloadVideo();
    this.disposed = true;
    this.gl.deleteProgram(this.program);
    this.gl.deleteBuffer(this.points);
    this.gl.deleteBuffer(this.indexes);
  }
}

export default AuroraSky;
