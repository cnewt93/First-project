// Node runs the app's TypeScript directly but does not add file extensions, so add ".ts"
// to the extensionless relative imports in src.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromApp = context.parentURL?.includes("/src/") && /^\.\.?\/[^.]+$/.test(specifier);
    return nextResolve(fromApp ? `${specifier}.ts` : specifier, context);
  },
});
