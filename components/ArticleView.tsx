import type { ReactNode } from "react";
import Link from "next/link";
import Colophon from "@/components/Colophon";
import Nav from "@/components/Nav";
import type { Lang } from "@/lib/writings";

export interface ArticleHead {
  title: string;
  lang: Lang;
  dateLabel: string;
  place?: string;
  placeNote?: string;
  folio: number;
}

/**
 * A text's leaf: nav, title, byline, body, the closing line and the folio.
 * The article page and the writing desk's preview both render this, so what
 * the desk shows is the page itself rather than a copy of it.
 */
export default function ArticleView({ head, children }: { head: ArticleHead; children: ReactNode }) {
  const language = head.lang === "tr" ? "Turkish" : "English";

  return (
    <div className="page face-spectral display-pirata">
      <div className="measure">
        <Nav current="writings" />

        <article lang={head.lang}>
          <p style={{ margin: "0 0 1.4em" }}>
            <Link className="backlink" href="/writings">
              ← Register
            </Link>
          </p>

          <h1 className="article-title">{head.title}</h1>
          <p className="byline">
            Ege Çam
            {head.place ? (
              <>
                ,{" "}
                <span data-tip={head.placeNote ?? `Written in ${head.place}`}>
                  {head.place}
                </span>
              </>
            ) : null}
            ,{" "}
            <span data-tip={`First published ${head.dateLabel} · ${language}`}>
              {head.dateLabel}
            </span>
          </p>

          {children}

          <p className="prose prose--closing">
            This text stays open to revision. If you read it differently,{" "}
            <a href="mailto:hey@egecam.dev" data-tip="mailto:hey@egecam.dev">
              share your thoughts with me
            </a>
            .
          </p>

          <p style={{ margin: "1.6em 0 0" }}>
            <Link className="backlink" href="/writings">
              ← Register
            </Link>
          </p>

          <Colophon folio={head.folio} />
        </article>
      </div>
    </div>
  );
}
