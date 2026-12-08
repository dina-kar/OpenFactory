import { CreateWorkspaceInput } from "@openfactory/contracts";
import * as Schema from "effect/Schema";
import { useState, type FormEvent } from "react";

const decodeName = Schema.decodeUnknownResult(CreateWorkspaceInput.fields.name);
const decodeSlug = Schema.decodeUnknownResult(CreateWorkspaceInput.fields.slug);
const decodeInput = Schema.decodeUnknownResult(CreateWorkspaceInput);

const NAME_ERROR = "Name must be 1-64 characters.";
const SLUG_ERROR =
  "Slug must use lowercase letters, numbers and hyphens (up to 32 characters, no leading or trailing hyphen).";

const inputClass = "mt-1 block w-full rounded border border-slate-300 px-3 py-2";

export function CreateWorkspaceForm({
  onCreate,
}: {
  onCreate: (input: CreateWorkspaceInput) => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [slugError, setSlugError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    // Same schema as the server, so the client rules cannot drift from it.
    const nameBad = decodeName(name)._tag === "Failure";
    const slugBad = decodeSlug(slug)._tag === "Failure";
    setNameError(nameBad ? NAME_ERROR : null);
    setSlugError(slugBad ? SLUG_ERROR : null);
    const decoded = decodeInput({ name, slug });
    if (nameBad || slugBad || decoded._tag === "Failure") return;

    setBusy(true);
    try {
      await onCreate(decoded.success);
      setName("");
      setSlug("");
    } catch (error) {
      if ((error as { _tag?: string } | null)?._tag === "SlugTaken") {
        setSlugError("Slug already taken.");
      } else {
        setFormError("Could not create the workspace. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div>
        <label htmlFor="ws-name" className="block text-sm font-medium">
          Workspace name
        </label>
        <input
          id="ws-name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={nameError !== null}
          aria-describedby={nameError ? "ws-name-error" : undefined}
        />
        {nameError && (
          <p id="ws-name-error" className="mt-1 text-sm text-red-600">
            {nameError}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="ws-slug" className="block text-sm font-medium">
          Slug
        </label>
        <input
          id="ws-slug"
          className={inputClass}
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          aria-invalid={slugError !== null}
          aria-describedby={slugError ? "ws-slug-error" : undefined}
        />
        {slugError && (
          <p id="ws-slug-error" className="mt-1 text-sm text-red-600">
            {slugError}
          </p>
        )}
      </div>
      {formError && (
        <p role="alert" className="text-sm text-red-600">
          {formError}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50"
      >
        Create workspace
      </button>
    </form>
  );
}
