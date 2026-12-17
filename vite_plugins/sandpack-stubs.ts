import path from "node:path"
import type { Plugin } from "vite"

const sandpackSsrStub = path.resolve(import.meta.dirname, "../src/lib/sandpack-react-ssr-stub.tsx")
const sandpackNodeStub = "\0sandpack-node-stub"

export function sandpackStubs(): Plugin[] {
    return [
        {
            name: "ssr-sandpack-stub",
            enforce: "pre",
            resolveId(id, _importer, options) {
                if (options?.ssr && id === "@codesandbox/sandpack-react") {
                    return sandpackSsrStub
                }
            }
        },
        {
            // Sandpack's Node client brings in Nodebox, whose license rules out commercial
            // use. Previews only use the "react" template, which never loads that client.
            name: "sandpack-node-stub",
            enforce: "pre",
            resolveId(id, importer) {
                if (id === "./clients/node/index.mjs" && importer?.includes("sandpack-client")) {
                    return sandpackNodeStub
                }
            },
            load(id) {
                if (id === sandpackNodeStub) return "export const SandpackNode = undefined"
            }
        }
    ]
}
