//! macOS-only integration, with the same functions as windows.rs.
use std::{
    fs,
    io::{self, Write},
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
};

const LAUNCH_AGENT: &str = "chat.silk.bridge";

fn launch_agent() -> io::Result<PathBuf> {
    let user = std::env::var_os("HOME").ok_or_else(|| io::Error::other("No home folder"))?;
    Ok(Path::new(&user).join(format!("Library/LaunchAgents/{LAUNCH_AGENT}.plist")))
}

/// macOS reads the file at the next sign-in, so nothing has to be loaded now.
pub fn startup(enabled: bool) -> io::Result<()> {
    let file = launch_agent()?;
    if !enabled {
        return match fs::remove_file(file) {
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            result => result,
        };
    }
    let exe = std::env::current_exe()?;
    let exe = exe.to_string_lossy();
    // Apps opened straight from a browser download run from a temporary copy.
    if exe.contains("/AppTranslocation/") {
        return Err(io::Error::other(
            "Quit Bridge, move it to your Applications folder, and open it from there first",
        ));
    }
    let exe = exe
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    fs::create_dir_all(file.parent().unwrap())?;
    fs::write(
        file,
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{LAUNCH_AGENT}</string>
    <key>AssociatedBundleIdentifiers</key>
    <string>{LAUNCH_AGENT}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{exe}</string>
        <string>--background</string>
    </array>
    <key>ProcessType</key>
    <string>Interactive</string>
    <key>RunAtLoad</key>
    <true/>
</dict>
</plist>
"#
        ),
    )
}

pub fn open_link(url: &str) {
    if let Ok(mut child) = Command::new("/usr/bin/open").arg(url).spawn() {
        std::thread::spawn(move || child.wait());
    }
}

/// Only this user can open the folder. That is what protects the keys in it: a Keychain item
/// is tied to the app's signature, so without an Apple certificate every update would ask for
/// the Mac's password.
pub fn create_home(home: &Path) -> io::Result<()> {
    fs::create_dir_all(home)?;
    fs::set_permissions(home, fs::Permissions::from_mode(0o700))
}

pub fn encrypt(data: Vec<u8>) -> io::Result<Vec<u8>> {
    Ok(data)
}

pub fn decrypt(data: Vec<u8>) -> io::Result<Vec<u8>> {
    Ok(data)
}

pub fn hide_console(_: &mut Command) {}

// A job owns one proxy and its optional connector. A shell collects their process IDs and
// stops them when its input closes, which also happens when Bridge crashes or is force quit.
pub struct Job(Child);

impl Job {
    pub fn new() -> io::Result<Self> {
        Command::new("/bin/sh")
            .args([
                "-c",
                r#"while read -r pid; do pids="$pids $pid"; done; [ -z "$pids" ] || kill -9 $pids"#,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(Self)
    }

    pub fn attach(&self, child: &mut Child) -> io::Result<()> {
        let result = writeln!(self.0.stdin.as_ref().unwrap(), "{}", child.id());
        if result.is_err() {
            let _ = child.kill();
            let _ = child.wait();
        }
        result
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        drop(self.0.stdin.take());
        let _ = self.0.wait();
    }
}
