// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(exit_code) = beadspec_lib::server_cli::maybe_run_from_env() {
        std::process::exit(exit_code);
    }
    beadspec_lib::run()
}
