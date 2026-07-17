use serde::Serialize;
use std::{
  fs,
  path::{Component, Path, PathBuf},
};

const MAX_EXPORT_BYTES: usize = 80 * 1024 * 1024;
const MAX_FILE_NAME_LEN: usize = 120;
const WINDOWS_RESERVED_NAMES: &[&str] = &[
  "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6",
  "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7",
  "LPT8", "LPT9",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedExport {
  file_name: String,
  file_path: String,
}

fn sanitize_base_name(original_name: &str) -> String {
  let source = Path::new(original_name);
  let stem = source
    .file_stem()
    .and_then(|value| value.to_str())
    .unwrap_or("image");

  let mut cleaned: String = stem
    .chars()
    .map(|ch| match ch {
      'a'..='z' | 'A'..='Z' | '0'..='9' | '-' | '_' | ' ' | '.' | '(' | ')' | '[' | ']' => {
        if ch == ' ' {
          '_'
        } else {
          ch
        }
      }
      _ => '_',
    })
    .collect();

  cleaned = cleaned.trim_matches(['.', ' ', '_']).to_string();

  if cleaned.is_empty() {
    cleaned = "image".to_string();
  }

  if cleaned.len() > MAX_FILE_NAME_LEN {
    cleaned.truncate(MAX_FILE_NAME_LEN);
    cleaned = cleaned.trim_end_matches(['.', ' ', '_']).to_string();
    if cleaned.is_empty() {
      cleaned = "image".to_string();
    }
  }

  let upper = cleaned.to_ascii_uppercase();
  if WINDOWS_RESERVED_NAMES.contains(&upper.as_str()) {
    cleaned = format!("_{cleaned}");
  }

  cleaned
}

fn sanitize_extension(original_name: &str) -> String {
  let extension = Path::new(original_name)
    .extension()
    .and_then(|value| value.to_str())
    .unwrap_or("")
    .to_ascii_lowercase();

  match extension.as_str() {
    "png" | "jpg" | "jpeg" => format!(".{extension}"),
    _ => ".png".to_string(),
  }
}

fn build_export_file_name(output_dir: &Path, original_name: &str) -> String {
  let base = sanitize_base_name(original_name);
  let extension = sanitize_extension(original_name);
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

fn validate_output_dir(output_dir: &str) -> Result<PathBuf, String> {
  if output_dir.trim().is_empty() {
    return Err("Output directory is empty".to_string());
  }

  if output_dir.chars().any(|ch| ch == '\0') {
    return Err("Output directory contains invalid characters".to_string());
  }

  let path = PathBuf::from(output_dir);

  if !path.is_absolute() {
    return Err("Output directory must be an absolute path".to_string());
  }

  if path
    .components()
    .any(|component| matches!(component, Component::ParentDir))
  {
    return Err("Output directory must not contain parent path segments".to_string());
  }

  if path.exists() && !path.is_dir() {
    return Err("Output path is not a directory".to_string());
  }

  Ok(path)
}

#[tauri::command(rename_all = "camelCase")]
fn save_exported_image(
  output_dir: String,
  image_name: String,
  bytes: Vec<u8>,
) -> Result<SavedExport, String> {
  if bytes.is_empty() {
    return Err("Exported image payload is empty".to_string());
  }

  if bytes.len() > MAX_EXPORT_BYTES {
    return Err(format!(
      "Exported image exceeds the {MAX_EXPORT_BYTES} byte limit"
    ));
  }

  if image_name.trim().is_empty() {
    return Err("Image name is empty".to_string());
  }

  if image_name.contains(['/', '\\', '\0']) {
    return Err("Image name contains invalid path characters".to_string());
  }

  let output_dir = validate_output_dir(&output_dir)?;

  fs::create_dir_all(&output_dir)
    .map_err(|error| format!("Failed to prepare output directory: {error}"))?;

  let file_name = build_export_file_name(&output_dir, &image_name);
  let file_path = output_dir.join(&file_name);

  if file_path
    .components()
    .any(|component| matches!(component, Component::ParentDir))
  {
    return Err("Resolved export path is invalid".to_string());
  }

  if let (Ok(parent), Ok(resolved_dir)) = (
    file_path
      .parent()
      .map(|value| value.canonicalize())
      .transpose(),
    output_dir.canonicalize(),
  ) {
    if parent != Some(resolved_dir) {
      return Err("Export path escaped the output directory".to_string());
    }
  }

  fs::write(&file_path, &bytes)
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
  use super::{
    build_export_file_name, sanitize_base_name, sanitize_extension, validate_output_dir,
  };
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

  #[test]
  fn sanitize_base_name_strips_path_and_reserved_names() {
    assert_eq!(sanitize_base_name(r"..\secret\CON.png"), "_CON");
    assert_eq!(sanitize_base_name("hello world!.jpg"), "hello_world");
  }

  #[test]
  fn sanitize_extension_allows_only_image_types() {
    assert_eq!(sanitize_extension("a.PNG"), ".png");
    assert_eq!(sanitize_extension("a.exe"), ".png");
  }

  #[test]
  fn validate_output_dir_rejects_relative_and_parent_paths() {
    assert!(validate_output_dir("relative/out").is_err());
    assert!(validate_output_dir(r"C:\temp\..\evil").is_err());
  }
}
