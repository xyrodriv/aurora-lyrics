// Spicy's row of romanization under a line. Upstream fills each piece from left
// to right. Here the pieces are real words of the line instead, so the animator
// moves, glows and fades them like the ones above. Aurora's files time the
// romanization separately, so the row is built from its own pieces.
import { ConvertTime } from "@spicy/utils/Lyrics/ConvertTime.ts";
import { IdleEmphasisLyricsScale, IdleLyricsScale } from "@spicy/utils/Lyrics/Animator/Shared.ts";
import Emphasize from "@spicy/utils/Lyrics/Applyer/Utils/Emphasize.ts";
import { IsLetterCapable } from "@spicy/utils/Lyrics/Applyer/Utils/IsLetterCapable.ts";
import { SplitLetters } from "@spicy/utils/Lyrics/Applyer/Utils/SplitLetters.ts";
import { LyricsObject } from "@spicy/utils/Lyrics/lyrics.ts";

// The line builder only hands over a voice's syllables, so they are the key.
const romanizations = new WeakMap<object, any>();

export function SetRomanizations(lyrics: any) {
	for (const line of lyrics.Content) {
		for (const voice of [line.Lead, ...(line.Background || [])]) {
			if (voice?.Romanized) romanizations.set(voice.Syllables, voice.Romanized);
		}
	}
}

export const RomanizeUnderLine = () => true;
export function AppendLineRomanization() {}
export function UpdateRomanizedRow() {}

// Called while the line is being built, so its words go to the line's own list.
export function AppendSyllableRomanization(line: HTMLElement, syllables: any[]) {
	const romanized = romanizations.get(syllables);
	if (!romanized) return;
	const pieces = romanized.Syllables;
	if (!pieces.length) {
		AddRomanizedRow(line, romanized);
		return;
	}
	const row = makeRow(line);
	row.classList.add("Timed");
	const isBackground = line.classList.contains("bg-line");
	let group: HTMLElement | null = null;
	pieces.forEach((piece: any, index: number) => {
		const isLast = index === pieces.length - 1;
		if (!group || piece.HasSpaceBefore) {
			if (group) row.append(" ");
			group = document.createElement("span");
			group.className = "word-group";
			row.append(group);
		}
		const word = makeWord(piece, isBackground);
		if (isLast) word.classList.add("LastWordInLine");
		else if (!pieces[index + 1].HasSpaceBefore) word.classList.add("PartOfWord");
		group.append(word);
	});
}

function makeWord(piece: any, isBackground: boolean) {
	const start = ConvertTime(piece.StartTime);
	const end = ConvertTime(piece.EndTime);
	const letters = SplitLetters(piece.Text);
	const byLetter = IsLetterCapable(letters.length, end - start, isBackground);
	const word = document.createElement(byLetter ? "div" : "span");
	if (byLetter) {
		Emphasize(letters, word, piece, isBackground);
	} else {
		word.className = "word";
		word.textContent = piece.Text;
		word.style.setProperty("--gradient-position", "-20%");
		LyricsObject.Types.Syllable.Lines.at(-1)!.Syllables!.Lead.push({
			HTMLElement: word,
			StartTime: start,
			EndTime: end,
			TotalTime: end - start,
			...(isBackground ? { BGWord: true } : {}),
		} as any);
	}
	word.style.setProperty("--text-shadow-opacity", "0%");
	word.style.setProperty("--text-shadow-blur-radius", "4px");
	word.style.scale = String(byLetter ? IdleEmphasisLyricsScale : IdleLyricsScale);
	word.style.transform = `translateY(calc(var(--DefaultLyricsSize) * ${byLetter ? 0.02 : 0.01}))`;
	return word;
}

function makeRow(line: HTMLElement) {
	const row = document.createElement("div");
	row.className = "RomanizedRow";
	line.append(row);
	return row;
}

// A row without timing, which lights up with its line.
export function AddRomanizedRow(line: HTMLElement, romanized: any) {
	makeRow(line).textContent = romanized.Text;
}
