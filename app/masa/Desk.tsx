"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import ArticleView from "@/components/ArticleView";
import registry from "@/content/images.json";
import { inspect, slugify, SLUG, PLATE_ID } from "@/lib/frontmatter";
import { image, type ResolvedPlate } from "@/lib/images";
import { renderMarkdown } from "@/lib/markdown";
import { logout, listTexts, openText, publish, type NewImage, type TextFile } from "./actions";
import Guide from "./Guide";

const STORE = "masa:v1";
const KNOWN = registry as Record<string, unknown>;

type Panel = null | "guide" | "files" | "images" | "publish";
type Upload = NewImage & { url: string; sent: boolean };

const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const blank = () => `---
title:
lang: tr
topics: []
date: ${today()}
place: Nürnberg
placeNote: Written in Nürnberg, Bayern
---

`;

/* Phones and iPads take photos far larger than a page needs. Anything big is
   brought down to 2000px on its long side as a JPEG; small PNGs (transparent
   discs and the like) are kept as they are. */
async function prepare(file: File): Promise<Omit<NewImage, "id" | "caption"> & { url: string }> {
  const src = URL.createObjectURL(file);
  const img = new Image();
  img.src = src;
  await img.decode();
  const { naturalWidth: w, naturalHeight: h } = img;

  const toBase64 = (blob: Blob) =>
    new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(",")[1] ?? "");
      r.onerror = () => rej(r.error);
      r.readAsDataURL(blob);
    });

  if (file.type === "image/png" && file.size < 1_500_000) {
    return { ext: "png", base64: await toBase64(file), width: w, height: h, url: src };
  }

  const scale = Math.min(1, 2000 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(src);
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error("Görsel işlenemedi."))), "image/jpeg", 0.86),
  );
  return {
    ext: "jpg",
    base64: await toBase64(blob),
    width: canvas.width,
    height: canvas.height,
    url: URL.createObjectURL(blob),
  };
}

export default function Desk({
  folios,
  nextFolio,
  github,
  repoUrl,
  branch,
}: {
  folios: Record<string, number>;
  nextFolio: number;
  github: boolean;
  repoUrl: string;
  branch: string;
}) {
  const [src, setSrc] = useState("");
  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const [baseline, setBaseline] = useState("");
  const [ready, setReady] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [tab, setTab] = useState<"write" | "read">("write");
  const [full, setFull] = useState(false);
  const [uploads, setUploads] = useState<Record<string, Upload>>({});
  const area = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLElement>(null);
  // Where the next insert goes. Until the writer has touched the text: its end.
  const caret = useRef<{ start: number; end: number } | null>(null);

  /* ---- restore and autosave (text only; images live until the tab closes) ---- */
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null");
      if (saved?.src) {
        setSrc(saved.src);
        setOpenedPath(saved.openedPath ?? null);
        setBaseline(saved.baseline ?? "");
      } else {
        const b = blank();
        setSrc(b);
        setBaseline(b);
      }
    } catch {
      const b = blank();
      setSrc(b);
      setBaseline(b);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({ src, openedPath, baseline }));
      } catch {}
    }, 300);
    return () => clearTimeout(t);
  }, [src, openedPath, baseline, ready]);

  // The drawer opens under the bar, whose height wraps with the window.
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const set = () => el.parentElement?.style.setProperty("--bar-h", `${el.getBoundingClientRect().bottom}px`);
    const ro = new ResizeObserver(set);
    ro.observe(el);
    set();
    return () => ro.disconnect();
  }, []);

  /* ---- reading the text ---- */
  const deferred = useDeferredValue(src);
  const isKnown = useCallback((id: string) => id in KNOWN || id in uploads, [uploads]);
  const doc = useMemo(() => inspect(deferred, isKnown), [deferred, isKnown]);

  const resolve = useCallback(
    (id: string): ResolvedPlate => {
      const up = uploads[id];
      if (up) {
        const caption = up.caption.trim() || id;
        return { id, src: up.url, caption, tip: caption, width: up.width, height: up.height };
      }
      if (id in KNOWN) return image(id);
      const missing = `${id} · görsel yok`;
      return { id, caption: missing, tip: "Görseller'den yükle", placeholder: missing };
    },
    [uploads],
  );

  const slugNow = openedPath?.split("/").pop()?.replace(/\.md$/, "") ?? slugify(doc.title);
  const folio = folios[slugNow] ?? nextFolio;
  const dirty = src !== baseline;
  const missingIds = useMemo(
    () => [...new Set([...doc.body.matchAll(/:plate\[([A-Za-z0-9_-]+)\]/g)].map((m) => m[1]))].filter((id) => !isKnown(id)),
    [doc.body, isKnown],
  );

  /* ---- editing helpers ---- */
  const remember = () => {
    const el = area.current;
    if (el) caret.current = { start: el.selectionStart, end: el.selectionEnd };
  };
  const insert = (text: string, atTop = false) => {
    const { start, end } = atTop
      ? { start: 0, end: 0 }
      : caret.current ?? { start: src.length, end: src.length };
    const next = src.slice(0, start) + text + src.slice(end);
    setSrc(next);
    setPanel(null);
    setTab("write");
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
      caret.current = { start: start + text.length, end: start + text.length };
    });
  };
  const load = (text: string, path: string | null) => {
    setSrc(text);
    setBaseline(text);
    setOpenedPath(path);
    setUploads({});
    caret.current = null;
    setPanel(null);
    setTab("read");
  };

  // Links in the preview are the real site's. On the desk they stay put.
  const inert = (e: ReactMouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (a) e.preventDefault();
    const slot = (e.target as HTMLElement).closest(".plate__slot");
    if (slot && missingIds.length) setPanel("images");
  };

  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? null : p));
  const issueCount = doc.errors.length;

  return (
    <div className={`desk${full ? " desk--full" : ""}`} data-tab={tab}>
      <header className="desk__bar" ref={bar}>
        <span className="desk__name">Masa</span>
        <span className="desk__file" title={openedPath ?? "Yeni metin, henüz kaydedilmedi"}>
          {openedPath ? openedPath.replace("content/writings/", "") : "yeni metin"}
          {dirty ? " ·" : ""}
        </span>
        <nav className="desk__tabs" aria-label="Görünüm">
          <button className="dbtn" aria-pressed={tab === "write"} onClick={() => setTab("write")}>Yaz</button>
          <button className="dbtn" aria-pressed={tab === "read"} onClick={() => setTab("read")}>Önizle</button>
        </nav>
        <div className="desk__acts">
          <button className="dbtn" aria-pressed={panel === "files"} onClick={() => toggle("files")}>Metinler</button>
          <button className="dbtn" aria-pressed={panel === "guide"} onClick={() => toggle("guide")}>Rehber</button>
          <button className="dbtn" aria-pressed={panel === "images"} onClick={() => toggle("images")}>
            Görseller{missingIds.length ? <span className="desk__badge">{missingIds.length}</span> : null}
          </button>
          <button className="dbtn desk__wide" aria-pressed={full} onClick={() => setFull((f) => !f)}>Tam sayfa</button>
          <button className="dbtn dbtn--solid" onClick={() => toggle("publish")}>Yayınla</button>
        </div>
      </header>

      <div className="desk__split">
        <section className="desk__ms" aria-label="Metin">
          <textarea
            ref={area}
            className="desk__src"
            value={src}
            onChange={(e) => setSrc(e.target.value)}
            onSelect={remember}
            onBlur={remember}
            spellCheck
            lang={doc.lang}
            aria-label="Markdown"
          />
          <footer className="desk__foot">
            {issueCount ? (
              <span className="desk__err">{issueCount} sorun · Yayınla'da ayrıntı</span>
            ) : (
              <span>
                {(doc.body.replace(/\{\^[\s\S]*?\}/g, "").match(/\S+/g) ?? []).length} kelime
              </span>
            )}
            <span>Fol. {folio}</span>
          </footer>
        </section>

        <main className="desk__view" onClickCapture={inert} aria-label="Önizleme">
          <ArticleView
            head={{
              title: doc.title || "Başlıksız",
              lang: doc.lang,
              dateLabel: doc.dateLabel || "—",
              place: doc.place,
              placeNote: doc.placeNote,
              folio,
            }}
          >
            {renderMarkdown(doc.body, resolve)}
          </ArticleView>
        </main>
      </div>

      {panel ? (
        <div className="drawer" role="dialog" aria-modal="false" aria-label={panel}>
          <div className="drawer__head">
            <h2>
              {panel === "guide" ? "Rehber" : panel === "files" ? "Metinler" : panel === "images" ? "Görseller" : "Yayınla"}
            </h2>
            <button className="dbtn" onClick={() => setPanel(null)}>Kapat</button>
          </div>
          <div className="drawer__body">
            {panel === "guide" ? <Guide onInsert={insert} /> : null}
            {panel === "files" ? (
              <Files dirty={dirty} onNew={() => load(blank(), null)} onOpen={load} github={github} />
            ) : null}
            {panel === "images" ? (
              <Images
                missing={missingIds}
                uploads={uploads}
                setUploads={setUploads}
                onInsert={(id) => insert(`\n\n:plate[${id}]\n\n`)}
              />
            ) : null}
            {panel === "publish" ? (
              <Publish
                doc={doc}
                openedPath={openedPath}
                uploads={uploads}
                github={github}
                repoUrl={repoUrl}
                branch={branch}
                onDone={(path) => {
                  setOpenedPath(path);
                  setBaseline(src);
                  setUploads((u) =>
                    Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { ...v, sent: true }])),
                  );
                }}
                onAddDate={() => setSrc((s) => s.replace(/^(\s*(?:<!--\s*)?---\r?\n)/, `$1date: ${today()}\n`))}
              />
            ) : null}
          </div>
        </div>
      ) : null}

    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Texts in the repository                                                     */
/* -------------------------------------------------------------------------- */

function Files({
  dirty,
  onNew,
  onOpen,
  github,
}: {
  dirty: boolean;
  onNew: () => void;
  onOpen: (text: string, path: string) => void;
  github: boolean;
}) {
  const [files, setFiles] = useState<TextFile[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);

  useEffect(() => {
    if (!github) return;
    listTexts().then((r) => (r.ok ? setFiles(r.files) : setError(r.error)));
  }, [github]);

  // Unsaved work is never dropped on the first tap.
  const guarded = (key: string, run: () => void) => {
    if (dirty && armed !== key) return setArmed(key);
    setArmed(null);
    run();
  };

  const open = (f: TextFile) =>
    guarded(f.path, async () => {
      setBusy(f.path);
      const r = await openText(f.path);
      setBusy(null);
      if (r.ok) onOpen(r.text, f.path);
      else setError(r.error);
    });

  const row = (f: TextFile) => (
    <li key={f.path}>
      <button className="frow" onClick={() => open(f)} disabled={busy !== null}>
        <span>{f.slug}</span>
        <span className="frow__meta">
          {busy === f.path ? "açılıyor…" : armed === f.path ? "kaydedilmemiş değişiklik var, yine de aç" : ""}
        </span>
      </button>
    </li>
  );

  return (
    <div>
      <button className="frow frow--new" onClick={() => guarded("new", onNew)}>
        <span>Yeni metin</span>
        <span className="frow__meta">{armed === "new" ? "kaydedilmemiş değişiklik var, yine de başla" : ""}</span>
      </button>
      {!github ? <p className="note note--warn">GITHUB_TOKEN tanımlı değil: metinler listelenemez.</p> : null}
      {error ? <p className="note note--warn">{error}</p> : null}
      {github && !files && !error ? <p className="note">Repodan okunuyor…</p> : null}
      {files ? (
        <>
          <h3 className="dh3">Taslaklar</h3>
          <ul className="flist">{files.filter((f) => f.folder === "draft").map(row)}</ul>
          <h3 className="dh3">Yayında</h3>
          <ul className="flist">{files.filter((f) => f.folder === "live").map(row)}</ul>
        </>
      ) : null}
      <form action={logout} className="logout">
        <button className="dbtn" type="submit">Çıkış yap</button>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Images not yet in the registry                                              */
/* -------------------------------------------------------------------------- */

function Images({
  missing,
  uploads,
  setUploads,
  onInsert,
}: {
  missing: string[];
  uploads: Record<string, Upload>;
  setUploads: React.Dispatch<React.SetStateAction<Record<string, Upload>>>;
  onInsert: (id: string) => void;
}) {
  const [newId, setNewId] = useState("");
  const [error, setError] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  const target = useRef<string>("");

  const choose = (id: string) => {
    target.current = id;
    pick.current?.click();
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      const ready = await prepare(file);
      const id = target.current;
      setUploads((u) => ({ ...u, [id]: { id, caption: u[id]?.caption ?? "", sent: false, ...ready } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Görsel okunamadı.");
    }
  };

  const pending = Object.values(uploads);
  const idOk = PLATE_ID.test(newId) && !(newId in KNOWN) && !(newId in uploads);

  return (
    <div>
      <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />

      {missing.length ? (
        <>
          <h3 className="dh3">Metinde var, görseli yok</h3>
          {missing.map((id) => (
            <div className="irow" key={id}>
              <code>{id}</code>
              <button className="dbtn" onClick={() => choose(id)}>Görsel seç</button>
            </div>
          ))}
        </>
      ) : null}

      {pending.length ? (
        <>
          <h3 className="dh3">Yüklenecekler</h3>
          {pending.map((u) => (
            <div className="icard" key={u.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u.url} alt="" />
              <div>
                <p className="icard__id">
                  <code>{u.id}</code> · {u.width}×{u.height} · {u.ext}
                  {u.sent ? " · repoda" : ""}
                </p>
                <label className="dlabel">
                  Kaynak satırı (caption)
                  <input
                    className="dinput"
                    value={u.caption}
                    placeholder="Schedel, Liber Chronicarum, 1493 — Nürnberg"
                    onChange={(e) => setUploads((all) => ({ ...all, [u.id]: { ...all[u.id], caption: e.target.value } }))}
                    disabled={u.sent}
                  />
                </label>
                {!u.sent ? (
                  <div className="acts">
                    <button className="dbtn" onClick={() => choose(u.id)}>Değiştir</button>
                    <button className="dbtn" onClick={() => setUploads((all) => { const next = { ...all }; delete next[u.id]; return next; })}>Kaldır</button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
          <p className="note">Görseller bu sekme açıkken bekler; sayfayı kapatırsan yeniden seçmen gerekir.</p>
        </>
      ) : null}

      <h3 className="dh3">Yeni görsel ekle</h3>
      <p className="note">Bir id ver, metne imlecin olduğu yere <code>:plate[id]</code> olarak eklenir; sonra görselini seç.</p>
      <div className="irow">
        <input className="dinput" value={newId} placeholder="nurnberg-kale" onChange={(e) => setNewId(e.target.value.trim())} autoCapitalize="off" autoCorrect="off" />
        <button className="dbtn" disabled={!idOk} onClick={() => { onInsert(newId); setNewId(""); }}>Metne ekle</button>
      </div>
      {newId && !idOk ? <p className="note note--warn">Bu id kullanılamaz: harf, rakam, - ve _ olmalı, kayıtta da olmamalı.</p> : null}
      {error ? <p className="note note--warn">{error}</p> : null}

      <h3 className="dh3">Kayıtlı görseller</h3>
      <p className="note">{Object.keys(KNOWN).map((k, i) => <span key={k}>{i ? ", " : ""}<code>{k}</code></span>)}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Publishing                                                                  */
/* -------------------------------------------------------------------------- */

function Publish({
  doc,
  openedPath,
  uploads,
  github,
  repoUrl,
  branch,
  onDone,
  onAddDate,
}: {
  doc: ReturnType<typeof inspect>;
  openedPath: string | null;
  uploads: Record<string, Upload>;
  github: boolean;
  repoUrl: string;
  branch: string;
  onDone: (path: string) => void;
  onAddDate: () => void;
}) {
  const openedDest = openedPath?.includes("/draft/") ? "draft" : openedPath ? "live" : null;
  const [dest, setDest] = useState<"live" | "draft">(openedDest ?? "live");
  const [slug, setSlug] = useState(openedPath?.split("/").pop()?.replace(/\.md$/, "") ?? slugify(doc.title));
  const [touched, setTouched] = useState(Boolean(openedPath));
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "exists"; error: string }
    | { kind: "error"; error: string }
    | { kind: "done"; commitUrl: string; pageUrl: string | null; path: string }
  >({ kind: "idle" });

  useEffect(() => {
    if (!touched) setSlug(slugify(doc.title));
  }, [doc.title, touched]);

  const used = new Set([...doc.body.matchAll(/:plate\[([A-Za-z0-9_-]+)\]/g)].map((m) => m[1]));
  const sending = Object.values(uploads).filter((u) => !u.sent && used.has(u.id));
  const noCaption = sending.filter((u) => !u.caption.trim());
  const payload = sending.reduce((n, u) => n + u.base64.length, 0);
  const tooBig = payload > 3_800_000;

  const target = `content/writings/${dest === "draft" ? "draft/" : ""}${slug}.md`;
  const moving = openedPath && openedPath !== target;
  const blocked =
    !github || !SLUG.test(slug) || noCaption.length > 0 || tooBig ||
    (dest === "live" && doc.errors.length > 0) || state.kind === "sending";

  const send = async (overwrite = false) => {
    setState({ kind: "sending" });
    const r = await publish({
      markdown: doc.text,
      slug,
      dest,
      openedPath,
      overwrite,
      images: sending.map(({ id, ext, base64, width, height, caption }) => ({ id, ext, base64, width, height, caption })),
    });
    if (r.ok) {
      setState({ kind: "done", commitUrl: r.commitUrl, pageUrl: r.pageUrl, path: r.path });
      onDone(r.path);
    } else if (r.exists) setState({ kind: "exists", error: r.error });
    else setState({ kind: "error", error: r.error });
  };

  if (state.kind === "done") {
    return (
      <div>
        <p className="lead">
          {dest === "live" ? "Gönderildi." : "Taslak kaydedildi."} Vercel commit'i görünce yeniden derler; genelde bir iki dakika sürer.
        </p>
        <div className="acts">
          {state.pageUrl ? <a className="dbtn dbtn--solid" href={state.pageUrl} target="_blank" rel="noreferrer">Yazıyı aç</a> : null}
          <a className="dbtn" href={state.commitUrl} target="_blank" rel="noreferrer">Commit'i gör</a>
          <button className="dbtn" onClick={() => setState({ kind: "idle" })}>Tamam</button>
        </div>
        <p className="note">Dosya: <code>{state.path}</code></p>
      </div>
    );
  }

  return (
    <div>
      {doc.errors.length ? (
        <div className="note note--warn">
          {dest === "live" ? "Bunlar düzeltilmeden yayına alınamaz:" : "Taslakta şunlar var (taslak olarak saklamak sorun değil):"}
          <ul>{doc.errors.map((e) => <li key={e}>{e}</li>)}</ul>
          {!doc.date ? <button className="dbtn" onClick={onAddDate}>date olarak bugünü ekle</button> : null}
        </div>
      ) : (
        <p className="lead">
          <em>{doc.title}</em>, {doc.dateLabel}, {[doc.lang, ...doc.topics].join(" · ")}.
        </p>
      )}
      {doc.warnings.length ? (
        <ul className="note">{doc.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      ) : null}

      <h3 className="dh3">Nereye</h3>
      <div className="seg" role="radiogroup">
        {(["live", "draft"] as const).map((d) => (
          <button key={d} className="seg__opt" role="radio" aria-checked={dest === d} onClick={() => setDest(d)}>
            <span>{d === "live" ? "Yayına al" : "Taslak olarak sakla"}</span>
            <small>{d === "live" ? "content/writings/ · sitede görünür" : "content/writings/draft/ · site okumaz"}</small>
          </button>
        ))}
      </div>

      <h3 className="dh3">Dosya adı</h3>
      <div className="slug">
        <span>{dest === "draft" ? "draft/" : "writings/"}</span>
        <input
          value={slug}
          onChange={(e) => { setTouched(true); setSlug(e.target.value.toLowerCase()); }}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Dosya adı"
        />
        <span>.md</span>
      </div>
      <p className="note">
        {!SLUG.test(slug)
          ? "Yalnızca küçük harf, rakam ve tire."
          : dest === "live"
            ? <>Adresi: <code>egecam.dev/writings/{slug}</code></>
            : <>Taslak, repodaki diğer taslak gibi <code>&lt;!-- --&gt;</code> içine sarılır.</>}
      </p>

      <h3 className="dh3">Bu commit'te</h3>
      <ul className="note">
        <li><code>{target}</code> {openedPath === target ? "güncellenir" : "oluşturulur"}</li>
        {moving ? <li><code>{openedPath}</code> silinir (taşınıyor)</li> : null}
        {sending.map((u) => <li key={u.id}><code>public/plates/{u.id}.{u.ext}</code> ve <code>images.json</code> girdisi</li>)}
      </ul>
      {noCaption.length ? <p className="note note--warn">Kaynak satırı eksik: {noCaption.map((u) => u.id).join(", ")}. Görseller'den yaz.</p> : null}
      {tooBig ? <p className="note note--warn">Görseller tek seferde gönderilemeyecek kadar büyük. Birini kaldırıp iki commit'e böl.</p> : null}
      {!github ? <p className="note note--warn">GITHUB_TOKEN tanımlı değil.</p> : null}

      {state.kind === "exists" ? (
        <div className="note note--warn">
          <code>{target}</code> repoda zaten var ve şu an açık olan dosya değil.
          <div className="acts">
            <button className="dbtn dbtn--solid" onClick={() => send(true)}>Üzerine yaz</button>
            <button className="dbtn" onClick={() => setState({ kind: "idle" })}>Vazgeç</button>
          </div>
        </div>
      ) : (
        <div className="acts acts--main">
          <button className="dbtn dbtn--solid dbtn--big" disabled={blocked} onClick={() => send(false)}>
            {state.kind === "sending" ? "Gönderiliyor…" : dest === "live" ? (openedPath === target ? "Güncelle" : "Yayına al") : "Taslağı kaydet"}
          </button>
          <a className="dbtn" href={`${repoUrl}/commits/${branch}`} target="_blank" rel="noreferrer">Son commit'ler</a>
        </div>
      )}
      {state.kind === "error" ? <p className="note note--warn" style={{ whiteSpace: "pre-line" }}>{state.error}</p> : null}
    </div>
  );
}
