import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const repo = fileURLToPath(new URL("../", import.meta.url))

test("manifest targets the V2 SDK and exports both server entrypoints", async () => {
  const source = await readFile(join(repo, "package.json"), "utf8")
  assert.doesNotMatch(source, /@opencode-ai\/plugin/)
  const manifest = JSON.parse(source)
  assert.ok(manifest.dependencies["@opencode/plugin"])
  assert.equal(manifest.exports["."], "./dist/server.js")
  assert.equal(manifest.exports["./server"], "./dist/server.js")
})

test("packed and installed plugin", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "safety-gate-package-"))
  t.after(() => rm(cwd, { recursive: true, force: true }))

  const [{ filename }] = JSON.parse(execFileSync(
    "npm", ["pack", "--json", "--pack-destination", cwd],
    { cwd: repo, encoding: "utf8" },
  ))
  execFileSync("npm", [
    "install", "--ignore-scripts", "--no-audit", "--no-fund", join(cwd, filename),
  ], { cwd, stdio: "inherit" })

  const installed = join(cwd, "node_modules", "opencode-safety-gate")
  assert.ok((await lstat(installed)).isDirectory(), "installed package must not be a symlink")

  const entry = join(cwd, "load.mjs")
  await writeFile(entry, `
    export { default as root } from "opencode-safety-gate"
    export { default as server } from "opencode-safety-gate/server"
  `)
  const { root, server } = await import(pathToFileURL(entry).href)

  await t.test("both entrypoints expose the same V2 plugin", () => {
    assert.equal(root, server)
    assert.equal(server.id, "crisesarmiento.safety-gate")
    assert.equal(typeof server.setup, "function")
  })

  let optionReads = 0
  for (const [label, options] of [
    ["missing options", {}],
    ["invalid options", { options: "not an options object" }],
    ["throwing options getter", {
      get options() {
        optionReads++
        throw new Error("injected options error")
      },
    }],
  ]) {
    await t.test(`registers the evaluate hook with ${label}`, async () => {
      const evaluate = await setup(server, options)
      const allowed = { action: "shell", effect: "allow", message: "host message" }
      await evaluate(allowed)
      assert.deepEqual(allowed, { action: "shell", effect: "allow", message: "host message" })
    })
  }
  assert.equal(optionReads, 1, "setup must read ctx.options")

  await t.test("evaluation errors tighten allow to ask without replacing messages or denies", async () => {
    const evaluate = await setup(server, {})
    for (const [effect, expected] of [["allow", "ask"], ["ask", "ask"], ["deny", "deny"]]) {
      const event = {
        get action() {
          throw new Error("injected evaluation error")
        },
        effect,
        message: "host message",
      }
      await evaluate(event)
      assert.equal(event.effect, expected)
      assert.equal(event.message, "host message")
    }
  })

  await t.test("setup settles if the host rejects hook registration", async () => {
    let attempts = 0
    await server.setup({
      permission: {
        async hook() {
          attempts++
          throw new Error("injected host registration error")
        },
      },
    })
    assert.equal(attempts, 1)
  })
})

async function setup(plugin, options) {
  const registrations = []
  await plugin.setup(Object.defineProperties({
    permission: {
      async hook(name, callback) {
        registrations.push({ name, callback })
        return { dispose: async () => {} }
      },
    },
  }, Object.getOwnPropertyDescriptors(options)))
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].name, "evaluate")
  assert.equal(typeof registrations[0].callback, "function")
  return registrations[0].callback
}
