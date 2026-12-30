/**
 * Aurora sky - moving curtains of light in the colors of a picture or a video.
 *
 * It has the same methods as Kawarp, so either one can draw a backdrop. Kawarp
 * warps a blurred copy of the picture. The sky takes four colors from a picture.
 * Over a video each part of the sky takes the colors of that part of the video.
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
// Over a video the colors come from a map with this many places. Fewer than the
// video has, but enough to see where things are.
const MAP_COLUMNS = 16;
const MAP_ROWS = 9;
const MAP_SIZE = MAP_COLUMNS * MAP_ROWS;
const VERTEX = `
precision highp float;
attribute vec2 p;
uniform float aspect; uniform float time; uniform float wave; uniform vec3 colors[4]; uniform vec4 map[${MAP_SIZE}]; uniform float follow;
varying vec3 v_base; varying vec3 v_main; varying vec3 v_lower; varying vec3 v_top;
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
vec4 place(vec2 at) {
  at = clamp(at, vec2(0.), vec2(${MAP_COLUMNS - 1}., ${MAP_ROWS - 1}.));
  return map[int(at.x) + int(at.y) * ${MAP_COLUMNS}];
}
// How much four neighbors count. This curve is smooth, so no edge between two
// places of the map can be seen.
vec4 curve(float f) {
  float g = 1. - f;
  return vec4(g * g * g, 3. * f * f * f - 6. * f * f + 4., 3. * g * g * g - 6. * g * g + 4., f * f * f) / 6.;
}
vec4 mapRow(vec2 at, vec4 share) {
  return place(at + vec2(-1., 0.)) * share.x + place(at) * share.y + place(at + vec2(1., 0.)) * share.z + place(at + vec2(2., 0.)) * share.w;
}
vec4 mapAt(vec2 at) {
  at = at * vec2(${MAP_COLUMNS}., ${MAP_ROWS}.) - .5;
  vec2 low = floor(at);
  vec4 across = curve(at.x - low.x), down = curve(at.y - low.y);
  return mapRow(low + vec2(0., -1.), across) * down.x + mapRow(low, across) * down.y
    + mapRow(low + vec2(0., 1.), across) * down.z + mapRow(low + vec2(0., 2.), across) * down.w;
}
void main() {
  gl_Position = vec4(p * 2. - 1., 0., 1.);
  vec2 at = vec2(p.x * aspect, p.y);
  vec2 q = at + .3 * wave * (vec2(noise(at * 1.4 + time * .05), noise(at * 1.2 - time * .04 + 7.)) - .5);
  v_distance = q.y - vec3(edge(q.x, .12, 1.7), edge(q.x, .42, 4.1), edge(q.x, .74, 8.6));
  v_rays = vec3(rays(q.x, 1.7), rays(q.x, 4.1), rays(q.x, 8.6));
  v_height = p.y;
  // The map sways a little with the light. Its rows start at the top.
  vec4 here = mapAt(vec2(q.x / aspect, 1. - q.y));
  // The main curtain has the brightness of the map, and the others their own.
  v_base = mix(colors[0], here.rgb * here.a, follow);
  v_main = mix(colors[1], here.rgb, follow);
  v_lower = mix(colors[2], here.rgb * .84, follow);
  v_top = mix(colors[3], here.rgb * 1.48, follow);
}`;
const FRAGMENT = `
precision highp float;
uniform vec3 grade; uniform float bright; uniform float grain; uniform float seed; uniform float softness;
varying vec3 v_base; varying vec3 v_main; varying vec3 v_lower; varying vec3 v_top;
varying vec3 v_distance; varying vec3 v_rays; varying float v_height;
void main() {
  // Long fade above an edge, short one below it. Both are 1 on the edge itself.
  vec3 glow = exp(min(-v_distance * (2.4 + v_rays), v_distance * 13.) / softness) * (.55 + .6 * v_rays) * vec3(.75, .8, .2);
  vec3 color = v_base * (.55 + .5 * v_height) + v_lower * glow.x + v_main * glow.y + v_top * glow.z;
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
const UNIFORMS = ["aspect", "time", "wave", "softness", "colors", "map", "follow", "grade", "bright", "grain", "seed"];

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
// uses the same rate. Colors that follow a video change faster and need more.
const MAX_FPS = 30;
const VIDEO_MAX_FPS = 60;

const SAMPLE_SIZE = 48;
// How long the sky takes to get most of the way to the colors of a new video frame.
const VIDEO_SMOOTHING_MS = 120;
// Fades per second. A higher number is a faster fade.
const IMAGE_FADE = 2.4;

// Everything about the colors of a sky is one list of numbers, so all of it can fade.
// First the base, main curtain, lower curtain and top glow, for a still picture.
// Then how bright the picture is and how much the map is used, both from 0 to 1.
// Last the map: red, green, blue and the share of that light in the base.
const BRIGHT = 12, FOLLOW = 13, MAP = 14;
const pictureSky = (colors, bright) => [...colors.flat(), bright, 0];

// Shown until the first picture.
const GREY_SKY = pictureSky([[16, 16, 18], [74, 74, 80], [42, 42, 46], [138, 138, 146]].map((color) => color.map((part) => part / 255)), 0);

// Colors are compared in OKLab, where equal distances look equally different.
// l is lightness, and a and b together are the hue and how colorful it is.
const toLinear = (part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
const fromLinear = (part) => (part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055);

const LINEAR = Float32Array.from({ length: 256 }, (_, part) => toLinear(part / 255));

// Takes red, green and blue from 0 to 255.
function toLab(red, green, blue) {
  const r = LINEAR[red], g = LINEAR[green], b = LINEAR[blue];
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

function readPixels(source) {
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  return ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
}

// Sorts the pixels of a picture into small boxes of similar color. Each box is
// [weight, sum of l, sum of a, sum of b].
function countColors(pixels) {
  const boxes = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const weight = pixels[i + 3] / 255;
    if (!weight) continue;
    const [l, a, b] = toLab(pixels[i], pixels[i + 1], pixels[i + 2]);
    const key = Math.round(l * 10) * 10000 + (Math.round(a * 25) + 50) * 100 + Math.round(b * 25) + 50;
    const box = boxes.get(key) || [0, 0, 0, 0];
    box[0] += weight;
    box[1] += l * weight;
    box[2] += a * weight;
    box[3] += b * weight;
    boxes.set(key, box);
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

// Gives a color its place in the sky. Greys sit lower than colors, or they would
// fill the sky and hide its shapes. White is the exception, because lower down it
// would just be grey.
function lightnessAt(color, bright, [grey, vivid, white]) {
  const pale = grey + (white - grey) * ramp(color.l, 0.6, 0.95) * bright;
  return pale + (vivid - pale) * vividness(color);
}
const BASE = [0.17, 0.21, 0.52];
const MAIN = [0.42, 0.57, 0.8];
// A mostly white picture gives a bright sky, and a dark one stays dark.
const brightnessOf = (lightness) => ramp(lightness, 0.5, 0.92);

// The sky for a still picture. Null when there is nothing to see in it.
function skyFromPicture(pixels) {
  const groups = groupColors(countColors(pixels));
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
  const total = groups.reduce((sum, group) => sum + group.weight, 0);
  const bright = brightnessOf(groups.reduce((sum, group) => sum + group.l * group.weight, 0) / total);
  const largest = groups.reduce((most, group) => (group.weight > most.weight ? group : most));
  // Black gives off little light. Some is left, or a black cover would have no sky.
  const lightOf = (color) => 0.4 + 0.6 * Math.max(vividness(color), ramp(color.l, 0.1, 0.5));
  const part = (color, place) => shade(color, lightnessAt(color, bright, place) * lightOf(color));
  return pictureSky([
    part(bright > 0 ? largest : main, BASE),
    part(main, MAIN),
    part(second, [0.34, 0.5 + 0.14 * bright, 0.66]),
    part(third, [0.62, 0.76, 0.9]),
  ], bright);
}

// How much each line of pixels counts for each place of the map. Neighbors overlap,
// so a color glides across the sky as something moves across the video.
const sharesFor = (places, reach) => Array.from({ length: places }, (_, place) => Float64Array.from({ length: SAMPLE_SIZE }, (_, line) =>
  Math.exp(-0.5 * (((line + 0.5) / SAMPLE_SIZE - (place + 0.5) / places) / reach) ** 2)));
const COLUMN_SHARES = sharesFor(MAP_COLUMNS, 0.05);
const ROW_SHARES = sharesFor(MAP_ROWS, 0.08);

// Finds the black bars around a video, so they do not darken the sky. Rows or
// columns are a bar when they have shown nothing for a while. A dark scene is over
// before its edges count as one.
const BAR_MEMORY_MS = 12000;
class BarFinder {
  constructor() {
    this.peaks = null;
    this.seenAt = 0;
  }

  // Takes the lightest pixel of each line, and returns how much each line counts.
  update(peaks) {
    const now = performance.now();
    const memory = Math.exp((this.seenAt - now) / BAR_MEMORY_MS);
    this.seenAt = now;
    this.peaks = this.peaks ? peaks.map((peak, i) => Math.max(peak, this.peaks[i] * memory)) : peaks;
    // Bars come in pairs and start at the edge, so go inward from both sides.
    const counts = new Float32Array(peaks.length);
    let lightest = 0;
    for (let i = 0, j = peaks.length - 1; i <= j; i++, j--) {
      lightest = Math.max(lightest, this.peaks[i], this.peaks[j]);
      counts[i] = counts[j] = ramp(lightest, 0.12, 0.22);
    }
    return counts;
  }
}

// The sky for a video frame. Every step is gradual, so a small change in the frame
// is a small change in the sky and nothing flickers.
const labs = new Float32Array(SAMPLE_SIZE * SAMPLE_SIZE * 3);
// For each pixel: weight, l, a, b, chroma, area, light and white.
const PARTS = 8;
const measured = new Float64Array(SAMPLE_SIZE * SAMPLE_SIZE * PARTS);
function skyFromFrame(pixels, bars) {
  const count = SAMPLE_SIZE * SAMPLE_SIZE;
  const rowPeaks = new Float32Array(SAMPLE_SIZE), columnPeaks = new Float32Array(SAMPLE_SIZE);
  let meanA = 0, meanB = 0;
  for (let i = 0; i < count; i++) {
    const lab = toLab(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]);
    labs.set(lab, i * 3);
    const x = i % SAMPLE_SIZE, y = Math.floor(i / SAMPLE_SIZE);
    rowPeaks[y] = Math.max(rowPeaks[y], lab[0]);
    columnPeaks[x] = Math.max(columnPeaks[x], lab[0]);
    meanA += lab[1] / count;
    meanB += lab[2] / count;
  }
  const rowsInUse = bars.rows.update(rowPeaks), columnsInUse = bars.columns.update(columnPeaks);
  let used = 0, meanL = 0;
  for (let i = 0; i < count; i++) {
    const l = labs[i * 3], a = labs[i * 3 + 1], b = labs[i * 3 + 2];
    const chroma = Math.hypot(a, b);
    const area = rowsInUse[Math.floor(i / SAMPLE_SIZE)] * columnsInUse[i % SAMPLE_SIZE];
    // Colorful pixels lead, and more so when they stand out from the rest of the
    // frame. Black has no color to give, it only makes its place darker.
    const apart = ramp(Math.hypot(a - meanA, b - meanB), 0.04, 0.2);
    const weight = (0.02 + chroma) * (1 + 1.5 * apart) * Math.min(1, 0.01 + l * l * 5) * area;
    const at = i * PARTS;
    measured[at] = weight;
    measured[at + 1] = l * weight;
    measured[at + 2] = a * weight;
    measured[at + 3] = b * weight;
    measured[at + 4] = chroma * weight;
    measured[at + 5] = area;
    // A strong color glows, even a dark one.
    measured[at + 6] = Math.min(1, l + chroma) * area;
    measured[at + 7] = l * (1 - ramp(chroma, 0.015, 0.09)) * area;
    used += area;
    meanL += l * area;
  }
  const overall = brightnessOf(used ? meanL / used : 0);
  let brightest = overall;
  const map = [];
  const strip = new Float64Array(SAMPLE_SIZE * PARTS), total = new Float64Array(PARTS);
  for (const rowShares of ROW_SHARES) {
    strip.fill(0);
    for (let y = 0; y < SAMPLE_SIZE; y++) {
      const share = rowShares[y], from = y * strip.length;
      for (let k = 0; k < strip.length; k++) strip[k] += measured[from + k] * share;
    }
    for (const columnShares of COLUMN_SHARES) {
      total.fill(0);
      for (let x = 0; x < SAMPLE_SIZE; x++) {
        for (let k = 0; k < PARTS; k++) total[k] += strip[x * PARTS + k] * columnShares[x];
      }
      if (!total[0]) {
        map.push(0, 0, 0, 0);
        continue;
      }
      const l = total[1] / total[0], a = total[2] / total[0], b = total[3] / total[0];
      // Mixing two hues dulls them, so give back some of the color that was lost.
      const mixed = Math.hypot(a, b);
      const chroma = Math.min((mixed + total[4] / total[0]) / 2, mixed * 2);
      const boost = mixed > 0 ? chroma / mixed : 1;
      const color = { l, a: a * boost, b: b * boost, chroma };
      const light = ramp(total[6] / total[5], 0.08, 0.5);
      // White in one place stays white when the rest of the frame is dark.
      const bright = Math.max(overall, brightnessOf(total[7] / total[5]));
      brightest = Math.max(brightest, bright);
      const main = lightnessAt(color, bright, MAIN);
      // The power turns lightness into the brightness of red, green and blue.
      map.push(...shade(color, main * light), (lightnessAt(color, bright, BASE) / main) ** 1.36);
    }
  }
  return { map, bright: brightest };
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
    const settings = { alpha: false, antialias: false, depth: false, powerPreference: "low-power" };
    // Only WebGL2 can hand back pixels without making the page wait.
    this.gl2 = canvas.getContext("webgl2", settings);
    this.gl = this.gl2 || canvas.getContext("webgl", settings);
    if (!this.gl) throw new Error("WebGL not supported");
    // The caller changes animationSpeed with the music. speed is the listener's own
    // setting and multiplies it. An animationSpeed of 0 is a pause.
    this.options = { animationSpeed: 1, animationSpeedResponse: 0.05, speed: 1, wave: 1, softness: 1, ...NEUTRAL };
    this.isPlaying = false;
    this.disposed = false;
    this.hasImage = false;
    this.video = null;
    this.videoShown = false;
    this.videoCallback = null;
    this.videoSampledAt = 0;
    this.reader = null;
    this.colors = GREY_SKY;
    this.target = GREY_SKY;
    this.lead = GREY_SKY;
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
    this.updateFrameRate();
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
    if (options.maxFps !== undefined) this.updateFrameRate();
    // Without a picture or a running loop there is nothing to glide.
    if (this.isPlaying && this.hasImage) return;
    for (const key of SMOOTH_OPTIONS) this.shown[key] = this.options[key];
    if (this.hasImage) this.draw();
  }

  setMaxFps(fps) { this.setOptions({ maxFps: fps }); }

  updateFrameRate() {
    const limit = this.video ? VIDEO_MAX_FPS : MAX_FPS;
    const next = 1000 / Math.min(limit, Number(this.options.maxFps) > 0 ? Number(this.options.maxFps) : limit);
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
    if (this.video && this.videoShown) return;
    // An SVG without a fixed size gives an empty bitmap, so read the picture itself.
    const colors = skyFromPicture(readPixels(small)) || skyFromPicture(readPixels(image));
    small.close();
    this.showColors(colors || GREY_SKY, IMAGE_FADE);
  }

  loadImageElement(source) {
    this.showColors(skyFromPicture(readPixels(source)) || GREY_SKY, IMAGE_FADE);
  }

  loadVideo(video, { smoothing = VIDEO_SMOOTHING_MS } = {}) {
    if (this.disposed) return;
    this.videoFade = 1000 / Math.max(1, smoothing);
    if (video === this.video) return;
    this.unloadVideo();
    this.video = video;
    this.bars = { rows: new BarFinder(), columns: new BarFinder() };
    this.updateFrameRate();
    // The first frame is read right away, so the sky never starts without colors.
    if (video.readyState >= 2) {
      try { this.showVideoFrame(readPixels(video)); } catch (_) {}
    }
    this.waitForVideoFrame();
  }

  unloadVideo() {
    if (this.videoCallback !== null) this.video?.cancelVideoFrameCallback(this.videoCallback);
    this.videoCallback = null;
    this.video = null;
    this.videoShown = false;
    this.closeReader();
    this.updateFrameRate();
  }

  waitForVideoFrame() {
    this.videoCallback = this.video.requestVideoFrameCallback(() => {
      this.waitForVideoFrame();
      if (this.isPlaying) this.readVideoFrame();
    });
  }

  // Shrinks the frame on the GPU and asks for its pixels. collectVideoFrame gets
  // them one or two frames later. Waiting here would hold up the whole page.
  readVideoFrame() {
    const gl = this.gl2;
    if (!gl) {
      // Without WebGL2 the page does have to wait, so read fewer frames.
      if (performance.now() - this.videoSampledAt < 100) return;
      try { this.showVideoFrame(readPixels(this.video)); } catch (_) {}
      return;
    }
    this.reader ??= this.createReader();
    const { reader } = this;
    if (reader.fence) return;
    try {
      reader.ctx.drawImage(this.video, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      gl.bindTexture(gl.TEXTURE_2D, reader.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, reader.ctx.canvas);
    } catch (_) { return; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, reader.framebuffer);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, reader.buffer);
    gl.readPixels(0, 0, SAMPLE_SIZE, SAMPLE_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    reader.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  collectVideoFrame() {
    const { gl2: gl, reader } = this;
    if (!reader?.fence) return;
    const status = gl.clientWaitSync(reader.fence, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(reader.fence);
    reader.fence = null;
    if (status === gl.WAIT_FAILED) return;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, reader.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, reader.pixels);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.showVideoFrame(reader.pixels);
  }

  createReader() {
    const gl = this.gl2;
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const ctx = canvas.getContext("2d", { alpha: false });
    // A plain shrink skips most pixels, and the colors would jump as things move.
    ctx.imageSmoothingQuality = "medium";
    const reader = { ctx, fence: null, texture: gl.createTexture(), framebuffer: gl.createFramebuffer(), buffer: gl.createBuffer(), pixels: new Uint8Array(SAMPLE_SIZE * SAMPLE_SIZE * 4) };
    gl.bindTexture(gl.TEXTURE_2D, reader.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SAMPLE_SIZE, SAMPLE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, reader.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reader.texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, reader.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, reader.pixels.byteLength, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return reader;
  }

  closeReader() {
    if (!this.reader) return;
    const { gl2: gl, reader } = this;
    if (reader.fence) gl.deleteSync(reader.fence);
    gl.deleteTexture(reader.texture);
    gl.deleteFramebuffer(reader.framebuffer);
    gl.deleteBuffer(reader.buffer);
    this.reader = null;
  }

  showVideoFrame(pixels) {
    this.videoSampledAt = performance.now();
    this.videoShown = true;
    const { map, bright } = skyFromFrame(pixels, this.bars);
    // Without a map on screen there is nothing to fade from, so start with this one.
    if (!this.colors[FOLLOW]) {
      this.colors = [...this.colors.slice(0, MAP), ...map];
      this.lead = [...this.lead.slice(0, MAP), ...map];
    }
    this.showColors([...this.colors.slice(0, BRIGHT), bright, 1, ...map], this.videoFade);
  }

  // The side panel uses this to darken its lyrics over bright pictures. The sky
  // has its own brightness limit, so there is nothing to darken.
  sampleSource() { return Promise.resolve(null); }

  showColors(colors, fade) {
    if (this.colors === this.target) this.lead = this.colors;
    // A picture has no map. The one on screen stays while the picture fades in.
    if (colors.length === MAP) colors = [...colors, ...this.colors.slice(MAP)];
    this.target = colors;
    this.fade = fade;
    if (this.hasImage && this.isPlaying) return;
    this.hasImage = true;
    this.colors = colors;
    this.lead = colors;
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
    this.collectVideoFrame();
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
      const { target } = this;
      // Over a video the colors chase a point that chases the target. Both go twice
      // as fast, so a cut takes about as long but starts gently instead of jumping.
      const amount = 1 - Math.exp(-step * this.fade * (this.video ? 2 : 1));
      const toward = (from, to) => from.map((value, i) => value + (to[i] - value) * amount);
      this.lead = this.video ? toward(this.lead, target) : target;
      const next = toward(this.colors, this.lead);
      const arrived = next.every((value, i) => Math.abs(target[i] - value) < 0.001 && Math.abs(target[i] - this.lead[i]) < 0.001);
      this.colors = arrived ? target : next;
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
    gl.uniform3fv(at.colors, this.colors.slice(0, BRIGHT));
    if (this.colors.length > MAP) gl.uniform4fv(at.map, this.colors.slice(MAP));
    gl.uniform1f(at.follow, this.colors[FOLLOW]);
    gl.uniform1f(at.bright, this.colors[BRIGHT]);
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
