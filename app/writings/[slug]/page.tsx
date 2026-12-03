import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ArticleView from "@/components/ArticleView";
import { renderMarkdown } from "@/lib/markdown";
import { loadWriting, loadWritings } from "@/lib/writings.server";

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return loadWritings()
    .filter((w) => w.hasBody)
    .map((w) => ({ slug: w.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const writing = loadWriting(slug);
  return { title: writing ? `${writing.title} — Ege Çam` : "Ege Çam" };
}

export default async function Article({ params }: Params) {
  const { slug } = await params;
  const writing = loadWriting(slug);
  if (!writing || !writing.hasBody) notFound();

  return <ArticleView head={writing}>{renderMarkdown(writing.body)}</ArticleView>;
}
