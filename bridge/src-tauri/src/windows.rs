//! Windows-only integration. Keep the DPAPI payload and Run value compatible
//! with existing installations, including keys imported from Caddy.
use std::{
    io,
    mem::size_of,
    os::windows::{
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::CommandExt,
    },
    path::Path,
    process::{Child, Command},
    ptr,
};
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    },
    System::JobObjects::*,
    UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

pub fn startup(enabled: bool) -> io::Result<()> {
    let (run, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")?;
    let name = "SilkChat Bridge";
    if enabled {
        run.set_value(
            name,
            &format!("\"{}\" --background", std::env::current_exe()?.display()),
        )
    } else {
        match run.delete_value(name) {
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }
}

pub fn open_link(url: &str) {
    let wide = |text: &str| -> Vec<u16> { text.encode_utf16().chain([0]).collect() };
    let (open, url) = (wide("open"), wide(url));
    // Both strings are null-terminated and outlive the call.
    unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            open.as_ptr(),
            url.as_ptr(),
            ptr::null(),
            ptr::null(),
            SW_SHOWNORMAL,
        );
    }
}

pub fn create_home(home: &Path) -> io::Result<()> {
    std::fs::create_dir_all(home)
}

pub fn encrypt(data: Vec<u8>) -> io::Result<Vec<u8>> {
    dpapi(data, true)
}

pub fn decrypt(data: Vec<u8>) -> io::Result<Vec<u8>> {
    dpapi(data, false)
}

pub fn hide_console(command: &mut Command) {
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
}

fn dpapi(mut data: Vec<u8>, encrypt: bool) -> io::Result<Vec<u8>> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_mut_ptr(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // DPAPI borrows input only during the call and allocates output with LocalAlloc.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &input,
                ptr::null(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Ok(bytes)
    }
}

// A job owns one proxy and its optional connector. A crash or a settings
// change releases the handle, so neither process is left listening alone.
pub struct Job(OwnedHandle);

impl Job {
    pub fn new() -> io::Result<Self> {
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        // The job is unnamed, non-inheritable, and has exactly one owning handle.
        unsafe {
            let handle = CreateJobObjectW(ptr::null(), ptr::null());
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }
            let job = Self(OwnedHandle::from_raw_handle(handle));
            if SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                ptr::from_ref(&limits).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            ) == 0
            {
                return Err(io::Error::last_os_error());
            }
            Ok(job)
        }
    }

    pub fn attach(&self, child: &mut Child) -> io::Result<()> {
        // Both handles are borrowed for the duration of the call.
        if unsafe { AssignProcessToJobObject(self.0.as_raw_handle(), child.as_raw_handle()) } == 0 {
            let error = io::Error::last_os_error();
            let _ = child.kill();
            let _ = child.wait();
            return Err(error);
        }
        Ok(())
    }
}
