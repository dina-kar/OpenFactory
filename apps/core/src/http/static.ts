import { stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { Effect, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as Mime from "effect/http/Mime";
import { Config } from "../config.js";

const notFound = () => HttpServerResponse.text("Not Found", { status: 404 });

const isFile = (path: string) =>
  Effect.promise(() =>
    stat(path).then(
      (s) => s.isFile(),
      () => false,
    ),
  );

/** Maps a request path to a file inside `root`, or None if it would escape `root`. */
export const resolveInRoot = (root: string, url: string): Option.Option<string> => {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url, "http://local").pathname);
  } catch {
    return Option.none();
  }
  if (pathname.includes("\0")) return Option.none();
  const file = resolve(root, `.${pathname}`);
  return file === root || file.startsWith(root + sep) ? Option.some(file) : Option.none();
};

/**
 * Serves the SPA from `webDistDir`. A missing file falls back to `index.html` so client-side
 * routes deep-link; with no `webDistDir` every request is a 404.
 */
export const staticRoute = HttpRouter.add(
  "GET",
  "*",
  Effect.gen(function* () {
    const { webDistDir } = yield* Config;
    if (Option.isNone(webDistDir)) return notFound();
    const root = resolve(webDistDir.value);
    const request = yield* HttpServerRequest.HttpServerRequest;

    const index = resolve(root, "index.html");
    const requested = resolveInRoot(root, request.url);
    const candidate =
      Option.isSome(requested) && (yield* isFile(requested.value)) ? requested.value : index;
    if (candidate === index && !(yield* isFile(index))) return notFound();

    const contentType = Option.getOrElse(Mime.getType(candidate), () => "application/octet-stream");
    return yield* HttpServerResponse.file(candidate, {
      contentType: contentType === "text/html" ? "text/html; charset=utf-8" : contentType,
      headers: { "cache-control": candidate === index ? "no-cache" : "public, max-age=3600" },
    }).pipe(Effect.orElseSucceed(notFound));
  }),
);
