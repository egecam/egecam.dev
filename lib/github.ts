/**
 * Just enough of the GitHub REST API for the writing desk: list and read the
 * texts, and write several files as one commit (so one publish is one deploy).
 * Server only — the token never leaves it.
 *
 *   GITHUB_TOKEN   fine-grained token, this repository only, Contents: read & write
 *   GITHUB_REPO    owner/name, default egecam/egecam.dev
 *   GITHUB_BRANCH  default main
 *   GITHUB_API_URL only for testing against a stand-in API
 */

const API = process.env.GITHUB_API_URL || "https://api.github.com";

export const repo = () => process.env.GITHUB_REPO || "egecam/egecam.dev";
export const branch = () => process.env.GITHUB_BRANCH || "main";

class GitHubError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function gh<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN tanımlı değil. Vercel'de ortam değişkeni olarak ekle.");
  const res = await fetch(`${API}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (!res.ok) {
    let detail = "";
    try {
      detail = ((await res.json()) as { message?: string }).message ?? "";
    } catch {}
    const hint =
      res.status === 401 ? " (token geçersiz ya da süresi dolmuş)" :
      res.status === 403 || res.status === 404 ? " (token bu repoya erişemiyor olabilir: Contents read & write gerekli)" : "";
    throw new GitHubError(res.status, `GitHub ${res.status}: ${detail}${hint}`);
  }
  return (await res.json()) as T;
}

const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

type Entry = { type: "file" | "dir"; name: string; path: string };

/** The files in one folder of the repository, at the head of the branch. */
export async function listDir(dir: string): Promise<Entry[]> {
  try {
    return await gh<Entry[]>(`/repos/${repo()}/contents/${enc(dir)}?ref=${branch()}`);
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) return [];
    throw e;
  }
}

/** A text file's contents, or null if it is not there. */
export async function readFile(path: string): Promise<string | null> {
  try {
    const file = await gh<{ content: string; encoding: string }>(
      `/repos/${repo()}/contents/${enc(path)}?ref=${branch()}`,
    );
    return Buffer.from(file.content, "base64").toString("utf8");
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) return null;
    throw e;
  }
}

export interface Change {
  path: string;
  /** Text as UTF-8, or binary as base64. Omit to delete the file. */
  content?: string;
  encoding?: "utf-8" | "base64";
}

/** Write every change as a single commit on the branch. Returns the commit's URL. */
export async function commit(changes: Change[], message: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const ref = await gh<{ object: { sha: string } }>(`/repos/${repo()}/git/ref/heads/${branch()}`);
    const head = await gh<{ tree: { sha: string } }>(`/repos/${repo()}/git/commits/${ref.object.sha}`);

    const tree = await Promise.all(
      changes.map(async (c) => {
        if (c.content === undefined) return { path: c.path, mode: "100644", type: "blob", sha: null };
        const blob = await gh<{ sha: string }>(`/repos/${repo()}/git/blobs`, {
          method: "POST",
          body: JSON.stringify({ content: c.content, encoding: c.encoding ?? "utf-8" }),
        });
        return { path: c.path, mode: "100644", type: "blob", sha: blob.sha };
      }),
    );

    const newTree = await gh<{ sha: string }>(`/repos/${repo()}/git/trees`, {
      method: "POST",
      body: JSON.stringify({ base_tree: head.tree.sha, tree }),
    });
    const created = await gh<{ sha: string }>(`/repos/${repo()}/git/commits`, {
      method: "POST",
      body: JSON.stringify({ message, tree: newTree.sha, parents: [ref.object.sha] }),
    });

    try {
      await gh(`/repos/${repo()}/git/refs/heads/${branch()}`, {
        method: "PATCH",
        body: JSON.stringify({ sha: created.sha, force: false }),
      });
      return `https://github.com/${repo()}/commit/${created.sha}`;
    } catch (e) {
      // Someone pushed in between: build the commit again on the new head, once.
      if (attempt === 0 && e instanceof GitHubError && e.status === 422) continue;
      throw e;
    }
  }
}
