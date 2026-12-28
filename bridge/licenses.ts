// What the Licenses page lists besides the window's npm packages: the Rust crates in the
// executable, and what comes with them.
import { execFileSync } from "node:child_process"
import path from "node:path"
import {
    type LicenseSource,
    readLicenseFiles,
    spdxText
} from "../vite_plugins/third-party-licenses-plugin"

// The Mac app has an Intel half too, with the same crates.
const IS_MAC = process.platform === "darwin"
const TARGET = IS_MAC ? "aarch64-apple-darwin" : "x86_64-pc-windows-msvc"

// Crates published without their license file.
const CRATE_TEXTS: Record<string, string[]> = {
    "alloc-stdlib": ["LICENSE"],
    "webview2-com": ["LICENSE"],
    "webview2-com-sys": ["LICENSE"]
}

// The same goes for every crate from this repo, which macOS needs about a dozen of.
const OBJC2_REPO = "https://github.com/madsmtm/objc2"

// Linked into the executable without being crates of their own.
const WEBVIEW2: LicenseSource = {
    name: "Microsoft WebView2 SDK",
    license: "BSD-3-Clause",
    url: "https://www.nuget.org/packages/Microsoft.Web.WebView2",
    texts: ["https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3650.58/license"]
}
const LIBRARIES: LicenseSource[] = [
    ...(IS_MAC ? [] : [WEBVIEW2]),
    {
        name: "Rust Standard Library",
        license: "MIT OR Apache-2.0",
        url: "https://github.com/rust-lang/rust",
        texts: ["LICENSE-MIT", spdxText("Apache-2.0")]
    }
]

type CargoPackage = {
    name: string
    version: string
    license: string | null
    repository: string | null
    homepage: string | null
    // Null for Bridge itself.
    source: string | null
    manifest_path: string
}

export const listNativeLicenses = (cwd: string): LicenseSource[] => {
    const cargo = (...args: string[]) =>
        execFileSync("cargo", [...args, "--locked"], {
            cwd,
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024
        })
    // Only what's linked in. The metadata also has build tools and macros, which don't ship.
    const linked = new Set(
        cargo(
            ...["tree", "--target", TARGET, "--edges", "normal,no-proc-macro"],
            ...["--prefix", "none", "--format", "{p}"]
        )
            .split("\n")
            .map((line) => line.split(" ").slice(0, 2).join(" ").trim())
    )
    const { packages }: { packages: CargoPackage[] } = JSON.parse(
        cargo("metadata", "--format-version", "1", "--filter-platform", TARGET)
    )
    const crates = packages
        .filter(({ name, version, source }) => source && linked.has(`${name} v${version}`))
        .map(({ name, version, license, repository, homepage, manifest_path }) => {
            const url = (repository ?? homepage ?? undefined)?.replace(/\.git$/, "")
            return {
                name,
                version,
                license: license?.replace(/\s*\/\s*/g, " OR ") ?? "See license",
                url,
                text: readLicenseFiles(path.dirname(manifest_path)),
                texts: url === OBJC2_REPO ? ["LICENSE-MIT.txt"] : CRATE_TEXTS[name]
            }
        })
    if (crates.length === 0) throw new Error("Couldn't list the Rust crates")
    return [...crates, ...LIBRARIES]
}
