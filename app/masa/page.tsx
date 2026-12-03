import type { Metadata, Viewport } from "next";
import { deskConfig, hasSession } from "@/lib/desk-auth";
import { branch, repo } from "@/lib/github";
import { loadWritings } from "@/lib/writings.server";
import { FOLIO_FIRST_WRITING } from "@/lib/writings";
import { login } from "./actions";
import Desk from "./Desk";
import "./desk.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Masa — Ege Çam",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Masa", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

type Props = { searchParams: Promise<{ hata?: string }> };

export default async function Masa({ searchParams }: Props) {
  const config = deskConfig();

  if (!config.password) {
    return (
      <Gate>
        <p className="prose">
          The desk is closed. Set <code>DESK_PASSWORD</code> and <code>GITHUB_TOKEN</code> in the
          project's environment variables on Vercel, then redeploy.
        </p>
      </Gate>
    );
  }

  if (!(await hasSession())) {
    const { hata } = await searchParams;
    return (
      <Gate>
        <form action={login} className="gate__form">
          <label className="gate__label" htmlFor="password">
            Şifre
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            className="gate__input"
          />
          <button type="submit" className="gate__btn">
            Gir
          </button>
          {hata ? <p className="gate__error">Şifre tutmadı.</p> : null}
        </form>
      </Gate>
    );
  }

  const writings = loadWritings();
  const folios = Object.fromEntries(writings.map((w) => [w.slug, w.folio]));

  return (
    <Desk
      folios={folios}
      nextFolio={FOLIO_FIRST_WRITING + writings.length}
      github={config.github}
      repoUrl={`https://github.com/${repo()}`}
      branch={branch()}
    />
  );
}

function Gate({ children }: { children: React.ReactNode }) {
  return (
    <div className="page face-spectral display-pirata">
      <div className="measure gate">
        <h1 className="article-title">Masa</h1>
        {children}
      </div>
    </div>
  );
}
