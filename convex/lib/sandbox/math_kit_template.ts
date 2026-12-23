import {
    SANDBOX_IMAGES,
    createSandbox,
    deleteSandbox,
    getSandbox,
    getSandboxOwner,
    getVercelSandboxCredentials,
    isMissingSandboxError,
    runSandboxCommand,
    stopSandboxSession,
    updateSandboxTags
} from "./api"

export const MATH_PYTHON_DEPENDENCIES = [
    "sympy",
    "numpy",
    "scipy",
    "pandas",
    "matplotlib",
    "networkx",
    "statsmodels",
    "pint"
] as const

/** Only a finished template carries this tag, so a failed build is replaced on the next run. */
const TEMPLATE_CONTENTS = [SANDBOX_IMAGES.python, ...MATH_PYTHON_DEPENDENCIES].join(" ")
// Picks up new releases of the libraries and of the base image.
const TEMPLATE_MAX_AGE_MS = 30 * 24 * 60 * 60_000
const TEMPLATE_SESSION_TIMEOUT_MS = 5 * 60_000
const TEMPLATE_COMMAND_TIMEOUT_MS = 2 * 60_000

/** Named after the deployment, so that one never replaces another's. */
export const getMathTemplateName = () => `silkchat-math-kit-${getSandboxOwner()}`

/**
 * Keeps a sleeping sandbox with Math Kit's libraries installed, which each run starts from a copy
 * of. Runs still install the libraries themselves, so a missing template only makes them slower.
 */
export const refreshMathTemplate = async () => {
    if (!getVercelSandboxCredentials()) return

    const name = getMathTemplateName()
    const existing = await getSandbox(name, { wake: false }).catch((error) => {
        if (isMissingSandboxError(error)) return null
        throw error
    })
    if (existing) {
        const isCurrent =
            existing.tags?.contents === TEMPLATE_CONTENTS &&
            Date.now() - existing.createdAt < TEMPLATE_MAX_AGE_MS
        if (isCurrent) return
        await deleteSandbox(name)
    }

    const tags = { app: "silkchat", feature: "math-kit-template" }
    const { sessionId } = await createSandbox({
        name,
        image: SANDBOX_IMAGES.python,
        timeoutMs: TEMPLATE_SESSION_TIMEOUT_MS,
        persistent: true,
        snapshotExpiration: 0,
        keepLastSnapshots: { count: 1, expiration: 0 },
        tags
    })
    try {
        for (const [command, ...args] of [
            [
                "uv",
                "pip",
                "install",
                "--system",
                "--no-progress",
                "--compile-bytecode",
                "--",
                ...MATH_PYTHON_DEPENDENCIES
            ],
            // Proves they work, and leaves behind the font cache Matplotlib builds on first use.
            ["python", "-c", `import ${MATH_PYTHON_DEPENDENCIES.join(", ")}, matplotlib.pyplot`]
        ]) {
            const { exitCode, stderr } = await runSandboxCommand(sessionId, {
                command,
                args,
                timeoutMs: TEMPLATE_COMMAND_TIMEOUT_MS
            })
            if (exitCode !== 0) throw new Error(`Math Kit template failed to build: ${stderr}`)
        }
    } finally {
        await stopSandboxSession(sessionId)
    }
    await updateSandboxTags(name, { ...tags, contents: TEMPLATE_CONTENTS })
}
