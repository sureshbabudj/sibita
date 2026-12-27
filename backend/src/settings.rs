use crate::error::AppError;
use governor::{DefaultKeyedRateLimiter, Quota, RateLimiter};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};
use std::{
    num::NonZeroU32,
    sync::{Arc, RwLock},
    time::Duration,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, FromRow)]
pub struct AppSettings {
    pub ingest_rate_period_seconds: u64,
    pub ingest_rate_burst_size: u32,
    pub ingest_dedupe_minutes: u32,
    pub session_ttl_days: u32,
    pub invite_ttl_days: u32,
    pub login_rate_max_per_min: u32,
    pub max_list_limit: u32,
    pub webhook_timeout_secs: u64,
}

impl AppSettings {
    pub fn from_defaults(ingest_rate_period_seconds: u64, ingest_rate_burst_size: u32) -> Self {
        Self {
            ingest_rate_period_seconds: ingest_rate_period_seconds.clamp(1, 3600),
            ingest_rate_burst_size: ingest_rate_burst_size.clamp(1, 1000),
            ingest_dedupe_minutes: 5,
            session_ttl_days: 7,
            invite_ttl_days: 7,
            login_rate_max_per_min: 10,
            max_list_limit: 500,
            webhook_timeout_secs: 10,
        }
    }

    pub fn validate(&self) -> Result<(), AppError> {
        if !(1..=3600).contains(&self.ingest_rate_period_seconds) {
            return Err(AppError::bad_request(
                "ingest_rate_period_seconds must be between 1 and 3600",
            ));
        }
        if !(1..=1000).contains(&self.ingest_rate_burst_size) {
            return Err(AppError::bad_request(
                "ingest_rate_burst_size must be between 1 and 1000",
            ));
        }
        if self.ingest_dedupe_minutes > 1440 {
            return Err(AppError::bad_request(
                "ingest_dedupe_minutes must be between 0 and 1440",
            ));
        }
        if !(1..=90).contains(&self.session_ttl_days) {
            return Err(AppError::bad_request(
                "session_ttl_days must be between 1 and 90",
            ));
        }
        if !(1..=90).contains(&self.invite_ttl_days) {
            return Err(AppError::bad_request(
                "invite_ttl_days must be between 1 and 90",
            ));
        }
        if !(1..=1000).contains(&self.login_rate_max_per_min) {
            return Err(AppError::bad_request(
                "login_rate_max_per_min must be between 1 and 1000",
            ));
        }
        if !(10..=5000).contains(&self.max_list_limit) {
            return Err(AppError::bad_request(
                "max_list_limit must be between 10 and 5000",
            ));
        }
        if !(1..=60).contains(&self.webhook_timeout_secs) {
            return Err(AppError::bad_request(
                "webhook_timeout_secs must be between 1 and 60",
            ));
        }
        Ok(())
    }

    pub fn session_ttl_secs(&self) -> i64 {
        i64::from(self.session_ttl_days) * 24 * 60 * 60
    }

    pub fn invite_ttl_secs(&self) -> i64 {
        i64::from(self.invite_ttl_days) * 24 * 60 * 60
    }
}

fn ingest_quota(period_seconds: u64, burst_size: u32) -> Quota {
    let burst = NonZeroU32::new(burst_size.max(1)).unwrap_or(NonZeroU32::MIN);
    Quota::with_period(Duration::from_secs(period_seconds.max(1)))
        .unwrap_or_else(|| Quota::per_second(NonZeroU32::MIN))
        .allow_burst(burst)
}

fn per_minute_quota(max_per_min: u32) -> Quota {
    let limit = NonZeroU32::new(max_per_min.max(1)).unwrap_or(NonZeroU32::MIN);
    Quota::per_minute(limit)
}

/// Lock-free per-key GCRA rate limiter backed by `governor::DefaultKeyedRateLimiter`.
///
/// Trade-off: hot-reloading a rate/burst setting swaps in a fresh `Arc<Limiter>` under
/// a brief `RwLock` write lock, resetting existing per-key buckets. This is a known,
/// accepted trade-off for rare superadmin config changes while preserving parallel,
/// lock-free per-key `AtomicU64` CAS checks across cores on the hot path.
#[derive(Clone)]
pub struct DynamicGovernor {
    inner: Arc<RwLock<Arc<DefaultKeyedRateLimiter<String>>>>,
}

impl DynamicGovernor {
    pub fn new(quota: Quota) -> Self {
        Self {
            inner: Arc::new(RwLock::new(Arc::new(RateLimiter::keyed(quota)))),
        }
    }

    pub fn check(&self, key: &str) -> Result<(), AppError> {
        let limiter = {
            let guard = self
                .inner
                .read()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            Arc::clone(&guard)
        };
        if limiter.check_key(&key.to_string()).is_ok() {
            Ok(())
        } else {
            Err(AppError::RateLimited)
        }
    }

    /// Replaces the underlying limiter with a new quota (resets existing buckets).
    pub fn reconfigure(&self, quota: Quota) {
        let next = Arc::new(RateLimiter::keyed(quota));
        let mut guard = self
            .inner
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = next;
    }

    /// Reclaims stale per-key entries without blocking concurrent checks.
    pub fn retain_recent(&self) {
        let limiter = {
            let guard = self
                .inner
                .read()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            Arc::clone(&guard)
        };
        limiter.retain_recent();
        limiter.shrink_to_fit();
    }
}

#[derive(Clone)]
pub struct RuntimeSettings {
    values: Arc<RwLock<AppSettings>>,
    pub ingest_limiter: DynamicGovernor,
    pub auth_limiter: DynamicGovernor,
    pub invite_limiter: DynamicGovernor,
}

impl RuntimeSettings {
    pub fn new(initial: AppSettings) -> Self {
        let ingest_limiter = DynamicGovernor::new(ingest_quota(
            initial.ingest_rate_period_seconds,
            initial.ingest_rate_burst_size,
        ));
        let auth_limiter =
            DynamicGovernor::new(per_minute_quota(initial.login_rate_max_per_min));
        let invite_limiter =
            DynamicGovernor::new(per_minute_quota(initial.login_rate_max_per_min));
        Self {
            values: Arc::new(RwLock::new(initial)),
            ingest_limiter,
            auth_limiter,
            invite_limiter,
        }
    }

    pub async fn load_from_db(pool: &SqlitePool, defaults: AppSettings) -> Self {
        let loaded = sqlx::query_as::<_, AppSettings>(
            "SELECT ingest_rate_period_seconds, ingest_rate_burst_size, ingest_dedupe_minutes,
                    session_ttl_days, invite_ttl_days, login_rate_max_per_min,
                    max_list_limit, webhook_timeout_secs
             FROM app_settings
             WHERE id = 1",
        )
        .fetch_optional(pool)
        .await;

        let effective = match loaded {
            Ok(Some(row)) if row.validate().is_ok() => row,
            Ok(Some(_)) => {
                tracing::warn!("stored app_settings row failed validation; using defaults");
                defaults
            }
            Ok(None) => defaults,
            Err(err) => {
                tracing::warn!(error = %err, "could not load app_settings; using defaults");
                defaults
            }
        };

        Self::new(effective)
    }

    pub fn snapshot(&self) -> AppSettings {
        self.values
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    /// Applies updated settings atomically; only rebuilds a limiter when its quota changed.
    pub fn apply(&self, next: AppSettings) {
        let (ingest_changed, auth_changed) = {
            let mut guard = self
                .values
                .write()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let ingest_changed = guard.ingest_rate_period_seconds
                != next.ingest_rate_period_seconds
                || guard.ingest_rate_burst_size != next.ingest_rate_burst_size;
            let auth_changed = guard.login_rate_max_per_min != next.login_rate_max_per_min;
            *guard = next.clone();
            (ingest_changed, auth_changed)
        };

        if ingest_changed {
            self.ingest_limiter.reconfigure(ingest_quota(
                next.ingest_rate_period_seconds,
                next.ingest_rate_burst_size,
            ));
        }
        if auth_changed {
            let quota = per_minute_quota(next.login_rate_max_per_min);
            self.auth_limiter.reconfigure(quota);
            self.invite_limiter.reconfigure(quota);
        }
    }

    /// Calls `retain_recent()` on ingest, auth, and invite limiters (invoked on the 300 s loop).
    pub fn retain_recent(&self) {
        self.ingest_limiter.retain_recent();
        self.auth_limiter.retain_recent();
        self.invite_limiter.retain_recent();
    }
}
