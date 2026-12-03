"use server";

import { redirect } from "next/navigation";
import { endSession, hasSession, passwordMatches, startSession } from "@/lib/desk-auth";
import {
  PLATE_ID,
  SLUG,
  inspect,
  plateIds,
  unwrapDraft,
  wrapDraft,
} from "@/lib/frontmatter";
import { commit, listDir, readFile, type Change } from "@/lib/github";

const LIVE = "content/writings";
const DRAFT = "content/writings/draft";
const IMAGES = "content/images.json";

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const message = (e: unknown) => (e instanceof Error ? e.message : "Bilinmeyen bir hata oldu.");

async function guard(): Promise<Fail | null> {
  return (await hasSession()) ? null : fail("Oturum kapanmış. Sayfayı yenileyip yeniden gir.");
}

/** Only texts in the two writing folders can be opened, moved or deleted. */
const isTextPath = (p: string) =>
  /^content\/writings\/(draft\/)?[a-z0-9][a-z0-9-]*\.md$/.test(p);

/* -------------------------------------------------------------------------- */

export async function login(form: FormData) {
  const password = String(form.get("password") ?? "");
  if (!passwordMatches(password)) {
    // A little friction for guessing.
    await new Promise((r) => setTimeout(r, 900));
    redirect("/masa?hata=1");
  }
  await startSession();
  redirect("/masa");
}

export async function logout() {
  await endSession();
  redirect("/masa");
}

/* -------------------------------------------------------------------------- */

export interface TextFile {
  path: string;
  slug: string;
  folder: "live" | "draft";
}

export async function listTexts(): Promise<{ ok: true; files: TextFile[] } | Fail> {
  const denied = await guard();
  if (denied) return denied;
  try {
    const [live, draft] = await Promise.all([listDir(LIVE), listDir(DRAFT)]);
    const pick = (entries: typeof live, folder: TextFile["folder"]) =>
      entries
        .filter((e) => e.type === "file" && e.name.endsWith(".md"))
        .map((e) => ({ path: e.path, slug: e.name.replace(/\.md$/, ""), folder }));
    return { ok: true, files: [...pick(draft, "draft"), ...pick(live, "live")] };
  } catch (e) {
    return fail(message(e));
  }
}

export async function openText(path: string): Promise<{ ok: true; text: string } | Fail> {
  const denied = await guard();
  if (denied) return denied;
  if (!isTextPath(path)) return fail("Bu dosya açılamaz.");
  try {
    const raw = await readFile(path);
    if (raw === null) return fail("Dosya repoda bulunamadı.");
    return { ok: true, text: unwrapDraft(raw) };
  } catch (e) {
    return fail(message(e));
  }
}

/* -------------------------------------------------------------------------- */

export interface NewImage {
  id: string;
  ext: "jpg" | "png";
  base64: string;
  width: number;
  height: number;
  caption: string;
}

export interface PublishInput {
  markdown: string;
  slug: string;
  dest: "live" | "draft";
  /** Where the text was opened from. If it moves (draft → live), the old file goes. */
  openedPath: string | null;
  /** Set once the writer has agreed to replace a different file of the same name. */
  overwrite: boolean;
  images: NewImage[];
}

export type PublishResult =
  | { ok: true; path: string; commitUrl: string; pageUrl: string | null }
  | { ok: false; error: string; exists?: boolean };

export async function publish(input: PublishInput): Promise<PublishResult> {
  const denied = await guard();
  if (denied) return denied;

  try {
    const { slug, dest, openedPath, overwrite, images } = input;
    if (!SLUG.test(slug)) return fail("Dosya adı yalnızca küçük harf, rakam ve tire içerebilir.");
    if (openedPath && !isTextPath(openedPath)) return fail("Açılan dosyanın yolu geçersiz.");

    // The registry as it is on the branch, not as it was at the last deploy.
    const registryRaw = await readFile(IMAGES);
    if (registryRaw === null) return fail(`${IMAGES} repoda bulunamadı.`);
    const registry = JSON.parse(registryRaw) as Record<string, Record<string, unknown>>;

    for (const img of images) {
      if (!PLATE_ID.test(img.id)) return fail(`Görsel id'si geçersiz: "${img.id}".`);
      if (registry[img.id]) return fail(`"${img.id}" images.json'da zaten var. Başka bir id seç.`);
      if (!img.caption.trim()) return fail(`"${img.id}" için kaynak satırı (caption) boş.`);
    }

    const newIds = new Set(images.map((i) => i.id));
    const doc = inspect(input.markdown, (id) => Boolean(registry[id]) || newIds.has(id));
    if (dest === "live" && doc.errors.length) {
      return fail(`Yayına alınamaz, sitenin derlemesi bozulur:\n• ${doc.errors.join("\n• ")}`);
    }

    // Only send images the text actually uses.
    const used = new Set(plateIds(doc.body));
    const sending = images.filter((i) => used.has(i.id));

    const path = `${dest === "live" ? LIVE : DRAFT}/${slug}.md`;
    if (path !== openedPath && !overwrite && (await readFile(path)) !== null) {
      return { ok: false, exists: true, error: `${path} zaten var.` };
    }

    const changes: Change[] = [
      { path, content: dest === "draft" ? wrapDraft(doc.text) : doc.text },
    ];
    for (const img of sending) {
      const file = `${img.id}.${img.ext}`;
      changes.push({ path: `public/plates/${file}`, content: img.base64, encoding: "base64" });
      registry[img.id] = {
        src: `/plates/${file}`,
        caption: img.caption.trim(),
        width: img.width,
        height: img.height,
      };
    }
    if (sending.length) {
      changes.push({ path: IMAGES, content: `${JSON.stringify(registry, null, 2)}\n` });
    }
    if (openedPath && openedPath !== path) changes.push({ path: openedPath });

    const title = doc.title || slug;
    const verb =
      openedPath === path ? "Update" :
      dest === "live" ? "Publish" : "Draft";
    const commitUrl = await commit(changes, `${verb}: ${title}\n\nFrom the writing desk (egecam.dev/masa).`);

    return {
      ok: true,
      path,
      commitUrl,
      pageUrl: dest === "live" && doc.body ? `https://egecam.dev/writings/${slug}` : null,
    };
  } catch (e) {
    return fail(message(e));
  }
}
