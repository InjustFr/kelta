//! `session_spawn_template` (SETTINGS `[[session_templates]]`, SPEC §3.2): spawn every leaf of a
//! template and open them as one layout subtree. Standalone Claude sessions get the generated
//! hooks file (PLUGINS §8) and a `--session-id` so they report status and can be resumed.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use kelta_proto::error::KeltaError;
use kelta_proto::events::{Toast, UiEvent};
use kelta_proto::ext::ToolHandle;
use kelta_proto::ids::{ProjectId, SessionId, ToolId};
use kelta_proto::model::{
    LayoutNode, OpenPaneRequest, PaneContent, Placement, RestorePolicy, SessionInfo, SessionKind,
    SpawnRequest, TemplateCtx,
};
use kelta_proto::settings::{ClaudeSettings, EditorPreset, PermissionMode, Settings, TemplateNode};
use kelta_work::template::{Ctx, Mode, render, render_shell};

use crate::Core;
use crate::layout;

/// The hooks Kelta registers for a Claude session (PLUGINS §8) + `claude.extra_hooks`, and the
/// statusline relay (`kelta-ctl statusline`).
pub fn claude_hooks_settings(ctl: &Path, extra: &BTreeMap<String, serde_json::Value>) -> serde_json::Value {
    use kelta_proto::hooks::names;
    let ctl = format!("'{}'", ctl.display().to_string().replace('\'', r"'\''"));
    let cmd = format!("{ctl} hook");
    let hook = |async_: bool| {
        let mut h = serde_json::json!({ "type": "command", "command": cmd, "timeout": 5 });
        if async_ {
            h["async"] = serde_json::json!(true);
        }
        h
    };
    let mut hooks = serde_json::Map::new();
    for name in names::ALL {
        let mut entry = serde_json::json!({ "hooks": [hook(*name != names::SESSION_END)] });
        if *name == names::NOTIFICATION {
            entry["matcher"] = serde_json::json!(names::NOTIFICATION_MATCHER);
        } else if matches!(*name, names::PRE_TOOL_USE | names::POST_TOOL_USE | names::POST_TOOL_USE_FAILURE) {
            entry["matcher"] = serde_json::json!(names::POST_TOOL_USE_MATCHER);
        }
        hooks.insert((*name).to_owned(), serde_json::json!([entry]));
    }
    for (event, v) in extra {
        let list = hooks.entry(event.clone()).or_insert_with(|| serde_json::json!([]));
        match (list.as_array_mut(), v) {
            (Some(l), serde_json::Value::Array(more)) => l.extend(more.iter().cloned()),
            (Some(l), other) => l.push(other.clone()),
            _ => {}
        }
    }
    serde_json::json!({ "hooks": hooks, "statusLine": { "type": "command", "command": format!("{ctl} statusline") } })
}

/// Claude argv for a standalone/template session; `remembered` = the mode used when the profile
/// forces none (none either: Claude's own default); `mcp_file` = the run's per-session `mcp.json` (#493).
pub fn claude_args(
    claude: &ClaudeSettings,
    profile: Option<&str>,
    remembered: Option<PermissionMode>,
    uuid: &str,
    settings_file: &Path,
    mcp_file: Option<&Path>,
    prompt: Option<&str>,
) -> Vec<String> {
    let mut a = vec!["--session-id".to_owned(), uuid.to_owned()];
    let p = profile.and_then(|p| claude.profiles.get(p)).or_else(|| claude.profiles.get("default"));
    if let Some(p) = p {
        let effort = serde_json::to_value(p.effort).ok().and_then(|v| v.as_str().map(str::to_owned));
        if !p.model.is_empty() {
            a.extend(["--model".to_owned(), p.model.clone()]);
        }
        if let Some(e) = effort {
            a.extend(["--effort".to_owned(), e]);
        }
    }
    if let Some(m) = launch_mode(claude, profile, remembered) {
        a.extend(["--permission-mode".to_owned(), kelta_work::claude::enum_str(&m)]);
    }
    a.extend(["--settings".to_owned(), settings_file.to_string_lossy().into_owned()]);
    if let Some(m) = mcp_file {
        a.extend(["--mcp-config".to_owned(), m.to_string_lossy().into_owned()]);
    }
    for t in &claude.allowed_tools {
        a.extend(["--allowedTools".to_owned(), t.clone()]);
    }
    a.extend(claude.extra_args.iter().cloned());
    if let Some(p) = prompt.filter(|p| !p.trim().is_empty()) {
        // `--` ends the options: the variadic `--allowedTools` / extra args must not swallow the prompt.
        a.push("--".to_owned());
        a.push(p.to_owned());
    }
    a
}

/// The `--permission-mode` a Claude from `profile` starts in: the profile's forced mode (a missing
/// profile is the default one), else `remembered`.
pub(crate) fn launch_mode(
    claude: &ClaudeSettings,
    profile: Option<&str>,
    remembered: Option<PermissionMode>,
) -> Option<PermissionMode> {
    let p = profile.and_then(|p| claude.profiles.get(p)).or_else(|| claude.profiles.get("default"));
    p.and_then(|p| p.permission_mode).or(remembered)
}

/// A started Claude's name (#653): the task's first words, at most 40 chars cut between words (a longer
/// first word is cut), else the ticket's `KEY title`, else `fallback` ("Claude in <project>").
pub fn claude_name(task: &str, key: &str, title: &str, fallback: &str) -> String {
    let mut name = String::new();
    for w in task.split_whitespace() {
        if name.chars().count() + usize::from(!name.is_empty()) + w.chars().count() > 40 {
            break;
        }
        if !name.is_empty() {
            name.push(' ');
        }
        name.push_str(w);
    }
    if name.is_empty() {
        name = task.split_whitespace().next().unwrap_or_default().chars().take(40).collect();
    }
    if name.is_empty() {
        name = format!("{key} {title}").trim().to_owned();
    }
    if name.is_empty() { fallback.to_owned() } else { name }
}

pub(crate) fn write_private(path: &Path, text: &str) -> Result<(), KeltaError> {
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
    if let Some(dir) = path.parent() {
        std::fs::DirBuilder::new().recursive(true).mode(0o700).create(dir)?;
    }
    let mut f = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;
    std::io::Write::write_all(&mut f, text.as_bytes())?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    Ok(())
}

fn leaves(n: &TemplateNode, out: &mut Vec<TemplateNode>) {
    match n {
        TemplateNode::Split { children, .. } => children.iter().for_each(|c| leaves(c, out)),
        leaf => out.push(leaf.clone()),
    }
}

/// Template tree → layout tree, consuming one pane content per leaf (`None` = leaf skipped).
fn to_layout(n: &TemplateNode, contents: &mut std::vec::IntoIter<Option<PaneContent>>) -> Option<LayoutNode> {
    match n {
        TemplateNode::Split { split, ratios, children } => {
            let mut kids = Vec::new();
            let mut rs = Vec::new();
            for (i, c) in children.iter().enumerate() {
                if let Some(k) = to_layout(c, contents) {
                    kids.push(k);
                    rs.push(ratios.get(i).copied().unwrap_or(0.0));
                }
            }
            match kids.len() {
                0 => None,
                1 => kids.pop(),
                _ => Some(layout::normalize_tree(LayoutNode::Split {
                    dir: *split,
                    ratios: rs,
                    children: kids,
                })),
            }
        }
        TemplateNode::Session { .. } => contents.next().flatten().map(layout::pane),
    }
}

impl Core {
    fn editor_preset(&self, s: &Settings) -> Option<EditorPreset> {
        s.editor
            .presets
            .iter()
            .find(|p| p.id == s.editor.default && p.enabled)
            .or_else(|| s.editor.presets.iter().find(|p| p.enabled))
            .cloned()
    }

    /// A standalone Claude session: the hooks file, a `--session-id`, and resume on restore; with `claude.mcp`,
    /// a per-session `mcp.json` so its MCP calls reach `/mcp/<sid>` (#493, #496).
    pub(crate) async fn spawn_claude(
        &self,
        id: SessionId,
        base: SpawnRequest,
        s: &Settings,
        profile: Option<&str>,
        prompt: Option<&str>,
    ) -> Result<SessionInfo, KeltaError> {
        let dir = self.dirs.session_runtime(&id.sid8());
        let file = dir.join("claude-settings.json");
        let hooks = claude_hooks_settings(&self.dirs.stable_ctl(), &s.claude.extra_hooks);
        write_private(&file, &serde_json::to_string_pretty(&hooks)?)?;
        let port = if s.claude.mcp { self.server.ensure_http().await.ok() } else { None };
        let mcp = match port {
            Some(p) => {
                let f = dir.join(kelta_work::claude::MCP_FILE);
                write_private(&f, &kelta_work::claude::mcp_json(p, id.as_str()).to_string()).inspect_err(
                    |_| {
                        self.server.release_http();
                    },
                )?;
                Some(f)
            }
            None => None,
        };
        let uuid = uuid::Uuid::new_v4().to_string();
        let req = SpawnRequest {
            id: None,
            kind: SessionKind::Claude,
            program: Some(s.claude.binary.clone()),
            args: claude_args(
                &s.claude,
                profile,
                *self.claude_mode.lock(),
                &uuid,
                &file,
                mcp.as_deref(),
                prompt,
            ),
            restore: RestorePolicy::ClaudeResume {
                uuid,
                profile: Some(profile.unwrap_or("default").to_owned()),
            },
            ..base
        };
        let info = self.spawn_session_with_id(id, req).await;
        if port.is_some() {
            // The spawned session holds its own reference.
            self.server.release_http();
        }
        // A Claude given a prompt is working on it from the start (#653), not Idle until UserPromptSubmit.
        match info {
            Ok(i) if prompt.is_some_and(|p| !p.trim().is_empty()) => self.start_working(&i.id),
            other => other,
        }
    }

    /// Spawn one template leaf; returns the pane content (+ the session) or `None` when skipped.
    #[allow(clippy::too_many_arguments)]
    async fn spawn_leaf(
        &self,
        leaf: &TemplateNode,
        project: &ProjectId,
        cwd: &Path,
        ctx: &TemplateCtx,
        s: &Settings,
        template_id: &str,
        vars: &Ctx,
    ) -> Result<Option<(PaneContent, Option<SessionInfo>)>, KeltaError> {
        let TemplateNode::Session { session, name, profile, command } = leaf else { return Ok(None) };
        let base = SpawnRequest {
            id: None,
            project_id: project.clone(),
            kind: SessionKind::Shell,
            name: name.clone(),
            program: None,
            args: Vec::new(),
            cwd: Some(cwd.to_path_buf()),
            env: BTreeMap::new(),
            cols: 80,
            rows: 24,
            work_item_id: ctx.work_item_id.clone(),
            restore: RestorePolicy::None,
            close_on_exit: Default::default(),
            template_id: Some(template_id.to_owned()),
        };
        let term = |i: &SessionInfo| PaneContent::Terminal { session_id: i.id.clone() };
        match session.as_str() {
            "shell" => {
                let line = match command.as_deref().filter(|c| !c.trim().is_empty()) {
                    Some(c) => Some(render_shell(c, vars, Mode::Strict)?),
                    None => None,
                };
                let info = self.spawn_session(base).await?;
                if let Some(line) = line {
                    let _ = self.write_session(&info.id, format!("{line}\r").as_bytes());
                }
                Ok(Some((term(&info), Some(info))))
            }
            "setup" => {
                if s.worktree.setup.is_empty() {
                    return Ok(None);
                }
                let info = self.spawn_session(SpawnRequest { kind: SessionKind::Setup, ..base }).await?;
                let line = format!("{}\r", s.worktree.setup.join(" && "));
                let _ = self.write_session(&info.id, line.as_bytes());
                Ok(Some((term(&info), Some(info))))
            }
            "claude" => {
                let prompt = match s.claude.prompt_templates.get("standalone") {
                    Some(t) => Some(render(t, vars, Mode::Lenient)?),
                    None => None,
                };
                let get = |k| vars.get(k).unwrap_or_default();
                let project_name = self.project_info(project).map_or_else(|| project.to_string(), |p| p.name);
                let fallback =
                    kelta_proto::i18n::tr(s.app.language, "Claude in {}").replace("{}", &project_name);
                let base = SpawnRequest {
                    name: name
                        .clone()
                        .or_else(|| Some(claude_name(get("task"), get("key"), get("title"), &fallback))),
                    ..base
                };
                let id = self.fresh_session_id();
                let info = self.spawn_claude(id, base, s, profile.as_deref(), prompt.as_deref()).await?;
                Ok(Some((term(&info), Some(info))))
            }
            "editor" => {
                let Some(preset) = self.editor_preset(s) else {
                    let info = self.spawn_session(base).await?;
                    return Ok(Some((term(&info), Some(info))));
                };
                let id = self.fresh_session_id();
                let run = self.dirs.session_runtime(&id.sid8());
                let mut v = vars.clone();
                v.set("sock", run.join("nvim.sock").to_string_lossy());
                v.set("path", ".");
                v.set("sid8", id.sid8());
                let mut args = kelta_work::editor::render_args(&preset.args, &v)?;
                if template_id == s.work.review_template {
                    args.extend(kelta_work::editor::render_args(&s.editor.review_args, &v)?);
                }
                if preset.external {
                    let mut cmd = kelta_proto::term::async_command(&preset.command);
                    cmd.args(&args).current_dir(cwd).env_clear().envs(self.login_env.vars.iter());
                    cmd.stdin(std::process::Stdio::null())
                        .stdout(std::process::Stdio::null())
                        .stderr(std::process::Stdio::null());
                    if let Ok(mut child) = cmd.spawn() {
                        tokio::spawn(async move {
                            let _ = child.wait().await;
                        });
                    }
                    let info = self.spawn_session(base).await?;
                    return Ok(Some((term(&info), Some(info))));
                }
                std::fs::DirBuilder::new()
                    .recursive(true)
                    .create(&run)
                    .map_err(|e| KeltaError::internal(format!("runtime dir: {e}")))?;
                let req = SpawnRequest {
                    id: None,
                    kind: SessionKind::Editor { adapter: preset.id.clone() },
                    program: Some(preset.command.clone()),
                    args,
                    ..base
                };
                let info = self.spawn_session_with_id(id, req).await?;
                Ok(Some((term(&info), Some(info))))
            }
            other => {
                let Some(tool) = other.strip_prefix("tool:") else {
                    return Err(KeltaError::invalid(format!("unknown template session `{other}`")));
                };
                let handle = self
                    .plugins
                    .tool_open(project, &ToolId::new(tool), ctx.clone(), Placement::Focused)
                    .await?;
                Ok(Some(match handle {
                    ToolHandle::External => return Ok(None), // launched beside Kelta, no pane
                    ToolHandle::Pty { session_id } => {
                        let info = self.sessions.lock().get(&session_id).map(|e| e.info.clone());
                        (PaneContent::Terminal { session_id }, info)
                    }
                    ToolHandle::Web { instance_id, .. } => {
                        (PaneContent::Web { tool_instance_id: instance_id }, None)
                    }
                }))
            }
        }
    }

    /// `session_spawn_template`.
    pub async fn session_spawn_template(
        &self,
        project: &ProjectId,
        template_id: &str,
        ctx: TemplateCtx,
        placement: Placement,
    ) -> Result<Vec<SessionInfo>, KeltaError> {
        self.rt.capture();
        if !self.project_exists(project) {
            return Err(KeltaError::not_found(format!("project {project}")));
        }
        let s = self.cfg.effective(Some(project));
        let tpl = s
            .session_templates
            .iter()
            .find(|t| t.id == template_id && t.enabled)
            .cloned()
            .ok_or_else(|| KeltaError::not_found(format!("session template {template_id}")))?;
        let cwd: PathBuf = match &ctx.cwd {
            Some(c) => crate::projects::repo_path(&c.to_string_lossy(), &self.home_dir()),
            None => self.project_cwd(project, ctx.repo_id.as_deref()),
        };
        let repo = self.cfg.project(project).and_then(|p| {
            ctx.repo_id
                .as_deref()
                .and_then(|r| p.repos.iter().find(|x| x.id == r).cloned())
                .or_else(|| p.repos.iter().find(|x| x.primary).cloned())
                .or_else(|| p.repos.first().cloned())
        });
        let repo_id = repo.as_ref().map(|r| r.id.clone()).unwrap_or_default();
        let mut vars = Ctx::new()
            .with("cwd", cwd.to_string_lossy())
            .with("project", project.to_string())
            .with("project.id", project.to_string())
            .with("base", repo.as_ref().map(|r| r.base.clone()).unwrap_or_else(|| "main".into()))
            .with("repo", repo_id.clone())
            .with("repo.id", repo_id)
            .with("task", ctx.extra.get("task").cloned().unwrap_or_default()); // quick capture passes the task (#578); plain sessions render `{task}` empty
        for (k, v) in &ctx.extra {
            if ["key", "title", "url"].contains(&k.as_str()) {
                vars.set(k, v.clone());
                vars.set(&format!("ticket.{k}"), v.clone());
            }
        }

        let mut ls = Vec::new();
        leaves(&tpl.layout, &mut ls);
        let mut contents = Vec::new();
        let mut spawned = Vec::new();
        let mut first_err = None;
        for leaf in &ls {
            match self.spawn_leaf(leaf, project, &cwd, &ctx, &s, &tpl.id, &vars).await {
                Ok(Some((c, info))) => {
                    contents.push(Some(c));
                    spawned.extend(info);
                }
                Ok(None) => contents.push(None),
                Err(e) => {
                    self.emit(UiEvent::Toast {
                        toast: Toast::error(format!("{}: {}", tpl.label, e.message)),
                    });
                    first_err.get_or_insert(e);
                    contents.push(None);
                }
            }
        }
        let mut it = contents.into_iter();
        let Some(node) = to_layout(&tpl.layout, &mut it) else {
            return Err(first_err
                .unwrap_or_else(|| KeltaError::invalid(format!("template {template_id} spawned nothing"))));
        };
        let first = layout::all_panes(&node).first().map(|(_, c)| (*c).clone()).unwrap_or(PaneContent::Empty);
        let req = OpenPaneRequest {
            content: first,
            placement,
            focus: true,
            // A Claude's tab carries its Claude's name (#653); other templates keep their label.
            tab_title: Some(
                spawned
                    .iter()
                    .find(|i| matches!(i.kind, SessionKind::Claude))
                    .map_or_else(|| tpl.label.clone(), |i| i.name.clone()),
            ),
            work_item_id: ctx.work_item_id.clone(),
        };
        self.open_node(project, node, &req)?;
        let task = ctx.extra.get("task").map(|t| t.trim()).filter(|t| !t.is_empty());
        if let (None, Some(task), Some(claude)) =
            (&ctx.work_item_id, task, spawned.iter().find(|i| i.kind == SessionKind::Claude))
        {
            self.task_work_item(project, &cwd, task, claude).await;
        }
        Ok(spawned)
    }

    /// Session ids of a template-spawned set (helper for callers wanting ids only).
    pub fn ids_of(sessions: &[SessionInfo]) -> Vec<SessionId> {
        sessions.iter().map(|s| s.id.clone()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_name_from_task_ticket_or_project() {
        let n = |task: &str, key: &str, title: &str| claude_name(task, key, title, "Claude in Shop");
        assert_eq!(
            n("Rewrite the invoice totals so that rounding happens per line", "", ""),
            "Rewrite the invoice totals so that"
        );
        assert_eq!(n("  Fix the\nlogin flake ", "SHOP-1", "Login"), "Fix the login flake");
        assert_eq!(n(&"x".repeat(50), "", ""), "x".repeat(40));
        assert_eq!(n("   ", "SHOP-142", "Payment SDK"), "SHOP-142 Payment SDK");
        assert_eq!(n("", "", ""), "Claude in Shop");
    }

    #[test]
    fn hooks_file_shape() {
        let v = claude_hooks_settings(Path::new("/d/bin/current/kelta-ctl"), &BTreeMap::new());
        let h = &v["hooks"];
        assert_eq!(
            h["Notification"][0]["matcher"],
            "permission_prompt|idle_prompt|elicitation_dialog|agent_needs_input"
        );
        assert_eq!(h["PreToolUse"][0]["matcher"], "*");
        assert_eq!(h["PostToolUseFailure"][0]["matcher"], "*");
        assert_eq!(h["SessionEnd"][0]["hooks"][0].get("async"), None);
        assert_eq!(h["Stop"][0]["hooks"][0]["async"], true);
        assert_eq!(h["Stop"][0]["hooks"][0]["command"], "'/d/bin/current/kelta-ctl' hook");
        assert_eq!(v["statusLine"]["command"], "'/d/bin/current/kelta-ctl' statusline");
        let q = claude_hooks_settings(Path::new("/Users/o'brien/kelta-ctl"), &BTreeMap::new());
        assert_eq!(q["hooks"]["Stop"][0]["hooks"][0]["command"], r"'/Users/o'\''brien/kelta-ctl' hook");
    }

    #[test]
    fn claude_argv() {
        let c = ClaudeSettings::default();
        let a = claude_args(&c, Some("review"), None, "U", Path::new("/r/s.json"), None, Some("hi"));
        assert_eq!(&a[..2], &["--session-id".to_owned(), "U".to_owned()]);
        assert!(a.windows(2).any(|w| w[0] == "--permission-mode" && w[1] == "plan"));
        assert_eq!(&a[a.len() - 2..], &["--".to_owned(), "hi".to_owned()]);
        let a = claude_args(&c, None, None, "U", Path::new("/r/s.json"), None, None);
        assert!(!a.contains(&"--".to_owned()));
    }

    /// #490: with `allowed_tools` set, the prompt follows `--` so the variadic flag cannot swallow it.
    #[test]
    fn claude_argv_prompt_after_double_dash() {
        let c = ClaudeSettings {
            allowed_tools: vec!["mcp__kelta__*".into()],
            extra_args: vec!["--add-dir".into(), "/x".into()],
            ..ClaudeSettings::default()
        };
        let a = claude_args(&c, None, None, "U", Path::new("/r/s.json"), None, Some("/probe"));
        assert_eq!(&a[a.len() - 4..], &["--add-dir", "/x", "--", "/probe"]);
        assert!(a.windows(2).any(|w| w == ["--allowedTools", "mcp__kelta__*"]));
    }

    /// #493: a run's per-session `--mcp-config` comes before the `--` prompt.
    #[test]
    fn claude_argv_mcp_config_before_the_prompt() {
        let c = ClaudeSettings { allowed_tools: vec!["mcp__kelta__*".into()], ..ClaudeSettings::default() };
        let mcp = Some(Path::new("/r/mcp.json"));
        let a = claude_args(&c, None, None, "U", Path::new("/r/s.json"), mcp, Some("go"));
        assert!(a.windows(2).any(|w| w == ["--mcp-config", "/r/mcp.json"]));
        let at = |x: &str| a.iter().position(|v| v == x).unwrap();
        assert!(at("--mcp-config") < at("--"));
        assert_eq!(&a[a.len() - 2..], &["--".to_owned(), "go".to_owned()]);
        let a = claude_args(&c, None, None, "U", Path::new("/r/s.json"), None, Some("go"));
        assert!(!a.contains(&"--mcp-config".to_owned()));
    }

    /// #277: the default profile forces no mode, the remembered one applies; a profile mode wins.
    #[test]
    fn claude_argv_permission_mode() {
        let c = ClaudeSettings::default();
        let mode = |profile, remembered| {
            let a = claude_args(&c, profile, remembered, "U", Path::new("/r/s.json"), None, None);
            a.windows(2).find(|w| w[0] == "--permission-mode").map(|w| w[1].clone())
        };
        assert_eq!(mode(None, None), None);
        assert_eq!(mode(None, Some(PermissionMode::Auto)).as_deref(), Some("auto"));
        assert_eq!(mode(Some("plan"), Some(PermissionMode::Auto)).as_deref(), Some("plan"));
    }
}
