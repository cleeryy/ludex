//! Native biometric unlock for the app lock.
//!
//! macOS uses Touch ID through `LocalAuthentication` (`LAContext`). The other
//! targets have no biometric backend: [`available`] reports nothing and
//! [`authenticate`] returns [`BiometricError::Unsupported`], so the commands
//! keep working with the PIN alone. No Apple crate is compiled off macOS.

use std::fmt;

/// Why a biometric authentication did not unlock the app.
///
/// The codes are the `LAError` values returned by `evaluatePolicy`; the
/// messages are written for the lock screen and are safe to show as-is.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BiometricError {
    /// `LAErrorAuthenticationFailed` (-1).
    Failed,
    /// `LAErrorUserCancel` (-2), `LAErrorSystemCancel` (-4) or
    /// `LAErrorAppCancel` (-9).
    Cancelled,
    /// `LAErrorUserFallback` (-3): the user asked for the PIN.
    Fallback,
    /// `LAErrorPasscodeNotSet` (-5).
    PasscodeNotSet,
    /// `LAErrorBiometryNotAvailable` (-6).
    NotAvailable,
    /// `LAErrorBiometryNotEnrolled` (-7).
    NotEnrolled,
    /// `LAErrorBiometryLockout` (-8).
    Lockout,
    /// `LAErrorInvalidContext` (-10).
    InvalidContext,
    /// `LAErrorNotInteractive` (-1004).
    NotInteractive,
    /// A code this build does not know.
    Unknown(i64),
    /// Biometric unlock is not available on this platform.
    Unsupported,
}

impl BiometricError {
    /// Maps an `LAError` code to a typed error (pure; unit-tested).
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    #[must_use]
    pub fn from_code(code: i64) -> Self {
        match code {
            -1 => Self::Failed,
            -2 | -4 | -9 => Self::Cancelled,
            -3 => Self::Fallback,
            -5 => Self::PasscodeNotSet,
            -6 => Self::NotAvailable,
            -7 => Self::NotEnrolled,
            -8 => Self::Lockout,
            -10 => Self::InvalidContext,
            -1004 => Self::NotInteractive,
            other => Self::Unknown(other),
        }
    }

    /// Actionable English message for the lock screen.
    #[must_use]
    pub fn message(self) -> &'static str {
        match self {
            Self::Failed => "Touch ID could not verify you. Try again or enter your PIN.",
            Self::Cancelled => "Touch ID was cancelled. Enter your PIN or try again.",
            Self::Fallback => "Touch ID was cancelled. Enter your PIN instead.",
            Self::PasscodeNotSet => "A passcode is not set on this device.",
            Self::NotAvailable => "Touch ID is not available on this device.",
            Self::NotEnrolled => {
                "Touch ID is not enrolled. Add a fingerprint in System Settings and try again."
            }
            Self::Lockout => {
                "Touch ID is locked after too many attempts. Unlock your Mac with your password and try again."
            }
            Self::InvalidContext => "The Touch ID prompt is no longer valid. Try again.",
            Self::NotInteractive => "Touch ID needs an interactive window to ask for your fingerprint.",
            Self::Unknown(_) => "Touch ID authentication failed. Enter your PIN instead.",
            Self::Unsupported => "Touch ID is only available on macOS.",
        }
    }
}

impl fmt::Display for BiometricError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for BiometricError {}

/// Whether biometric unlock can be used here, and which biometry.
///
/// `("touchId")` on a Mac with an enrolled Touch ID; `("faceId")` if a future
/// macOS exposes Face ID; `(false, None)` everywhere else. Never panics.
#[must_use]
pub fn available() -> (bool, Option<&'static str>) {
    #[cfg(target_os = "macos")]
    {
        macos::available()
    }
    #[cfg(not(target_os = "macos"))]
    {
        (false, None)
    }
}

/// Asks the platform to authenticate the user with biometry.
///
/// Blocking: callers run this off the async runtime (`spawn_blocking`). An
/// error, a cancellation or a missing sensor leaves the caller locked.
pub fn authenticate(reason: &str) -> Result<(), BiometricError> {
    #[cfg(target_os = "macos")]
    {
        macos::authenticate(reason)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = reason;
        Err(BiometricError::Unsupported)
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::sync::mpsc;
    use std::time::Duration;

    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_foundation::{NSError, NSString};
    use objc2_local_authentication::{LABiometryType, LAContext, LAPolicy};

    use super::BiometricError;

    /// Upper bound on how long the reply block may take. Touch ID waits for
    /// the user; the sheet can stay open for a while, so this is generous and
    /// only exists so a lost reply cannot hang a worker forever.
    const REPLY_TIMEOUT: Duration = Duration::from_secs(120);

    pub fn available() -> (bool, Option<&'static str>) {
        // SAFETY: `LAContext::new` returns a fresh context; the policy and
        // biometry queries only read the local sensor state.
        let context = unsafe { LAContext::new() };
        let can_evaluate = unsafe {
            context
                .canEvaluatePolicy_error(LAPolicy::DeviceOwnerAuthenticationWithBiometrics)
                .is_ok()
        };
        if !can_evaluate {
            return (false, None);
        }
        let kind = match unsafe { context.biometryType() } {
            LABiometryType::TouchID => Some("touchId"),
            LABiometryType::FaceID => Some("faceId"),
            _ => None,
        };
        match kind {
            Some(kind) => (true, Some(kind)),
            None => (false, None),
        }
    }

    pub fn authenticate(reason: &str) -> Result<(), BiometricError> {
        // The context, the reason string and the reply block are all created
        // on this thread and kept alive until the reply arrives: dropping the
        // context cancels the prompt, and the block is only borrowed by
        // `evaluatePolicy`.
        let context = unsafe { LAContext::new() };
        let fallback_title = NSString::from_str("");
        let reason = NSString::from_str(reason);
        let (sender, receiver) = mpsc::channel();

        let reply: RcBlock<dyn Fn(Bool, *mut NSError)> =
            RcBlock::new(move |success: Bool, error: *mut NSError| {
                let outcome = if success.as_bool() {
                    Ok(())
                } else if error.is_null() {
                    Err(BiometricError::Failed)
                } else {
                    // SAFETY: the framework passes either null or a valid
                    // NSError for the duration of the callback.
                    let code = unsafe { (*error).code() } as i64;
                    Err(BiometricError::from_code(code))
                };
                let _ = sender.send(outcome);
            });

        unsafe {
            context.setLocalizedFallbackTitle(Some(&fallback_title));
            context.setTouchIDAuthenticationAllowableReuseDuration(0.0);
            context.evaluatePolicy_localizedReason_reply(
                LAPolicy::DeviceOwnerAuthenticationWithBiometrics,
                &reason,
                &reply,
            );
        }

        let outcome = receiver.recv_timeout(REPLY_TIMEOUT);
        // Keep the context alive until the reply was received (or timed out).
        drop(context);
        drop(reply);
        match outcome {
            Ok(result) => result,
            Err(_) => Err(BiometricError::Failed),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_error_codes_map_to_actionable_messages() {
        assert_eq!(BiometricError::from_code(-1), BiometricError::Failed);
        assert_eq!(BiometricError::from_code(-2), BiometricError::Cancelled);
        assert_eq!(BiometricError::from_code(-4), BiometricError::Cancelled);
        assert_eq!(BiometricError::from_code(-9), BiometricError::Cancelled);
        assert_eq!(BiometricError::from_code(-3), BiometricError::Fallback);
        assert_eq!(
            BiometricError::from_code(-5),
            BiometricError::PasscodeNotSet
        );
        assert_eq!(BiometricError::from_code(-6), BiometricError::NotAvailable);
        assert_eq!(BiometricError::from_code(-7), BiometricError::NotEnrolled);
        assert_eq!(BiometricError::from_code(-8), BiometricError::Lockout);
        assert_eq!(
            BiometricError::from_code(-10),
            BiometricError::InvalidContext
        );
        assert_eq!(
            BiometricError::from_code(-1004),
            BiometricError::NotInteractive
        );
        assert_eq!(
            BiometricError::from_code(-999),
            BiometricError::Unknown(-999)
        );
        for code in [-1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -1004, 42] {
            let error = BiometricError::from_code(code);
            assert!(!error.message().is_empty(), "code {code} has a message");
            assert_eq!(error.to_string(), error.message());
        }
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn other_platforms_report_no_biometry() {
        assert_eq!(available(), (false, None));
        let error = authenticate("unlock Ludex").expect_err("no Touch ID here");
        assert_eq!(error, BiometricError::Unsupported);
        assert_eq!(error.message(), "Touch ID is only available on macOS.");
    }
}
