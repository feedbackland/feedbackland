// Recognize explicit counts within a locally corroborated event description.
const repeated: Record<string, RegExp> = {
  en: /\b(?:twice|(?:several|multiple|many|two|three|[2-9]|[1-9]\d+) times|more than once|over and over|repeatedly)\b(?! as | the (?:size|length|height|width|speed|price)| (?:larger|smaller|faster|slower|more|less)\b)/u,
  es: /\b(?:varias veces|muchas veces|dos veces|mas de una vez|repetidamente)\b/u,
  fr: /\b(?:plusieurs fois|deux fois|plus d une fois|a repetition)\b/u,
  de: /\b(?:mehrmals|mehrfach|zweimal|mehr als einmal|wiederholt)\b/u,
  pt: /\b(?:varias vezes|duas vezes|mais de uma vez|repetidamente)\b/u,
  nl: /\b(?:meerdere keren|twee keer|meer dan eens|herhaaldelijk)\b/u,
  it: /\b(?:piu volte|due volte|piu di una volta|ripetutamente)\b/u,
  uk: /(?:кілька разів|два рази|двічі|неодноразово|повторюється)/u,
  ja: /(?:何度も|複数回|二度も|繰り返し)/u,
  zh: /(?:多次|两次|兩次|不止一次)/u,
};
const single: Record<string, RegExp> = {
  en: /\b(?:only once|exactly once|just once|a single time|one time only)\b/u,
  es: /\b(?:una sola vez|solo una vez)\b/u,
  fr: /\b(?:une seule fois|seulement une fois)\b/u,
  de: /\b(?:nur einmal|ein einziges mal)\b/u,
  pt: /\b(?:uma so vez|apenas uma vez)\b/u,
  nl: /\b(?:slechts een keer|maar een keer)\b/u,
  it: /\b(?:una sola volta|soltanto una volta)\b/u,
  uk: /(?:лише один раз|тільки один раз)/u,
  ja: /(?:一度だけ|一回だけ)/u,
  zh: /(?:仅一次|僅一次|只有一次|只发生一次|只發生一次)/u,
};

// A count phrase cannot serve as topical evidence for its own event.
export function withoutEventCounts(text: string, language: string) {
  for (const expression of [repeated[language], single[language]])
    if (expression)
      text = text.replace(new RegExp(expression.source, "gu"), " ");
  return text.trim();
}

export function describesRepeatedEvents(text: string, language: string) {
  return repeated[language]?.test(text) ?? false;
}

export function describesSingleEvent(text: string, language: string) {
  if (single[language]?.test(text)) return true;
  // A later reference to that same single item corroborates the first count.
  // A lone "one" can identify the recipient or another incidental object.
  return (
    language === "en" && /\bone\b.{1,256}\b(?:this|that) single\b/u.test(text)
  );
}
