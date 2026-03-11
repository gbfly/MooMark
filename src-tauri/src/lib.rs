use serde::Serialize;
use std::{
  fs,
  path::{Path, PathBuf},
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedExport {
  file_name: String,
  file_path: String,
}

fn build_export_file_name(output_dir: &Path, original_name: &str) -> String {
  let source = Path::new(original_name);
  let base = source
    .file_stem()
    .and_then(|value| value.to_str())
    .filter(|value| !value.is_empty())
    .unwrap_or("image");
  let extension = source
    .extension()
    .and_then(|value| value.to_str())
    .map(|value| format!(".{value}"))
    .unwrap_or_default();
  let mut attempt = 0;

  loop {
    let candidate = if attempt == 0 {
      format!("{base}_watermarked{extension}")
    } else {
      format!("{base}_watermarked_{attempt}{extension}")
    };

    if !output_dir.join(&candidate).exists() {
      return candidate;
    }

    attempt += 1;
  }
}

#[tauri::command(rename_all = "camelCase")]
fn save_exported_image(output_dir: String, image_name: String, bytes: Vec<u8>) -> Result<SavedExport, String> {
  let output_dir = PathBuf::from(output_dir);

  fs::create_dir_all(&output_dir)
    .map_err(|error| format!("Failed to prepare output directory: {error}"))?;

  let file_name = build_export_file_name(&output_dir, &image_name);
  let file_path = output_dir.join(&file_name);

  fs::write(&file_path, bytes)
    .map_err(|error| format!("Failed to write exported image: {error}"))?;

  Ok(SavedExport {
    file_name,
    file_path: file_path.to_string_lossy().into_owned(),
  })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![save_exported_image])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
  use super::build_export_file_name;
  use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
  };

  fn unique_temp_dir() -> PathBuf {
    let suffix = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .expect("system time should be after unix epoch")
      .as_nanos();

    std::env::temp_dir().join(format!("watermarker-export-test-{suffix}"))
  }

  #[test]
  fn build_export_file_name_skips_existing_target() {
    let dir = unique_temp_dir();
    fs::create_dir_all(&dir).expect("temp dir should be created");
    fs::write(dir.join("sample_watermarked.png"), b"existing")
      .expect("existing sample file should be written");

    let file_name = build_export_file_name(&dir, "sample.png");

    assert_eq!(file_name, "sample_watermarked_1.png");

    fs::remove_dir_all(&dir).expect("temp dir should be removed");
  }
}
