/**
 * The frontmatter reader and the checks around it. No filesystem here: the
 * loader (`writings.server.ts`), the writing desk in the browser and its
 * publish action on the server all read a text the same way.
 */

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function formatDate(value: string, file: string) {
  const m = value.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) {
    throw new Error(`${file}: date must be YYYY-MM or YYYY-MM-DD, got "${value}".`);
  }
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) throw new Error(`${file}: month out of range in "${value}".`);
  return `${month} ${m[1]}`;
}

const FENCE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

/**
 * A deliberately small frontmatter reader: `key: value` lines between two `---`
 * fences, with lists written either `[a, b]` or `a, b`. Enough for the six keys
 * a text carries, and nothing to learn beyond what the files already show.
 */
export function parseFrontmatter(raw: string, file: string) {
  const match = raw.match(FENCE);
  if (!match) throw new Error(`${file}: missing the --- frontmatter block at the top.`);

  const data: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const at = trimmed.indexOf(":");
    if (at === -1) throw new Error(`${file}: cannot read frontmatter line "${trimmed}".`);
    data[trimmed.slice(0, at).trim()] = trimmed.slice(at + 1).trim();
  }
  return { data, body: match[2] };
}

export function list(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((v) => v.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

export const unquote = (v: string | undefined) => (v ?? "").replace(/^["']|["']$/g, "");

/* -------------------------------------------------------------------------- */
/* Drafts                                                                      */
/* -------------------------------------------------------------------------- */

/** Texts in `content/writings/draft/` are kept inside an HTML comment. */
export function unwrapDraft(raw: string): string {
  const text = raw.replace(/^﻿/, "");
  const wrapped = text.trim().match(/^<!--([\s\S]*)-->$/);
  return (wrapped ? wrapped[1] : text).replace(/^\s+/, "").trimEnd() + "\n";
}

export const wrapDraft = (md: string) => `<!-- ${md.trimEnd()}\n-->\n`;

/* -------------------------------------------------------------------------- */
/* Names                                                                       */
/* -------------------------------------------------------------------------- */

const FOLD: Record<string, string> = {
  ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u", ä: "ae", ß: "ss",
};

/** "Yabancılaşma ve şehir" → "yabancilasma-ve-sehir". */
export function slugify(title: string): string {
  return title
    .replace(/[çğıİöşüâîûäß]/g, (c) => FOLD[c] ?? c)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const PLATE_ID = /^[A-Za-z0-9_-]+$/;

export function plateIds(body: string): string[] {
  return [...new Set([...body.matchAll(/:plate\[([A-Za-z0-9_-]+)\]/g)].map((m) => m[1]))];
}

/* -------------------------------------------------------------------------- */
/* Inspection                                                                  */
/* -------------------------------------------------------------------------- */

export interface Inspection {
  /** The text as it goes into `content/writings/`: unwrapped, one trailing newline. */
  text: string;
  title: string;
  lang: "tr" | "en";
  topics: string[];
  date: string;
  dateLabel: string;
  place?: string;
  placeNote?: string;
  body: string;
  /** Would fail the build if published. */
  errors: string[];
  /** Prints, but probably not as meant. */
  warnings: string[];
}

/**
 * Everything the loader would refuse, collected rather than thrown, plus what
 * the markup cannot show. Messages are in Turkish: they are for the desk.
 */
export function inspect(raw: string, isKnownPlate: (id: string) => boolean): Inspection {
  const errors: string[] = [];
  const warnings: string[] = [];
  const text = unwrapDraft(raw);

  const data: Record<string, string> = {};
  let body = text;
  const match = text.match(FENCE);
  if (!match) {
    errors.push("En üstte --- ile çevrili frontmatter bloğu yok.");
  } else {
    body = match[2];
    for (const line of match[1].split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const at = t.indexOf(":");
      if (at === -1) errors.push(`Frontmatter satırı okunamıyor: "${t}"`);
      else data[t.slice(0, at).trim()] = t.slice(at + 1).trim();
    }
  }

  const title = unquote(data.title);
  if (!title) errors.push('Frontmatter\'da "title" eksik.');

  const lang = unquote(data.lang);
  if (!lang) errors.push('Frontmatter\'da "lang" eksik.');
  else if (lang !== "tr" && lang !== "en") errors.push(`lang "tr" ya da "en" olmalı, "${lang}" yazılmış.`);

  const date = unquote(data.date);
  let dateLabel = "";
  if (!date) errors.push('Frontmatter\'da "date" eksik.');
  else {
    try {
      dateLabel = formatDate(date, "");
    } catch {
      errors.push(`date YYYY-MM ya da YYYY-MM-DD olmalı, "${date}" yazılmış.`);
    }
  }

  const topics = list(data.topics);
  if (!topics.length) warnings.push("topics boş: kayıtta yalnızca dil etiketi görünür.");

  body = body.trim();
  if (!body) warnings.push("Gövde boş: kayıtta listelenir ama bağlantısı olmaz.");

  for (const id of plateIds(body)) {
    if (!isKnownPlate(id)) errors.push(`Bilinmeyen görsel: "${id}". Görseller'den yükle ya da id'yi düzelt.`);
  }
  if (/^#{1,6}\s/m.test(body)) warnings.push("Başlık (#) desteklenmiyor, düz paragraf olarak basılır.");
  if (/\*\*[^*]+\*\*/.test(body)) warnings.push("**kalın** desteklenmiyor; yalnızca *italik* var.");
  if (/\{\^[^}]*\{/.test(body)) warnings.push("Bir kenar notunun içinde { var: not, ilk } işaretinde biter.");

  return {
    text,
    title,
    lang: lang === "en" ? "en" : "tr",
    topics,
    date,
    dateLabel,
    place: unquote(data.place) || undefined,
    placeNote: unquote(data.placeNote) || undefined,
    body,
    errors,
    warnings,
  };
}
