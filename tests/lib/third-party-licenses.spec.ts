import { describe, expect, it } from "vitest"
import {
    type ThirdPartyPackage,
    getLicenseParagraphs,
    groupThirdPartyPackages
} from "../../vite_plugins/third-party-licenses-plugin.ts"

const pkg = (name: string, overrides: Partial<ThirdPartyPackage> = {}): ThirdPartyPackage => ({
    name,
    version: "1.0.0",
    license: "MIT",
    url: "https://github.com/acme/widgets",
    text: "Copyright (c) 2026 Acme",
    ...overrides
})

const groupNames = (packages: ThirdPartyPackage[]) =>
    groupThirdPartyPackages(packages).map(({ name }) => name)

describe("groupThirdPartyPackages", () => {
    it("groups one maintainer's packages under a shared license, ignoring scopes when sorting", () => {
        expect(
            groupNames([
                pkg("zed", { url: "https://github.com/zed/zed" }),
                pkg("@acme/b"),
                pkg("acme")
            ])
        ).toEqual(["acme, @acme/b", "zed"])
    })

    it("shortens families of packages to one name", () => {
        expect(
            groupNames(
                ["d3", "d3-array", "d3-axis", "d3-zoom", "@d3/a", "@d3/b"].map((n) => pkg(n))
            )
        ).toEqual(["d3, d3-*, @d3/*"])
        expect(groupNames([pkg("react"), pkg("react-dom"), pkg("scheduler")])).toEqual([
            "react, react-dom, scheduler"
        ])
    })

    it("links to the shared repository, or to the maintainer when there are several", () => {
        const a = pkg("a", { url: "https://github.com/acme/widgets/tree/main/packages/a" })
        expect(groupThirdPartyPackages([a, pkg("b")])).toMatchObject([
            { packageCount: 2, url: "https://github.com/acme/widgets" }
        ])
        expect(
            groupThirdPartyPackages([a, pkg("b", { url: "https://github.com/acme/gadgets" })])
        ).toMatchObject([{ packageCount: 2, url: "https://github.com/acme" }])
    })

    it("keeps packages apart when their copyright or maintainer differs", () => {
        expect(
            groupNames([
                pkg("a"),
                pkg("b", { text: "Copyright (c) 2020 Someone Else" }),
                pkg("c", { url: "https://github.com/other/widgets" })
            ])
        ).toEqual(["a", "b", "c"])
    })

    it("never groups packages that have no license text", () => {
        expect(groupNames([pkg("a", { text: "" }), pkg("b", { text: "" })])).toEqual(["a", "b"])
    })
})

describe("getLicenseParagraphs", () => {
    it("rejoins hard-wrapped paragraphs", () => {
        expect(
            getLicenseParagraphs(
                'MIT License\r\n\r\n"Licensor" shall mean the entity authorized by the\r\n   copyright owner that is granting the License.'
            )
        ).toEqual([
            "MIT License",
            '"Licensor" shall mean the entity authorized by the copyright owner that is granting the License.'
        ])
    })

    it("keeps titles, copyright lines and list items on their own lines", () => {
        expect(
            getLicenseParagraphs(
                [
                    "                                 Apache License",
                    "                           Version 2.0, January 2004",
                    "",
                    "Copyright (c) 2020 One",
                    "Copyright (c) 2021 Two",
                    "All rights reserved.",
                    "",
                    "* Redistributions of source code must",
                    "  retain the notice.",
                    "* Redistributions in binary form must too."
                ].join("\n")
            )
        ).toEqual([
            "Apache License\nVersion 2.0, January 2004",
            "Copyright (c) 2020 One\nCopyright (c) 2021 Two\nAll rights reserved.",
            "* Redistributions of source code must retain the notice.\n* Redistributions in binary form must too."
        ])
    })
})
