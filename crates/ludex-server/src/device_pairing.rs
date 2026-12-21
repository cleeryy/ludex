//! Device pairing with a six-character code (M6-B).
//!
//! A TV, a console or any other device without a keyboard cannot drive a
//! browser sign-in flow, so it pairs through a short code the user types on a
//! device that can:
//!
//! 1. the device calls `POST /api/auth/device` and receives a six-character
//!    `code`, an opaque `state` and a poll interval;
//! 2. the user opens Ludex in a browser, signs in and submits the code to
//!    `POST /api/auth/device/approve`;
//! 3. the server binds the calling account to the device's `state` through the
//!    existing desktop handoff store and answers with the expiry;
//! 4. the device polls `POST /api/auth/desktop-handoff/claim` with its `state`,
//!    receives the one-time code exactly once and redeems it at
//!    `POST /api/auth/oidc/exchange` — the only place a JWT is issued.
//!
//! Every handoff invariant is reused: the code is short lived, single use and
//! compared in constant time, the state carries 256 bits of randomness, and
//! this module never issues, returns or logs a token.
//!
//! # Single use
//!
//! An approved entry records the account and stays until its five-minute
//! expiry. Approving the same code again from the same account is an
//! idempotent success (a retried form submission must work); another account
//! is refused. The token is still single use because approval never re-inserts
//! an already-approved state into the handoff store: the claim endpoint removes
//! the state the first time, so a second claim — even after a repeated
//! approval — always answers `410`. The claim handler is untouched.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use rand::RngCore;
use subtle::ConstantTimeEq;

use crate::desktop_handoff::{self, DesktopHandoffs, ExchangeCodes};
use crate::error::ApiError;

/// Lifetime of a pending pairing code.
pub const DEVICE_TTL: Duration = Duration::from_secs(300);
/// Maximum pending pairing entries kept in memory.
pub const MAX_DEVICE_CODES: usize = 1024;
/// Pairing alphabet without homoglyphs: no `O`/`0`, `I`/`1` or `L`.
pub const CODE_ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/// Number of characters in a pairing code.
pub const CODE_LEN: usize = 6;
/// Suggested poll interval for the claim endpoint, in seconds.
pub const POLL_INTERVAL_SECONDS: u32 = 5;

/// Length of [`CODE_ALPHABET`], as the small integer modulo arithmetic needs.
const CODE_ALPHABET_LEN: u8 = 31;
/// Largest byte range that is a whole multiple of the alphabet length: bytes at
/// or above it are discarded so the modulo keeps every character equally
/// likely (31 does not divide 256, plain modulo would bias the first 8).
const UNBIASED_BYTE_LIMIT: u8 = 248; // 8 * CODE_ALPHABET_LEN
/// Bounded retries when a freshly minted code collides with a live one.
const MAX_CODE_ATTEMPTS: usize = 32;

/// Why an approval failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApproveError {
    /// Unknown, expired or malformed code: every case answers the same way.
    Unavailable,
    /// The code is already bound to another account.
    Conflict,
    /// No room left to mint the one-time handoff code.
    Busy,
}

/// A freshly minted pairing code.
#[derive(Debug, Clone)]
pub struct CreatedDeviceCode {
    /// Six characters the user types on the approving device.
    pub code: String,
    /// Opaque value the device polls through the claim endpoint.
    pub state: String,
    /// When the pending pairing stops working.
    pub expires_at: Instant,
}

/// One pending pairing code.
struct DeviceEntry {
    code: String,
    state: String,
    expires_at: Instant,
    approved_by: Option<i64>,
}

/// In-memory store of pending pairing codes.
///
/// Codes are user-facing, so they are short, unambiguous and rate limited at
/// the route; the store only keeps them alive for [`DEVICE_TTL`] and never
/// grows past [`MAX_DEVICE_CODES`]. Nothing is persisted: a restart drops every
/// pending pairing.
pub struct DeviceCodes {
    ttl: Duration,
    entries: Mutex<Vec<DeviceEntry>>,
}

impl DeviceCodes {
    /// Builds an empty store with the given lifetime.
    #[must_use]
    pub fn new(ttl: Duration) -> Self {
        Self {
            ttl,
            entries: Mutex::new(Vec::new()),
        }
    }

    /// Lifetime of a newly created pairing code.
    #[must_use]
    pub fn ttl(&self) -> Duration {
        self.ttl
    }

    /// Mints a code and the state the device will poll with.
    ///
    /// A collision with a live code is retried a bounded number of times; the
    /// store answers `device_busy` once it is full, exactly like the handoff
    /// store.
    pub fn create(&self) -> Result<CreatedDeviceCode, ApiError> {
        let state = desktop_handoff::random_state();
        let now = Instant::now();
        let expires_at = now + self.ttl;
        let mut entries = lock(&self.entries);
        entries.retain(|entry| entry.expires_at > now);
        if entries.len() >= MAX_DEVICE_CODES {
            return Err(ApiError::too_many_requests(
                "device_busy",
                "Too many pending device pairings; try again shortly",
            ));
        }
        for _ in 0..MAX_CODE_ATTEMPTS {
            let code = random_code();
            if entries.iter().any(|entry| entry.code == code) {
                continue;
            }
            entries.push(DeviceEntry {
                code: code.clone(),
                state: state.clone(),
                expires_at,
                approved_by: None,
            });
            return Ok(CreatedDeviceCode {
                code,
                state,
                expires_at,
            });
        }
        Err(ApiError::too_many_requests(
            "device_busy",
            "Too many pending device pairings; try again shortly",
        ))
    }

    /// Approves `code` for `user_id` and binds the device's state to a one-time
    /// handoff code.
    ///
    /// Returns the pairing expiry. Unknown, expired and malformed codes all
    /// answer [`ApproveError::Unavailable`] so the endpoint reveals nothing; a
    /// code already approved by another account answers
    /// [`ApproveError::Conflict`]; the same account may retry idempotently.
    pub fn approve(
        &self,
        code: &str,
        user_id: i64,
        handoffs: &DesktopHandoffs,
        exchange_codes: &ExchangeCodes,
    ) -> Result<Instant, ApproveError> {
        let code = normalize_code(code);
        let now = Instant::now();
        let mut entries = lock(&self.entries);
        entries.retain(|entry| entry.expires_at > now);
        let index = entries
            .iter()
            .position(|entry| bool::from(entry.code.as_bytes().ct_eq(code.as_bytes())))
            .ok_or(ApproveError::Unavailable)?;
        if let Some(approved_by) = entries[index].approved_by {
            return if approved_by == user_id {
                Ok(entries[index].expires_at)
            } else {
                Err(ApproveError::Conflict)
            };
        }
        let state = entries[index].state.clone();
        let expires_at = entries[index].expires_at;
        // Mint the one-time code through the existing store first; a failed
        // binding below leaves it unclaimable, and it expires on its own.
        let exchange = exchange_codes
            .issue(user_id, handoffs.ttl())
            .map_err(|_| ApproveError::Busy)?;
        handoffs
            .insert(&state, user_id, &exchange)
            .map_err(|error| match error.status {
                StatusCode::CONFLICT => ApproveError::Conflict,
                _ => ApproveError::Busy,
            })?;
        entries[index].approved_by = Some(user_id);
        Ok(expires_at)
    }

    /// Number of live entries. Used by tests and diagnostics only.
    #[must_use]
    pub fn len(&self) -> usize {
        let now = Instant::now();
        let mut entries = lock(&self.entries);
        entries.retain(|entry| entry.expires_at > now);
        entries.len()
    }

    /// Whether the store holds no live entry.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// Normalises user input: surrounding space and case are ignored.
#[must_use]
pub fn normalize_code(value: &str) -> String {
    value.trim().to_ascii_uppercase()
}

/// Whether `code` is exactly [`CODE_LEN`] characters of the alphabet.
///
/// Expects an already-normalised value: call [`normalize_code`] first.
#[must_use]
pub fn valid_code(code: &str) -> bool {
    code.len() == CODE_LEN && code.bytes().all(|byte| CODE_ALPHABET.contains(&byte))
}

/// Generates a six-character code from [`CODE_ALPHABET`].
fn random_code() -> String {
    debug_assert_eq!(CODE_ALPHABET.len(), usize::from(CODE_ALPHABET_LEN));
    let mut rng = rand::thread_rng();
    let mut code = String::with_capacity(CODE_LEN);
    while code.len() < CODE_LEN {
        let mut byte = [0_u8; 1];
        rng.fill_bytes(&mut byte);
        // Rejection sampling: values above the limit would over-represent the
        // first few characters of the alphabet under a plain modulo.
        if byte[0] < UNBIASED_BYTE_LIMIT {
            let index = usize::from(byte[0] % CODE_ALPHABET_LEN);
            code.push(char::from(CODE_ALPHABET[index]));
        }
    }
    code
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::desktop_handoff::DEFAULT_TTL;

    fn stores() -> (DeviceCodes, DesktopHandoffs, ExchangeCodes) {
        (
            DeviceCodes::new(DEVICE_TTL),
            DesktopHandoffs::new(DEFAULT_TTL),
            ExchangeCodes::new(),
        )
    }

    /// A code that is guaranteed to differ from `code` but stays well formed.
    fn different_code(code: &str) -> String {
        let first = if code.starts_with('A') { 'B' } else { 'A' };
        format!("{first}{}", &code[1..])
    }

    #[test]
    fn codes_use_the_unambiguous_alphabet() {
        let mut seen = std::collections::HashSet::new();
        for _ in 0..200 {
            let code = random_code();
            assert_eq!(code.len(), CODE_LEN);
            assert!(valid_code(&code), "{code}");
            for byte in code.bytes() {
                assert!(CODE_ALPHABET.contains(&byte), "{code}");
                assert!(!b"OIL01".contains(&byte), "{code} contains a homoglyph");
            }
            seen.insert(code);
        }
        assert!(seen.len() > 190, "codes must not repeat trivially");
    }

    #[test]
    fn normalisation_accepts_lowercase_and_surrounding_space() {
        assert_eq!(normalize_code("  abcd23 "), "ABCD23");
        assert_eq!(normalize_code("ABCD23"), "ABCD23");
    }

    #[test]
    fn code_shape_validation_rejects_weak_values() {
        assert!(valid_code("ABCDEF"));
        assert!(!valid_code("ABCDE"));
        assert!(!valid_code("ABCDEFG"));
        assert!(!valid_code("abcdef"));
        for rejected in ["ABCDE0", "ABCDEI", "ABCDEL", "ABCDEO", "ABCDE "] {
            assert!(!valid_code(rejected), "{rejected} must be rejected");
        }
    }

    #[test]
    fn create_then_approve_binds_the_state_to_the_account() {
        let (store, handoffs, exchange) = stores();
        let created = store.create().expect("create");
        assert_eq!(created.code.len(), CODE_LEN);
        assert!(valid_code(&created.code));
        assert!(desktop_handoff::validate_state(&created.state).is_ok());
        assert_eq!(store.len(), 1);

        let expires_at = store
            .approve(&created.code, 7, &handoffs, &exchange)
            .expect("approve");
        assert_eq!(expires_at, created.expires_at);

        let claimed = handoffs.claim(&created.state).expect("claim");
        assert_eq!(claimed.user_id, 7);
        assert_eq!(exchange.take(&claimed.code), Some(7));
    }

    #[test]
    fn unknown_code_is_unavailable() {
        let (store, handoffs, exchange) = stores();
        assert_eq!(
            store.approve("ABCDEF", 1, &handoffs, &exchange),
            Err(ApproveError::Unavailable)
        );

        // A failed guess does not consume or invalidate the live code.
        let created = store.create().expect("create");
        let wrong = different_code(&created.code);
        assert_eq!(
            store.approve(&wrong, 1, &handoffs, &exchange),
            Err(ApproveError::Unavailable)
        );
        assert!(store
            .approve(&created.code, 1, &handoffs, &exchange)
            .is_ok());
    }

    #[test]
    fn expired_code_is_unavailable() {
        let store = DeviceCodes::new(Duration::from_millis(1));
        let handoffs = DesktopHandoffs::new(DEFAULT_TTL);
        let exchange = ExchangeCodes::new();
        let created = store.create().expect("create");
        std::thread::sleep(Duration::from_millis(10));
        assert_eq!(
            store.approve(&created.code, 1, &handoffs, &exchange),
            Err(ApproveError::Unavailable)
        );
        assert!(store.is_empty());
        assert!(handoffs.is_empty());
    }

    #[test]
    fn another_account_cannot_approve_a_code() {
        let (store, handoffs, exchange) = stores();
        let created = store.create().expect("create");
        store
            .approve(&created.code, 4, &handoffs, &exchange)
            .expect("first approve");
        assert_eq!(
            store.approve(&created.code, 5, &handoffs, &exchange),
            Err(ApproveError::Conflict)
        );
        assert_eq!(handoffs.claim(&created.state).expect("claim").user_id, 4);
    }

    #[test]
    fn the_same_account_can_retry_an_approval() {
        let (store, handoffs, exchange) = stores();
        let created = store.create().expect("create");
        let first = store
            .approve(&created.code, 4, &handoffs, &exchange)
            .expect("approve");
        let second = store
            .approve(&created.code, 4, &handoffs, &exchange)
            .expect("idempotent");
        assert_eq!(first, second);
        assert_eq!(store.len(), 1);

        // The claim is single use even after a repeated approval.
        assert!(handoffs.claim(&created.state).is_some());
        assert!(store
            .approve(&created.code, 4, &handoffs, &exchange)
            .is_ok());
        assert!(handoffs.claim(&created.state).is_none());
    }

    #[test]
    fn lowercase_input_approves() {
        let (store, handoffs, exchange) = stores();
        let created = store.create().expect("create");
        let typed = format!(" {} ", created.code.to_lowercase());
        assert!(store.approve(&typed, 2, &handoffs, &exchange).is_ok());
        assert_eq!(handoffs.claim(&created.state).expect("claim").user_id, 2);
    }

    #[test]
    fn store_is_bounded() {
        let store = DeviceCodes::new(DEVICE_TTL);
        for _ in 0..MAX_DEVICE_CODES {
            store.create().expect("create");
        }
        assert_eq!(store.len(), MAX_DEVICE_CODES);
        let error = store.create().expect_err("bounded");
        assert_eq!(error.status, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(error.code, "device_busy");
    }
}
