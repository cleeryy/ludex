//! Startup gate for the local index (#394).
//!
//! A Ludex binary older than its database exits silently: `setup` fails after
//! the window exists, so the user only sees the window disappear. The decision
//! below is a pure function so the dialog branch is testable; the dialog
//! itself is native and modal, and the process exits non-zero once it is
//! dismissed.

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::db::DbOpenError;
use crate::state::StartupError;

/// Title of the dialog shown for a database written by a newer build.
pub const NEWER_DATABASE_TITLE: &str = "Ludex cannot open this library";

/// What the startup hook must do when [`crate::state::AppState::new`] failed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartupAction {
    /// Explain the version mismatch in a native dialog, then exit non-zero.
    ShowNewerDatabase {
        /// `user_version` found in the file.
        found: i64,
        /// Highest schema version this build supports.
        supported: i64,
        /// Full sentence shown in the dialog (also logged).
        message: String,
    },
    /// Record the message and fail the setup hook, as before #394.
    Abort(String),
}

/// Maps a startup failure to the action the setup hook takes.
///
/// Only a typed [`DbOpenError::NewerSchema`] reaches the dialog branch: a
/// corrupt database, a full disk or a settings error keeps the old abort path.
pub fn action_for(error: &StartupError) -> StartupAction {
    match error {
        StartupError::Database(DbOpenError::NewerSchema {
            found, supported, ..
        }) => StartupAction::ShowNewerDatabase {
            found: *found,
            supported: *supported,
            message: error.to_string(),
        },
        StartupError::Database(_) | StartupError::Other(_) => {
            StartupAction::Abort(error.to_string())
        }
    }
}

/// Shows the explanation in a native modal dialog, then exits with code 1.
///
/// Must be called from the main thread inside `setup`: the dialog plugin
/// queues the modal on the event loop, so the caller has to return to it (the
/// setup hook returns `Ok` right after this call and nothing else starts). The
/// main window is created before `setup` runs; it is hidden first so the user
/// sees the explanation instead of an empty shell.
pub fn show_newer_database_dialog(app: &AppHandle, message: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    app.dialog()
        .message(message)
        .title(NEWER_DATABASE_TITLE)
        .kind(MessageDialogKind::Error)
        .buttons(MessageDialogButtons::Ok)
        .show(|_| {
            // The index cannot be opened, so the app has nothing to run. Exit
            // explicitly: a nonzero code tells wrappers and the updater this
            // launch failed, instead of looking like a user quit.
            std::process::exit(1);
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn a_newer_database_maps_to_the_dialog_branch() {
        let error = StartupError::from(DbOpenError::NewerSchema {
            found: 28,
            supported: 24,
            path: PathBuf::from("/home/tester/.local/share/cloud.cleeryy.ludex/ludex-desktop.db"),
        });

        match action_for(&error) {
            StartupAction::ShowNewerDatabase {
                found,
                supported,
                message,
            } => {
                assert_eq!(found, 28);
                assert_eq!(supported, 24);
                assert!(message.contains("newer Ludex"), "{message}");
                assert!(message.contains("database version 28"), "{message}");
                assert!(message.contains("supports 24"), "{message}");
                assert!(message.contains("cannot open"), "{message}");
                assert!(message.contains("Update Ludex"), "{message}");
                assert!(message.contains("backup"), "{message}");
            }
            other => panic!("expected the newer-database dialog, got {other:?}"),
        }
    }

    #[test]
    fn other_startup_failures_abort_without_a_dialog() {
        let settings = StartupError::Other(
            "Could not resolve the application data folder: permission denied".to_string(),
        );
        assert_eq!(
            action_for(&settings),
            StartupAction::Abort(
                "Could not resolve the application data folder: permission denied".to_string()
            )
        );

        // A plain database failure (corrupt file, I/O error) is not a version
        // mismatch and keeps the pre-#394 path.
        let corrupt = StartupError::from(DbOpenError::Other(
            "database disk image is malformed".into(),
        ));
        assert_eq!(
            action_for(&corrupt),
            StartupAction::Abort("database disk image is malformed".to_string())
        );
    }
}
