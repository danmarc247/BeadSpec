//! The web interface of BeadSpec+ without a window. Needs no desktop libraries.
fn main() {
    std::process::exit(beadspec_lib::server_cli::run_headless_program());
}
