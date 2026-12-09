import "server-only";
import { z } from "zod";
import { detect } from "tinyld";
import { stemmer as english } from "@orama/stemmers/english";
import { stemmer as french } from "@orama/stemmers/french";
import { stemmer as spanish } from "@orama/stemmers/spanish";
import { stemmer as german } from "@orama/stemmers/german";
import { stemmer as portuguese } from "@orama/stemmers/portuguese";
import { stemmer as dutch } from "@orama/stemmers/dutch";
import { stemmer as italian } from "@orama/stemmers/italian";
import { stemmer as ukrainian } from "@orama/stemmers/ukrainian";
import { AiError } from "../llm/errors";
import { canonicalSearchText } from "./text";
import {
  describesRepeatedEvents,
  describesSingleEvent,
  withoutEventCounts,
} from "./occurrences";

export {
  queryIntentInput,
  queryIntentFormat,
  queryIntentPrompt,
} from "./query-intent-input";
const schema = z
  .object({
    terms: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(64)
          .regex(/[\p{L}\p{N}]/u),
      )
      .min(1)
      .max(120),
  })
  .strict();
export function parseQueryIntent(text: string) {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new AiError("invalid-response");
  }
}
export type QueryIntent = z.infer<typeof schema>;
export const corroborationDistance = (radius: number) => radius * (2 / 3);
export const localSearchTextLimit = 2048;
const plannedLanguages = [
  "en",
  "es",
  "fr",
  "de",
  "pt",
  "nl",
  "it",
  "uk",
  "ja",
  "zh",
];
const stemmers: Record<string, (word: string) => string> = {
  en: english,
  fr: french,
  es: spanish,
  de: german,
  pt: portuguese,
  nl: dutch,
  it: italian,
  uk: ukrainian,
};
const unspaced =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
// A count by itself does not identify what was counted. Keep these words
// inside phrases, where a second word binds the count to its subject.
const quantityWords: Record<string, string> = {
  en: "one two three once twice single only each every both several multiple many",
  es: "uno una dos tres solo sola único única ambos ambas varios varias",
  fr: "un une deux trois seul seule unique chaque plusieurs",
  de: "ein eine einen eins zwei drei einmal zweimal einzeln einzige jeder beide mehrere",
  pt: "um uma dois duas três único única cada ambas ambos vários várias",
  nl: "een twee drie enkel enige elke beide meerdere",
  it: "uno una due tre solo sola unico unica ogni entrambi",
  uk: "один одна одне два дві три лише єдиний кілька",
  ja: "一つ 二つ 三つ 一度 二度 ひとつ ふたつ",
  zh: "一个 兩個 两个 三个 一次 两次 兩次 单个 單個",
};
function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}
function sameWord(a: string, b: string) {
  if (a === b) return true;
  const length = Math.min(a.length, b.length);
  if (length < 4) return false;
  let shared = 0;
  while (shared < length && a[shared] === b[shared]) shared++;
  return (
    shared >= 4 &&
    length - shared <= 1 &&
    Math.max(a.length, b.length) - shared <= 4
  );
}
export function compileQueryIntent(query: string, intent: QueryIntent) {
  const queryLanguage = detect(query);
  const languages = new Set([...plannedLanguages, queryLanguage]);
  const repeated = describesRepeatedEvents(normalize(query), queryLanguage);
  const terms = [...new Set(intent.terms.map(normalize))].filter(
    (s) => s.length >= 2,
  );
  const indexes = new Map<
    string,
    {
      cues: Map<string, string[][]>;
      quantities: Set<string>;
      subjects: string[];
      unspacedTerms: string[];
    }
  >();
  function index(language: string, stem: (s: string) => string) {
    let result = indexes.get(language);
    if (result) return result;
    const cues = new Map<string, string[][]>();
    const quantities = new Set(
      normalize(quantityWords[language] ?? "")
        .split(" ")
        .map(stem),
    );
    const ignored = new Set(
      "this that with from would like want same every only several times once twice repeat repeated repeatedly single multiple before after when than many more duplicate double copies again"
        .split(" ")
        .map(stem),
    );
    const subjectWords = (term: string) =>
      withoutEventCounts(term, language)
        .split(/\s+/u)
        .filter(Boolean)
        .map(stem)
        .filter(
          (w) => !ignored.has(w) && !quantities.has(w) && !/^\p{N}+$/u.test(w),
        );
    const subjects = [
      ...new Set(
        repeated
          ? [normalize(query), ...terms]
              .flatMap(subjectWords)
              .filter((word) => word.length >= 4 || unspaced.test(word))
          : [],
      ),
    ];
    const unspacedTerms = terms
      .filter((term) => unspaced.test(term))
      .flatMap((term) => (repeated ? subjectWords(term) : [term]));
    result = { cues, quantities, subjects, unspacedTerms };
    for (const term of terms) {
      if (unspaced.test(term)) continue;
      const words = repeated ? subjectWords(term) : term.split(" ").map(stem);
      if (!words.length) continue;
      const key = words[0].slice(0, 4);
      const list = cues.get(key) ?? [];
      list.push(words);
      cues.set(key, list);
    }
    indexes.set(language, result);
    return result;
  }
  const literal = canonicalSearchText(query).toLowerCase();
  return (title: string, body: string, distance: number, radius: number) => {
    if (distance > radius) return false;
    if (
      !terms.length ||
      distance <= corroborationDistance(radius) ||
      [title, body].some(
        (s) =>
          s.length >= localSearchTextLimit ||
          s.normalize("NFC").toLowerCase().includes(literal),
      )
    )
      return true;
    const language = detect((title + " " + body).slice(0, 512));
    if (!language || !languages.has(language)) return true;
    const stem = stemmers[language] ?? ((word: string) => word);
    const { cues, quantities, subjects, unspacedTerms } = index(language, stem);
    if (repeated) {
      // A frequency describes its own event. Never borrow the heading or an
      // unrelated clause to supply a subject for "twice" or "only once".
      const topical = (clause: string) =>
        clause
          .split(" ")
          .map(stem)
          .some((word) =>
            subjects.some((subject) =>
              unspaced.test(subject)
                ? word.includes(subject)
                : sameWord(word, subject),
            ),
          );
      let single = false;
      let previous = "";
      for (const section of [title, body]) {
        previous = "";
        for (const part of section.split(
          /[,.!?;\n，。！？；]+|\b(?:and|but|while|whereas|although|because|after|before)\b/iu,
        )) {
          const clause = normalize(part);
          if (!clause) continue;
          const reference =
            language === "en" &&
            clause.match(/\b(?:this|that) single (\w+)\b/u)?.[1];
          if (
            reference &&
            topical(previous) &&
            previous.split(" ").includes(reference) &&
            describesSingleEvent(previous + " " + clause, language)
          )
            single = true;
          if (topical(clause)) {
            if (
              describesRepeatedEvents(clause, language) &&
              distance <= radius * 0.9
            )
              return true;
            if (
              describesSingleEvent(clause, language) ||
              (previous &&
                topical(previous) &&
                describesSingleEvent(previous + " " + clause, language))
            )
              single = true;
          }
          previous = clause;
        }
      }
      if (single) return false;
    }
    const needed = distance > radius * 0.9 ? 2 : 1;
    const evidence = new Set<string>();
    // A heading often names the request while a sentence in the body names
    // its object or constraint. Treat the heading as context for each sentence.
    const heading = normalize(title);
    const headingWords = heading.split(" ").filter(Boolean).map(stem);
    for (const sentence of [title, ...body.split(/[.!?;\n。！？；]+/u)]) {
      const plain = normalize(sentence);
      if (!plain) continue;
      if (unspaced.test(plain))
        for (const cue of unspacedTerms) {
          if (
            !quantities.has(cue) &&
            plain.includes(cue) &&
            ![...evidence].some((s) => s.includes(cue) || cue.includes(s))
          )
            evidence.add(cue);
          if (evidence.size >= needed) return true;
        }
      const words = [
        ...new Set([...headingWords, ...plain.split(" ").map(stem)]),
      ];
      for (const word of words)
        for (const group of cues.get(word.slice(0, 4)) ?? []) {
          if (!sameWord(word, group[0])) continue;
          if (
            group.length === 1 &&
            (quantities.has(word) || /^\p{N}+$/u.test(word))
          )
            continue;
          const hits = group.map((term) =>
            words.find((w) => sameWord(w, term)),
          );
          if (hits.every((w) => w !== undefined))
            for (const hit of hits) evidence.add(hit);
          if (evidence.size >= needed) return true;
        }
    }
    return false;
  };
}
