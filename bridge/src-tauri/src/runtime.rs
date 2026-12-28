//! Pinned upstream releases are cached per user. Verify both the archive
//! and the extracted binary before executing anything from the network.
use sha2::{Digest, Sha256};
use std::{
    error::Error,
    fs,
    io::{self, Write},
    path::Path,
    time::Duration,
};

pub type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;

pub const BUN: &str = "bun-1.4.5.exe";
pub const CLOUDFLARED: &str = "cloudflared-2026.12.2.exe";

const DAMAGED: &str = "A download didn't match what Bridge expected.";

fn digest(path: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    io::copy(&mut fs::File::open(path)?, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}

fn ensure(path: &Path, url: &str, sha: &str, archive_sha: Option<&str>) -> Result<()> {
    if path.exists() && digest(path)? == sha {
        return Ok(());
    }
    let part = path.with_extension("download");
    let client = reqwest::blocking::Client::builder()
        .user_agent("SilkChat-Bridge")
        .timeout(Duration::from_secs(180))
        .build()?;
    let mut file = fs::File::create(&part)?;
    client
        .get(url)
        .send()
        .and_then(|response| response.error_for_status())
        .and_then(|mut response| response.copy_to(&mut file))
        .map_err(|_| "Couldn't download what Bridge needs. Check your internet connection.")?;
    drop(file);
    let binary = if let Some(expected) = archive_sha {
        if digest(&part)? != expected {
            return Err(DAMAGED.into());
        }
        let extracted = path.with_extension("partial");
        {
            let mut zip = zip::ZipArchive::new(fs::File::open(&part)?)?;
            let mut file = zip.by_name("bun-windows-x64-baseline/bun.exe")?;
            io::copy(&mut file, &mut fs::File::create(&extracted)?)?;
        }
        fs::remove_file(part)?;
        extracted
    } else {
        part
    };
    if digest(&binary)? != sha {
        return Err(DAMAGED.into());
    }
    fs::rename(binary, path)?;
    Ok(())
}

/// Whether the next start is quick. `prepare` still verifies what's there.
pub fn is_downloaded(home: &Path, tunnel: bool) -> bool {
    home.join(BUN).exists() && (!tunnel || home.join(CLOUDFLARED).exists())
}

pub fn prepare(home: &Path, tunnel: bool) -> Result<()> {
    ensure(
        &home.join(BUN),
        "https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/bun-windows-x64-baseline.zip",
        "e06ad0864463c68892ae71a2a64af7eae1585cac5dd9b80bc042f45605587cb1",
        Some("3c081c73865e7a3453a9d514cc2ba3d699880621bcf67bb17241ff5194cb1d4b"),
    )?;
    if tunnel {
        ensure(&home.join(CLOUDFLARED),
            "https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe",
            "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264", None)?;
    }
    fs::File::create(home.join("worker.js"))?.write_all(include_bytes!("../../dist/worker.js"))?;
    Ok(())
}
