import type { TChatMessage } from "./types";

// A short name for a saved chat, written by the same model the user is
// already talking to. Only the first question and the start of its answer are
// sent; the mood data is not.

export const TITLE_SYSTEM_PROMPT =
  "You name conversations. Reply with a title of 3 to 6 words for the conversation below, in the language it is written in. Reply with the title only: no quotes, no punctuation at the end, no explanation.";

const QUESTION_LIMIT = 500;
const ANSWER_LIMIT = 800;
export const TITLE_MAX_LENGTH = 60;

const clip = (text: string, limit: number): string => (text.length > limit ? `${text.slice(0, limit)}…` : text);

export const buildTitleMessages = (question: string, answer: string): TChatMessage[] => [
  {
    role: "user",
    content: `Question:\n${clip(question.trim(), QUESTION_LIMIT)}\n\nAnswer:\n${clip(answer.trim(), ANSWER_LIMIT)}`,
  },
];

// Models sometimes add quotes, Markdown, a "Title:" label or a second line.
// Returns null when nothing usable is left.
export const cleanTitle = (raw: string): string | null => {
  const firstLine = raw.split("\n").map((line) => line.trim()).find((line) => line.length > 0) ?? "";
  const title = firstLine
    .replace(/^#+\s*/, "")
    .replace(/[*_`]/g, "")
    .replace(/^title\s*[:：-]\s*/i, "")
    .replace(/^["'“”‘’«»\s]+|["'“”‘’«»\s]+$/g, "")
    .replace(/[.。]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!title) return null;
  return title.length > TITLE_MAX_LENGTH ? `${title.slice(0, TITLE_MAX_LENGTH - 1).trimEnd()}…` : title;
};
