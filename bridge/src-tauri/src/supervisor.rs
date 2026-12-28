use crate::{
    platform::{self, Job},
    runtime::{self, Result},
    settings::{Connection, Settings},
};
use serde::Serialize;
use serde_json::json;
use std::{
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{mpsc, Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

#[derive(Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    #[default]
    Off,
    Starting,
    Online,
    Problem,
}

/// What a provider's card says about it.
#[derive(Clone, Default, Serialize)]
pub struct Report {
    pub state: State,
    pub message: String,
}

pub type Status = Arc<Mutex<[Report; 2]>>;

struct Running {
    // Only empty while it's being stopped.
    job: Option<Job>,
    proxy: Child,
    tunnel: Option<Child>,
    registered: mpsc::Receiver<()>,
}

pub fn command(home: &Path, binary: &str) -> Command {
    let mut cmd = Command::new(home.join(binary));
    platform::hide_console(&mut cmd);
    cmd.current_dir(home)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd
}

impl Running {
    fn start(home: &Path, name: &str, connection: &Connection) -> Result<Self> {
        let p = &connection.provider;
        let job = Job::new()?;
        let mut proxy = command(home, runtime::BUN.file)
            .args(["--no-env-file", "worker.js"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        job.attach(&mut proxy)?;
        let (registered, events) = mpsc::channel();
        // From here on, returning early stops what has started.
        let mut running = Self {
            job: Some(job),
            proxy,
            tunnel: None,
            registered: events,
        };
        let config = json!({"provider": name, "port": p.port, "key": connection.key, "webhookOrigin": p.webhook_origin()});
        running
            .proxy
            .stdin
            .take()
            .unwrap()
            .write_all(config.to_string().as_bytes())?;

        // Never attach a public tunnel to an occupied port. Only this child's
        // successful bind can release the connector startup below.
        let (ready, rx) = mpsc::channel();
        let stdout = running.proxy.stdout.take().unwrap();
        thread::spawn(move || {
            let mut stream = BufReader::new(stdout);
            let mut line = String::new();
            if stream.read_line(&mut line).is_ok() && line.trim() == "READY" {
                let _ = ready.send(());
                let _ = io::copy(&mut stream, &mut io::sink());
            }
        });
        rx.recv_timeout(Duration::from_secs(10))
            .map_err(|_| "Couldn't start. Another app may be using its port.")?;

        if !p.tunnel.is_empty() {
            let mut cmd = command(home, runtime::CLOUDFLARED.file);
            cmd.args(["--no-autoupdate", "tunnel"])
                .env_remove("TUNNEL_TOKEN")
                .env_remove("TUNNEL_TOKEN_FILE");
            if p.uses_file() {
                cmd.args(["--config", &p.tunnel]);
            } else {
                cmd.env("TUNNEL_TOKEN", &p.tunnel);
            }
            cmd.arg("run");
            // Tunnels made in Cloudflare's dashboard are told there where to send requests.
            if !p.address.is_empty() {
                let port = if name == "Ollama" { 11435 } else { 11436 };
                cmd.args(["--url", &format!("http://127.0.0.1:{port}")]);
            }
            let mut child = cmd.stderr(Stdio::piped()).spawn()?;
            running.job.as_ref().unwrap().attach(&mut child)?;
            let stderr = child.stderr.take().unwrap();
            thread::spawn(move || {
                for line in BufReader::new(stderr)
                    .lines()
                    .map_while(std::result::Result::ok)
                {
                    if line.contains("Registered tunnel connection") {
                        let _ = registered.send(());
                    }
                }
            });
            running.tunnel = Some(child);
        }
        Ok(running)
    }

    fn exited(&mut self) -> bool {
        let finished = |child: &mut Child| !matches!(child.try_wait(), Ok(None));
        finished(&mut self.proxy) || self.tunnel.as_mut().is_some_and(finished)
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        // Their ports are free again once both are gone.
        drop(self.job.take());
        let _ = self.proxy.wait();
        if let Some(tunnel) = self.tunnel.as_mut() {
            let _ = tunnel.wait();
        }
    }
}

struct Service {
    running: Option<Running>,
    retry: Instant,
}

impl Service {
    fn new() -> Self {
        Self {
            running: None,
            retry: Instant::now(),
        }
    }

    fn tick(
        &mut self,
        home: &Path,
        name: &str,
        config: &Connection,
        status: &Status,
        index: usize,
    ) {
        let report = |state: State, message: &str| {
            status.lock().unwrap()[index] = Report {
                state,
                message: message.to_owned(),
            }
        };
        if let Some(running) = self.running.as_mut() {
            if running.exited() {
                self.running = None;
                self.retry = Instant::now() + Duration::from_secs(15);
                report(
                    State::Problem,
                    "Disconnected. Check your tunnel token. Trying again...",
                );
            } else if running.registered.try_recv().is_ok() {
                report(State::Online, "Connected");
            }
            return;
        }
        if !config.provider.enabled {
            report(State::Off, "Off");
            return;
        }
        if Instant::now() < self.retry {
            return;
        }
        report(
            State::Starting,
            if runtime::is_downloaded(home, !config.provider.tunnel.is_empty()) {
                "Starting..."
            } else {
                "Downloading what it needs..."
            },
        );
        let result = runtime::prepare(home, !config.provider.tunnel.is_empty())
            .and_then(|_| Running::start(home, name, config));
        match result {
            Ok(running) => {
                if running.tunnel.is_some() {
                    report(State::Starting, "Connecting to Cloudflare...");
                } else {
                    report(State::Online, "Ready for your own tunnel");
                }
                self.running = Some(running);
            }
            Err(err) => {
                report(State::Problem, &format!("{err} Trying again soon."));
                self.retry = Instant::now() + Duration::from_secs(30);
            }
        }
    }
}

// Only restart a provider when its own settings change. Saving a ComfyUI
// setting must not cut off an Ollama response in progress.
pub fn launch(home: PathBuf, mut settings: Settings, status: Status) -> mpsc::Sender<Settings> {
    let (tx, rx) = mpsc::channel::<Settings>();
    thread::spawn(move || {
        let mut ollama = Service::new();
        let mut comfy = Service::new();
        loop {
            ollama.tick(&home, "Ollama", &settings.ollama, &status, 0);
            comfy.tick(&home, "ComfyUI", &settings.comfyui, &status, 1);
            match rx.recv_timeout(Duration::from_secs(1)) {
                Ok(next) => {
                    if next.ollama.provider != settings.ollama.provider || ollama.running.is_none()
                    {
                        ollama = Service::new();
                    }
                    if next.comfyui.provider != settings.comfyui.provider || comfy.running.is_none()
                    {
                        comfy = Service::new();
                    }
                    settings = next;
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => (),
            }
        }
    });
    tx
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_outlives_its_job() {
        let mut cmd = if cfg!(windows) {
            let mut ping = Command::new("ping");
            ping.args(["-n", "60", "127.0.0.1"]);
            ping
        } else {
            let mut sleep = Command::new("sleep");
            sleep.arg("60");
            sleep
        };
        let started = Instant::now();
        let job = Job::new().unwrap();
        let mut child = cmd.stdout(Stdio::null()).spawn().unwrap();
        job.attach(&mut child).unwrap();
        assert!(matches!(child.try_wait(), Ok(None)));
        drop(job);
        child.wait().unwrap();
        assert!(started.elapsed() < Duration::from_secs(30));
    }
}
