// Debug build that loads the frontend from the running dev server instead of a bundle, so
// frontend changes need only a reload (HMR works too). Native changes still need this rerun.
//
//   bun run android:live
//
// The app opens http://localhost:3000 and `adb reverse` forwards that port to this machine, so
// it needs the phone connected over USB or wireless debugging, not the tunnel. Rerun
// `adb reverse tcp:3000 tcp:3000` after reconnecting the phone.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import path from "node:path"

const root = process.cwd()
const DEV_URL = "http://localhost:3000"
const PORT = "3000"

const fail = (message) => {
    console.error(`[android:live] ${message}`)
    process.exit(1)
}

// Capacitor 8 needs JDK 21; the machine default may be older.
const findJavaHome = () => {
    if (process.env.ANDROID_JAVA_HOME) return process.env.ANDROID_JAVA_HOME
    const base = "C:\\Program Files\\Microsoft"
    const jdk = existsSync(base)
        ? readdirSync(base).find((name) => name.startsWith("jdk-21"))
        : undefined
    return jdk ? path.join(base, jdk) : process.env.JAVA_HOME
}

const javaHome = findJavaHome()
const env = {
    ...process.env,
    ...(javaHome
        ? {
              JAVA_HOME: javaHome,
              PATH: `${path.join(javaHome, "bin")}${path.delimiter}${process.env.PATH}`
          }
        : {})
}

const run = async (command, options = {}) => {
    console.log(`[android:live] ${command.join(" ")}`)
    const child = Bun.spawn(command, {
        cwd: options.cwd ?? root,
        env,
        stdout: "inherit",
        stderr: "inherit"
    })
    const code = await child.exited
    if (code !== 0 && !options.allowFailure) fail(`${command.join(" ")} exited with ${code}`)
    return code
}

// `cap sync` copies webDir, which this mode doesn't use; it only has to exist.
const webDir = path.resolve(root, "android-web")
if (!existsSync(path.join(webDir, "index.html"))) {
    mkdirSync(webDir, { recursive: true })
    writeFileSync(path.join(webDir, "index.html"), "<!doctype html><title>SilkChat</title>")
}

await run(["bunx", "cap", "sync", "android"])

const configPath = path.resolve(
    root,
    "android",
    "app",
    "src",
    "main",
    "assets",
    "capacitor.config.json"
)
const config = JSON.parse(readFileSync(configPath, "utf8"))
config.server = { ...config.server, url: DEV_URL, cleartext: true }
writeFileSync(configPath, `${JSON.stringify(config, null, "\t")}\n`)
console.log(`[android:live] App will load ${DEV_URL}`)

const gradlew = path.resolve(
    root,
    "android",
    process.platform === "win32" ? "gradlew.bat" : "gradlew"
)
await run([gradlew, "assembleDebug", "--console=plain", "-q"], {
    cwd: path.resolve(root, "android")
})

const apk = path.resolve(
    root,
    "android",
    "app",
    "build",
    "outputs",
    "apk",
    "debug",
    "app-debug.apk"
)
const devices = Bun.spawnSync(["adb", "devices"])
    .stdout.toString()
    .split("\n")
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line.endsWith("\tdevice"))
if (devices.length === 0) {
    fail(
        `Built ${path.relative(root, apk)}, but no phone is connected to adb. Connect one and rerun.`
    )
}

await run(["adb", "reverse", `tcp:${PORT}`, `tcp:${PORT}`])
await run(["adb", "install", "-r", apk])
await run(["adb", "shell", "am", "start", "-n", "dev.silkchat.app/.MainActivity"])
console.log("[android:live] Running. Keep `bun run dev` up; reload the app to pick up changes.")
