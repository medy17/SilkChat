//! Pinned upstream releases are cached per user. Verify both the archive
//! and the extracted binary before executing anything from the network.
use sha2::{Digest, Sha256};
use std::{
    error::Error,
    fs,
    io::{self, Write},
    path::Path,
    process::{Command, Stdio},
    sync::Mutex,
    time::Duration,
};

pub type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;

pub struct Download {
    /// What it's saved as.
    pub file: &'static str,
    url: &'static str,
    sha: &'static str,
    archive: Option<Archive>,
}

/// For downloads that arrive in a .zip or .tgz.
struct Archive {
    sha: &'static str,
    entry: &'static str,
}

#[cfg(windows)]
pub const BUN: Download = Download {
    file: "bun-1.4.5.exe",
    url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/bun-windows-x64-baseline.zip",
    sha: "e06ad0864463c68892ae71a2a64af7eae1585cac5dd9b80bc042f45605587cb1",
    archive: Some(Archive {
        sha: "3c081c73865e7a3453a9d514cc2ba3d699880621bcf67bb17241ff5194cb1d4b",
        entry: "bun-windows-x64-baseline/bun.exe",
    }),
};
#[cfg(windows)]
pub const CLOUDFLARED: Download = Download {
    file: "cloudflared-2026.12.2.exe",
    url: "https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe",
    sha: "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
    archive: None,
};

#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
pub const BUN: Download = Download {
    file: "bun-1.4.5-arm64",
    url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/bun-darwin-aarch64.zip",
    sha: "e2984124f1514e1e6bbda20adedbf07a02c443c6a5828853a15c7c7abf78e19f",
    archive: Some(Archive {
        sha: "b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10",
        entry: "bun-darwin-aarch64/bun",
    }),
};
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
pub const CLOUDFLARED: Download = Download {
    file: "cloudflared-2026.12.2-arm64",
    url: "https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-darwin-arm64.tgz",
    sha: "fc141a98e7ea45a691b9c5b72fde614b1e5f17bf4ae3e499084a8da6d6595082",
    archive: Some(Archive {
        sha: "9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3",
        entry: "cloudflared",
    }),
};

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
pub const BUN: Download = Download {
    file: "bun-1.4.5-x64",
    url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/bun-darwin-x64-baseline.zip",
    sha: "88f97645b270aef20f9f9442f1658461cab3e7128e658af4615144e3396f084a",
    archive: Some(Archive {
        sha: "fb0121739a7e80e7511b6bfe4d2116422b48ba18a013acadef0c425348e95891",
        entry: "bun-darwin-x64-baseline/bun",
    }),
};
#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
pub const CLOUDFLARED: Download = Download {
    file: "cloudflared-2026.12.2-x64",
    url: "https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-darwin-amd64.tgz",
    sha: "9baf2bba0c2d8e7cf4e78e7a452cd69a045d4c02d4b46e2267d2bb8e5230bbe7",
    archive: Some(Archive {
        sha: "f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97",
        entry: "cloudflared",
    }),
};

const DAMAGED: &str = "A download didn't match what Bridge expected.";

fn digest(path: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    io::copy(&mut fs::File::open(path)?, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}

fn extract(archive: &Path, entry: &str, to: &Path) -> Result<()> {
    let mut file = fs::File::create(to)?;
    // Only macOS downloads are .tgz, and macOS comes with tar.
    if entry == "cloudflared" {
        let done = Command::new("/usr/bin/tar")
            .arg("-xzOf")
            .args([archive.as_os_str(), entry.as_ref()])
            .stdin(Stdio::null())
            .stdout(file)
            .stderr(Stdio::null())
            .status()?;
        return if done.success() { Ok(()) } else { Err(DAMAGED.into()) };
    }
    let mut zip = zip::ZipArchive::new(fs::File::open(archive)?)?;
    io::copy(&mut zip.by_name(entry)?, &mut file)?;
    Ok(())
}

fn ensure(home: &Path, download: &Download) -> Result<()> {
    let path = &home.join(download.file);
    if path.exists() && digest(path)? == download.sha {
        return Ok(());
    }
    let part = path.with_extension("download");
    let client = reqwest::blocking::Client::builder()
        .user_agent("SilkChat-Bridge")
        .timeout(Duration::from_secs(180))
        .build()?;
    let mut file = fs::File::create(&part)?;
    client
        .get(download.url)
        .send()
        .and_then(|response| response.error_for_status())
        .and_then(|mut response| response.copy_to(&mut file))
        .map_err(|_| "Couldn't download what Bridge needs. Check your internet connection.")?;
    drop(file);
    let binary = if let Some(archive) = &download.archive {
        if digest(&part)? != archive.sha {
            return Err(DAMAGED.into());
        }
        let extracted = path.with_extension("partial");
        extract(&part, archive.entry, &extracted)?;
        fs::remove_file(part)?;
        extracted
    } else {
        part
    };
    if digest(&binary)? != download.sha {
        return Err(DAMAGED.into());
    }
    #[cfg(unix)]
    fs::set_permissions(
        &binary,
        std::os::unix::fs::PermissionsExt::from_mode(0o755),
    )?;
    fs::rename(binary, path)?;
    Ok(())
}

/// Whether the next start is quick. `prepare` still verifies what's there.
pub fn is_downloaded(home: &Path, tunnel: bool) -> bool {
    home.join(BUN.file).exists() && (!tunnel || home.join(CLOUDFLARED.file).exists())
}

pub fn prepare(home: &Path, tunnel: bool) -> Result<()> {
    // Both providers and the Cloudflare sign-in can ask at once, and they share the files.
    static BUSY: Mutex<()> = Mutex::new(());
    let _busy = BUSY.lock().unwrap();
    ensure(home, &BUN)?;
    if tunnel {
        ensure(home, &CLOUDFLARED)?;
    }
    fs::File::create(home.join("worker.js"))?.write_all(include_bytes!("../../dist/worker.js"))?;
    Ok(())
}
