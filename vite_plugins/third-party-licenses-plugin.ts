// Publishes the licenses of the third-party code SilkChat sends to browsers, as the JSON
// file /licenses and Settings read. A production build lists the packages that really ended up
// in a bundle: the app, its web workers, and the SilkChat app runtime, which Bun builds
// separately. The dev server has no bundle to inspect, so it lists package.json's
// dependencies instead. SilkChat Bridge makes the list in its window the same way, from what
// it ships itself (bridge/licenses.ts adds its Rust crates). Neither app lists the other's.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Plugin } from "vite"

const OUTPUT_FILE = "third-party-licenses.json"
const DOWNLOADS_DIR = "node_modules/.cache/third-party-licenses"
const DOWNLOAD_TIMEOUT_MS = 10_000
const SILK_APP_PACKAGE_FILES = "node_modules/.cache/silk-app/package-files.json"
const LICENSE_FILE = /^(licen[sc]e|copying|unlicense)/i
const NOTICE_FILE = /^notice/i
// cytoscape, for one, ships a license-update.mjs script.
const CODE_FILE = /\.([cm]?[jt]sx?|json)$/i

// Standard texts, for projects whose repository doesn't hold the full license.
export const spdxText = (id: string) =>
    `https://raw.githubusercontent.com/spdx/license-list-data/main/text/${id}.txt`

// Tailwind inlines these into the stylesheet, so they never appear as bundled modules.
const STYLESHEET_PACKAGES = [
    "tailwindcss",
    "tailwindcss-safe-area",
    "tw-animate-css",
    "@tailwindcss/typography"
]

/** Something to list that isn't an installed npm package. */
export type LicenseSource = {
    name: string
    version?: string
    license: string
    url?: string
    text?: string
    // Where to download the text when there's none. See COPIED_SOURCES.
    texts?: string[]
}

// Code, icons and fonts copied into the repo rather than installed. Nothing in node_modules
// carries their license texts, so the build downloads them: `texts` names files in the
// project's GitHub repository, or gives a full URL.
const COPIED_SOURCES: LicenseSource[] = [
    {
        name: "Geist",
        license: "OFL-1.1",
        url: "https://github.com/vercel/geist-font",
        texts: ["OFL.txt"]
    },
    {
        name: "intern3.chat",
        license: "MIT",
        url: "https://github.com/intern3-chat/intern3-chat",
        texts: ["LICENSE"]
    },
    {
        name: "Lobe Icons",
        license: "MIT",
        url: "https://github.com/lobehub/lobe-icons",
        texts: ["LICENSE"]
    },
    {
        name: "Magic UI",
        license: "MIT",
        url: "https://github.com/magicuidesign/magicui",
        texts: ["LICENSE.md"]
    },
    {
        name: "Material Design Icons",
        license: "Apache-2.0",
        url: "https://github.com/Templarian/MaterialDesign",
        texts: ["LICENSE", spdxText("Apache-2.0")]
    },
    {
        name: "prompt-kit",
        license: "MIT",
        url: "https://github.com/ibelick/prompt-kit",
        texts: ["LICENCE.md"]
    },
    {
        name: "React Bits",
        license: "MIT + Commons Clause",
        url: "https://github.com/DavidHDev/react-bits",
        texts: ["LICENSE.md"]
    },
    {
        name: "shadcn/ui",
        license: "MIT",
        url: "https://github.com/shadcn-ui/ui",
        texts: ["LICENSE.md"]
    },
    {
        name: "Simple Icons",
        license: "CC0-1.0",
        url: "https://github.com/simple-icons/simple-icons",
        texts: ["LICENSE.md"]
    },
    {
        name: "T3 Code",
        license: "MIT",
        url: "https://github.com/pingdotgg/t3code",
        texts: ["LICENSE"]
    }
]

// Packages published without their license file, or without a usable license name.
const PACKAGE_FIXES: Record<string, { license?: string; url?: string; texts?: string[] }> = {
    "@gsap/react": { license: "GSAP Standard License", url: "https://gsap.com/standard-license" },
    "@react-three/fiber": {
        texts: ["LICENSE"]
    },
    "@stitches/core": {
        texts: ["LICENSE.md"]
    },
    gsap: { license: "GSAP Standard License", url: "https://gsap.com/standard-license" },
    "intersection-observer": { texts: [spdxText("W3C-20150513")] },
    khroma: { license: "MIT" },
    ogl: { texts: [spdxText("Unlicense")] },
    "react-remove-scroll-bar": {
        texts: ["LICENSE"]
    },
    "rehype-katex": {
        texts: ["license"]
    },
    "remark-math": {
        texts: ["license"]
    },
    "static-browser-server": { texts: [spdxText("Apache-2.0")] }
}

export type ThirdPartyPackage = {
    name: string
    version?: string
    license: string
    url?: string
    /** The license and notice files that came with it. Empty when it shipped without any. */
    text: string
}

/**
 * Packages from one maintainer under one license text. This is published, so it leaves out
 * versions: they would show anyone which known vulnerabilities to try.
 */
export type ThirdPartyLicense = {
    name: string
    packageCount: number
    license: string
    url?: string
    paragraphs: string[]
}

type PackageJson = {
    name?: string
    version?: string
    license?: string | { type?: string }
    licenses?: { type?: string }[]
    homepage?: string
    repository?: string | { url?: string }
    dependencies?: Record<string, string>
}

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8"))

// Projects name their release tags differently, and some don't tag every release. Those, and
// copied code, which has no version, use the default branch.
const getTextUrls = (
    { name, version, url }: Pick<ThirdPartyPackage, "name" | "version" | "url">,
    text: string
) => {
    if (text.startsWith("https://")) return [text]
    const repo = url?.match(/^https:\/\/github\.com\/([^/]+\/[^/#?]+)/)?.[1]
    const tags = version ? [`${name}@${version}`, `v${version}`, version] : []
    return [...tags, "HEAD"].map(
        (ref) => `https://raw.githubusercontent.com/${repo}/${ref}/${text}`
    )
}

const downloadFirst = async (urls: string[]) => {
    for (const url of urls) {
        const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
        if (response.ok) return (await response.text()).trim()
        if (response.status !== 404) throw new Error(`${response.status} for ${url}`)
    }
    throw new Error(`Not found at ${urls.join(", ")}`)
}

// Kept between builds, per version. A failed download leaves the entry with its link alone
// rather than failing a deploy.
const downloadTexts = async (
    root: string,
    source: Pick<ThirdPartyPackage, "name" | "version" | "url">,
    texts: string[] = []
) => {
    const dir = path.join(root, DOWNLOADS_DIR)
    try {
        const downloaded = await Promise.all(
            texts.map(async (text) => {
                const urls = getTextUrls(source, text)
                const file = path.join(dir, encodeURIComponent(urls[0]))
                try {
                    return readFileSync(file, "utf8")
                } catch {}
                const contents = await downloadFirst(urls)
                mkdirSync(dir, { recursive: true })
                writeFileSync(file, contents)
                return contents
            })
        )
        return downloaded.join("\n\n")
    } catch (error) {
        console.warn(`[third-party-licenses] No license text for ${source.name}:`, error)
        return ""
    }
}

/** The installed package a bundled file belongs to, or null for our own files. */
const getPackageDir = (file: string) => {
    const match = file
        .replace(/[?#].*$/, "")
        .replaceAll("\\", "/")
        .match(/^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)
    return match && !file.startsWith("\0") ? match[1] : null
}

const getLicenseName = ({ license, licenses }: PackageJson) => {
    const name =
        (typeof license === "string" ? license : license?.type) ??
        licenses?.map(({ type }) => type).join(" OR ")
    return name?.replace(/^\((.*)\)$/, "$1") ?? "See license"
}

const getUrl = ({ homepage, repository }: PackageJson) => {
    const repo = (typeof repository === "string" ? repository : repository?.url)
        ?.replace(/^git\+/, "")
        .replace(/^(git|ssh):\/\/(git@)?/, "https://")
        .replace(/^git@([^:]+):/, "https://$1/")
        .replace(/^(github:)?([\w.-]+\/[\w.-]+)$/, "https://github.com/$2")
        .replace(/^https:\/\/[^/@]+@/, "https://")
        .replace(/\.git$/, "")
    return [repo, homepage].find((url) => url?.startsWith("https://"))
}

/** The license and notice files in a package's folder. */
export const readLicenseFiles = (dir: string) => {
    const files = readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && !CODE_FILE.test(entry.name))
        .map((entry) => entry.name)
        .sort()
    return [LICENSE_FILE, NOTICE_FILE]
        .flatMap((pattern) => files.filter((file) => pattern.test(file)))
        .map((file) => readFileSync(path.join(dir, file), "utf8").trim())
        .join("\n\n")
}

const readPackage = async (root: string, dir: string): Promise<ThirdPartyPackage> => {
    const pkg = readJson<PackageJson>(path.join(dir, "package.json"))
    const name = pkg.name ?? path.basename(dir)
    const fix = PACKAGE_FIXES[name]
    const source = { name, version: pkg.version, url: fix?.url ?? getUrl(pkg) }
    return {
        ...source,
        license: fix?.license ?? getLicenseName(pkg),
        text: readLicenseFiles(dir) || (await downloadTexts(root, source, fix?.texts))
    }
}

const COPYRIGHT_LINE = /^Copyright (\(c\)|©|\d)/i
const LIST_ITEM = /^([-*•]|#+|\(?(\d+|[a-z])[.)])\s/i
const CENTERED_LINE = /^\s{15,}/
const RULE = /^[-=*_]{3,}$/

/**
 * License files are hard-wrapped for an 80-column terminal. This joins each paragraph back
 * into one line so it can wrap to the page, and keeps titles, copyright lines and list items
 * on lines of their own.
 */
export const getLicenseParagraphs = (text: string) => {
    const paragraphs: string[] = []
    let current = ""
    let previousStandsAlone = false

    for (const rawLine of [...text.split(/\r?\n/), ""]) {
        const line = rawLine.trim()
        if (!line || RULE.test(line)) {
            if (current) paragraphs.push(current)
            current = ""
            continue
        }

        const standsAlone = COPYRIGHT_LINE.test(line) || CENTERED_LINE.test(rawLine)
        if (current) {
            current += previousStandsAlone || standsAlone || LIST_ITEM.test(line) ? "\n" : " "
        }
        current += line
        previousStandsAlone = standsAlone
    }
    return paragraphs
}

const compareNames = (left: string, right: string) =>
    left.replace(/^@/, "").localeCompare(right.replace(/^@/, ""), "en")

const getMaintainer = ({ name, url }: ThirdPartyPackage) =>
    url?.match(/^https:\/\/github\.com\/([^/]+)/)?.[1].toLowerCase() ?? name

const MIN_SCOPE_SIZE = 2
const MIN_PREFIX_SIZE = 3

const getFamily = (name: string) => {
    if (name.startsWith("@")) return { label: `${name.split("/")[0]}/*`, minSize: MIN_SCOPE_SIZE }
    if (name.includes("-")) return { label: `${name.split("-")[0]}-*`, minSize: MIN_PREFIX_SIZE }
    return { label: name, minSize: 1 }
}

/** Names a group in one line: 47 Radix packages read "@radix-ui/*". */
const getGroupName = (names: string[]) => {
    const labels = names.map((name) => {
        const { label, minSize } = getFamily(name)
        const size = names.filter((other) => getFamily(other).label === label).length
        return size >= minSize ? label : name
    })
    return [...new Set(labels)].join(", ")
}

/** The repository the packages share, or their maintainer's page when they have several. */
const getGroupUrl = (packages: ThirdPartyPackage[]) => {
    const [url, ...others] = new Set(
        packages.flatMap(({ url }) =>
            url ? [url.match(/^https:\/\/github\.com\/[^/]+\/[^/#?]+/)?.[0] ?? url] : []
        )
    )
    return others.length > 0 ? (url.match(/^https:\/\/github\.com\/[^/]+/)?.[0] ?? url) : url
}

/**
 * Large projects ship as dozens of packages that repeat one license, so those share an entry.
 * A package without a license text always stands alone.
 */
export const groupThirdPartyPackages = (packages: ThirdPartyPackage[]): ThirdPartyLicense[] => {
    const groups = new Map<string, ThirdPartyPackage[]>()
    const sorted = [...packages].sort(
        (left, right) =>
            compareNames(left.name, right.name) ||
            (left.version ?? "").localeCompare(right.version ?? "", "en", { numeric: true })
    )
    for (const entry of sorted) {
        const key = JSON.stringify([
            entry.text ? getMaintainer(entry) : entry.name,
            entry.license,
            entry.text.replace(/\s+/g, " ")
        ])
        groups.set(key, [...(groups.get(key) ?? []), entry])
    }
    return [...groups.values()].map((group) => {
        const names = [...new Set(group.map(({ name }) => name))]
        return {
            name: getGroupName(names),
            packageCount: names.length,
            license: group[0].license,
            url: getGroupUrl(group),
            paragraphs: getLicenseParagraphs(group[0].text)
        }
    })
}

const listLicenses = async (
    root: string,
    packageDirs: Iterable<string>,
    sources: LicenseSource[]
) => {
    const packages = await Promise.all([
        ...[...packageDirs].map((dir) => readPackage(root, dir)),
        ...sources.map(async ({ text, texts, ...source }) => ({
            ...source,
            text: text || (await downloadTexts(root, source, texts))
        }))
    ])
    // The same version can be installed in more than one place.
    const unique = new Map<string, ThirdPartyPackage>(
        packages.map((entry: ThirdPartyPackage) => [`${entry.name}@${entry.version}`, entry])
    )
    return JSON.stringify(groupThirdPartyPackages([...unique.values()]))
}

const listSilkAppFiles = (root: string) =>
    readJson<string[]>(path.join(root, SILK_APP_PACKAGE_FILES))

type Options = {
    /** The folder with node_modules, for an app that isn't the web app. */
    root?: string
    /** Files that were bundled separately. */
    listOtherFiles?: (root: string) => string[]
    /** Which COPIED_SOURCES are in this app. All of them by default. */
    copied?: string[]
    listOtherSources?: () => LicenseSource[]
}

export const thirdPartyLicenses = ({
    root: fixedRoot,
    listOtherFiles = listSilkAppFiles,
    copied,
    listOtherSources = () => []
}: Options = {}) => {
    let root = fixedRoot ?? process.cwd()
    const packageDirs = new Set<string>()

    const collect = (files: Iterable<string>) => {
        for (const file of files) {
            const dir = getPackageDir(file)
            if (dir) packageDirs.add(dir)
        }
    }
    const installed = (name: string) => path.join(root, "node_modules", name)
    const list = (dirs: Iterable<string>) =>
        listLicenses(root, dirs, [
            ...COPIED_SOURCES.filter(({ name }) => copied?.includes(name) ?? true),
            ...listOtherSources()
        ])

    const app: Plugin = {
        name: "third-party-licenses",
        configResolved(config) {
            root = fixedRoot ?? config.root
        },
        applyToEnvironment: (environment) => environment.name === "client",
        configureServer(server) {
            server.middlewares.use(`/${OUTPUT_FILE}`, (_req, res, next) => {
                // package.json is the web app's, so it says nothing about what Bridge uses.
                const { dependencies = {} } = fixedRoot
                    ? {}
                    : readJson<PackageJson>(path.join(root, "package.json"))
                list(Object.keys(dependencies).map(installed)).then((licenses) => {
                    res.setHeader("content-type", "application/json")
                    res.end(licenses)
                }, next)
            })
        },
        async generateBundle(_options, bundle) {
            for (const output of Object.values(bundle)) {
                if (output.type === "chunk") collect(output.moduleIds)
            }
            collect(listOtherFiles(root))
            for (const name of STYLESHEET_PACKAGES) packageDirs.add(installed(name))

            this.emitFile({
                type: "asset",
                fileName: OUTPUT_FILE,
                source: await list(packageDirs)
            })
        }
    }

    // Workers are bundled on their own while the app is still being transformed, so their
    // packages are known by the time the app's bundle is generated.
    const worker = (): Plugin => ({
        name: "third-party-licenses-worker",
        generateBundle(_options, bundle) {
            for (const output of Object.values(bundle)) {
                if (output.type === "chunk") collect(output.moduleIds)
            }
        }
    })

    return { app, worker }
}
