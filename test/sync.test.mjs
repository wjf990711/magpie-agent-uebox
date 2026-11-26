import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sync, merge, buildProvider, linkReady, toModel, PROVIDER_ID } from "../lib/sync.mjs"

const link = {
  magpie_key: "magpie-uebox",
  magpie_url: "http://127.0.0.1:8425",
  magpie_v1: "http://127.0.0.1:8425/v1/",
  magpie_models: [
    { id: "deepseek/deepseek-v4-pro", name: "DeepSeek V4 Pro", context: 1000000, output: 393216, images: false, efforts: ["low", "high"] },
    { id: "n1n-ai/claude-sonnet-5-5", name: "Claude Sonnet 5.5", context: 200000, output: 64000, images: true, efforts: [] },
    { id: "deepseek/deepseek-v4-pro", name: "dup" },
  ],
}

const original = {
  version: 3,
  providers: [{ id: "deepseek", displayName: "DeepSeek", kind: "chat", protocol: "openai-completions", baseUrl: "https://api.deepseek.com/v1", apiKey: { kind: "literal", id: "provider:deepseek" }, models: [] }],
  roles: { chat: { providerId: "deepseek", modelId: "x" } },
}

function setup(models = original, lnk = link) {
  const root = mkdtempSync(join(tmpdir(), "uebox-test-"))
  const ue = join(root, "unreal-box")
  const cfg = join(root, "magpie")
  const env = { UEBOX_USER_DATA: ue, MAGPIE_UEBOX_LINK: join(cfg, "uebox-link.json") }
  return import("node:fs").then(({ mkdirSync }) => {
    mkdirSync(ue, { recursive: true })
    mkdirSync(cfg, { recursive: true })
    if (models) writeFileSync(join(ue, "models.json"), JSON.stringify(models, null, 2))
    if (lnk) writeFileSync(env.MAGPIE_UEBOX_LINK, JSON.stringify(lnk))
    return { root, ue, env, file: join(ue, "models.json") }
  })
}

test("toModel maps magpie fields onto UEBox ModelConfig", () => {
  const m = toModel(link.magpie_models[1])
  assert.deepEqual(m, { id: "n1n-ai/claude-sonnet-5-5", displayName: "Claude Sonnet 5.5", supportsTools: true, supportsVision: true, supportsVideo: false, supportsReasoning: false, contextWindow: 200000, maxOutputTokens: 64000 })
  assert.equal(toModel(link.magpie_models[0]).supportsReasoning, true)
})

test("buildProvider: trailing slash trimmed, ids unique, key via shell ref (no plaintext field)", () => {
  const p = buildProvider(link)
  assert.equal(p.baseUrl, "http://127.0.0.1:8425/v1")
  assert.equal(p.models.length, 2)
  assert.equal(p.apiKey.kind, "shell")
  assert.match(p.apiKey.command, /magpie-uebox/)
  assert.equal(p.protocol, "openai-responses")
})

test("merge keeps the user's providers and roles, replaces only magpie's", () => {
  const once = merge(original, link)
  const twice = merge(once, { ...link, magpie_models: [link.magpie_models[1]] })
  assert.equal(once.providers.length, 2)
  assert.equal(twice.providers.filter((p) => p.id === PROVIDER_ID).length, 1)
  assert.equal(twice.providers.find((p) => p.id === PROVIDER_ID).models.length, 1)
  assert.deepEqual(twice.roles, original.roles)
  assert.deepEqual(merge(once, null), original)
})

test("linkReady rejects empty / partial links", () => {
  assert.equal(linkReady(null), false)
  assert.equal(linkReady({ ...link, magpie_models: [] }), false)
  assert.equal(linkReady({ ...link, magpie_key: "" }), false)
  assert.equal(linkReady(link), true)
})

test("sync writes provider, backs up once, is idempotent", async () => {
  const { env, ue, file } = await setup()
  const r1 = sync({ env })
  assert.deepEqual(r1, { changed: true, reason: "linked" })
  const written = JSON.parse(readFileSync(file, "utf8"))
  assert.ok(written.providers.find((p) => p.id === "magpie"))
  assert.deepEqual(written.providers.find((p) => p.id === "deepseek"), original.providers[0])
  const backup = join(ue, "models.json.magpie-backup")
  assert.deepEqual(JSON.parse(readFileSync(backup, "utf8")), original)
  assert.equal(sync({ env }).changed, false)
  assert.deepEqual(JSON.parse(readFileSync(backup, "utf8")), original)
})

test("sync removes magpie's provider when the link file is gone", async () => {
  const { env, file } = await setup()
  sync({ env })
  writeFileSync(env.MAGPIE_UEBOX_LINK, JSON.stringify({}))
  const r = sync({ env })
  assert.deepEqual(r, { changed: true, reason: "unlinked" })
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), original)
})

test("sync is a no-op without UEBox, with unreadable models.json, or when idle", async () => {
  const a = await setup(null)
  assert.equal(sync({ env: a.env }).reason, "no-uebox")
  const b = await setup()
  writeFileSync(b.file, "{ not json")
  assert.equal(sync({ env: b.env }).reason, "unreadable")
  assert.equal(readFileSync(b.file, "utf8"), "{ not json")
  const c = await setup(original, null)
  assert.equal(sync({ env: c.env }).reason, "idle")
  assert.equal(existsSync(join(c.ue, "models.json.magpie-backup")), false)
})
