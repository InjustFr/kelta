include!("src/commands/names.rs");

fn main() -> Result<(), Box<dyn std::error::Error>> {
    // tauri-build's own rerun-if-changed lines turn off cargo's default tracking, which `include!` relied on.
    println!("cargo:rerun-if-changed=src/commands/names.rs");
    let attrs =
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS));
    tauri_build::try_build(attrs)?;
    Ok(())
}
