import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "crisesarmiento.safety-gate",
  async setup(ctx) {
    try {
      // Option validation and degraded mode belong to the rules engine.
      void ctx.options
    } catch {
      // An unreadable option must not prevent hook registration.
    }

    try {
      await ctx.permission.hook("evaluate", (event) => {
        try {
          // For now, read the action without changing the host's decision.
          void event.action
        } catch {
          if (event.effect === "allow") event.effect = "ask"
        }
      })
    } catch {
      // A host that rejects registration cannot run this hook.
    }
  },
})
