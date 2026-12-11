use std::sync::Arc;

use kelta_core::Core;
use kelta_proto::prelude::*;
use tauri::ipc::Channel;
use tauri::{AppHandle, State, Window};

use super::Res;

use crate::window::bridge::TauriBridge;

#[tauri::command(rename_all = "snake_case")]
pub async fn app_info(core: State<'_, Arc<Core>>) -> Res<AppInfo> {
    let mut info = core.app_info();
    if let Some(d) = crate::window::effective_decorations() {
        info.decorations = d;
    }
    Ok(info)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn events_subscribe(
    window: Window,
    bridge: State<'_, Arc<TauriBridge>>,
    channel: Channel<UiEvent>,
) -> Res<SubscribeResult> {
    Ok(SubscribeResult { sub_id: bridge.subscribe(window.label(), channel) })
}

#[tauri::command(rename_all = "snake_case")]
pub async fn app_ready(app: AppHandle, core: State<'_, Arc<Core>>, t_ms: f64) -> Res<()> {
    crate::platform::launch_succeeded();
    crate::window::bench::app_ready();
    crate::platform::update::auto_check(&app);
    core.app_ready(t_ms).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn app_update_status(app: AppHandle) -> Res<UpdateStatus> {
    Ok(crate::platform::update::status(&app))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn app_update_check(app: AppHandle) -> Res<UpdateStatus> {
    crate::platform::update::check_and_install(&app).await;
    Ok(crate::platform::update::status(&app))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn app_restart(app: AppHandle, core: State<'_, Arc<Core>>) -> Res<()> {
    crate::window::shutdown::begin(&app, core.inner().clone(), crate::window::shutdown::End::Restart);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn app_quit(app: AppHandle, core: State<'_, Arc<Core>>, stop: bool) -> Res<()> {
    if stop {
        core.stop_sessions_on_quit();
    }
    crate::window::quit(&app);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn app_close(app: AppHandle) -> Res<()> {
    crate::window::close_requested(&app);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn window_detach(app: AppHandle, project_id: ProjectId, tab_id: TabId) -> Res<()> {
    crate::window::open_detached(&app, &project_id, &tab_id)
        .map_err(|e| KeltaError::internal(format!("cannot open the window: {e}")))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn bench_mark(key: String, value: f64) -> Res<()> {
    crate::window::bench::mark(&key, value);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn open_external(core: State<'_, Arc<Core>>, url: String) -> Res<()> {
    core.open_external(&url).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn perf_snapshot(core: State<'_, Arc<Core>>) -> Res<PerfSnapshot> {
    Ok(core.perf_snapshot())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn notify_test(core: State<'_, Arc<Core>>) -> Res<()> {
    core.notify_test().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn claude_mcp_status(core: State<'_, Arc<Core>>) -> Res<Option<bool>> {
    Ok(core.claude_mcp_status().await)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn claude_permission_mode(core: State<'_, Arc<Core>>) -> Res<Option<PermissionMode>> {
    Ok(core.claude_permission_mode())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn claude_mcp_install(core: State<'_, Arc<Core>>) -> Res<()> {
    core.claude_mcp_install().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn claude_setup(core: State<'_, Arc<Core>>) -> Res<SessionInfo> {
    core.claude_setup().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn claude_hooks_status(core: State<'_, Arc<Core>>) -> Res<Option<bool>> {
    Ok(core.claude_hooks_status().await)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn claude_hooks_install(core: State<'_, Arc<Core>>) -> Res<()> {
    core.claude_hooks_install().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn claude_hooks_remove(core: State<'_, Arc<Core>>) -> Res<()> {
    core.claude_hooks_remove().await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn outside_list(core: State<'_, Arc<Core>>) -> Res<Vec<OutsideSession>> {
    Ok(core.outside_list())
}

#[tauri::command(rename_all = "snake_case")]
pub async fn outside_jump(core: State<'_, Arc<Core>>, id: String) -> Res<Option<String>> {
    core.outside_jump(&id).await
}

#[tauri::command(rename_all = "snake_case")]
pub async fn claude_mcp_remove(core: State<'_, Arc<Core>>) -> Res<()> {
    core.claude_mcp_remove().await
}
