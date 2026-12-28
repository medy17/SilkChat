use crate::platform;
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

/// SilkChat's own server, which only official builds know. Other builds ask for an address.
const DEFAULT_WEBHOOK_ORIGIN: Option<&str> = option_env!("BRIDGE_RETURN_ADDRESS");

#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub enabled: bool,
    pub port: u16,
    pub tunnel: String,
    /// Where the tunnel is reached, when Bridge created it.
    #[serde(default)]
    pub address: String,
    /// Empty means SilkChat's own server.
    pub webhook_origin: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Connection {
    pub key: String,
    #[serde(flatten)]
    pub provider: Provider,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Settings {
    pub startup: bool,
    pub ollama: Connection,
    pub comfyui: Connection,
}

impl Connection {
    fn new(name: &str, port: u16) -> io::Result<Self> {
        let mut bytes = [0; 32];
        getrandom::fill(&mut bytes)
            .map_err(|_| io::Error::other("Could not generate a provider key"))?;
        let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        Ok(Self {
            key: format!("sk-{name}-{hex}"),
            provider: Provider {
                enabled: false,
                port,
                tunnel: String::new(),
                address: String::new(),
                webhook_origin: String::new(),
            },
        })
    }
}

impl Settings {
    pub fn load(home: &Path) -> io::Result<Self> {
        match fs::read(home.join("settings.dat")) {
            Ok(bytes) => {
                let settings: Self = serde_json::from_slice(&platform::decrypt(bytes)?)?;
                if settings.ollama.key.is_empty()
                    || settings.comfyui.key.is_empty()
                    || settings.ollama.key == settings.comfyui.key
                {
                    return Err(io::Error::other("Invalid saved provider keys"));
                }
                Ok(settings)
            }
            Err(err) if err.kind() == io::ErrorKind::NotFound => {
                let settings = Self {
                    startup: false,
                    ollama: Connection::new("ollama", 11434)?,
                    comfyui: Connection::new("comfyui", 8188)?,
                };
                settings.save(home)?;
                Ok(settings)
            }
            Err(err) => Err(err),
        }
    }

    pub fn save(&self, home: &Path) -> io::Result<()> {
        let temp = home.join("settings.tmp");
        fs::write(&temp, platform::encrypt(serde_json::to_vec(self)?)?)?;
        fs::rename(temp, home.join("settings.dat"))
    }
}

impl Provider {
    pub fn uses_file(&self) -> bool {
        let file = self.tunnel.to_lowercase();
        file.ends_with(".yaml") || file.ends_with(".yml")
    }

    pub fn webhook_origin(&self) -> &str {
        if self.webhook_origin.is_empty() {
            DEFAULT_WEBHOOK_ORIGIN.unwrap_or_default().trim()
        } else {
            &self.webhook_origin
        }
    }

    pub fn validate(&mut self, name: &str) -> Result<(), String> {
        self.tunnel = self.tunnel.trim().to_owned();
        self.webhook_origin = self.webhook_origin.trim().to_owned();
        if !self.enabled {
            return Ok(());
        }
        if matches!(self.port, 0 | 11435 | 11436) {
            return Err(format!(
                "Enter the port {name} runs on. Bridge uses 11435 and 11436 itself."
            ));
        }
        if self.uses_file() {
            let path = Path::new(&self.tunnel);
            if !path.is_absolute() || !path.is_file() {
                return Err("That tunnel config file isn't there anymore".into());
            }
        } else if !self.tunnel.is_empty()
            && (self.tunnel.len() < 40
                || !self
                    .tunnel
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_+/=-".contains(&b)))
        {
            return Err("That doesn't look like a Cloudflare tunnel token".into());
        }
        if name == "ComfyUI" && self.webhook_origin().is_empty() {
            return Err("Enter the Return Address from the ComfyUI Guide in SilkChat".into());
        }
        if name == "ComfyUI" && !self.webhook_origin.is_empty() {
            let url = tauri::Url::parse(&self.webhook_origin)
                .ok()
                .filter(|url| {
                    url.scheme() == "https"
                        && url.path() == "/"
                        && url.query().is_none()
                        && url.fragment().is_none()
                        && url.username().is_empty()
                        && url.password().is_none()
                })
                .ok_or("Return Address has to start with https:// and have nothing after the domain")?;
            self.webhook_origin = url.origin().ascii_serialization();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_survive_restarts_and_corrupt_settings_are_never_overwritten() {
        let root = std::env::temp_dir().join(format!("silk-bridge-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let mut settings = Settings::load(&root).unwrap();
        assert_ne!(settings.ollama.key, settings.comfyui.key);
        settings.startup = true;
        settings.save(&root).unwrap();
        let saved = Settings::load(&root).unwrap();
        assert!(saved.startup);
        assert_eq!(settings.comfyui.key, saved.comfyui.key);
        let file = root.join("settings.dat");
        fs::write(&file, b"corrupt").unwrap();
        assert!(Settings::load(&root).is_err());
        assert_eq!(fs::read(&file).unwrap(), b"corrupt");
        fs::remove_file(file).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn rejects_proxy_loops_and_invalid_destinations() {
        let mut p = Connection::new("comfyui", 8188).unwrap().provider;
        p.enabled = true;
        for origin in [
            "http://example.org",
            "https://example.org/other",
            "https://user@example.org",
        ] {
            p.webhook_origin = origin.into();
            assert!(p.validate("ComfyUI").is_err());
        }
        p.webhook_origin = "https://example.org/".into();
        p.validate("ComfyUI").unwrap();
        assert_eq!(p.webhook_origin, "https://example.org");
        // Without an address of its own, a build has to be given one.
        p.webhook_origin = " ".into();
        assert_eq!(
            p.validate("ComfyUI").is_ok(),
            p.webhook_origin().starts_with("https://")
        );
        p.port = 11435;
        assert!(p.validate("Ollama").is_err());
    }
}
