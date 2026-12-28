//! Signs in to Cloudflare in the browser, then creates a tunnel with an address on the domain
//! picked there. All of it is cloudflared's own doing, so Bridge never sees a password.
//!
//! Signing in leaves a certificate that can manage every tunnel in the account. It's deleted as
//! soon as the tunnel exists. What Bridge keeps can only run that one tunnel.
use crate::{
    platform::{self, Job},
    runtime::{self, Result},
    supervisor::command,
};
use base64::{prelude::BASE64_STANDARD, Engine};
use serde::Deserialize;
use std::{
    fs,
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Output, Stdio},
    sync::Mutex,
};

const LOGIN_PAGE: &str = "https://dash.cloudflare.com/";
const MAX_ADDRESSES: u32 = 20;
/// The window shows nothing for this one.
const CANCELED: &str = "Canceled";

pub struct Tunnel {
    pub token: String,
    /// Without the https://.
    pub address: String,
}

const FOLDER: &str = "cloudflare-sign-in";

/// The setup in progress, if any. Starting another one replaces it, since someone who closed the
/// browser or Bridge's window has no other way back.
#[derive(Default)]
pub struct Setup(Mutex<Current>);

#[derive(Default)]
struct Current {
    id: u32,
    /// Dropping it stops the step that's running.
    job: Option<Job>,
}

/// Holds the certificate, so it has to be gone whichever way setup ends.
struct Workspace(PathBuf);

impl Drop for Workspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Credentials {
    account_tag: String,
    tunnel_secret: String,
    #[serde(rename = "TunnelID")]
    tunnel_id: String,
}

impl Credentials {
    /// The same token Cloudflare's dashboard gives out.
    fn token(&self) -> String {
        BASE64_STANDARD.encode(
            serde_json::json!({"a": self.account_tag, "t": self.tunnel_id, "s": self.tunnel_secret})
                .to_string(),
        )
    }
}

fn find_address(log: &str) -> Option<String> {
    let mut words = log
        .lines()
        .find(|line| line.contains("route to this tunnel"))?
        .split_whitespace();
    words
        .find(|word| word.contains('.') && !word.contains(':'))
        .map(str::to_owned)
}

/// Removes a certificate that a crash left behind.
pub fn clean(home: &Path) {
    let _ = fs::remove_dir_all(home.join(FOLDER));
}

impl Setup {
    pub fn cancel(&self) {
        self.0.lock().unwrap().job = None;
    }

    pub fn connect(&self, home: &Path, name: &str) -> Result<Tunnel> {
        let id = {
            let mut current = self.0.lock().unwrap();
            current.id += 1;
            current.job = Some(Job::new()?);
            current.id
        };
        let result = self.create(id, home, name);
        let mut current = self.0.lock().unwrap();
        if current.id != id || current.job.take().is_none() {
            return Err(CANCELED.into());
        }
        result
    }

    fn run(
        &self,
        id: u32,
        folder: &Path,
        home: &Path,
        args: &[&str],
        opens_page: bool,
    ) -> Result<Output> {
        let mut cmd = command(home, runtime::CLOUDFLARED.file);
        cmd.args(args)
            // Where cloudflared looks for its certificate. Without a PATH it can't open the
            // browser, which would get these variables too, so it prints the link instead.
            .env("HOME", folder)
            .env("PATH", "")
            .env_remove("TUNNEL_ORIGIN_CERT")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = {
            let current = self.0.lock().unwrap();
            let job = current.job.as_ref().filter(|_| current.id == id);
            let job = job.ok_or(CANCELED)?;
            let mut child = cmd.spawn()?;
            job.attach(&mut child)?;
            child
        };
        if opens_page {
            for line in BufReader::new(child.stderr.take().unwrap())
                .lines()
                .map_while(std::result::Result::ok)
            {
                if line.starts_with(LOGIN_PAGE) {
                    platform::open_link(line.trim());
                }
            }
        }
        Ok(child.wait_with_output()?)
    }

    fn create(&self, id: u32, home: &Path, name: &str) -> Result<Tunnel> {
        runtime::prepare(home, true)?;
        let folder = Workspace(home.join(FOLDER).join(id.to_string()));
        fs::create_dir_all(&folder.0)?;
        let certificate = folder.0.join(".cloudflared/cert.pem");

        self.run(id, &folder.0, home, &["tunnel", "login"], true)?;
        if !certificate.is_file() {
            return Err("The Cloudflare sign-in didn't finish. Try again.".into());
        }

        let certificate = certificate.to_string_lossy();
        let file = folder.0.join("tunnel.json");
        let slug = name.to_lowercase();
        // Names have to be unique in an account, which may have another computer's tunnel too.
        let mut suffix = [0; 2];
        getrandom::fill(&mut suffix).map_err(|_| "Could not name the tunnel")?;
        let title = format!("SilkChat {name} {:02x}{:02x}", suffix[0], suffix[1]);
        let created = self.run(
            id,
            &folder.0,
            home,
            &[
                "tunnel",
                "--origincert",
                &certificate,
                "create",
                "--credentials-file",
                &file.to_string_lossy(),
                &title,
            ],
            false,
        )?;
        if !created.status.success() {
            return Err("Cloudflare didn't create the tunnel. Try again.".into());
        }
        let credentials: Credentials = serde_json::from_slice(&fs::read(&file)?)?;

        // Cloudflare adds the domain. A name that's in use is left alone.
        for number in 1..=MAX_ADDRESSES {
            let address = match number {
                1 => slug.clone(),
                _ => format!("{slug}-{number}"),
            };
            let routed = self.run(
                id,
                &folder.0,
                home,
                &[
                    "tunnel",
                    "--origincert",
                    &certificate,
                    "route",
                    "dns",
                    &credentials.tunnel_id,
                    &address,
                ],
                false,
            )?;
            let log = String::from_utf8_lossy(&routed.stderr);
            if let Some(address) = find_address(&log) {
                return Ok(Tunnel {
                    token: credentials.token(),
                    address,
                });
            }
            if !log.contains("already exists") {
                break;
            }
        }
        let _ = self.run(
            id,
            &folder.0,
            home,
            &[
                "tunnel",
                "--origincert",
                &certificate,
                "delete",
                "--force",
                &credentials.tunnel_id,
            ],
            false,
        );
        Err("Cloudflare didn't give the tunnel an address. Try again.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_cloudflared_reports() {
        let log = "2026-12-28T18:22:47Z INF Added CNAME comfyui-2.example.com which will route to this tunnel tunnelID=6ff42ae2-765d-4adf-8112-31c55c1551ef";
        assert_eq!(find_address(log).unwrap(), "comfyui-2.example.com");
        assert!(find_address("Failed to add route: code: 1003, reason: An A, AAAA, or CNAME record with that host already exists.").is_none());

        let credentials: Credentials = serde_json::from_str(
            r#"{"AccountTag":"abc","TunnelSecret":"c2VjcmV0","TunnelID":"6ff42ae2","Endpoint":""}"#,
        )
        .unwrap();
        let token: serde_json::Value =
            serde_json::from_slice(&BASE64_STANDARD.decode(credentials.token()).unwrap()).unwrap();
        assert_eq!(
            token,
            serde_json::json!({"a": "abc", "t": "6ff42ae2", "s": "c2VjcmV0"})
        );
    }

    #[test]
    fn canceling_ends_the_sign_in() {
        let setup = Setup::default();
        let unused = Path::new("unused");
        let run = |id| match setup.run(id, unused, unused, &[], false) {
            Err(error) => error.to_string() == CANCELED,
            Ok(_) => false,
        };
        *setup.0.lock().unwrap() = Current {
            id: 2,
            job: Some(Job::new().unwrap()),
        };
        // The first one was replaced, so only the second still gets as far as starting cloudflared.
        assert!(run(1));
        assert!(!run(2));
        setup.cancel();
        assert!(run(2));
    }
}
