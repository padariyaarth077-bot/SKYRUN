import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const workers = {
  local: "skyrun-local",
  staging: "skyrun-staging",
  production: "skyrun",
};

export function workerName(environment, requestedName) {
  assert.ok(Object.hasOwn(workers, environment), "Unknown Skyrun release environment.");
  const name = workers[environment];
  if (environment !== "local" || requestedName !== undefined)
    assert.equal(requestedName, name, "SKYRUN_WORKER must match the explicit release environment.");
  return name;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const environment = process.env.SKYRUN_RELEASE_ENV;
  assert.ok(
    environment === "staging" || environment === "production",
    "Select a release environment explicitly.",
  );
  const expected = workerName(environment, process.env.SKYRUN_WORKER);
  const config = JSON.parse(readFileSync(".output/server/wrangler.json", "utf8"));
  assert.equal(config.name, expected, "Rebuild for the requested environment before releasing.");
  assert.equal(config.main, "index.mjs");
  console.info(`Validated ${environment} Worker ${expected}.`);
}
