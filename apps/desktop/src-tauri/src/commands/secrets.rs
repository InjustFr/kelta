use std::sync::Arc;

use kelta_core::Core;
use kelta_proto::prelude::*;
use tauri::State;

use super::{Res, unpanic};

#[tauri::command(rename_all = "snake_case")]
pub async fn secret_set(core: State<'_, Arc<Core>>, secret_ref: String, value: String) -> Res<()> {
    let core = core.inner().clone();
    unpanic(async move { core.secret_resolver().set(&SecretRef::new(secret_ref), &value).await }).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn secret_delete(core: State<'_, Arc<Core>>, secret_ref: String) -> Res<()> {
    let core = core.inner().clone();
    unpanic(async move { core.secret_resolver().delete(&SecretRef::new(secret_ref)).await }).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn secret_backends_status(core: State<'_, Arc<Core>>) -> Res<Vec<SecretBackendStatus>> {
    Ok(core.secret_resolver().backends_status().await)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn secret_unlock(core: State<'_, Arc<Core>>, passphrase: String, create: bool) -> Res<()> {
    core.secrets().unlock(passphrase, create).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn oauth_device_start(
    core: State<'_, Arc<Core>>,
    kind: AccountKind,
    base_url: String,
    secret_ref: String,
) -> Res<OAuthDevicePrompt> {
    core.oauth_device_start(kind, &base_url, SecretRef::new(secret_ref)).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn oauth_device_finish(core: State<'_, Arc<Core>>, user_code: String) -> Res<()> {
    core.oauth_device_finish(&user_code).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn oauth_device_cancel(core: State<'_, Arc<Core>>, user_code: String) -> Res<()> {
    core.oauth_device_cancel(&user_code);
    Ok(())
}
