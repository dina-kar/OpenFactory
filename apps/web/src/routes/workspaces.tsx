import { useNavigate } from "@tanstack/react-router";

import { CreateWorkspaceForm } from "../components/CreateWorkspaceForm.tsx";
import { authClient } from "../lib/auth.ts";
import { useWorkspaces } from "../lib/rpc.ts";

export function WorkspacesPage() {
  const { data, create } = useWorkspaces();
  const navigate = useNavigate();

  async function signOut() {
    await authClient.signOut();
    await navigate({ to: "/login", search: {} });
  }

  return (
    <main className="mx-auto max-w-2xl p-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Workspaces</h1>
        <button type="button" onClick={signOut} className="text-sm underline">
          Sign out
        </button>
      </header>
      {data === undefined ? (
        <p className="text-sm text-slate-500">Loading...</p>
      ) : (
        <>
          <ul role="list" aria-label="Workspaces" className="mb-8 divide-y rounded border">
            {data.map((w) => (
              <li key={w.id} className="flex justify-between px-4 py-3">
                <span>
                  {w.name} <span className="text-sm text-slate-500">({w.slug})</span>
                </span>
                <span className="text-sm text-slate-500">{w.role}</span>
              </li>
            ))}
          </ul>
          {data.length === 0 && <p className="mb-6 text-sm text-slate-500">No workspaces yet.</p>}
        </>
      )}
      <h2 className="mb-3 text-lg font-medium">New workspace</h2>
      <CreateWorkspaceForm onCreate={create} />
    </main>
  );
}
