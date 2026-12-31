// Node runs the app's TypeScript directly but does not add file extensions, so add ".ts"
// to the extensionless relative imports in src.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    const fromApp = parent.includes("/src/") && !parent.includes("/node_modules/") && /^\.\.?\/[^.]+$/.test(specifier);
    return nextResolve(fromApp ? `${specifier}.ts` : specifier, context);
  },
});
