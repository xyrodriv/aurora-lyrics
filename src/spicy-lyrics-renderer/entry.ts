import "./styles.css";
import "../aurora-lyrics/credits.css";

import { ApplyLineLyrics } from "@spicy/utils/Lyrics/Applyer/Synced/Line.ts";
import { ApplySyllableLyrics } from "@spicy/utils/Lyrics/Applyer/Synced/Syllable.ts";
import { Lyrics } from "@spicy/utils/Lyrics/Animator/Main.ts";
import { LyricsObject } from "@spicy/utils/Lyrics/lyrics.ts";
import { Spring } from "@spicy/modules/Spring.ts";
import { AddRomanizedRow, SetRomanizations } from "./shims/romanized-row.ts";
import { setPageContainer } from "./shims/page-view.ts";
import { setPlaybackPosition } from "./shims/spotify-player.ts";
import {
	$currentLyricsType,
	$lyricsContainerExists,
	$minimalLyricsMode,
	$rendererVisualStyle,
	$syllableMerge,
	$syllablePace,
} from "./shims/stores.ts";

const page = document.getElementById("SpicyLyricsPage");
if (!page) throw new Error("Spicy Lyrics Renderer page is missing #SpicyLyricsPage");

const scroller = page.querySelector<HTMLElement>(".LyricsContent");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

setPageContainer(page);
page.style.setProperty("--SL-LyricsScale", "1");

$rendererVisualStyle.set("spring");
$minimalLyricsMode.set(false);
$syllableMerge.set("off");
$syllablePace.set(false);
$currentLyricsType.set("Syllable");
$lyricsContainerExists.set(true);

let position = 0;
let hasPlaybackPosition = false;
let lyricsType: "Syllable" | "Line" = "Syllable";
let smoothScrolling = true;
let scrollLeadEnabled = false;
let scrollLeadMs = 0;
let lyricsSize = 1;
let fadeClassOn = false;
let portraitFullscreen = false;
let lyricsOnly = false;
let lastActiveIndex = -2;
let lastScrollTargetIndex = -2;
let instantFollow = false;
let seekFollow = false;
let lyricsLoaded = false;
let nextDepthBlurAt = -1;
let depthAnchorIndex = -1;
const depthFocusedLines = new WeakSet<HTMLElement>();
let manualScrollActive = false;

const ACTIVE_LINE_LIFT = 0.14;
const ACTIVE_LINE_LIFT_MAX_PX = 96;
const DEPTH_BLUR_MAX_PX = 5;
const DEPTH_BLUR_RANGE = 7;
// Aurora's 130% default is calibrated for the stock renderers. Spicy's own
// native size is already larger in this panel, so map 130% to 100% here.
const SPICY_LYRICS_SIZE_BASE = 1.3;
// Spicy's line-follow glide: a retargetable, critically damped spring. The
// browser's native smooth scroll restarts its easing on every new target; this
// keeps its velocity when the next line arrives.
const SMOOTH_SCROLL_FREQUENCY = 1;
const SMOOTH_SCROLL_DAMPING = 1;
const SMOOTH_SCROLL_MAX_STEP = 0.05;
const SMOOTH_SCROLL_MAX_ELAPSED = 0.1;
const SMOOTH_SCROLL_SETTLE_PX = 0.25;
const SMOOTH_SCROLL_SETTLE_SPEED = 0.05;

let smoothSpring: Spring | null = null;
let smoothGoal = 0;
let smoothActive = false;
let smoothLastTs: number | null = null;
let smoothLastPosition: number | null = null;
let smoothLastWhole: number | null = null;
let smoothFraction = 0;
let smoothMax = 0;
let smoothLayer: HTMLElement | null = null;

const setJumpButtonVisible = (visible: boolean) => {
	// The host draws the pill: it sits outside the frame, where the fullscreen
	// Next up clearance rule can position it.
	window.parent.postMessage({ type: "aurora-spicy:jump", visible: !!visible }, "*");
};

const noteManualScroll = (event?: Event) => {
	if (!scroller) return;
	const target = event && event.target;
	// A pointerdown on a lyric is a click-to-seek, not a scroll. The scrollbar,
	// padding, wheel and keyboard are the paths that actually take the view away
	// from the playing line.
	if (event && event.type === "pointerdown" && target instanceof Element &&
		target.closest(".line, .ym-sl-credits")) return;
	if (manualScrollActive) return;
	manualScrollActive = true;
	stopSmoothScroll();
	// Cancel a native smooth scroll too: when "smooth scrolling" is off the
	// panel uses scrollTo({behavior:"smooth"}), which the spring stop cannot stop.
	try { scroller.scrollTo({ top: scroller.scrollTop, behavior: "auto" }); } catch (e) {}
	setJumpButtonVisible(true);
};

const jumpToCurrent = () => {
	manualScrollActive = false;
	setJumpButtonVisible(false);
	instantFollow = true;
	lastScrollTargetIndex = -2;
	followActiveLine();
};

const setSmoothScrolling = (next: unknown) => {
	if (typeof next !== "boolean" || next === smoothScrolling) return;
	smoothScrolling = next;
	const goal = smoothGoal;
	const wasSpringing = smoothActive;
	if (!smoothScrolling) {
		// Hand the spring's destination to the fast native scroll instead of
		// snapping there.
		stopSmoothScroll();
		if (wasSpringing && scroller) {
			scroller.scrollTo({ top: goal, behavior: "smooth" });
		}
	} else if (scroller) {
		// A native fast scroll may still be in flight; stop it before the spring
		// takes over, or the two writers fight each other.
		scroller.scrollTo({ top: scroller.scrollTop, behavior: "auto" });
	}
};

const applyHostSettings = (data: any) => {
	const smoothChanged =
		typeof data.smoothScrolling === "boolean" && data.smoothScrolling !== smoothScrolling;
	setSmoothScrolling(data.smoothScrolling);
	let targetConfigChanged = smoothChanged;
	const nextSize = Number(data.size);
	if (Number.isFinite(nextSize) && nextSize > 0) {
		const clamped = Math.max(0.75, Math.min(6, nextSize));
		const scale = clamped / SPICY_LYRICS_SIZE_BASE;
		if (scale !== lyricsSize) {
			lyricsSize = scale;
			page.style.setProperty("--SL-LyricsScale", String(lyricsSize));
			targetConfigChanged = true;
		}
	}
	if (typeof data.fadePreviousLines === "boolean") {
		const nextFade = data.fadePreviousLines;
		if (nextFade !== fadeClassOn) {
			fadeClassOn = nextFade;
			document.body.classList.toggle("spicy-renderer-fade-previous", nextFade);
		}
	}
	if (typeof data.portraitFullscreen === "boolean" && data.portraitFullscreen !== portraitFullscreen) {
		portraitFullscreen = data.portraitFullscreen;
		document.body.classList.toggle("spicy-renderer-portrait", portraitFullscreen);
		instantFollow = true;
	}
	if (typeof data.lyricsOnly === "boolean" && data.lyricsOnly !== lyricsOnly) {
		lyricsOnly = data.lyricsOnly;
		document.body.classList.toggle("spicy-renderer-lyrics-only", lyricsOnly);
		instantFollow = true;
		targetConfigChanged = true;
	}
	if (typeof data.scrollLeadEnabled === "boolean" && data.scrollLeadEnabled !== scrollLeadEnabled) {
		scrollLeadEnabled = data.scrollLeadEnabled;
		targetConfigChanged = true;
	}
	const lead = Number(data.scrollLeadMs);
	if (Number.isFinite(lead)) {
		const next = Math.max(0, lead);
		if (next !== scrollLeadMs) {
			scrollLeadMs = next;
			targetConfigChanged = true;
		}
	}
	if (targetConfigChanged) lastScrollTargetIndex = -2;
};

function smoothMaxScroll(): number {
	return scroller ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : 0;
}

function setSmoothFraction(fraction: number) {
	if (!smoothLayer) {
		smoothFraction = 0;
		return;
	}
	if (Math.abs(fraction) < 0.01) fraction = 0;
	if (fraction === smoothFraction) return;
	smoothFraction = fraction;
	smoothLayer.style.translate = fraction === 0 ? "" : `0 ${-fraction}px`;
}

function stopSmoothScroll(snap = false) {
	if (snap && smoothActive && scroller) {
		scroller.scrollTop = Math.min(smoothMax, Math.max(0, smoothGoal));
	}
	setSmoothFraction(0);
	smoothSpring = null;
	smoothActive = false;
	smoothGoal = 0;
	smoothLastTs = null;
	smoothLastPosition = null;
	smoothLastWhole = null;
}

// Where the scroller has to be for a row to sit in the reading position, with the
// dot rows measured as they will be once the glide lands: the target's own row open
// (the stylesheet lets it open to 1em) and any row above it closed again.
function smoothTargetFor(index: number): number {
	if (!scroller) return 0;
	const lines = activeLines();
	const line = lines[index].HTMLElement as HTMLElement;
	const lineRect = line.getBoundingClientRect();
	const lineHeight = lines[index].DotLine
		? Math.min(parseFloat(getComputedStyle(line).fontSize), (line.firstElementChild as HTMLElement).offsetHeight)
		: lineRect.height;
	let closing = 0;
	for (let i = 0; i < index; i++) {
		if (lines[i].DotLine) closing += lines[i].HTMLElement.getBoundingClientRect().height;
	}
	const scrollRect = scroller.getBoundingClientRect();
	const height = scroller.clientHeight;
	// Lyrics Only holds the line at 45% of the screen, like the other renderers.
	const lift = lyricsOnly
		? height * 0.05
		: portraitFullscreen
		? Math.min(64, height * 0.08)
		: Math.min(ACTIVE_LINE_LIFT_MAX_PX, height * ACTIVE_LINE_LIFT);
	return Math.min(
		smoothMax,
		Math.max(
			0,
			scroller.scrollTop +
				(lineRect.top - scrollRect.top) -
				closing +
				smoothFraction -
				(height - lineHeight) / 2 +
				lift,
		),
	);
}

function activeLines() {
	return lyricsType === "Line" ? LyricsObject.Types.Line.Lines : LyricsObject.Types.Syllable.Lines;
}

function lineIndexAt(ms: number): number {
	const lines = activeLines();
	for (let i = 0; i < lines.length; i++) {
		// Background and dot rows are never the active line that drives the depth
		// blur. Dot rows do get scrolled to, see scrollTargetIndex.
		if (lines[i].BGLine || lines[i].DotLine) continue;
		if (ms >= lines[i].StartTime && ms < lines[i].EndTime) return i;
	}
	return -1;
}

function scrollTargetIndex(active: number): number {
	const leading = scrollLeadEnabled && scrollLeadMs > 0;
	const at = leading ? position + scrollLeadMs : position;
	const playing = leading ? lineIndexAt(at) : active;
	if (playing >= 0) return playing;
	// Between two lines. Go to the dots when the gap has them, otherwise straight to
	// the next line. The finished line only keeps the view while its backing vocals
	// are still going, or when nothing comes after it.
	const lines = activeLines();
	let latest = -1;
	let next = -1;
	let backing = false;
	for (let i = 0; i < lines.length; i++) {
		if (lines[i].BGLine) {
			if (at >= lines[i].StartTime && at < lines[i].EndTime) backing = true;
			continue;
		}
		if (lines[i].DotLine && at >= lines[i].StartTime && at < lines[i].EndTime) return i;
		if (lines[i].StartTime > at) {
			if (next < 0) next = i;
		} else if (latest < 0 || lines[i].StartTime >= lines[latest].StartTime) latest = i;
	}
	return next >= 0 && (!backing || latest < 0) ? next : latest;
}

function retargetSmoothScroll(index: number, instant: boolean) {
	if (!scroller) return;
	smoothMax = smoothMaxScroll();
	const lines = activeLines();
	if (!lines[index]?.HTMLElement) {
		stopSmoothScroll();
		return;
	}
	// The instant path places the panel after setup or a layout change.
	// Normal follow uses Spicy's spring or the fast native scroll.
	if (instant || !smoothScrolling) {
		stopSmoothScroll();
		const goal = smoothTargetFor(index);
		if (instant) scroller.scrollTop = goal;
		else scroller.scrollTo({ top: goal, behavior: "smooth" });
		return;
	}
	const goal = smoothTargetFor(index);
	smoothGoal = goal;
	if (!smoothActive || !smoothSpring) {
		smoothSpring = new Spring(
			scroller.scrollTop,
			SMOOTH_SCROLL_FREQUENCY,
			SMOOTH_SCROLL_DAMPING,
		);
		smoothActive = true;
		smoothLastTs = null;
		smoothLastPosition = null;
		smoothLastWhole = Math.round(scroller.scrollTop);
	}
	smoothSpring.SetGoal(goal);
}

function stepSmoothScroll(now: number) {
	if (!smoothActive || !scroller) return;
	if (!smoothSpring) return;
	const goal = smoothGoal;
	smoothSpring.SetGoal(goal);
	const raw = smoothLastTs === null
		? 1 / 60
		: Math.min((now - smoothLastTs) / 1000, SMOOTH_SCROLL_MAX_ELAPSED);
	smoothLastTs = now;
	if (!Number.isFinite(raw) || raw <= 0) return;
	let elapsed = raw;
	let stepped = smoothSpring.Step(Math.min(elapsed, SMOOTH_SCROLL_MAX_STEP));
	elapsed -= SMOOTH_SCROLL_MAX_STEP;
	while (elapsed > 0) {
		stepped = smoothSpring.Step(Math.min(elapsed, SMOOTH_SCROLL_MAX_STEP));
		elapsed -= SMOOTH_SCROLL_MAX_STEP;
	}
	const position = Math.min(smoothMax, Math.max(0, stepped));
	const moved = smoothLastPosition === null ? Infinity : Math.abs(position - smoothLastPosition);
	smoothLastPosition = position;
	const settled =
		Math.abs(position - goal) < SMOOTH_SCROLL_SETTLE_PX &&
		moved < SMOOTH_SCROLL_SETTLE_SPEED;
	const whole = settled ? Math.round(goal) : Math.round(position);
	const fraction = settled ? 0 : position - whole;
	if (smoothLastWhole === null || whole !== smoothLastWhole) {
		scroller.scrollTop = whole;
		smoothLastWhole = whole;
	}
	setSmoothFraction(fraction);
	if (settled) stopSmoothScroll();
}

const applyDepthBlur = (lines, active: number, animate: boolean) => {
	let nextBoundary = Infinity;
	let leadIndex = -1;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const el = line && line.HTMLElement;
		if (!el) continue;
		if (line.StartTime > position && line.StartTime < nextBoundary) nextBoundary = line.StartTime;
		if (line.EndTime > position && line.EndTime < nextBoundary) nextBoundary = line.EndTime;

		const musical = el.classList.contains("musical-line");
		const isBackground = !!(line.BGLine || el.classList.contains("bg-line"));
		if (!isBackground && !musical) leadIndex = i;
		const screening = position >= line.StartTime && position < line.EndTime;
		// A background row belongs to the lead above it: keep it crisp while that
		// lead is active, and rank its depth by the lead rather than by the extra
		// DOM row it occupies.
		const leadActive = active >= 0 && isBackground && leadIndex === active;
		const anchor = isBackground && leadIndex >= 0 ? leadIndex : i;
		const inFocus = i === active || screening || leadActive || musical;
		const distance = Math.abs(anchor - depthAnchorIndex);
		const blur = inFocus || distance > DEPTH_BLUR_RANGE
			? 0
			: Math.min(DEPTH_BLUR_MAX_PX, 1 + distance);
		const value = blur > 0 ? `blur(${blur}px)` : "none";
		const wasInFocus = depthFocusedLines.has(el);
		if (inFocus) depthFocusedLines.add(el);
		else depthFocusedLines.delete(el);

		const blurChanged = el.style.filter !== value;
		if (blurChanged || !animate) {
			// Interpolate focus changes only. Re-ranking nearby rows as the
			// lyric stack scrolls can otherwise animate several filters at once.
			el.classList.toggle("spicy-depth-transition", animate && distance <= DEPTH_BLUR_RANGE && wasInFocus !== inFocus);
			if (blurChanged) el.style.filter = value;
		}
	}
	nextDepthBlurAt = nextBoundary;
};

const followActiveLine = () => {
	const instant = instantFollow;
	const seek = seekFollow;
	const reposition = instant || seek;
	instantFollow = false;
	seekFollow = false;
	const lines = activeLines();
	const active = lineIndexAt(position);
	const activeChanged = active !== lastActiveIndex;
	const scrollTarget = scrollTargetIndex(active);
	const scrollTargetChanged = scrollTarget !== lastScrollTargetIndex;
	// A background phrase (or a second overlapping lead) can start while the
	// lead index has not moved, so the blur has to be revisited at its own
	// boundary, not only on active-line changes.
	const blurDue = position >= nextDepthBlurAt;
	if (!activeChanged && !blurDue && !scrollTargetChanged && !reposition) return;
	if (activeChanged) lastActiveIndex = active;
	if (scrollTargetChanged) lastScrollTargetIndex = scrollTarget;
	// Keep the last lead as the depth anchor through a gap, but let finished
	// lines fall out of focus as soon as their own timing ends.
	if (activeChanged || blurDue || reposition) {
		if (active >= 0) depthAnchorIndex = active;
		if (depthAnchorIndex >= 0) applyDepthBlur(lines, active, !reposition);
		else nextDepthBlurAt = Infinity;
	}
	// The user owns the scroll position until they press Jump to current.
	if (manualScrollActive) {
		if (smoothActive) stopSmoothScroll();
		return;
	}
	if (scrollTargetChanged || reposition) {
		retargetSmoothScroll(scrollTarget, instant || (seek && reducedMotion.matches));
	}
};

function makeEl(tag: string, className?: string, text?: string): HTMLElement {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text != null) node.textContent = text;
	return node;
}

// The host builds the credits footer for every renderer and sends its markup.
function appendCredits(markup: string) {
	const scrollContainer = page.querySelector<HTMLElement>(".SpicyLyricsScrollContainer");
	if (!scrollContainer) return;
	const template = document.createElement("template");
	template.innerHTML = markup || "";
	template.content.querySelector(".ym-sl-credits")?.addEventListener("error", (event) => {
		(event.target as Element).remove();
	}, true);
	template.content.querySelector<HTMLElement>("[data-request-video]")?.addEventListener("click", (event) => {
		event.stopPropagation();
		const video = (event.currentTarget as HTMLElement).dataset.requestVideo;
		window.parent.postMessage({ type: "aurora-spicy:request", video }, HOST_ORIGIN);
	});
	scrollContainer.appendChild(template.content);
	// The original virtualizer appends half a viewport of spacer so the last line
	// can reach the centre. This renderer runs a normal-flow list, so it has to add
	// that runway itself, after the credits.
	const tail = document.createElement("div");
	tail.className = "ym-spicy-tail";
	scrollContainer.appendChild(tail);
}

// The words of each word-timed line as they came in. Spicy ends its own copy of
// a long note early.
const sungWords = new WeakMap<HTMLElement, any[]>();

function tagTranslationKeys(lyrics: any) {
	const content = Array.isArray(lyrics && lyrics.Content) ? lyrics.Content : [];
	const lines: any[] = activeLines() as any[];
	if (!content.length || !lines.length) return;
	const setKey = (line: any, key: string, voice?: any) => {
		if (!line || !line.HTMLElement) return;
		line.HTMLElement.dataset.ymTransKey = key;
		if (voice) sungWords.set(line.HTMLElement, voice.Syllables);
	};
	if (lyrics.Type === "Line") {
		const entries = lines.filter((line) => line && line.HTMLElement && !line.DotLine && !line.BGLine);
		content.forEach((line: any, index: number) => {
			const wanted = line.__ymIndex != null ? line.__ymIndex : index;
			const entry = entries.find((candidate) => candidate.__ymContentIndex === wanted) || entries[index];
			if (entry) setKey(entry, `${wanted}:-1`);
			(line && Array.isArray(line.__ymBackground) ? line.__ymBackground : []).forEach((bg: any, bgIndex: number) => {
				const bgWanted = bg.__ymBgIndex != null ? bg.__ymBgIndex : bgIndex;
				const bgEntry = lines.find((candidate) =>
					candidate && candidate.BGLine &&
					candidate.__ymContentIndex === wanted &&
					candidate.__ymBgIndex === bgWanted
				);
				if (bgEntry) setKey(bgEntry, `${wanted}:${bgWanted}`);
			});
		});
		return;
	}
	const used = new Set<any>();
	const findLine = (start: number, end: number, background: boolean) => {
		const startMs = Number(start) * 1000;
		const endMs = Number(end) * 1000;
		let fallback: any = null;
		for (const line of lines) {
			if (!line || !line.HTMLElement || used.has(line) || line.DotLine) continue;
			if (!!line.BGLine !== background) continue;
			if (Math.abs(Number(line.StartTime) - startMs) >= 3) continue;
			if (Math.abs(Number(line.EndTime) - endMs) < 3) return line;
			if (!fallback) fallback = line;
		}
		return fallback;
	};
	content.forEach((line: any, index: number) => {
		const lead = line && line.Lead;
		if (lead) {
			const match = findLine(lead.StartTime, lead.EndTime, false);
			if (match) {
				used.add(match);
				setKey(match, `${line.__ymIndex != null ? line.__ymIndex : index}:-1`, lead);
			}
		}
		(line && Array.isArray(line.Background) ? line.Background : []).forEach((bg: any, bgIndex: number) => {
			if (!bg) return;
			const match = findLine(bg.StartTime, bg.EndTime, true);
			if (!match) return;
			used.add(match);
			setKey(match, `${line.__ymIndex != null ? line.__ymIndex : index}:${bg.__ymBgIndex != null ? bg.__ymBgIndex : bgIndex}`, bg);
		});
	});
}

function applySingers(lyrics: any) {
	lyrics.Content.forEach((line: any, index: number) => {
		const singer = line && line.Singer;
		if (!singer || !singer.name) return;
		const key = `${line.__ymIndex != null ? line.__ymIndex : index}:-1`;
		const element = page.querySelector<HTMLElement>(`.line[data-ym-trans-key="${key}"]`);
		if (!element) return;
		const label = makeEl("div", "line-singer");
		label.appendChild(makeEl("span", "", String(singer.name)));
		if (singer.realName) label.appendChild(makeEl("span", "line-singer-real", String(singer.realName)));
		element.prepend(label);
	});
}

// Lines everyone sings, and tags, sit in the middle, together with their
// background vocals and the dots leading into them.
// Word-timed rows are built with their lines. Line-timed ones are added here.
function applyRomanizations(lyrics: any) {
	page.classList.add("RomanizedRowsShown");
	if (lyrics.Type !== "Line") return;
	lyrics.Content.forEach((line: any, index: number) => {
		const key = line.__ymIndex != null ? line.__ymIndex : index;
		const add = (voice: any, bgIndex: number) => {
			const element = voice.Romanized && page.querySelector<HTMLElement>(`.line[data-ym-trans-key="${key}:${bgIndex}"]`);
			if (element) AddRomanizedRow(element, voice.Romanized);
		};
		add(line, -1);
		(line.__ymBackground || []).forEach((bg: any) => add(bg, bg.__ymBgIndex));
	});
}

function applyCentered(lyrics: any) {
	lyrics.Content.forEach((line: any, index: number) => {
		if (!line || !line.Centered) return;
		const key = line.__ymIndex != null ? line.__ymIndex : index;
		page.querySelectorAll<HTMLElement>(`.line[data-ym-trans-key^="${key}:"]`).forEach((element) => {
			element.classList.add("Centered");
			const before = element.previousElementSibling;
			if (before && before.classList.contains("musical-line")) before.classList.add("Centered");
		});
	});
}

// A translation has no timing of its own, so in a word-timed song it fills in one
// steady sweep from the first sung word to the end of the last, through any
// pause. Languages read from the right stay plain.
let translationFills: { element: HTMLElement; start: number; end: number; value: number }[] = [];

function setTranslation(line: HTMLElement, node: HTMLElement, text: string) {
	const words = sungWords.get(line);
	if (!words || !words.length || /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(text)) {
		node.textContent = text;
		return;
	}
	const element = document.createElement("span");
	element.textContent = text;
	node.replaceChildren(element);
	translationFills.push({
		element,
		start: Math.min(...words.map((word: any) => word.StartTime)) * 1000,
		end: Math.max(...words.map((word: any) => word.EndTime)) * 1000,
		value: NaN,
	});
}

function updateTranslationFills() {
	for (const fill of translationFills) {
		const progress = (position - fill.start) / Math.max(1, fill.end - fill.start);
		const value = Math.round(Math.min(1, Math.max(0, progress)) * 1000) / 1000;
		if (value === fill.value) continue;
		fill.value = value;
		fill.element.style.setProperty("--translation-fill", String(value));
	}
}

function applyTranslations(translations: any) {
	const map = translations && typeof translations === "object" ? translations : {};
	const lines = page.querySelectorAll<HTMLElement>(".line");
	lines.forEach((line) => {
		const key = line.dataset.ymTransKey;
		if (!key) return;
		const text = typeof map[key] === "string" ? map[key] : "";
		let node = line.querySelector<HTMLElement>(":scope > .translation");
		if (!text) {
			if (node) {
				node.textContent = "";
				node.classList.remove("ready");
			}
			return;
		}
		if (!node) {
			node = document.createElement("div");
			node.className = "translation";
			node.lang = "en";
			line.appendChild(node);
		}
		if (node.textContent !== text) setTranslation(line, node, text);
		node.classList.add("ready");
	});
	translationFills = translationFills.filter((fill) => fill.element.isConnected);
	updateTranslationFills();
	// A gloss adds a row under its lyric, so the old scroll ceiling may no longer
	// let the final line reach the centre. Re-measure after the batch lands.
	if (scroller) smoothMax = smoothMaxScroll();
}

// Line-synced payloads have no syllable body to hang a background row in, so
// the upstream line applier cannot draw one. Build a sibling .line.bg-line per
// (bg) row, attach it to the lead line's model entry, and keep both arrays in
// timeline order. Backgrounds use their own windows; the lead already covers
// them, so the row is active while it sings without becoming the scroll/active
// line itself (lineIndexAt skips BGLine).
function appendLineBackgrounds(lyrics: any) {
	if (!lyrics || lyrics.Type !== "Line" || !Array.isArray(lyrics.Content)) return;
	const lines = LyricsObject.Types.Line.Lines as any[];
	if (!Array.isArray(lines) || !lines.length) return;
	const leadObjects = lines.filter((line) => line && !line.DotLine && !line.BGLine);
	const extrasByLead = new Map<any, any[]>();
	const domByLead = new Map<any, HTMLElement[]>();

	const toMs = (value: any): number => Math.round((Number(value) || 0) * 1000);

	lyrics.Content.forEach((contentLine: any, index: number) => {
		const lead = leadObjects[index];
		if (!lead) return;
		lead.__ymContentIndex = index;
		const backgrounds = Array.isArray(contentLine && contentLine.__ymBackground)
			? contentLine.__ymBackground
			: [];
		const extras: any[] = [];
		const doms: HTMLElement[] = [];
		backgrounds.forEach((bg: any, bgIndex: number) => {
			if (!bg) return;
			const text = bg.Text != null ? String(bg.Text).trim() : "";
			if (!text) return;
			const element = document.createElement("div");
			element.className = "line bg-line";
			element.textContent = text;
			if (contentLine.OppositeAligned) element.classList.add("OppositeAligned");
			const start = toMs(bg.StartTime);
			const end = Math.max(start, toMs(bg.EndTime));
			extras.push({
				HTMLElement: element,
				StartTime: start,
				EndTime: end,
				TotalTime: end - start,
				BGLine: true,
				__ymContentIndex: index,
				__ymBgIndex: bgIndex,
			});
			doms.push(element);
		});
		if (extras.length) {
			extrasByLead.set(lead, extras);
			domByLead.set(lead, doms);
		}
	});
	if (!extrasByLead.size) return;

	// DOM: each background row sits immediately after the lead it belongs to.
	extrasByLead.forEach((extras, lead) => {
		let anchor = lead && lead.HTMLElement;
		const doms = domByLead.get(lead) || [];
		for (const element of doms) {
			if (!anchor || !anchor.parentNode) break;
			anchor.insertAdjacentElement("afterend", element);
			anchor = element;
		}
	});

	// Model: same order, so the line-state pass and depth blur see each row next
	// to its lead instead of after the whole song.
	const rebuilt: any[] = [];
	for (const line of lines) {
		rebuilt.push(line);
		const extras = extrasByLead.get(line);
		if (!extras) continue;
		const leadIndex = rebuilt.length - 1;
		for (const extra of extras) {
			extra.LeadIndex = leadIndex;
			rebuilt.push(extra);
		}
	}
	lines.length = 0;
	for (const line of rebuilt) lines.push(line);
}

// A syllable line is a flex row, so whitespace-only text nodes are not drawn but
// stay in textContent for copying and screen readers.
function addWordSpaces() {
	for (const line of page.querySelectorAll(".VirtualLyricsContainer > .line")) {
		const parts = Array.from(line.children).filter((child) => child.matches(".word, .word-group, .letterGroup"));
		for (const part of parts.slice(0, -1)) part.after(" ");
	}
}

const loadIncomingLyrics = (lyrics: any, credits: string, translations: any) => {
	if (lyricsLoaded) return;
	if (!lyrics || !Array.isArray(lyrics.Content) || !lyrics.Content.length) return;
	try {
		lyricsType = lyrics.Type === "Line" ? "Line" : "Syllable";
		$currentLyricsType.set(lyricsType);
		if (lyricsType === "Line") {
			ApplyLineLyrics(lyrics, false);
			appendLineBackgrounds(lyrics);
		} else {
			SetRomanizations(lyrics);
			ApplySyllableLyrics(lyrics, false);
			addWordSpaces();
		}
		const lineCount = activeLines().length;
		if (!lineCount) throw new Error("Renderer produced no lines");
		lyricsLoaded = true;
		tagTranslationKeys(lyrics);
		applySingers(lyrics);
		applyCentered(lyrics);
		applyRomanizations(lyrics);
		smoothLayer = page.querySelector<HTMLElement>(".VirtualLyricsContainer");
		appendCredits(credits);
		smoothMax = smoothMaxScroll();
		applyTranslations(translations);
		stopSmoothScroll();
		manualScrollActive = false;
		setJumpButtonVisible(false);
		lastActiveIndex = -2;
		lastScrollTargetIndex = -2;
		nextDepthBlurAt = -1;
		instantFollow = true;
		window.parent.postMessage({
			type: "aurora-spicy:ready",
			lines: lineCount,
		}, "*");
	} catch (error) {
		window.parent.postMessage({
			type: "aurora-spicy:error",
			message: error instanceof Error ? error.message : String(error),
		}, "*");
	}
};

// renderer.html is a web-accessible resource only on music.youtube.com, so in
// the extension the parent is always that origin. The same renderer is also
// embedded by the site on its own origin, so a same-origin parent is allowed
// too — that clause is what the shipped build has carried since 1.8.1, and it
// is kept here so a rebuild from this source cannot silently narrow the check
// and break the site's copy.
const HOST_ORIGIN = "https://music.youtube.com";
window.addEventListener("message", (event) => {
	if (event.source !== window.parent) return;
	if (event.origin && event.origin !== HOST_ORIGIN && event.origin !== window.location.origin) return;
	const data = event.data as any;
	if (!data || typeof data !== "object") return;
	if (data.type === "aurora-spicy:requested") {
		for (const button of page.querySelectorAll<HTMLElement>("[data-request-video]")) {
			if (button.dataset.requestVideo === data.video) button.textContent = data.label;
		}
		return;
	}
	if (data.type === "aurora-spicy:load") {
		applyHostSettings(data);
		loadIncomingLyrics(data.lyrics, data.credits, data.translations);
	} else if (data.type === "aurora-spicy:translations") {
		applyTranslations(data.translations);
	} else if (data.type === "aurora-spicy:settings") {
		applyHostSettings(data);
	} else if (data.type === "aurora-spicy:time") {
		applyHostSettings(data);
		const ms = Number(data.positionMs);
		if (!Number.isFinite(ms)) return;
		const next = Math.max(0, ms);
		if (!hasPlaybackPosition) {
			hasPlaybackPosition = true;
			instantFollow = true;
		} else if (Math.abs(next - position) > 1000) {
			// A host seek (timeline, fullscreen scrub, keyboard) is a deliberate
			// request to show the playing line again, unlike a wheel scroll.
			seekFollow = true;
			manualScrollActive = false;
			setJumpButtonVisible(false);
		}
		position = next;
		// Background tabs suspend requestAnimationFrame, so apply the host clock
		// once here to keep the active line current while the tab is hidden.
		if (document.hidden) {
			setPlaybackPosition(next);
			Lyrics.TimeSetter(next);
			Lyrics.Animate(next);
			followActiveLine();
		}
	} else if (data.type === "aurora-spicy:jumpToCurrent") {
		jumpToCurrent();
	}
});

function frame(now: number) {
	setPlaybackPosition(position);
	updateTranslationFills();
	followActiveLine();
	stepSmoothScroll(now);
	requestAnimationFrame(frame);
}

if (scroller) {
	// Keep the current line anchored while a fullscreen column re-wraps.
	new ResizeObserver(() => {
		if (!lyricsLoaded || manualScrollActive || instantFollow || lastScrollTargetIndex < 0) return;
		retargetSmoothScroll(lastScrollTargetIndex, !smoothActive);
	}).observe(scroller);

	// The user owns the scroll while they browse. Without these listeners the
	// next line retargets the spring back to the playhead mid-scroll, which reads
	// as the panel fighting the wheel.
	scroller.addEventListener("wheel", noteManualScroll, { passive: true });
	scroller.addEventListener("touchstart", noteManualScroll, { passive: true });
	scroller.addEventListener("pointerdown", noteManualScroll);
	// The parent never sees the pointer over this frame, so it could not show the
	// fullscreen controls again. Its idle timer needs a few reports a second.
	let pointerSentAt = 0;
	window.addEventListener("mousemove", (event) => {
		// Same distances as inFsHitsFade() in the host: lines in the Lyrics Only
		// fade take no pointer.
		const fadeTop = Math.min(104, Math.max(56, window.innerHeight * 0.12)) + 58;
		document.body.classList.toggle("spicy-renderer-in-fade",
			lyricsOnly && (event.clientY < fadeTop || event.clientY > window.innerHeight - 200));
		if (event.timeStamp - pointerSentAt < 100) return;
		pointerSentAt = event.timeStamp;
		window.parent.postMessage({ type: "aurora-spicy:pointer", x: event.clientX, y: event.clientY, buttons: event.buttons }, "*");
	}, { passive: true });
	window.addEventListener("keydown", (event) => {
		// Space is YouTube Music's play/pause shortcut. While this iframe has
		// focus the parent never sees the key, so the browser's default action
		// scrolled the lyrics and playback stayed untouched. Forward it to the
		// host player instead. Shift+Space keeps its native scroll-up meaning.
		if (event.key === " " || event.code === "Space") {
			if (event.shiftKey) {
				noteManualScroll(event);
				return;
			}
			event.preventDefault();
			if (!event.repeat) {
				window.parent.postMessage({ type: "aurora-spicy:togglePlay" }, "*");
			}
			return;
		}
		if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)) {
			noteManualScroll(event);
		}
	});
	// Spicy's own click listener only moves its local shim. Route the click to
	// the real player; the host adds the current sync offset before seeking.
	scroller.addEventListener("click", (event) => {
		if (event.button !== 0) return;
		const target = event.target instanceof Element ? event.target : null;
		const lineEl = target ? target.closest<HTMLElement>(".line") : null;
		if (!lineEl) return;
		const line = activeLines().find(
			(entry: any) => entry && entry.HTMLElement === lineEl,
		);
		if (!line || line.DotLine) return;
		const start = Number(line.StartTime);
		if (!Number.isFinite(start)) return;
		manualScrollActive = false;
		setJumpButtonVisible(false);
		const word = line.Syllables?.Lead?.find((w: any) => w.HTMLElement?.contains(target));
		window.parent.postMessage({
			type: "aurora-spicy:seek",
		  wordMs: word?.StartTime, wordText: word?.HTMLElement?.textContent, background: !!word?.BGWord,
			positionMs: Math.max(0, start),
		}, "*");
	});
}

requestAnimationFrame(frame);
